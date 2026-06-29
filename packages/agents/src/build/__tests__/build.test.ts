import { createElement as h } from "react";
import { describe, expect, it } from "vitest";
import {
  Agent as Node,
  App,
  appClassName,
  composeAgents,
  composedChildren,
  mergeMeshIntoWrangler
} from "../index";

// Uses createElement (not JSX) so the test needs no JSX transform config. The
// composer reads element identity + the real class passed to `of`. These stand-in
// classes only need a name — the composer never touches their bodies, exactly as a
// real `export class Orchestrator extends Agent {}` would be referenced.
class Orchestrator {}
class Planner {}
class Writer {}
class TicTacToe {}

describe("composeAgents", () => {
  it("composes a single real class into a deployable mesh", () => {
    const mesh = composeAgents(
      h(App, { name: "ttt" }, h(Node, { of: TicTacToe }))
    );

    expect(mesh.ok).toBe(true);
    expect(mesh.app.name).toBe("ttt");
    expect(mesh.roots.map((a) => a.className)).toEqual(["TicTacToe"]);
    // Binding + route + instance name are derived from the real class name.
    expect(mesh.roots[0].route).toBe("tic-tac-toe");
    expect(mesh.roots[0].name).toBe("tic-tac-toe");
    // The class reference is carried through untouched (no codegen).
    expect(mesh.classes).toEqual([TicTacToe]);

    const wrangler = mesh.toWrangler();
    expect(wrangler.name).toBe("ttt");
    expect(wrangler.main).toBe("src/server.ts");
    expect(wrangler.durable_objects.bindings).toEqual([
      { name: "TicTacToe", class_name: "TicTacToe" }
    ]);
    expect(wrangler.migrations[0].new_sqlite_classes).toEqual(["TicTacToe"]);
    expect(wrangler.compatibility_flags).toContain("nodejs_compat");
  });

  it("treats nested agents as sub-agents (facets), not bindings", () => {
    const mesh = composeAgents(
      h(
        App,
        { name: "research-mesh" },
        h(
          Node,
          { of: Orchestrator },
          h(Node, { of: Planner }),
          h(Node, { of: Writer })
        )
      )
    );

    // Only the orchestrator is a root; planner/writer are facets reached via subAgent.
    expect(mesh.roots.map((a) => a.className)).toEqual(["Orchestrator"]);
    expect(mesh.agents.map((a) => a.className).sort()).toEqual([
      "Orchestrator",
      "Planner",
      "Writer"
    ]);
    expect(mesh.roots[0].children.map((c) => c.className)).toEqual([
      "Planner",
      "Writer"
    ]);

    // Every class must be re-exported from the worker (ctx.exports), roots + facets.
    expect(mesh.classes).toEqual([Orchestrator, Planner, Writer]);
    // ...but only the root gets a binding + migration.
    const wrangler = mesh.toWrangler();
    expect(wrangler.durable_objects.bindings).toEqual([
      { name: "Orchestrator", class_name: "Orchestrator" }
    ]);
    expect(wrangler.migrations[0].new_sqlite_classes).toEqual(["Orchestrator"]);
  });

  it("derives routes with the SDK kebab function (handles acronyms)", () => {
    // Must match how routeAgentRequest / useAgent address the agent: consecutive
    // capitals split per-letter, e.g. HTTPProxy -> h-t-t-p-proxy (not httpproxy).
    class HTTPProxy {}
    const mesh = composeAgents(
      h(App, { name: "x" }, h(Node, { of: HTTPProxy }))
    );
    expect(mesh.roots[0].route).toBe("h-t-t-p-proxy");
    expect(mesh.roots[0].name).toBe("h-t-t-p-proxy");
  });

  it('flags a class that kebab-cases to the reserved "sub" segment', () => {
    class Sub {}
    const mesh = composeAgents(h(App, { name: "x" }, h(Node, { of: Sub })));
    expect(mesh.ok).toBe(false);
    expect(mesh.diagnostics.map((d) => d.code)).toContain(
      "reserved_class_name"
    );
  });

  it("makes the JSX authoritative: composedChildren delegates to declared children", async () => {
    composeAgents(
      h(
        App,
        { name: "pipe" },
        h(
          Node,
          { of: Orchestrator },
          h(Node, { of: Planner }),
          h(Node, { of: Writer })
        )
      )
    );

    // A stand-in Agent instance: composedChildren only needs `constructor` +
    // `subAgent`. Here subAgent echoes (class, name) so we can assert delegation.
    const self = {
      constructor: Orchestrator,
      subAgent: async (cls: { name: string }, name: string) => ({
        cls: cls.name,
        name
      })
    };
    const children = await composedChildren(self);

    // Exactly the children declared under <Agent of={Orchestrator}>, in order —
    // the Orchestrator never named Planner/Writer itself.
    expect(children.map((c) => c.className)).toEqual(["Planner", "Writer"]);
    expect(children.map((c) => c.stub)).toEqual([
      { cls: "Planner", name: "planner" },
      { cls: "Writer", name: "writer" }
    ]);
  });

  it("composedChildren returns [] for a leaf agent", async () => {
    composeAgents(h(App, { name: "leaf" }, h(Node, { of: Planner })));
    const self = { constructor: Planner, subAgent: async () => ({}) };
    expect(await composedChildren(self)).toEqual([]);
  });

  it("scopes sub-agents to parent methods via <Agent.Tool>", async () => {
    // Orchestrator.research delegates to Planner; Orchestrator.finalize to Writer.
    const mesh = composeAgents(
      h(
        App,
        { name: "tooled" },
        h(
          Node,
          { of: Orchestrator },
          h(Node.Tool, { of: "research" }, h(Node, { of: Planner })),
          h(Node.Tool, { of: "finalize" }, h(Node, { of: Writer }))
        )
      )
    );

    expect(mesh.ok).toBe(true);
    // Both are still sub-agents of the Orchestrator (one root, two facets).
    expect(mesh.roots.map((a) => a.className)).toEqual(["Orchestrator"]);
    expect(mesh.agents.map((a) => a.className).sort()).toEqual([
      "Orchestrator",
      "Planner",
      "Writer"
    ]);
    // ...but each carries the tool it was scoped to.
    const kids = mesh.roots[0].children;
    expect(kids.map((c) => [c.className, c.tool])).toEqual([
      ["Planner", "research"],
      ["Writer", "finalize"]
    ]);

    const self = {
      constructor: Orchestrator,
      subAgent: async (cls: { name: string }, name: string) => ({
        cls: cls.name,
        name
      })
    };
    // Tool-scoped delegation: research sees only Planner, finalize only Writer.
    expect(
      (await composedChildren(self, "research")).map((c) => c.className)
    ).toEqual(["Planner"]);
    expect(
      (await composedChildren(self, "finalize")).map((c) => c.className)
    ).toEqual(["Writer"]);
    // No filter → all children, across tools.
    expect((await composedChildren(self)).map((c) => c.className)).toEqual([
      "Planner",
      "Writer"
    ]);
  });

  it("accepts a method reference for the tool (reads its .name)", async () => {
    class Parent {
      research() {}
    }
    const mesh = composeAgents(
      h(
        App,
        { name: "ref" },
        h(
          Node,
          { of: Parent },
          h(
            Node.Tool,
            { of: Parent.prototype.research },
            h(Node, { of: Planner })
          )
        )
      )
    );
    expect(mesh.ok).toBe(true);
    expect(mesh.roots[0].children[0].tool).toBe("research");
  });

  it("flags <Agent.Tool> at the root and a tool with no method", () => {
    const atRoot = composeAgents(
      h(
        App,
        { name: "x" },
        h(Node.Tool, { of: "oops" }, h(Node, { of: Planner }))
      )
    );
    expect(atRoot.diagnostics.map((d) => d.code)).toContain("tool_at_root");

    const noMethod = composeAgents(
      h(
        App,
        { name: "x" },
        h(
          Node,
          { of: Orchestrator },
          // @ts-expect-error — `of` is required; runtime guard under test.
          h(Node.Tool, {}, h(Node, { of: Planner }))
        )
      )
    );
    expect(noMethod.diagnostics.map((d) => d.code)).toContain("missing_tool");
  });

  it("honors a custom instance name", () => {
    const mesh = composeAgents(
      h(App, { name: "x" }, h(Node, { of: Orchestrator, name: "lead" }))
    );
    expect(mesh.roots[0].name).toBe("lead");
  });

  it("exposes a worker fetch entry", () => {
    // The composer stays pure at import time (it lazy-loads the SDK's
    // routeAgentRequest only when fetch actually runs in a Worker), so here we
    // assert the entry exists; routing itself is covered by the SDK + the example.
    const mesh = composeAgents(
      h(App, { name: "x" }, h(Node, { of: Orchestrator }))
    );
    expect(typeof mesh.fetch).toBe("function");
  });

  it("merges extra wrangler config and compatibility flags", () => {
    const mesh = composeAgents(
      h(App, { name: "x" }, h(Node, { of: Orchestrator }))
    );
    const wrangler = mesh.toWrangler({
      compatibilityFlags: [
        "nodejs_compat",
        "no_handle_cross_request_promise_resolution"
      ],
      extra: { ai: { binding: "AI" }, vars: { FOO: "bar" } }
    });
    // nodejs_compat is required and de-duplicated.
    expect(
      wrangler.compatibility_flags.filter((f) => f === "nodejs_compat")
    ).toHaveLength(1);
    expect(wrangler.ai).toEqual({ binding: "AI" });
    expect(wrangler.vars).toEqual({ FOO: "bar" });
  });

  it("derives compatibility date from the <App> prop", () => {
    const mesh = composeAgents(
      h(
        App,
        { name: "x", compatibilityDate: "2030-01-01" },
        h(Node, { of: Orchestrator })
      )
    );
    expect(mesh.toWrangler().compatibility_date).toBe("2030-01-01");
    // Explicit option still wins.
    expect(
      mesh.toWrangler({ compatibilityDate: "2031-02-02" }).compatibility_date
    ).toBe("2031-02-02");
  });

  it("flags a class composed more than once", () => {
    const mesh = composeAgents(
      h(
        App,
        { name: "dupe" },
        h(Node, { of: Orchestrator }),
        h(Node, { of: Orchestrator })
      )
    );
    expect(mesh.ok).toBe(false);
    expect(mesh.diagnostics.map((d) => d.code)).toContain(
      "duplicate_agent_class"
    );
  });

  it("flags a missing class reference", () => {
    const mesh = composeAgents(
      // @ts-expect-error — `of` is required; this is the runtime guard under test.
      h(App, { name: "x" }, h(Node, {}))
    );
    expect(mesh.ok).toBe(false);
    expect(mesh.diagnostics.map((d) => d.code)).toContain(
      "missing_agent_class"
    );
  });

  it("errors when the root is not <App>", () => {
    const mesh = composeAgents(h(Node, { of: Orchestrator }));
    expect(mesh.ok).toBe(false);
    expect(mesh.diagnostics[0].code).toBe("missing_app_root");
  });

  it("warns on an empty app and exposes the app class name", () => {
    const mesh = composeAgents(h(App, { name: "empty-mesh" }));
    expect(mesh.diagnostics.map((d) => d.code)).toContain("no_agents");
    expect(appClassName(mesh)).toBe("EmptyMesh");
  });
});

describe("mergeMeshIntoWrangler — add a mesh to an existing app (flue-style)", () => {
  const meshOf = (...classes: { name: string }[]) =>
    composeAgents(
      h(App, { name: "x" }, ...classes.map((c) => h(Node, { of: c as never })))
    );

  it("layers bindings + an additive migration into an existing config, untouched elsewhere", () => {
    class Orchestrator {}
    const existing = {
      name: "my-app",
      main: "src/index.ts",
      compatibility_date: "2026-06-11",
      compatibility_flags: ["nodejs_compat"],
      vars: { FOO: "bar" },
      durable_objects: {
        bindings: [{ name: "ExistingDO", class_name: "ExistingDO" }]
      },
      migrations: [{ tag: "v1", new_sqlite_classes: ["ExistingDO"] }]
    };

    const { config, addedBindings, migratedClasses, migrationTag } =
      mergeMeshIntoWrangler(existing, meshOf(Orchestrator));

    // The user's config is the source of truth — untouched fields survive.
    expect((config as typeof existing).main).toBe("src/index.ts");
    expect((config as typeof existing).vars).toEqual({ FOO: "bar" });
    // The mesh's root is appended; the existing binding is preserved.
    expect((config as typeof existing).durable_objects.bindings).toEqual([
      { name: "ExistingDO", class_name: "ExistingDO" },
      { name: "Orchestrator", class_name: "Orchestrator" }
    ]);
    // Migration is additive: existing v1 untouched, a new v2 for the new class.
    expect((config as typeof existing).migrations).toEqual([
      { tag: "v1", new_sqlite_classes: ["ExistingDO"] },
      { tag: "v2", new_sqlite_classes: ["Orchestrator"] }
    ]);
    expect(addedBindings).toEqual(["Orchestrator"]);
    expect(migratedClasses).toEqual(["Orchestrator"]);
    expect(migrationTag).toBe("v2");
  });

  it("fills in main + nodejs_compat for a bare config", () => {
    class Orchestrator {}
    const { config } = mergeMeshIntoWrangler(
      { name: "bare" },
      meshOf(Orchestrator)
    );
    const c = config as Record<string, unknown>;
    expect(c.main).toBe("src/server.ts");
    expect(c.compatibility_flags).toContain("nodejs_compat");
    expect(c.compatibility_date).toBe("2026-06-11");
  });

  it("is idempotent — re-merging an already-wired config adds nothing", () => {
    class Orchestrator {}
    const mesh = meshOf(Orchestrator);
    const first = mergeMeshIntoWrangler({ name: "x" }, mesh);
    const second = mergeMeshIntoWrangler(first.config, mesh);
    expect(second.addedBindings).toEqual([]);
    expect(second.migratedClasses).toEqual([]);
    expect(second.migrationTag).toBeNull();
    expect(second.config).toEqual(first.config);
  });

  it("throws on a binding-name conflict instead of overwriting", () => {
    class Orchestrator {}
    const existing = {
      durable_objects: {
        bindings: [{ name: "Orchestrator", class_name: "SomethingElse" }]
      }
    };
    expect(() => mergeMeshIntoWrangler(existing, meshOf(Orchestrator))).toThrow(
      /already exists with class_name "SomethingElse"/
    );
  });
});
