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

  // Two tools, each backed by its own composed sub-agent (see the mesh below).
  // The methods never name Planner/Writer — they ask for the children scoped to
  // *this tool* and run them.
  async research(doc: MeshDoc): Promise<MeshDoc> {
    for (const child of await composedChildren(this, this.research)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }

  async finalize(doc: MeshDoc): Promise<MeshDoc> {
    for (const child of await composedChildren(this, this.finalize)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }

  @callable()
  async run(topic: string): Promise<MeshState> {
    let doc: MeshDoc = { topic, steps: [], draft: "" };
    const ranBy: string[] = [];
    // research → Planner, finalize → Writer, purely from the <Agent.Tool> wiring.
    for (const tool of ["research", "finalize"] as const) {
      for (const child of await composedChildren(this, tool)) {
        doc = await (child.stub as MeshStep).run(doc);
        ranBy.push(`${tool}:${child.className}`);
      }
    }
    const next: MeshState = { ...doc, ranBy };
    this.setState(next);
    return next;
  }
}

// Compose at module load so `composedChildren` can read the declared children.
// Only the Orchestrator is a root (bound DO); Planner/Writer are facets, each
// scoped to one of the Orchestrator's tools (methods).
export const mesh = composeAgents(
  h(
    App,
    { name: "mesh-e2e" },
    h(
      Node,
      { of: Orchestrator },
      h(
        Node.Tool,
        { of: Orchestrator.prototype.research },
        h(Node, { of: Planner })
      ),
      h(
        Node.Tool,
        { of: Orchestrator.prototype.finalize },
        h(Node, { of: Writer })
      )
    )
  )
);
