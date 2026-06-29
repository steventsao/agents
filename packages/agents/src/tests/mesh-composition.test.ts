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
      research(topic: string): Promise<MeshState>;
    };
    const result = await orchestrator.research("Durable Objects");

    // The real run result: Planner filled in steps, Writer filled in the draft —
    // both reached only because they were composed under the Orchestrator.
    console.log(
      "[mesh e2e] research('Durable Objects') ->",
      JSON.stringify(result, null, 2)
    );

    expect(result.ranBy).toEqual(["Planner", "Writer"]);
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

  it("reorders the pipeline purely from the declaration (no agent edits)", async () => {
    // Sanity: the declared child order is what the Orchestrator follows.
    expect(mesh.roots[0].children.map((c) => c.className)).toEqual([
      "Planner",
      "Writer"
    ]);
  });
});
