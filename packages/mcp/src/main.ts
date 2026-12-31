#!/usr/bin/env node
import { startMcpServer } from "./server.js";

const invokedDirectly = process.argv[1]?.endsWith("main.js");
if (invokedDirectly) {
  startMcpServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
