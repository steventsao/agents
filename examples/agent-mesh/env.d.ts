// Only the root agent gets a Durable Object binding — the Planner and Writer are
// facets, reached through the Orchestrator at runtime. This matches the bindings
// `mesh.toWrangler()` derives from the `<App>` declaration.
interface Env {
  Orchestrator: DurableObjectNamespace<import("./src/agents").Orchestrator>;
}
