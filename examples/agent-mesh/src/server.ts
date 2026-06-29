// The worker entry — assembled from the composition, not hand-wired.
//
// `mesh.fetch` routes agent requests to the composed classes; `mesh.classes`
// lists every class the worker must export so Durable Object bindings and
// sub-agent (facet) resolution work. We re-export them below.

import { mesh } from "./mesh";

// Every composed class — roots and sub-agents — must be exported from the worker
// entry (Cloudflare resolves them via `ctx.exports`). These are exactly
// `mesh.classes`: [Orchestrator, Planner, Writer].
export { Orchestrator, Planner, Writer } from "./agents";

export default {
  fetch: mesh.fetch
} satisfies ExportedHandler<Env>;
