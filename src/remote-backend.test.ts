import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";

import {
    DEFAULT_ASK_TIMEOUT_MS,
    DEFAULT_REQUEST_TIMEOUT_MS,
    parseSunchayConfig,
    ResourceReadError,
    SunchayRemoteError,
    SunchayRemoteMcpBackend,
    type FetchLike,
    type SourceId,
} from "./index.js";

const VALID_TOKEN = `sunchay_ext_${"deadbeef".repeat(8)}`;

describe("SunchayRemoteMcpBackend", () => {
    it("sends JSON-RPC 2.0 POST requests only to /mcp and blocks redirects", async () => {
        assert.equal(DEFAULT_REQUEST_TIMEOUT_MS, 15_000);
        assert.equal(DEFAULT_ASK_TIMEOUT_MS, 60_000);

        const seenRequests: Array<{
            method: string;
            url: string;
            auth: string | undefined;
            protocol: string | undefined;
            body: Record<string, unknown>;
        }> = [];
        let redirectMode = false;

        const server = http.createServer((req, res) => {
            if (redirectMode) {
                res.writeHead(302, { Location: "https://evil.example/mcp" });
                res.end();
                return;
            }
            let raw = "";
            req.on("data", (c: Buffer) => {
                raw += c.toString("utf8");
            });
            req.on("end", () => {
                const parsed = JSON.parse(raw) as Record<string, unknown>;
                seenRequests.push({
                    method: req.method ?? "",
                    url: req.url ?? "",
                    auth: req.headers.authorization,
                    protocol: req.headers["mcp-protocol-version"] as
                        | string
                        | undefined,
                    body: parsed,
                });

                if (parsed.method === "tools/call") {
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(
                        JSON.stringify({
                            jsonrpc: "2.0",
                            id: parsed.id,
                            result: {
                                content: [{ type: "text", text: "Search result" }],
                            },
                        }),
                    );
                    return;
                }

                if (parsed.method === "resources/read") {
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(
                        JSON.stringify({
                            jsonrpc: "2.0",
                            id: parsed.id,
                            result: {
                                contents: [
                                    {
                                        uri: "sunchay://library/recent",
                                        mimeType: "application/json",
                                        text: "[]",
                                    },
                                ],
                            },
                        }),
                    );
                    return;
                }

                res.writeHead(404);
                res.end();
            });
        });

        await new Promise<void>((resolve) =>
            server.listen(0, "127.0.0.1", resolve),
        );
        const addr = server.address();
        assert.ok(addr && typeof addr === "object");

        try {
            const config = parseSunchayConfig({
                SUNCHAY_BASE_URL: `http://127.0.0.1:${addr.port}`,
                SUNCHAY_API_TOKEN: VALID_TOKEN,
            });
            const backend = new SunchayRemoteMcpBackend({ config });

            const toolRes = await backend.executeTool({
                name: "search_library",
                args: { query: "raft", mode: "hybrid", limit: 5, offset: 0 },
            });
            assert.equal(toolRes.content[0]?.text, "Search result");

            const resourceRes = await backend.readResource({
                kind: "recent",
                uri: "sunchay://library/recent",
            });
            assert.equal(resourceRes.text, "[]");

            assert.equal(seenRequests.length, 2);
            for (const seen of seenRequests) {
                assert.equal(seen.method, "POST");
                assert.equal(seen.url, "/mcp");
                assert.equal(seen.auth, `Bearer ${VALID_TOKEN}`);
                assert.equal(seen.protocol, "2025-11-25");
            }

            redirectMode = true;
            await assert.rejects(
                () =>
                    backend.executeTool({
                        name: "get_account_status",
                        args: {},
                    }),
                (err: unknown) => err instanceof SunchayRemoteError,
            );
        } finally {
            await new Promise<void>((resolve, reject) =>
                server.close((err) => (err ? reject(err) : resolve())),
            );
        }
    });

    it("enforces readOnly mode locally and scrubs secrets on HTTP and RPC failures", async () => {
        let networkCalls = 0;
        const readOnlyConfig = parseSunchayConfig({
            SUNCHAY_BASE_URL: "https://sunchay.com",
            SUNCHAY_API_TOKEN: VALID_TOKEN,
            SUNCHAY_READ_ONLY: "true",
        });
        const fetchStub: FetchLike = async () => {
            networkCalls += 1;
            return new Response(
                JSON.stringify({
                    jsonrpc: "2.0",
                    id: 1,
                    error: {
                        code: -32002,
                        message: `Not found for ${VALID_TOKEN}`,
                    },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
            );
        };
        const backend = new SunchayRemoteMcpBackend({
            config: readOnlyConfig,
            fetchImpl: fetchStub,
        });

        const deniedWrite = await backend.executeTool({
            name: "save_source",
            args: { kind: "url", url: "https://example.com/article" },
        });
        assert.equal(deniedWrite.isError, true);
        assert.equal(networkCalls, 0);

        await assert.rejects(
            () =>
                backend.readResource({
                    kind: "source",
                    uri: "sunchay://sources/src-404",
                    id: "src-404" as SourceId,
                }),
            (err: unknown) =>
                err instanceof ResourceReadError &&
                err.code === -32002 &&
                !err.message.includes(VALID_TOKEN),
        );
    });
});
