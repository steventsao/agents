// The composition — the one place the mesh's shape is declared.
//
// `<Agent of={…}>` references the *real* classes from ./agents. `<Agent.Tool>`
// scopes a sub-agent to one of the Orchestrator's methods (tools): the `research`
// tool delegates to Planner, the `finalize` tool to Writer. Both the worker
// (./server) and the browser (./client) import this single declaration, so the
// server wiring and the client connections can never drift apart.

import { Agent, App, composeAgents } from "agents/build";
import { Orchestrator, Planner, Writer } from "./agents";

export const mesh = composeAgents(
  <App name="agent-mesh">
    <Agent of={Orchestrator}>
      <Agent.Tool of={Orchestrator.prototype.research}>
        <Agent of={Planner} />
      </Agent.Tool>
      <Agent.Tool of={Orchestrator.prototype.finalize}>
        <Agent of={Writer} />
      </Agent.Tool>
    </Agent>
  </App>
);
