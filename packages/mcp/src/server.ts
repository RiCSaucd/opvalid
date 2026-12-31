import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { OpvalidError, loadAndBuild } from "@opvalid/core";
import { z } from "zod";

export interface McpOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export function createOpvalidServer(options: McpOptions): McpServer {
  const server = new McpServer({
    name: "opvalid",
    version: "0.1.0",
  });

  server.registerTool(
    "validate_context",
    {
      title: "Validate context",
      description:
        "Label source files as act-on, explain-only, or verify-first for one deployment. Uses the Unleash, LaunchDarkly, or PostHog export and supersedes.yml discovered from the working directory, or from OPVALID_FLAGS and OPVALID_SUPERSEDES. act-on means the file matches the live configuration. explain-only means it is inactive or superseded and must not guide an edit. verify-first means the evidence is partial, missing, stale, or in conflict.",
      inputSchema: {
        deployment: z
          .string()
          .describe("Deployment name, matching a key in supersedes.yml."),
        paths: z
          .array(z.string())
          .describe("File or directory paths to label for that deployment."),
        provider: z
          .enum(["unleash", "launchdarkly", "posthog"])
          .optional()
          .describe("Force the export provider. Omit to detect Unleash, LaunchDarkly, or PostHog."),
      },
    },
    async ({ deployment, paths, provider }) => {
      try {
        const budget = readBudget(options.env.OPVALID_BUDGET);
        const { markdown } = loadAndBuild({
          cwd: options.cwd,
          deployment,
          files: paths,
          flagsPath: options.env.OPVALID_FLAGS,
          supersedesPath: options.env.OPVALID_SUPERSEDES,
          budget,
          provider,
        });
        return {
          content: [{ type: "text" as const, text: markdown }],
        };
      } catch (error) {
        const message =
          error instanceof OpvalidError
            ? error.message
            : error instanceof Error
              ? error.message
              : String(error);
        return {
          isError: true,
          content: [{ type: "text" as const, text: message }],
        };
      }
    },
  );

  return server;
}

export async function startMcpServer(options: McpOptions = {
  cwd: process.cwd(),
  env: process.env,
}): Promise<void> {
  const server = createOpvalidServer(options);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function readBudget(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const budget = Number(value);
  if (!Number.isInteger(budget) || budget < 1) {
    throw new OpvalidError("OPVALID_BUDGET must be a positive integer.");
  }
  return budget;
}
