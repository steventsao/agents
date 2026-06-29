// The browser half of the same composition.
//
// `<AgentMesh>` opens one live `useAgent` socket per root agent declared in the
// mesh and hands them to its children, keyed by class name. We drive the
// Orchestrator; it fans out to the Planner and Writer sub-agents server-side and
// streams its state back here.

import { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentMesh, type AgentConnection } from "agents/build/react";
import { mesh } from "./mesh";
import type { ResearchState } from "./agents";

function ResearchPanel({ orchestrator }: { orchestrator?: AgentConnection }) {
  const [topic, setTopic] = useState("Durable Objects");
  const state = orchestrator?.state as ResearchState | undefined;

  return (
    <main
      style={{ fontFamily: "system-ui", maxWidth: 640, margin: "2rem auto" }}
    >
      <h1>agent-mesh</h1>
      <p>
        One declaration composes three raw agents: an <code>Orchestrator</code>{" "}
        delegating to <code>Planner</code> and <code>Writer</code> sub-agents.
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          style={{ flex: 1, padding: 8 }}
        />
        <button
          type="button"
          disabled={!orchestrator}
          onClick={() => orchestrator?.call("research", [topic])}
        >
          Research
        </button>
      </div>
      <p>status: {state?.status ?? "idle"}</p>
      {state?.steps?.length ? (
        <ol>
          {state.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
      {state?.draft ? (
        <pre
          style={{ background: "#f5f5f5", padding: 12, whiteSpace: "pre-wrap" }}
        >
          {state.draft}
        </pre>
      ) : null}
    </main>
  );
}

function App() {
  return (
    <AgentMesh composition={mesh}>
      {(agents) => <ResearchPanel orchestrator={agents.Orchestrator} />}
    </AgentMesh>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
