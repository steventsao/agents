// Raw Cloudflare agents — written the normal way. No magic, no codegen: real
// classes extending `Agent`, with real state and real RPC methods. The React
// composition layer (./mesh) only *references* these classes; it never generates
// or rewrites them.
//
// The twist: the Orchestrator never names its sub-agents. It delegates to
// `composedChildren(this)` — whatever was composed under `<Agent of={Orchestrator}>`
// in the JSX — and runs them as a pipeline in declaration order. Reorder or swap
// the children in ./mesh and the behaviour changes with no edit here. That's the
// `{children}` model: the tree is authoritative, the parent is generic.

import { Agent, callable } from "agents";
import { composedChildren } from "agents/build";

/** The document threaded through the pipeline. Each step fills in more of it. */
export interface ResearchDoc {
  topic: string;
  steps: string[];
  draft: string;
}

/** The uniform contract every composed sub-agent implements. */
export interface MeshStep {
  run(doc: ResearchDoc): Promise<ResearchDoc>;
}

export interface ResearchState extends ResearchDoc {
  status: "idle" | "running" | "done";
}

const EMPTY: ResearchState = {
  topic: "",
  steps: [],
  draft: "",
  status: "idle"
};

/** A pipeline step: turns a topic into an ordered research plan. */
export class Planner extends Agent<Env> implements MeshStep {
  @callable()
  async run(doc: ResearchDoc): Promise<ResearchDoc> {
    return {
      ...doc,
      steps: [
        `Define what "${doc.topic}" is and why it matters`,
        `Survey the current state of ${doc.topic}`,
        `Identify open problems in ${doc.topic}`,
        `Summarize takeaways on ${doc.topic}`
      ]
    };
  }
}

/** A pipeline step: turns a plan into a short written draft. */
export class Writer extends Agent<Env> implements MeshStep {
  @callable()
  async run(doc: ResearchDoc): Promise<ResearchDoc> {
    const body = doc.steps.map((step, i) => `${i + 1}. ${step}.`).join("\n");
    return { ...doc, draft: `# ${doc.topic}\n\n${body}\n` };
  }
}

/**
 * The root agent. It does NOT name Planner or Writer — each method (tool) asks
 * the composition for the sub-agents scoped to *it* via `<Agent.Tool>` and runs
 * them. Swap which agent backs a tool in ./mesh with no edit here.
 */
export class Orchestrator extends Agent<Env, ResearchState> {
  initialState = EMPTY;

  /** The `research` tool — backed by whatever is composed under it (Planner). */
  async research(doc: ResearchDoc): Promise<ResearchDoc> {
    for (const child of await composedChildren(this, this.research)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }

  /** The `finalize` tool — backed by whatever is composed under it (Writer). */
  async finalize(doc: ResearchDoc): Promise<ResearchDoc> {
    for (const child of await composedChildren(this, this.finalize)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }

  @callable()
  async run(topic: string): Promise<ResearchState> {
    this.setState({ ...EMPTY, topic, status: "running" });
    let doc: ResearchDoc = { topic, steps: [], draft: "" };
    doc = await this.research(doc);
    doc = await this.finalize(doc);
    const next: ResearchState = { ...doc, status: "done" };
    this.setState(next);
    return next;
  }

  @callable()
  async reset() {
    this.setState(EMPTY);
  }
}
