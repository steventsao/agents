---
"agents": minor
---

Add `agents/build` — compose raw Cloudflare agents into a deployable mesh with a
declarative React tree.

You keep writing your agents the normal way (`export class Orchestrator extends
Agent` with real logic). The new `<App>/<Agent of={…}>` primitives _compose_ the
classes you already wrote — they never generate or rewrite class bodies — and
`composeAgents()` derives the wiring around them:

```tsx
import { Agent, App, composeAgents } from "agents/build";
import { Orchestrator, Planner, Writer } from "./agents";

const mesh = composeAgents(
  <App name="research-mesh">
    <Agent of={Orchestrator}>
      <Agent of={Planner} />
      <Agent of={Writer} />
    </Agent>
  </App>
);

export { Orchestrator, Planner, Writer }; // mesh.classes lists these
export default { fetch: mesh.fetch }; // routes via routeAgentRequest
```

From one declaration you get:

- **`mesh.fetch`** — a worker entry that routes requests to the composed agents
  (lazily loads `routeAgentRequest`, so `agents/build` stays import-pure).
- **`mesh.toWrangler()`** — the `durable_objects` bindings + migrations, derived
  from the tree so the mesh is the single source of truth. Direct children of
  `<App>` are roots (bound Durable Objects); nested `<Agent>`s are sub-agents
  resolved as facets and get no binding.
- **`mesh.classes`** — every class to re-export from the worker (roots +
  sub-agents), matching what `ctx.exports` needs for `subAgent()` resolution.
- **`mesh.manifest`** — the client-safe slice (app name + plain `{className,
route, name}` roots, no class refs) to hand to `<AgentMesh>` in the browser
  without dragging the Worker-only SDK into the client bundle.

To add a mesh to an app that **already ships**, `mergeMeshIntoWrangler(existing,
mesh)` layers the mesh's bindings + an _additive_ migration into the user's
existing wrangler config (the user's config stays the source of truth; existing
bindings/migrations are never edited, name conflicts throw instead of
overwriting). This is the Flue-style "wrangler merge" — the primitive an `agents
deploy` CLI command would call to migrate an existing app.

Because the tree is authoritative, an agent can delegate to **its composed
children** instead of hard-coding them. `composeAgents` stamps each agent's
declared children onto the class, and `composedChildren(this)` spawns them (as
sub-agent facets) in declaration order — like rendering `{children}`:

```ts
class Orchestrator extends Agent<Env, State> {
  async run(task: string) {
    let acc: unknown = task;
    for (const child of await composedChildren(this)) {
      acc = await (child.stub as { run(x: unknown): Promise<unknown> }).run(
        acc
      );
    }
    return acc; // reorder/swap children in the JSX — no change here
  }
}
```

A sub-agent can be bound to a specific parent method (tool) with the explicit
`tool` prop, so each method delegates to its own sub-agents — the "agents as
tools" pattern. Structure lives in the hierarchy; bindings live in props (no
wrapper element):

```tsx
<Agent of={Orchestrator}>
  <Agent of={Planner} tool={Orchestrator.prototype.research} />
  <Agent of={Writer} tool={Orchestrator.prototype.finalize} />
</Agent>
```

```ts
async research(doc) {
  const [planner] = await composedChildren(this, this.research); // just Planner
}
async finalize(doc) {
  const [writer] = await composedChildren(this, "finalize");     // just Writer
}
```

On the client, `agents/build/react` exposes the mesh Radix-style — your markup,
our state. `<AgentMesh roots={mesh.manifest.roots}>` opens one `useAgent` socket
per root and provides them via context; read live state anywhere below with
`useMeshAgent("Orchestrator")` (`.state`, `.call`, `.setState`). For behavior,
`<AgentTrigger … asChild>` merges an agent-method call onto your _own_ element via
a Radix-style `Slot` (composing your handlers/refs/className), instead of
rendering its own button. State flows through context; behavior through `asChild`
— the same split Radix uses. New runnable example: `examples/agent-mesh`.
