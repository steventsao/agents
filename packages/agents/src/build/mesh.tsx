// Client-side composition.
//
// `<AgentMesh>` opens one `useAgent` socket per root agent and exposes them two
// ways — Radix-style, separating state from behavior:
//
//   1. STATE via context + hook — render your OWN markup anywhere below and read
//      the live connection with `useMeshAgent("Orchestrator")` (.state, .call,
//      .setState). No imposed markup.
//   2. BEHAVIOR via `asChild` — `<AgentTrigger ... asChild>` merges an agent-method
//      call onto YOUR element (a <Slot>, see ./slot), instead of rendering its own.
//
//   import { AgentMesh, useMeshAgent, AgentTrigger } from "agents/build/react";
//
//   const roots = [{ className: "Orchestrator", route: "orchestrator", name: "orchestrator" }];
//   <AgentMesh roots={roots}>
//     <MyDashboard />
//   </AgentMesh>
//
//   function MyDashboard() {
//     const orch = useMeshAgent("Orchestrator");
//     return <>
//       <pre>{String(orch?.state ?? "")}</pre>
//       <AgentTrigger agent="Orchestrator" call="run" args={["topic"]} asChild>
//         <MyButton />
//       </AgentTrigger>
//     </>;
//   }
//
// It takes a plain `roots` manifest — NOT the composition object — so a browser
// bundle never imports the agent classes (which would pull the Worker-only SDK in).
// Get it from `composeAgents(...).manifest.roots`. A render-prop is still supported.
//
// The roots are static, so the per-root hook list is stable — `useAgent` is called
// once per root, in order, every render (rules-of-hooks safe).

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState
} from "react";
import { useAgent } from "../react";
import type { MeshRoot } from "./plan";
import { Slot } from "./slot";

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

/** Context carrying the mesh's live connections to descendants (read via `useMeshAgent`). */
const MeshContext = createContext<MeshConnections>({});

export interface AgentMeshProps {
  /** The root descriptors from `composeAgents(...).manifest.roots` (plain, client-safe). */
  roots: MeshRoot[];
  /**
   * Your markup. Plain children read connections with `useMeshAgent(className)`; a
   * render-prop function receives them directly, keyed by class name.
   */
  children: ReactNode | ((agents: MeshConnections) => ReactNode);
}

/**
 * Open one live `useAgent` connection per root and expose them to descendants via
 * context (`useMeshAgent`) — or a render-prop. Sub-agents (facets) are reached
 * through their root, so they don't get their own top-level connection.
 */
export function AgentMesh({ roots, children }: AgentMeshProps): ReactNode {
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
    <MeshContext.Provider value={connections}>
      {roots.map((root) => (
        <RootConnection key={root.className} root={root} onReady={register} />
      ))}
      {typeof children === "function" ? children(connections) : children}
    </MeshContext.Provider>
  );
}

/**
 * Read a root agent's live connection from the nearest `<AgentMesh>` by class name
 * — the way to expose mesh state to your own markup. Returns `undefined` until the
 * socket connects (guard with `?.`). Narrow the connection per class as needed.
 */
export function useMeshAgent(className: string): AgentConnection | undefined {
  return useContext(MeshContext)[className];
}

export interface AgentTriggerProps {
  /** Class name of the root agent to call (must be a root in the enclosing mesh). */
  agent: string;
  /** Method to invoke on that agent. */
  call: string;
  /** Arguments passed to the method. */
  args?: unknown[];
  /**
   * Merge the trigger behavior onto your own child element instead of rendering a
   * `<button>` — Radix `asChild`. The child keeps its markup and gains the click
   * handler + `data-*` state (its own onClick still runs first).
   */
  asChild?: boolean;
  children?: ReactNode;
  /** Extra props forwarded to the element (className, style, onClick, …). */
  [prop: string]: unknown;
}

/**
 * A click target that invokes an agent method. By default renders a `<button>`;
 * with `asChild` it lends the behavior to your own element via {@link Slot}. The
 * connection comes from the enclosing `<AgentMesh>`.
 */
export function AgentTrigger({
  agent,
  call: method,
  args = [],
  asChild,
  children,
  ...rest
}: AgentTriggerProps): ReactNode {
  const connection = useMeshAgent(agent);
  const props: Record<string, unknown> = {
    ...rest,
    onClick: () => connection?.call(method, args),
    "data-agent": agent,
    "data-ready": connection ? "" : undefined,
    disabled: rest.disabled ?? !connection
  };
  if (asChild) return <Slot {...props}>{children}</Slot>;
  return <button {...props}>{children}</button>;
}

interface RootConnectionProps {
  root: MeshRoot;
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

export { Slot, mergeProps, type SlotProps } from "./slot";
export { App, Agent } from "./react";
export type { AppProps, AgentProps } from "./react";
export type { MeshRoot } from "./plan";
