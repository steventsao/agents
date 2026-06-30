# agent-mesh

Compose **raw** Cloudflare agents into a deployable mesh with a declarative React
tree. You still write your agents the normal way — real classes with real logic —
and a single `<App>/<Agent of={…}>` declaration wires them together.

## The idea

You write the agents ([`src/agents.ts`](src/agents.ts)). The leaves do real work;
the root **never names its children** — each method (tool) delegates to whatever
the composition scoped to it via `composedChildren(this, tool)`, like `{children}`:

```ts
export class Planner extends Agent<Env> implements MeshStep {
  @callable() async run(doc) {
    /* fill in doc.steps */
  }
}
export class Writer extends Agent<Env> implements MeshStep {
  @callable() async run(doc) {
    /* fill in doc.draft */
  }
}
export class Orchestrator extends Agent<Env, ResearchState> {
  // The `research` tool runs whatever is composed under it (Planner)…
  async research(doc) {
    for (const child of await composedChildren(this, this.research)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }
  // …the `finalize` tool runs whatever is composed under it (Writer).
  async finalize(doc) {
    for (const child of await composedChildren(this, this.finalize)) {
      doc = await (child.stub as MeshStep).run(doc);
    }
    return doc;
  }
  @callable() async run(topic: string) {
    let doc = { topic, steps: [], draft: "" };
    doc = await this.research(doc);
    doc = await this.finalize(doc);
    // …
  }
}
```

Swap which agent backs a tool in the JSX and behavior changes — with no edit to
`Orchestrator`.

Then you **compose** them — once — in [`src/mesh.tsx`](src/mesh.tsx). Nesting
expresses the sub-agent hierarchy; the explicit `tool` prop binds a sub-agent to
one of the parent's methods (structure in children, bindings in props):

```tsx
import { Agent, App, composeAgents } from "agents/build";
import { Orchestrator, Planner, Writer } from "./agents";

export const mesh = composeAgents(
  <App name="agent-mesh">
    <Agent of={Orchestrator}>
      <Agent of={Planner} tool={Orchestrator.prototype.research} />
      <Agent of={Writer} tool={Orchestrator.prototype.finalize} />
    </Agent>
  </App>
);
```

The composition never generates or rewrites your classes — it only references
them. From that one declaration you get:

- **`mesh.fetch`** — the worker entry that routes requests to the agents
  ([`src/server.ts`](src/server.ts)).
- **`mesh.toWrangler()`** — the `durable_objects` bindings + migrations, derived
  from the tree (mirrored in [`wrangler.jsonc`](wrangler.jsonc)). Only the root
  `Orchestrator` is bound; `Planner` and `Writer` resolve as facets.
- **`mesh.classes`** — every class the worker must export (roots + sub-agents).

On the browser ([`src/client.tsx`](src/client.tsx)) the same declaration drives
the UI through `<AgentMesh>`, which opens one `useAgent` socket per root agent:

```tsx
import { AgentMesh } from "agents/build/react";
import { mesh } from "./mesh";

<AgentMesh composition={mesh}>
  {(agents) => <Panel orchestrator={agents.Orchestrator} />}
</AgentMesh>;
```

## Run it

```bash
npm start      # vite dev
npm run deploy # vite build && wrangler deploy
```
