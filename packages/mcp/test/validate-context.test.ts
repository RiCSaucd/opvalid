import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createOpvalidServer } from "../src/server.js";

const example = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../examples/merchant-trust",
);

describe("validate_context", () => {
  it("registers the tool and labels the merchant-trust fixture", async () => {
    const server = createOpvalidServer({
      cwd: example,
      env: {
        OPVALID_FLAGS: "unleash.json",
        OPVALID_SUPERSEDES: "supersedes.yml",
        OPVALID_BUDGET: "4000",
      },
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "opvalid-test", version: "0.0.0" });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

    const tools = await client.listTools();
    const tool = tools.tools.find((item) => item.name === "validate_context");
    expect(tool).toBeDefined();
    expect(tool?.description ?? "").toContain("PostHog");
    expect(tool?.inputSchema).toMatchObject({
      type: "object",
      properties: {
        deployment: expect.any(Object) as unknown,
        paths: expect.any(Object) as unknown,
        provider: expect.any(Object) as unknown,
      },
    });

    const result = await client.callTool({
      name: "validate_context",
      arguments: {
        deployment: "eu-prod",
        paths: ["src/trust/restScore.ts", "src/trust/graphqlScore.ts"],
      },
    });
    const text = result.content.find((block) => block.type === "text");
    expect(text && "text" in text ? text.text : "").toContain("src/trust/restScore.ts");
    expect(text && "text" in text ? text.text : "").toMatch(/## act-on[\s\S]*src\/trust\/restScore\.ts/);
    expect(text && "text" in text ? text.text : "").toMatch(
      /## explain-only[\s\S]*src\/trust\/graphqlScore\.ts/,
    );
    expect(result.isError).toBeUndefined();

    const failed = await client.callTool({
      name: "validate_context",
      arguments: { deployment: "moon-prod", paths: ["src/trust/flags.ts"] },
    });
    expect(failed.isError).toBe(true);

    await client.close();
    await server.close();
  });

  it("labels the PostHog fixture when provider is posthog", async () => {
    const server = createOpvalidServer({
      cwd: example,
      env: {
        OPVALID_FLAGS: "posthog.json",
        OPVALID_SUPERSEDES: "supersedes.yml",
        OPVALID_BUDGET: "4000",
      },
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "opvalid-posthog-test", version: "0.0.0" });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

    const posthog = await client.callTool({
      name: "validate_context",
      arguments: {
        deployment: "us-prod",
        paths: ["src/trust/graphqlScore.ts", "src/trust/restScore.ts"],
        provider: "posthog",
      },
    });
    const text = posthog.content.find((block) => block.type === "text");
    const body = text && "text" in text ? text.text : "";
    expect(posthog.isError).toBeUndefined();
    expect(body).toContain("provider: posthog");
    expect(body).toMatch(/## act-on[\s\S]*src\/trust\/graphqlScore\.ts/);
    expect(body).toMatch(/## explain-only[\s\S]*src\/trust\/restScore\.ts/);

    await client.close();
    await server.close();
  });
});
