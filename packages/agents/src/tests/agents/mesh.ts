// Real mesh agents for the `agents/build` end-to-end test. These are ordinary
// Agent subclasses; the Orchestrator delegates to `composedChildren(this)` — the
// children declared under it in the `<App>` tree — rather than naming Planner or
// Writer. Composing the tree at module load stamps that child manifest onto the
// classes, so a request to the top-level Orchestrator fans out through the real
// sub-agent (facet) path in workerd.

import { createElement as h } from "react";
import { Agent, callable } from "../../index.ts";
import {
  Agent as Node,
  App,
  composeAgents,
  composedChildren
} from "../../build/index.ts";

export interface MeshDoc {
  topic: string;
  steps: string[];
  draft: string;
}

export interface MeshStep {
  run(doc: MeshDoc): Promise<MeshDoc>;
}

export interface MeshState extends MeshDoc {
  ranBy: string[];
}

const EMPTY: MeshState = { topic: "", steps: [], draft: "", ranBy: [] };

export class Planner extends Agent implements MeshStep {
  @callable()
  async run(doc: MeshDoc): Promise<MeshDoc> {
    return {
      ...doc,
      steps: [
        `Define ${doc.topic}`,
        `Survey ${doc.topic}`,
        `Summarize ${doc.topic}`
      ]
    };
  }
}

export class Writer extends Agent implements MeshStep {
  @callable()
  async run(doc: MeshDoc): Promise<MeshDoc> {
    const body = doc.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    return { ...doc, draft: `# ${doc.topic}\n\n${body}` };
  }
}

export class Orchestrator extends Agent<Cloudflare.Env, MeshState> {
  initialState = EMPTY;

  @callable()
  async research(topic: string): Promise<MeshState> {
    let doc: MeshDoc = { topic, steps: [], draft: "" };
    const ranBy: string[] = [];
    // The Orchestrator never names Planner/Writer — it runs whatever was
    // composed under it, in declaration order.
    for (const child of await composedChildren(this)) {
      doc = await (child.stub as MeshStep).run(doc);
      ranBy.push(child.className);
    }
    const next: MeshState = { ...doc, ranBy };
    this.setState(next);
    return next;
  }
}

// Compose at module load so `composedChildren` can read the declared children.
// Only the Orchestrator is a root (bound DO); Planner/Writer are facets.
export const mesh = composeAgents(
  h(
    App,
    { name: "mesh-e2e" },
    h(
      Node,
      { of: Orchestrator },
      h(Node, { of: Planner }),
      h(Node, { of: Writer })
    )
  )
);
