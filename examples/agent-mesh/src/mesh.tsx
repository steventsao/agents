// The composition — the one place the mesh's shape is declared.
//
// `<Agent of={…}>` references the *real* classes from ./agents. Nesting expresses
// the sub-agent hierarchy; the `tool` prop binds a sub-agent to one of the
// parent's methods: Planner backs `Orchestrator.research`, Writer backs
// `Orchestrator.finalize`. The worker (./server) and the browser (./client) both
// build from this single declaration, so they can never drift apart.

import { Agent, App, composeAgents } from "agents/build";
import { Orchestrator, Planner, Writer } from "./agents";

export const mesh = composeAgents(
  <App name="agent-mesh">
    <Agent of={Orchestrator}>
      <Agent of={Planner} tool={Orchestrator.prototype.research} />
      <Agent of={Writer} tool={Orchestrator.prototype.finalize} />
    </Agent>
  </App>
);
