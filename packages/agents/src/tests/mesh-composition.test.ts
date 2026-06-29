/**
 * End-to-end proof for `agents/build`: send a real request to the top-level
 * composed agent and watch it fan out through its declared sub-agents.
 *
 * The mesh (see agents/mesh.ts) is `<App><Agent of={Orchestrator}>
 * <Agent of={Planner}/><Agent of={Writer}/></Agent></App>`. The Orchestrator
 * never names Planner/Writer — it delegates to `composedChildren(this)`. Only
 * the Orchestrator is bound as a Durable Object (wrangler.jsonc); Planner and
 * Writer resolve as facets, exactly as a production `toWrangler()` deploy would.
 */

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getAgentByName } from "../index";
import { mesh, type MeshState } from "./agents/mesh";

// oxlint-disable-next-line typescript/no-explicit-any
const orchestratorNs = (env as any).Orchestrator;

describe("agents/build — composed mesh end to end", () => {
  it("drives the top-level Orchestrator; it fans out to composed children", async () => {
    expect(mesh.ok).toBe(true);
    expect(mesh.roots.map((r) => r.className)).toEqual(["Orchestrator"]);

    const orchestrator = (await getAgentByName(
      orchestratorNs,
      "main"
    )) as unknown as {
      run(topic: string): Promise<MeshState>;
    };
    const result = await orchestrator.run("Durable Objects");

    // The real run result: the `research` tool reached Planner (steps), the
    // `finalize` tool reached Writer (draft) — each only because it was scoped
    // to that tool via <Agent.Tool>.
    console.log(
      "[mesh e2e] run('Durable Objects') ->",
      JSON.stringify(result, null, 2)
    );

    expect(result.ranBy).toEqual(["research:Planner", "finalize:Writer"]);
    expect(result.topic).toBe("Durable Objects");
    expect(result.steps).toEqual([
      "Define Durable Objects",
      "Survey Durable Objects",
      "Summarize Durable Objects"
    ]);
    expect(result.draft).toBe(
      "# Durable Objects\n\n1. Define Durable Objects\n2. Survey Durable Objects\n3. Summarize Durable Objects"
    );
  });

  it("scopes each sub-agent to its parent tool, purely from the declaration", () => {
    // Sanity: Planner is wired to the `research` tool, Writer to `finalize` —
    // the methods delegate by tool, the JSX decides which agent backs each.
    expect(mesh.roots[0].children.map((c) => [c.className, c.tool])).toEqual([
      ["Planner", "research"],
      ["Writer", "finalize"]
    ]);
  });
});
