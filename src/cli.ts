#!/usr/bin/env node
import {
    parseReadOnlyFlag,
    redactSecrets,
    resolveRuntimeConfig,
} from "./config.js";
import { ALL_MCP_SCOPES, READ_ONLY_MCP_SCOPES } from "./protocol.js";
import { SunchayRemoteMcpBackend } from "./remote-backend.js";
import { createSunchayMcpServer } from "./server.js";
import { runStdioTransport } from "./stdio.js";

async function main(): Promise<void> {
    const readOnly = parseReadOnlyFlag(process.env.SUNCHAY_READ_ONLY);
    const grantedScopes = new Set(
        readOnly ? READ_ONLY_MCP_SCOPES : ALL_MCP_SCOPES,
    );

    const backend = new SunchayRemoteMcpBackend({
        resolveConfig: () => resolveRuntimeConfig(process.env),
    });

    const server = createSunchayMcpServer({
        backend,
        grantedScopes,
        onDiagnostic: (message) => {
            process.stderr.write(`[@sunchay/mcp] ${redactSecrets(message)}\n`);
        },
    });

    const shutdown = () => {
        process.stdin.pause();
        process.exit(0);
    };

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    await runStdioTransport({ server });
}

main().catch((error) => {
    const message =
        error instanceof Error ? redactSecrets(error.message) : "Fatal error";
    process.stderr.write(`[@sunchay/mcp] ${message}\n`);
    process.exit(1);
});
