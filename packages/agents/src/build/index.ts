// Compose real Cloudflare agent classes into a deployable mesh.
//
// You write your agents the normal way (`export class Orchestrator extends Agent`
// with real logic). `composeAgents(<App>…</App>)` reads a structural React tree of
// references to those classes and derives the wiring around them:
//
//   - `fetch`      — a worker entry that routes requests to the agents.
//   - `toWrangler` — the `durable_objects` bindings + migrations, derived from the
//                    declaration so the mesh is the single source of truth.
//   - `classes`    — every class to re-export from the worker (roots + sub-agents).
//
// It never generates class bodies. Spin up the build by declaring the shape; the
// runtime is this same SDK.
//
//   import { Agent as Node, App, composeAgents } from "agents/build";
//   import { Orchestrator, Planner, Writer } from "./agents";
//
//   const mesh = composeAgents(
//     <App name="research-mesh">
//       <Node of={Orchestrator}>
//         <Node of={Planner} />
//         <Node of={Writer} />
//       </Node>
//     </App>
//   );
//
//   export { Orchestrator, Planner, Writer };       // mesh.classes lists these
//   export default { fetch: mesh.fetch };           // routes to the agents
//
// See ./react for the primitives, ./plan for the topology, ./mesh for the client.

import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode
} from "react";
import { SUB_PREFIX } from "../sub-routing";
import { camelCaseToKebabCase } from "../utils";
import {
  type AgentClass,
  type ComposeDiagnostic,
  type ComposedAgent,
  type MeshRoot,
  pascalCase
} from "./plan";
import {
  AGENT_BUILD_PRIMITIVE,
  type AgentMethod,
  type AgentProps,
  type AppProps
} from "./react";

export { App, Agent } from "./react";
export type { AppProps, AgentProps, AgentMethod } from "./react";
export type {
  AgentClass,
  ComposedAgent,
  ComposeDiagnostic,
  MeshRoot
} from "./plan";

/** Compatibility date `toWrangler()` emits when the declaration doesn't set one. */
export const DEFAULT_COMPATIBILITY_DATE = "2026-06-11";

/** Where `composeAgents` stamps an agent's declared children, read by `composedChildren`. */
export const MESH_CHILDREN: unique symbol = Symbol.for("agents.build.children");

/** One declared child: the real class, the instance name, and the parent tool it's scoped to. */
export interface ChildDecl {
  agentClass: AgentClass;
  className: string;
  name: string;
  /** The parent method (tool) this child is scoped to, or undefined for a direct child. */
  tool?: string;
}

/** A live child sub-agent stub plus the identity it was composed under. */
export interface ComposedChild {
  className: string;
  name: string;
  /** The parent tool this child was scoped to, or undefined for a direct child. */
  tool?: string;
  /** RPC stub for the child facet, from `this.subAgent(childClass, name)`. */
  stub: unknown;
}

/** The slice of an Agent instance `composedChildren` needs — structural, so this
 *  module stays decoupled from (and import-pure of) the heavy SDK entry. `cls` is
 *  `any` so any concrete `Agent.subAgent` (a generic `SubAgentClass<T>` method)
 *  satisfies it. */
export interface SubAgentHost {
  // oxlint-disable-next-line typescript/no-explicit-any
  subAgent(cls: any, name: string): Promise<unknown>;
  constructor: unknown;
}

/** A wrangler `durable_objects.bindings` entry. */
export interface DurableObjectBinding {
  name: string;
  class_name: string;
}

/** The subset of wrangler config `toWrangler()` derives from the mesh. */
export interface WranglerConfig {
  $schema: string;
  name: string;
  main: string;
  compatibility_date: string;
  compatibility_flags: string[];
  durable_objects: { bindings: DurableObjectBinding[] };
  migrations: { tag: string; new_sqlite_classes: string[] }[];
  [extra: string]: unknown;
}

export interface ToWranglerOptions {
  /** Worker entry path. Defaults to `"src/server.ts"`. */
  main?: string;
  /** Override the compatibility date (else the `<App>` prop, else the default). */
  compatibilityDate?: string;
  /** Extra compatibility flags merged with the required `nodejs_compat`. */
  compatibilityFlags?: string[];
  /** Arbitrary extra wrangler fields (ai bindings, assets, vars, …) merged in. */
  extra?: Record<string, unknown>;
}

/** The composed mesh: real classes plus the wiring derived from the declaration. */
export interface AgentMeshComposition {
  object: "agents.build.composition";
  app: { name: string; compatibilityDate: string };
  /** Every composed agent, depth-first. */
  agents: ComposedAgent[];
  /** Root agents — the ones that get Durable Object bindings. */
  roots: ComposedAgent[];
  /**
   * The client-safe slice: app name + plain root descriptors (no class refs).
   * Hand `manifest.roots` to `<AgentMesh>` in the browser without importing the
   * agent classes (which would drag the Worker-only SDK into the client bundle).
   */
  manifest: { app: { name: string }; roots: MeshRoot[] };
  /** Every unique class to re-export from the worker entry (roots + sub-agents). */
  classes: AgentClass[];
  diagnostics: ComposeDiagnostic[];
  /** True when no `error`-level diagnostics were produced. */
  ok: boolean;
  /** Worker entry: routes agent requests to the composed agents (404 otherwise). */
  fetch<Env>(request: Request, env: Env): Promise<Response>;
  /** Derive the wrangler `durable_objects` + `migrations` (and more) from the mesh. */
  toWrangler(options?: ToWranglerOptions): WranglerConfig;
}

/** Compose real agent classes declared as `<App><Agent of={Cls}>…` into a mesh. */
export function composeAgents(element: ReactNode): AgentMeshComposition {
  const diagnostics: ComposeDiagnostic[] = [];
  const root = asElement(element);

  let appName = "agents-app";
  let appCompatibilityDate: string | undefined;
  const agents: ComposedAgent[] = [];
  const roots: ComposedAgent[] = [];

  if (!root || tagOf(root) !== "App") {
    diagnostics.push({
      level: "error",
      code: "missing_app_root",
      message: `composeAgents expects an <App> root, received <${root ? (tagOf(root) ?? "unknown") : "null"}>.`
    });
  } else {
    const appProps = root.props as AppProps;
    appName = appProps.name ?? appName;
    appCompatibilityDate = appProps.compatibilityDate;

    const seen = new Set<string>();

    const walk = (node: ReactElement, isRoot: boolean): ComposedAgent[] =>
      agentChildren(node).map((child) => {
        const props = child.props as AgentProps;
        const agentClass = props.of;
        // Tool binding is an explicit prop on the agent it belongs to. A root has
        // no parent method to bind to, so a tool there is a mistake.
        const tool = toolName(props.tool);
        if (tool && isRoot) {
          diagnostics.push({
            level: "warning",
            code: "tool_on_root",
            message: `<Agent of={${agentClass?.name ?? "?"}} tool="${tool}"> — a root agent has no parent method to bind a tool to; ignoring.`
          });
        }
        if (typeof agentClass !== "function" || !agentClass.name) {
          diagnostics.push({
            level: "error",
            code: "missing_agent_class",
            message:
              "<Agent of={…}> must reference a real Agent subclass (got " +
              `${agentClass === undefined ? "no `of` prop" : typeof agentClass}).`
          });
        }
        const className = agentClass?.name ?? "UnknownAgent";
        // Route via the SDK's own kebab function so it matches how the router
        // (`routeAgentRequest`) and `useAgent` actually address the agent —
        // notably for consecutive capitals (`HTTPProxy` -> `h-t-t-p-proxy`).
        const route = camelCaseToKebabCase(className);
        if (agentClass) {
          if (seen.has(className)) {
            diagnostics.push({
              level: "error",
              code: "duplicate_agent_class",
              className,
              message: `Agent class "${className}" is composed more than once.`
            });
          }
          seen.add(className);
          // The SDK reserves the "sub" route segment as the sub-agent path
          // delimiter; a class kebab-casing to it would break delegation.
          if (route === SUB_PREFIX) {
            diagnostics.push({
              level: "error",
              code: "reserved_class_name",
              className,
              message: `Agent class "${className}" kebab-cases to the reserved "${SUB_PREFIX}" route segment — rename it (e.g. "SubThing").`
            });
          }
        }

        const record: ComposedAgent = {
          agentClass,
          className,
          route,
          name: props.name ?? route,
          isRoot,
          tool: isRoot ? undefined : tool,
          children: []
        };
        agents.push(record);
        if (isRoot) roots.push(record);
        record.children = walk(child, false);
        return record;
      });

    walk(root, true);
    // Make the JSX authoritative: stamp each agent's declared children onto the
    // class itself, so an agent can delegate to "whatever was composed under me"
    // (see `composedChildren`) instead of hard-coding `this.subAgent(Child, …)`.
    // Keyed by a symbol on the class object — minification-safe (no name lookup).
    for (const agent of agents) {
      if (!agent.agentClass) continue;
      (agent.agentClass as { [MESH_CHILDREN]?: ChildDecl[] })[MESH_CHILDREN] =
        agent.children.map((child) => ({
          agentClass: child.agentClass,
          className: child.className,
          name: child.name,
          tool: child.tool
        }));
    }
    if (agents.length === 0) {
      diagnostics.push({
        level: "warning",
        code: "no_agents",
        message: `<App name="${appName}"> composes no <Agent> children.`
      });
    }
  }

  const compatibilityDate = appCompatibilityDate ?? DEFAULT_COMPATIBILITY_DATE;
  const classes = dedupeClasses(agents);
  const ok = !diagnostics.some((d) => d.level === "error");
  let warnedUnhealthy = false;

  return {
    object: "agents.build.composition",
    app: { name: appName, compatibilityDate },
    agents,
    roots,
    manifest: {
      app: { name: appName },
      roots: roots.map((r) => ({
        className: r.className,
        route: r.route,
        name: r.name
      }))
    },
    classes,
    diagnostics,
    ok,
    async fetch<Env>(request: Request, env: Env): Promise<Response> {
      // Surface a misconfigured mesh once instead of silently serving 404s.
      if (!ok && !warnedUnhealthy) {
        warnedUnhealthy = true;
        const errors = diagnostics
          .filter((d) => d.level === "error")
          .map((d) => d.message)
          .join("; ");
        console.warn(`[agents/build] composition has errors: ${errors}`);
      }
      // Lazy so `agents/build` stays pure at import time (the SDK entry pulls
      // Worker-only modules like `cloudflare:email`). Loaded on first request.
      const { routeAgentRequest } = await import("../index");
      return (
        (await routeAgentRequest(request, env)) ||
        new Response("Not found", { status: 404 })
      );
    },
    toWrangler(options: ToWranglerOptions = {}): WranglerConfig {
      const flags = ["nodejs_compat", ...(options.compatibilityFlags ?? [])];
      return {
        $schema: "node_modules/wrangler/config-schema.json",
        name: appName,
        main: options.main ?? "src/server.ts",
        compatibility_date: options.compatibilityDate ?? compatibilityDate,
        compatibility_flags: [...new Set(flags)],
        // Only roots get top-level bindings; sub-agents resolve as facets.
        durable_objects: {
          bindings: roots.map((agent) => ({
            name: agent.className,
            class_name: agent.className
          }))
        },
        migrations: [
          {
            tag: "v1",
            new_sqlite_classes: roots.map((agent) => agent.className)
          }
        ],
        ...options.extra
      };
    }
  };
}

/** The app name a composition lowers to (PascalCase), handy for tooling. */
export function appClassName(composition: AgentMeshComposition): string {
  return pascalCase(composition.app.name);
}

/** A user's existing wrangler config (the parsed JSON/TOML), treated as source of truth. */
export type WranglerConfigInput = Record<string, unknown>;

export interface MergeWranglerOptions {
  /** Worker entry to set if the existing config has none. Defaults to `"src/server.ts"`. */
  main?: string;
}

export interface MergeWranglerResult {
  /** The merged config — the user's, with the mesh's bindings + migration layered in. */
  config: WranglerConfigInput;
  /** Root agents newly added as Durable Object bindings this merge. */
  addedBindings: string[];
  /** Root classes given a new migration this merge (empty if all were already migrated). */
  migratedClasses: string[];
  /** The migration tag appended, or null if no new migration was needed. */
  migrationTag: string | null;
}

/**
 * Merge a mesh into an EXISTING wrangler config — the way you add agents to an app
 * that already ships. Modeled on Flue's wrangler-merge: the user's config is the
 * source of truth; this only *contributes* the mesh's root Durable Object bindings
 * and an additive migration for classes not yet migrated, and ensures
 * `nodejs_compat`. Everything else is left untouched.
 *
 * Non-destructive by design: it never edits or removes existing bindings or
 * migrations. A binding whose name already exists but points at a different class
 * is a conflict (thrown), not a silent overwrite. Removing an old agent's Durable
 * Object is a deliberate `deleted_classes` migration you write yourself — this
 * helper won't guess it.
 *
 *   import { readWranglerConfig } from "…";        // your loader (or wrangler's)
 *   const merged = mergeMeshIntoWrangler(existing, mesh);
 *   await writeWranglerConfig(merged.config);
 */
export function mergeMeshIntoWrangler(
  existing: WranglerConfigInput,
  composition: AgentMeshComposition,
  options: MergeWranglerOptions = {}
): MergeWranglerResult {
  const config: WranglerConfigInput = { ...existing };

  if (typeof config.main !== "string" || config.main.length === 0) {
    config.main = options.main ?? "src/server.ts";
  }
  if (typeof config.compatibility_date !== "string") {
    config.compatibility_date = composition.app.compatibilityDate;
  }
  const flags = Array.isArray(config.compatibility_flags)
    ? config.compatibility_flags.filter(
        (f): f is string => typeof f === "string"
      )
    : [];
  if (!flags.includes("nodejs_compat")) flags.push("nodejs_compat");
  config.compatibility_flags = flags;

  // --- Durable Object bindings: add roots that aren't already bound ---
  const existingDo =
    typeof config.durable_objects === "object" &&
    config.durable_objects !== null
      ? (config.durable_objects as { bindings?: unknown })
      : {};
  const existingBindings = Array.isArray(existingDo.bindings)
    ? (existingDo.bindings as { name?: string; class_name?: string }[])
    : [];
  const byName = new Map(existingBindings.map((b) => [b.name, b]));
  const addedBindings: string[] = [];
  for (const root of composition.roots) {
    const existingBinding = byName.get(root.className);
    if (existingBinding) {
      if (existingBinding.class_name !== root.className) {
        throw new Error(
          `[agents/build] wrangler binding "${root.className}" already exists with class_name "${existingBinding.class_name}", but the mesh needs it bound to "${root.className}". Rename one of them.`
        );
      }
      continue; // already bound to the right class — leave it
    }
    existingBindings.push({ name: root.className, class_name: root.className });
    addedBindings.push(root.className);
  }
  config.durable_objects = { ...existingDo, bindings: existingBindings };

  // --- Migrations: append one for root classes not yet migrated (additive) ---
  const migrations = Array.isArray(config.migrations)
    ? (config.migrations as { tag?: string; new_sqlite_classes?: string[] }[])
    : [];
  const alreadyMigrated = new Set(
    migrations.flatMap((m) =>
      Array.isArray(m.new_sqlite_classes) ? m.new_sqlite_classes : []
    )
  );
  const migratedClasses = composition.roots
    .map((r) => r.className)
    .filter((c) => !alreadyMigrated.has(c));
  let migrationTag: string | null = null;
  if (migratedClasses.length > 0) {
    migrationTag = `v${migrations.length + 1}`;
    migrations.push({ tag: migrationTag, new_sqlite_classes: migratedClasses });
    config.migrations = migrations;
  }

  return { config, addedBindings, migratedClasses, migrationTag };
}

/**
 * Spawn the sub-agents declared *under this agent in the `<App>` tree* and return
 * their stubs, in declaration order. Lets an agent delegate to its composed
 * children — like rendering `{children}` — instead of hard-coding which classes
 * and instance names it delegates to:
 *
 *   class Orchestrator extends Agent<Env, State> {
 *     async run(task: string) {
 *       // Whatever was composed under <Agent of={Orchestrator}> — reorder or
 *       // swap children in the JSX with no change here.
 *       let acc: unknown = task;
 *       for (const child of await composedChildren(this)) {
 *         acc = await (child.stub as { run(x: unknown): Promise<unknown> }).run(acc);
 *       }
 *       return acc;
 *     }
 *   }
 *
 * Pass `tool` to get only the children scoped to one of this agent's methods via
 * `<Agent.Tool of={…}>` — by method reference or name, so each tool delegates to
 * its own sub-agents:
 *
 *   async research(topic: string) {
 *     const [planner] = await composedChildren(this, this.research);
 *   }
 *   async finalize(doc: Doc) {
 *     const [writer] = await composedChildren(this, "finalize");
 *   }
 *
 * Returns `[]` for an agent with no matching children (or one whose class was
 * never composed). Requires `composeAgents(<App>…)` to have run in the worker —
 * it stamps the child manifest onto each class.
 */
export async function composedChildren(
  self: SubAgentHost,
  tool?: AgentMethod | string
): Promise<ComposedChild[]> {
  const all =
    (self.constructor as { [MESH_CHILDREN]?: ChildDecl[] })[MESH_CHILDREN] ??
    [];
  const toolName = typeof tool === "function" ? tool.name : tool;
  const decls =
    toolName === undefined ? all : all.filter((d) => d.tool === toolName);
  return Promise.all(
    decls.map(async (decl) => ({
      className: decl.className,
      name: decl.name,
      tool: decl.tool,
      stub: await self.subAgent(decl.agentClass, decl.name)
    }))
  );
}

function dedupeClasses(agents: ComposedAgent[]): AgentClass[] {
  const seen = new Set<string>();
  const out: AgentClass[] = [];
  for (const agent of agents) {
    if (!agent.agentClass || seen.has(agent.className)) continue;
    seen.add(agent.className);
    out.push(agent.agentClass);
  }
  return out;
}

// --- React element walking -------------------------------------------------

/** The primitive tag of an element, or undefined if it isn't one of ours. */
function tagOf(element: ReactElement): "App" | "Agent" | undefined {
  const type = element.type as { [AGENT_BUILD_PRIMITIVE]?: string } | undefined;
  const tag = type?.[AGENT_BUILD_PRIMITIVE];
  return tag === "App" || tag === "Agent" ? tag : undefined;
}

function asElement(node: ReactNode): ReactElement | null {
  return isValidElement(node) ? (node as ReactElement) : null;
}

/** Resolve a `tool` binding — a method reference (its `.name`) or a string. */
function toolName(tool: AgentMethod | string | undefined): string | undefined {
  if (typeof tool === "string") return tool || undefined;
  if (typeof tool === "function") return tool.name || undefined;
  return undefined;
}

/** Direct `<Agent>` children of a node (fragments flattened, non-agents dropped). */
function agentChildren(node: ReactElement): ReactElement[] {
  const kids = (node.props as { children?: ReactNode }).children;
  const out: ReactElement[] = [];
  for (const child of Children.toArray(kids)) {
    if (isValidElement(child) && tagOf(child) === "Agent") out.push(child);
  }
  return out;
}
