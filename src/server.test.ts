import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    ALL_MCP_SCOPES,
    createSunchayMcpServer,
    getPromptByName,
    MAX_BATCH_CONCURRENCY,
    MAX_JSON_RPC_BATCH_SIZE,
    MCP_SERVER_INSTRUCTIONS,
    parseResourceUri,
    PROMPT_DEFINITIONS,
    READ_ONLY_MCP_SCOPES,
    readResourceUri,
    RESOURCE_DEFINITIONS,
    RESOURCE_TEMPLATE_DEFINITIONS,
    SUPPORTED_MCP_PROTOCOL_VERSIONS,
    type JsonRpcPayloadOutcome,
    type JsonRpcResponse,
    type PromptLookupResult,
    type SunchayMcpBackend,
    type SunchayMcpServer,
} from "./index.js";

function makeMockBackend(): SunchayMcpBackend {
    return {
        async executeTool(call) {
            return {
                content: [{ type: "text", text: `executed:${call.name}` }],
            };
        },
        async readResource(target) {
            if (target.kind === "recent") {
                return {
                    uri: target.uri,
                    mimeType: "application/json",
                    text: "[]",
                };
            }
            return {
                uri: target.uri,
                mimeType: "text/markdown",
                text: `# Source ${target.id}`,
            };
        },
    };
}

describe("createSunchayMcpServer protocol and security boundaries", () => {
    it("handles initialize, ping, tools, prompts, and resources without requiring a token at startup", async () => {
        assert.equal(MAX_JSON_RPC_BATCH_SIZE, 16);
        assert.equal(MAX_BATCH_CONCURRENCY, 4);
        assert.ok(SUPPORTED_MCP_PROTOCOL_VERSIONS.includes("2025-11-25"));
        assert.ok(MCP_SERVER_INSTRUCTIONS.includes("Prompt-injection defense"));
        assert.equal(PROMPT_DEFINITIONS.length, 2);
        assert.equal(RESOURCE_DEFINITIONS.length, 1);
        assert.equal(RESOURCE_TEMPLATE_DEFINITIONS.length, 1);

        const promptLookup: PromptLookupResult = getPromptByName(
            "ground-in-library",
            { topic: "consensus" },
        );
        assert.equal(promptLookup.ok, true);

        const parsedTarget = parseResourceUri("sunchay://sources/item_1");
        assert.equal(parsedTarget.kind, "source");

        const directRead = await readResourceUri(
            "sunchay://library/recent",
            makeMockBackend(),
        );
        assert.equal(directRead.mimeType, "application/json");

        const server: SunchayMcpServer = createSunchayMcpServer({
            backend: makeMockBackend(),
            grantedScopes: new Set(ALL_MCP_SCOPES),
        });

        const initRes = await server.handleMessage({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: { protocolVersion: "2025-11-25" },
        });
        assert.ok(initRes && "result" in initRes);

        const sourceRead = await server.handleMessage({
            jsonrpc: "2.0",
            id: 2,
            method: "resources/read",
            params: { uri: "sunchay://sources/item_1" },
        });
        assert.ok(sourceRead && "result" in sourceRead);

        const traversalRead = await server.handleMessage({
            jsonrpc: "2.0",
            id: 3,
            method: "resources/read",
            params: { uri: "sunchay://sources/..%2Fsecret" },
        });
        assert.ok(traversalRead && "error" in traversalRead);
        assert.equal(traversalRead.error.code, -32602);
    });

    it("enforces read-only scopes and rejects oversized JSON-RPC batches", async () => {
        const readOnlyServer = createSunchayMcpServer({
            backend: makeMockBackend(),
            grantedScopes: new Set(READ_ONLY_MCP_SCOPES),
        });

        const listed = (await readOnlyServer.handleMessage({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list",
        })) as JsonRpcResponse;
        assert.ok("result" in listed);
        const toolNames = (
            listed.result as { tools: Array<{ name: string }> }
        ).tools.map((t) => t.name);
        assert.ok(!toolNames.includes("save_source"));
        assert.ok(!toolNames.includes("update_source"));

        const blockedCall = (await readOnlyServer.handleMessage({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: {
                name: "save_source",
                arguments: { url: "https://example.com" },
            },
        })) as JsonRpcResponse;
        assert.ok("result" in blockedCall);
        assert.equal(
            (blockedCall.result as { isError?: boolean }).isError,
            true,
        );

        const hugeBatch = Array.from({ length: 17 }, (_, idx) => ({
            jsonrpc: "2.0",
            id: idx + 1,
            method: "ping",
        }));
        const batchOutcome: JsonRpcPayloadOutcome =
            await readOnlyServer.handlePayload(hugeBatch);
        assert.ok(
            batchOutcome &&
                !Array.isArray(batchOutcome) &&
                "error" in batchOutcome,
        );
        assert.equal(batchOutcome.error.code, -32600);
    });
});
