// The composition — the one place the mesh's shape is declared.
//
// `<Agent of={…}>` references the *real* classes from ./agents. Nesting declares
// that the Orchestrator delegates to the Planner and Writer sub-agents. Both the
// worker (./server) and the browser (./client) import this single declaration, so
// the server wiring and the client connections can never drift apart.

import { Agent, App, composeAgents } from "agents/build";
import { Orchestrator, Planner, Writer } from "./agents";

export const mesh = composeAgents(
  <App name="agent-mesh">
    <Agent of={Orchestrator}>
      <Agent of={Planner} />
      <Agent of={Writer} />
    </Agent>
  </App>
);
