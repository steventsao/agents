// The browser half — Radix-style: your markup, our state.
//
// `<AgentMesh>` opens one `useAgent` socket per root and exposes them via context.
// `ResearchPanel` is entirely your own markup; it reads live state with
// `useMeshAgent("Orchestrator")` and drives the agent with `<AgentTrigger asChild>`,
// which merges the method call onto your own <button> (Radix `asChild`).
//
// We pass a plain `roots` manifest (NOT the composition object) so the client never
// imports the agent classes — that would drag the Worker-only SDK into the browser
// bundle. On the server this is `mesh.manifest.roots`; only the state *type* is
// imported here (erased at build).

import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AgentMesh,
  AgentTrigger,
  type MeshRoot,
  useMeshAgent
} from "agents/build/react";
import type { ResearchState } from "./agents";

// Mirrors mesh.manifest.roots — the route/name are derived from the class name.
const ROOTS: MeshRoot[] = [
  { className: "Orchestrator", route: "orchestrator", name: "orchestrator" }
];

function ResearchPanel() {
  const [topic, setTopic] = useState("Durable Objects");
  const orchestrator = useMeshAgent("Orchestrator"); // ← live state, via context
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
        {/* asChild: AgentTrigger lends the `run` call to OUR own button. */}
        <AgentTrigger agent="Orchestrator" call="run" args={[topic]} asChild>
          <button
            type="button"
            style={{ padding: "8px 16px", fontWeight: 600 }}
          >
            Research
          </button>
        </AgentTrigger>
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
    <AgentMesh roots={ROOTS}>
      <ResearchPanel />
    </AgentMesh>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
