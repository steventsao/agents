// The composed-mesh topology.
//
// You write your agents the normal way — real Cloudflare classes with real logic:
//
//   export class Orchestrator extends Agent<Env> { … }
//   export class Planner extends Agent<Env> { … }
//
// The `<App>/<Agent of={…}>` tree doesn't generate those classes; it *composes*
// the ones you already wrote. Walking it is deterministic: each `<Agent of={Cls}>`
// contributes the real class `Cls`, nesting expresses the sub-agent (facet)
// hierarchy, and the binding/route/name are derived from `Cls.name`. The class
// reference is the only thing you author per node.

/** A real Agent subclass — referenced by `<Agent of={Orchestrator}>`, never generated. */
// oxlint-disable-next-line typescript/no-explicit-any
export type AgentClass = (abstract new (...args: any[]) => object) & {
  name: string;
};

/** One node in the composed mesh: a real class plus its derived wiring. */
export interface ComposedAgent {
  /** The real Agent subclass this node composes. */
  agentClass: AgentClass;
  /** `agentClass.name` — the Durable Object class / binding name. */
  className: string;
  /** kebab-cased routing segment used by `routeAgentRequest` / `useAgent`. */
  route: string;
  /** Instance name; `(class, name)` is how the agent is addressed. Defaults to `route`. */
  name: string;
  /**
   * Direct child of `<App>` → gets a Durable Object binding. Deeper agents are
   * facets, resolved through the parent at runtime, and need no binding.
   */
  isRoot: boolean;
  /**
   * The parent method (tool) this agent is scoped to via `<Agent.Tool of={…}>`,
   * or undefined for a direct child. `composedChildren(parent, tool)` filters on it.
   */
  tool?: string;
  /** Declared sub-agents (facets) this agent delegates to. */
  children: ComposedAgent[];
}

export interface ComposeDiagnostic {
  level: "error" | "warning";
  code: string;
  message: string;
  className?: string;
}

/**
 * A serializable root descriptor — the client-safe slice of a root agent (no
 * class reference). `mesh.manifest.roots` is made of these so a browser bundle
 * can drive `<AgentMesh>` without importing the agent classes (and the whole SDK).
 */
export interface MeshRoot {
  className: string;
  route: string;
  name: string;
}

// --- name derivation -------------------------------------------------------

function words(value: string): string[] {
  return (
    String(value)
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .match(/[A-Za-z0-9]+/g)
      ?.map((word) => word.toLowerCase()) ?? []
  );
}

export function pascalCase(value: string): string {
  return (
    words(value)
      .map((word) => word[0].toUpperCase() + word.slice(1))
      .join("") || "Agent"
  );
}
