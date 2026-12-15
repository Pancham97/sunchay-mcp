import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    ALL_MCP_SCOPES,
    handleMcpStreamableHttpRequest,
    type SunchayMcpBackend,
} from "./index.js";

const stubBackend: SunchayMcpBackend = {
    async executeTool(call) {
        return { content: [{ type: "text", text: `ok:${call.name}` }] };
    },
    async readResource(target) {
        return {
            uri: target.uri,
            mimeType: "application/json",
            text: "[]",
        };
    },
};

describe("handleMcpStreamableHttpRequest hardening", () => {
    it("defaults omitted grantedScopes to read-only and sets no-store + nosniff headers", async () => {
        const writeReq = new Request("https://sunchay.com/mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/call",
                params: {
                    name: "save_source",
                    arguments: { url: "https://example.com" },
                },
            }),
        });

        const res = await handleMcpStreamableHttpRequest(writeReq, {
            backend: stubBackend,
        });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.equal(res.headers.get("x-content-type-options"), "nosniff");
        const body = (await res.json()) as {
            result: { isError?: boolean; content: Array<{ text: string }> };
        };
        assert.equal(body.result.isError, true);
        assert.ok(body.result.content[0]?.text.includes("Insufficient scope"));
    });

    it("enforces allowedOrigins, caps JSON-RPC batch size, caps body bytes, and sanitizes reflected protocol headers", async () => {
        const badOriginReq = new Request("https://sunchay.com/mcp", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Origin: "https://attacker.example",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        });
        const originRes = await handleMcpStreamableHttpRequest(badOriginReq, {
            backend: stubBackend,
            allowedOrigins: new Set(["https://sunchay.com"]),
        });
        assert.equal(originRes.status, 403);

        const batchReq = new Request("https://sunchay.com/mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
                Array.from({ length: 20 }, (_, i) => ({
                    jsonrpc: "2.0",
                    id: i + 1,
                    method: "ping",
                })),
            ),
        });
        const batchRes = await handleMcpStreamableHttpRequest(batchReq, {
            backend: stubBackend,
            grantedScopes: new Set(ALL_MCP_SCOPES),
        });
        assert.equal(batchRes.status, 400);

        const longHeaderReq = new Request("https://sunchay.com/mcp", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "MCP-Protocol-Version": `${"X".repeat(400)}\u0007`,
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        });
        const headerRes = await handleMcpStreamableHttpRequest(longHeaderReq, {
            backend: stubBackend,
        });
        assert.equal(headerRes.status, 400);
        const headerErr = (await headerRes.json()) as {
            error: { message: string };
        };
        assert.ok(!headerErr.error.message.includes("X".repeat(40)));
        assert.ok(!headerErr.error.message.includes("\u0007"));

        const largeReq = new Request("https://sunchay.com/mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "a".repeat(1024),
        });
        const largeRes = await handleMcpStreamableHttpRequest(largeReq, {
            backend: stubBackend,
            maxBodyBytes: 128,
        });
        assert.equal(largeRes.status, 413);
    });
});
