import { redactSecrets } from "./config.js";
import { errorJsonRpcResponse } from "./protocol.js";
import type { SunchayMcpServer } from "./server.js";

const DEFAULT_MAX_LINE_BYTES = 262_144;
const DEFAULT_MAX_CONCURRENCY = 8;

export interface StdioTransportOptions {
    server: SunchayMcpServer;
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
    errorOutput?: NodeJS.WritableStream;
    maxLineBytes?: number;
    maxConcurrency?: number;
}

export async function runStdioTransport(
    options: StdioTransportOptions,
): Promise<void> {
    const input = options.input ?? process.stdin;
    const output = options.output ?? process.stdout;
    const errorOutput = options.errorOutput ?? process.stderr;
    const maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
    const maxConcurrency = Math.max(
        1,
        options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
    );

    const pending = new Set<Promise<void>>();
    let writeQueue: Promise<void> = Promise.resolve();
    let inputPaused = false;

    const enqueueWrite = (line: string): Promise<void> => {
        writeQueue = writeQueue.then(
            () =>
                new Promise<void>((resolve, reject) => {
                    const ok = output.write(`${line}\n`, (err) => {
                        if (err) {
                            reject(err);
                            return;
                        }
                        resolve();
                    });
                    if (!ok) {
                        output.once("drain", resolve);
                    }
                }),
        );
        return writeQueue;
    };

    const maybeResumeInput = (): void => {
        if (inputPaused && pending.size < maxConcurrency) {
            inputPaused = false;
            input.resume();
        }
    };

    const scheduleTask = (work: () => Promise<void>): void => {
        const task = work().finally(() => {
            pending.delete(task);
            maybeResumeInput();
        });
        pending.add(task);
        if (!inputPaused && pending.size >= maxConcurrency) {
            inputPaused = true;
            input.pause();
        }
    };

    const dispatchLine = (rawLine: string): void => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            return;
        }
        scheduleTask(async () => {
            try {
                const response = await options.server.handleRawLine(trimmed);
                if (response !== null) {
                    await enqueueWrite(JSON.stringify(response));
                }
            } catch (error) {
                const msg =
                    error instanceof Error
                        ? redactSecrets(error.message)
                        : "Unhandled stdio server error.";
                errorOutput.write(`[@sunchay/mcp] ${msg}\n`);
            }
        });
    };

    const dispatchOversizedLineError = (): void => {
        scheduleTask(async () => {
            const err = errorJsonRpcResponse(
                null,
                -32600,
                `Payload Too Large: stdio line exceeds ${maxLineBytes} bytes.`,
            );
            await enqueueWrite(JSON.stringify(err));
        });
    };

    let bufferedChunks: Buffer[] = [];
    let bufferedBytes = 0;
    let discardingOversizedLine = false;

    const flushBufferedLine = (): void => {
        if (bufferedBytes === 0) {
            return;
        }
        const combined =
            bufferedChunks.length === 1
                ? (bufferedChunks[0] as Buffer)
                : Buffer.concat(bufferedChunks, bufferedBytes);
        bufferedChunks = [];
        bufferedBytes = 0;
        const text = combined.toString("utf8").replace(/\r$/, "");
        dispatchLine(text);
    };

    const consumeChunk = (rawChunk: Buffer | string): void => {
        const chunk =
            typeof rawChunk === "string"
                ? Buffer.from(rawChunk, "utf8")
                : rawChunk;
        let offset = 0;

        while (offset < chunk.length) {
            const newlineIdx = chunk.indexOf(0x0a, offset);
            if (discardingOversizedLine) {
                if (newlineIdx === -1) {
                    return;
                }
                discardingOversizedLine = false;
                offset = newlineIdx + 1;
                dispatchOversizedLineError();
                continue;
            }

            const sliceEnd = newlineIdx === -1 ? chunk.length : newlineIdx;
            const segmentLength = sliceEnd - offset;

            if (bufferedBytes + segmentLength > maxLineBytes) {
                bufferedChunks = [];
                bufferedBytes = 0;
                if (newlineIdx === -1) {
                    discardingOversizedLine = true;
                    return;
                }
                offset = newlineIdx + 1;
                dispatchOversizedLineError();
                continue;
            }

            if (segmentLength > 0) {
                bufferedChunks.push(chunk.subarray(offset, sliceEnd));
                bufferedBytes += segmentLength;
            }

            if (newlineIdx === -1) {
                return;
            }

            offset = newlineIdx + 1;
            flushBufferedLine();
        }
    };

    await new Promise<void>((resolve) => {
        const onData = (chunk: Buffer | string): void => {
            consumeChunk(chunk);
        };
        const onEnd = (): void => {
            input.removeListener("data", onData);
            if (discardingOversizedLine) {
                discardingOversizedLine = false;
                dispatchOversizedLineError();
            } else if (bufferedBytes > 0) {
                flushBufferedLine();
            }
            resolve();
        };
        input.on("data", onData);
        input.once("end", onEnd);
        input.once("close", onEnd);
        input.resume();
    });

    await Promise.allSettled(pending);
    await writeQueue.catch(() => undefined);
}
