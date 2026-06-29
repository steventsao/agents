// Client-side composition.
//
// The server composes real agent classes into a deployable mesh (./index). On the
// client you compose the same declaration into *live connections*: `<AgentMesh>`
// opens one `useAgent` socket per root agent and hands them to its children, keyed
// by class name. Same `<App>/<Agent of={…}>` tree, two ends of the wire.
//
//   import { AgentMesh } from "agents/build/react";
//   import { mesh } from "./mesh";            // composeAgents(<App>…</App>)
//
//   <AgentMesh composition={mesh}>
//     {(agents) => <Board connection={agents.Orchestrator} />}
//   </AgentMesh>
//
// The roots come from a static declaration, so the per-root hook list is stable —
// `useAgent` is called once per root, in order, every render (rules-of-hooks safe).

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useAgent } from "../react";
import type { AgentMeshComposition } from "./index";
import type { ComposedAgent } from "./plan";

/**
 * A live `useAgent` connection in its untyped form: `state` is `unknown` and
 * `call`/`stub` accept any method, since the mesh keys connections by class name
 * rather than carrying each class's method types. Narrow per-class as needed.
 */
export type AgentConnection = Omit<
  ReturnType<typeof useAgent>,
  "call" | "stub" | "state"
> & {
  state: unknown;
  call: (
    method: string,
    args?: unknown[],
    options?: unknown
  ) => Promise<unknown>;
  stub: Record<string, (...args: unknown[]) => Promise<unknown>>;
};

/** Root connections keyed by Agent class name, e.g. `agents.Orchestrator`. */
export type MeshConnections = Record<string, AgentConnection>;

export interface AgentMeshProps {
  /** A composition from `composeAgents(<App>…</App>)`. */
  composition: AgentMeshComposition;
  /** Render-prop: receives the live root connections keyed by class name. */
  children: (agents: MeshConnections) => ReactNode;
}

/**
 * Compose a mesh's root agents into live `useAgent` connections and pass them to
 * `children`. One socket per root; sub-agents (facets) are reached through their
 * root, so they don't get their own top-level connection.
 */
export function AgentMesh({
  composition,
  children
}: AgentMeshProps): ReactNode {
  const [connections, setConnections] = useState<MeshConnections>({});
  // Memoized so the child effect doesn't re-run every render; the setState bails
  // when the connection identity is unchanged, so this can't loop.
  const register = useCallback(
    (className: string, connection: AgentConnection) => {
      setConnections((prev) =>
        prev[className] === connection
          ? prev
          : { ...prev, [className]: connection }
      );
    },
    []
  );
  return (
    <>
      {composition.roots.map((root) => (
        <RootConnection key={root.className} root={root} onReady={register} />
      ))}
      {children(connections)}
    </>
  );
}

interface RootConnectionProps {
  root: ComposedAgent;
  onReady: (className: string, connection: AgentConnection) => void;
}

/** Opens exactly one `useAgent` socket for a root and registers it upward. */
function RootConnection({ root, onReady }: RootConnectionProps): null {
  // The connection is keyed by class name and narrowed per-class by the consumer,
  // so the mesh keeps it at the untyped `AgentConnection` shape.
  const connection = useAgent({
    agent: root.route,
    name: root.name
  }) as unknown as AgentConnection;
  // Publish after commit (not during render) to avoid updating the parent while
  // a sibling is rendering.
  useEffect(() => {
    onReady(root.className, connection);
  }, [root.className, connection, onReady]);
  return null;
}

export { App, Agent } from "./react";
export type { AppProps, AgentProps } from "./react";
