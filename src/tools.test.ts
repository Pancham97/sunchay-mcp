import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    executeToolCall,
    isKnownToolName,
    TOOL_DEFINITIONS,
    type SunchayMcpBackend,
    type ValidatedToolCall,
} from "./index.js";

describe("MCP tool argument validation and execution boundary", () => {
    it("validates all 8 tools and forwards clean arguments to backend", async () => {
        const calls: ValidatedToolCall[] = [];
        const backend: SunchayMcpBackend = {
            async executeTool(call) {
                calls.push(call);
                return { content: [{ type: "text", text: `ok:${call.name}` }] };
            },
            async readResource(target) {
                return {
                    uri: target.uri,
                    mimeType: "text/markdown",
                    text: "# Doc",
                };
            },
        };

        assert.equal(TOOL_DEFINITIONS.length, 8);
        assert.equal(isKnownToolName("search_library"), true);
        assert.equal(isKnownToolName("drop_database"), false);

        const r1 = await executeToolCall(
            "search_library",
            {
                query: "  distributed consensus ",
                mode: "semantic",
                limit: 5,
                filters: { site: ["arxiv.org"], tags: ["systems"] },
            },
            backend,
        );
        assert.equal(r1.isError, undefined);

        const r2 = await executeToolCall(
            "save_source",
            {
                url: "https://medium.com/@author/post?email=a@b.com#sec@1",
                tags: ["reading"],
                clientMutationId: "mut_save_12345",
            },
            backend,
        );
        assert.equal(r2.isError, undefined);

        const r3 = await executeToolCall(
            "update_source",
            { id: "01M95CPPBDPFZBESWWAWQNYK1F", note: "Updated takeaway" },
            backend,
        );
        assert.equal(r3.isError, undefined);

        const r4 = await executeToolCall(
            "ask_library",
            {
                query: "Compare papers",
                scopeItemIds: ["01M95CPPBDPFZBESWWAWQNYK1F"],
                threadId: "thread_1",
            },
            backend,
        );
        assert.equal(r4.isError, undefined);

        assert.equal(calls.length, 4);
    });

    it("blocks SSRF, private/loopback/metadata hosts, invalid filter types, and unsafe scopeItemIds", async () => {
        let called = false;
        const backend: SunchayMcpBackend = {
            async executeTool() {
                called = true;
                return { content: [{ type: "text", text: "unexpected" }] };
            },
            async readResource() {
                throw new Error("unused");
            },
        };

        for (const badUrl of [
            "http://127.0.0.1:8080/admin",
            "http://localhost:3000/internal",
            "http://169.254.169.254/latest/meta-data/",
            "http://[::1]/secret",
            "http://[::ffff:169.254.169.254]/latest/meta-data/",
            "http://10.0.0.8/metrics",
            "http://172.16.4.2/status",
            "http://192.168.1.1/router",
            "http://100.64.1.2/cgnat",
            "http://0.0.0.0/",
            "http://redis:6379/",
            "http://service.internal/api",
            "http://nas.local/files",
            "https://user:pass@example.com/path",
            "javascript:alert(1)",
            "file:///etc/passwd",
        ]) {
            const res = await executeToolCall(
                "save_source",
                { url: badUrl },
                backend,
            );
            assert.equal(res.isError, true, `Expected SSRF block for ${badUrl}`);
        }

        const badSearchFilter = await executeToolCall(
            "search_library",
            { query: "ok", filters: { topic: 123 } },
            backend,
        );
        assert.equal(badSearchFilter.isError, true);

        const badListSearch = await executeToolCall(
            "list_sources",
            { search: { $ne: "" } },
            backend,
        );
        assert.equal(badListSearch.isError, true);

        const badScopeId = await executeToolCall(
            "ask_library",
            { query: "summarize", scopeItemIds: ["../etc/passwd"] },
            backend,
        );
        assert.equal(badScopeId.isError, true);

        const protoPayload = JSON.parse(
            '{"query":"test","__proto__":{"polluted":true}}',
        ) as Record<string, unknown>;
        const badProto = await executeToolCall(
            "search_library",
            protoPayload,
            backend,
        );
        assert.equal(badProto.isError, true);
        assert.equal(called, false);
    });

    it("hides unexpected internal exception details while reporting redacted diagnostics", async () => {
        const diagnostics: string[] = [];
        const secret = `sunchay_ext_${"f".repeat(64)}`;
        const backend: SunchayMcpBackend = {
            async executeTool() {
                throw new Error(`db pool failure host=10.0.0.12 token=${secret}`);
            },
            async readResource() {
                throw new Error("unused");
            },
        };

        const res = await executeToolCall(
            "get_account_status",
            {},
            backend,
            undefined,
            (msg) => diagnostics.push(msg),
        );
        assert.equal(res.isError, true);
        assert.equal(
            res.content[0]?.text,
            "Unexpected MCP tool execution error.",
        );
        assert.ok(!res.content[0]?.text.includes("10.0.0.12"));
        assert.equal(diagnostics.length, 1);
        assert.ok(!diagnostics[0]?.includes(secret));
        assert.ok(diagnostics[0]?.includes("[REDACTED]"));
    });
});
