import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, it } from "node:test";

import {
    createSunchayMcpServer,
    runStdioTransport,
    type StdioTransportOptions,
    type SunchayMcpBackend,
} from "./index.js";

describe("runStdioTransport line-size and concurrency hardening", () => {
    it("rejects oversized lines without OOM while continuing to serve subsequent lines and bounding concurrency", async () => {
        let activeCount = 0;
        let peakConcurrency = 0;

        const backend: SunchayMcpBackend = {
            async executeTool(call) {
                activeCount += 1;
                peakConcurrency = Math.max(peakConcurrency, activeCount);
                await new Promise((r) => setTimeout(r, 15));
                activeCount -= 1;
                return { content: [{ type: "text", text: call.name }] };
            },
            async readResource(target) {
                return {
                    uri: target.uri,
                    mimeType: "application/json",
                    text: "[]",
                };
            },
        };

        const server = createSunchayMcpServer({ backend });
        const input = new PassThrough();
        const output = new PassThrough();
        const errorOutput = new PassThrough();

        const outputChunks: string[] = [];
        output.on("data", (chunk: Buffer) => {
            outputChunks.push(chunk.toString("utf8"));
        });

        const opts: StdioTransportOptions = {
            server,
            input,
            output,
            errorOutput,
            maxLineBytes: 512,
            maxConcurrency: 2,
        };
        const transportPromise = runStdioTransport(opts);

        input.write(`${"x".repeat(900)}\n`);
        for (let i = 1; i <= 5; i += 1) {
            input.write(
                `${JSON.stringify({
                    jsonrpc: "2.0",
                    id: i,
                    method: "tools/call",
                    params: { name: "get_account_status", arguments: {} },
                })}\n`,
            );
        }
        input.end();

        await transportPromise;

        const lines = outputChunks
            .join("")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line) as Record<string, unknown>);

        assert.equal(lines.length, 6);
        assert.ok("error" in (lines[0] ?? {}));
        assert.ok(peakConcurrency <= 2);
    });
});
