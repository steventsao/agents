// Declarative composition primitives.
//
// `<App>` and `<Agent of={…}>` are real React components, but structural — they
// compose the Cloudflare agent classes you already wrote, the way you'd compose
// UI. They render nothing; their job is to sit in the element tree so the
// composer can read each node's class reference (`of`) and nesting.
//
//   import { Agent as Node, App } from "agents/build";
//   import { Orchestrator, Planner, Writer } from "./agents";
//
//   const mesh = composeAgents(
//     <App name="research-mesh">
//       <Node of={Orchestrator}>
//         <Node of={Planner} />
//         <Node of={Writer} />
//       </Node>
//     </App>
//   );
//
// `of` is the only thing you author per node — the binding, route, and class name
// are derived from the real class. Nesting `<Node>` declares the sub-agent
// (facet) hierarchy your `Orchestrator` reaches via `this.subAgent(Planner, …)`.

import type { ReactNode } from "react";
import type { AgentClass } from "./plan";

/** Brand so the composer recognizes our primitives even across duplicate module copies. */
export const AGENT_BUILD_PRIMITIVE = Symbol.for("agents.build.primitive");

type Branded<P> = ((props: P) => null) & {
  [AGENT_BUILD_PRIMITIVE]: "App" | "Agent";
  displayName: string;
};

function primitive<P>(tag: "App" | "Agent"): Branded<P> {
  // Structural only: returns null, so an accidental DOM render is harmless.
  const component = ((_props: P) => null) as Branded<P>;
  component[AGENT_BUILD_PRIMITIVE] = tag;
  component.displayName = tag;
  return component;
}

export interface AppProps {
  /** App name — used as the worker / wrangler `name`. */
  name: string;
  /** Override the wrangler `compatibility_date` emitted by `toWrangler()`. */
  compatibilityDate?: string;
  children?: ReactNode;
}

export interface AgentProps {
  /** The real Agent subclass to compose, e.g. `of={Orchestrator}`. */
  of: AgentClass;
  /**
   * Instance name; `(class, name)` is how the agent is addressed. Defaults to the
   * class's kebab-cased route, so a single-instance agent needs no name.
   */
  name?: string;
  /** Nested `<Agent>` nodes — the sub-agents (facets) this agent delegates to. */
  children?: ReactNode;
}

/** Top of the tree. Exactly one per composition; its children are the root agents. */
export const App = primitive<AppProps>("App");

/** Composes one real agent class. Nest `<Agent>` children to declare its sub-agents. */
export const Agent = primitive<AgentProps>("Agent");
