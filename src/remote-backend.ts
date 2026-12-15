import { isRecord } from "./arg-validation.js";
import { redactSecrets, resolveRuntimeConfig } from "./config.js";
import {
    REQUIRED_TOOL_SCOPE,
    formatInsufficientToolScopeMessage,
} from "./protocol.js";
import { ResourceReadError } from "./resources.js";
import {
    SunchayRemoteError,
    type ConfigResolution,
    type McpResourceContent,
    type McpToolResult,
    type SaveSourceParams,
    type SunchayMcpBackend,
    type SunchayMcpConfig,
    type ValidatedResourceTarget,
    type ValidatedToolCall,
} from "./types.js";

export type FetchLike = typeof fetch;

const REMOTE_MCP_PROTOCOL_VERSION = "2025-11-25";
const MAX_REMOTE_RESPONSE_BYTES = 2_097_152;
const MAX_REMOTE_ERROR_BYTES = 16_384;

async function readStreamWithinLimit(
    response: Response,
    maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
    const declaredLength = response.headers.get("content-length");
    if (declaredLength !== null && declaredLength.trim() !== "") {
        const parsedLength = Number(declaredLength);
        if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
            return { ok: false };
        }
    }
    if (!response.body) {
        return { ok: true, text: "" };
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => undefined);
                return { ok: false };
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder("utf-8").decode(merged) };
}

function serializeSaveArgs(args: SaveSourceParams): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (args.kind === "url") {
        out.url = args.url;
    } else {
        out.content = args.content;
    }
    if (args.title !== undefined) out.title = args.title;
    if (args.description !== undefined) out.description = args.description;
    if (args.note !== undefined) out.note = args.note;
    if (args.tags !== undefined) out.tags = args.tags;
    if (args.clientMutationId !== undefined) {
        out.clientMutationId = args.clientMutationId;
    }
    return out;
}

function serializeToolArguments(
    call: ValidatedToolCall,
): Record<string, unknown> {
    if (call.name === "save_source") {
        return serializeSaveArgs(call.args);
    }
    return { ...call.args };
}

function mapRemoteHttpFailure(
    status: number,
    rawBody: string,
    config: SunchayMcpConfig,
): SunchayRemoteError {
    if (status === 401) {
        return new SunchayRemoteError({
            status: 401,
            code: "UNAUTHORIZED",
            retryable: false,
            message: `Sunchay authentication failed (401). Your SUNCHAY_API_TOKEN may be expired or revoked. Generate a new token at ${config.baseUrl}/connectors/mcp and restart the MCP server.`,
        });
    }

    let extractedMessage = "";
    if (rawBody) {
        try {
            const parsed: unknown = JSON.parse(rawBody);
            if (isRecord(parsed)) {
                if (
                    isRecord(parsed.error) &&
                    typeof parsed.error.message === "string"
                ) {
                    extractedMessage = parsed.error.message;
                } else if (typeof parsed.error_description === "string") {
                    extractedMessage = parsed.error_description;
                } else if (typeof parsed.message === "string") {
                    extractedMessage = parsed.message;
                }
            }
        } catch {
            extractedMessage = "";
        }
    }

    const cleanDetail = redactSecrets(
        (extractedMessage || rawBody.slice(0, 240)).trim(),
        config.token,
    );

    if (status >= 500) {
        return new SunchayRemoteError({
            status,
            code: `HTTP_${status}`,
            retryable: true,
            message: `Sunchay MCP service error (${status}). Retry shortly.`,
        });
    }

    return new SunchayRemoteError({
        status,
        code: `HTTP_${status}`,
        retryable: status === 429,
        message: cleanDetail
            ? `Sunchay MCP error (${status}): ${cleanDetail}`
            : `Sunchay MCP error (${status}).`,
    });
}

function parseRemoteToolResult(
    rawResult: unknown,
    token: string,
): McpToolResult {
    if (!isRecord(rawResult) || !Array.isArray(rawResult.content)) {
        throw new SunchayRemoteError({
            status: 502,
            code: "INVALID_REMOTE_RESPONSE",
            retryable: true,
            message: "Unexpected tool response from Sunchay MCP endpoint.",
        });
    }
    const content: Array<{ type: "text"; text: string }> = [];
    for (const block of rawResult.content) {
        if (
            isRecord(block) &&
            block.type === "text" &&
            typeof block.text === "string"
        ) {
            content.push({
                type: "text",
                text: redactSecrets(block.text, token),
            });
        }
    }
    const isError = rawResult.isError === true;
    return {
        content,
        ...(isError ? { isError: true } : {}),
    };
}

function parseRemoteResourceResult(
    rawResult: unknown,
    fallbackUri: string,
    token: string,
): McpResourceContent {
    if (
        !isRecord(rawResult) ||
        !Array.isArray(rawResult.contents) ||
        rawResult.contents.length === 0
    ) {
        throw new SunchayRemoteError({
            status: 502,
            code: "INVALID_REMOTE_RESPONSE",
            retryable: true,
            message: "Unexpected resource response from Sunchay MCP endpoint.",
        });
    }
    const first = rawResult.contents[0];
    if (!isRecord(first) || typeof first.text !== "string") {
        throw new SunchayRemoteError({
            status: 502,
            code: "INVALID_REMOTE_RESPONSE",
            retryable: true,
            message: "Malformed resource content from Sunchay MCP endpoint.",
        });
    }
    return {
        uri: typeof first.uri === "string" ? first.uri : fallbackUri,
        mimeType:
            typeof first.mimeType === "string"
                ? first.mimeType
                : "text/markdown",
        text: redactSecrets(first.text, token),
    };
}

export class SunchayRemoteMcpBackend implements SunchayMcpBackend {
    private readonly resolveConfig: () => ConfigResolution;
    private readonly fetchImpl: FetchLike;
    private nextRequestId = 1;

    constructor(options?: {
        config?: SunchayMcpConfig;
        resolveConfig?: () => ConfigResolution;
        fetchImpl?: FetchLike;
    }) {
        if (options?.config) {
            const fixed = options.config;
            this.resolveConfig = () => ({ kind: "ok", config: fixed });
        } else {
            this.resolveConfig =
                options?.resolveConfig ?? (() => resolveRuntimeConfig());
        }
        this.fetchImpl = options?.fetchImpl ?? fetch;
    }

    private getConfig(): SunchayMcpConfig {
        const resolved = this.resolveConfig();
        if (resolved.kind === "error") {
            throw resolved.error;
        }
        return resolved.config;
    }

    private async sendJsonRpc(
        method: "tools/call" | "resources/read",
        params: Record<string, unknown>,
        timeoutMs: number,
        callerSignal?: AbortSignal,
    ): Promise<{ result: unknown; config: SunchayMcpConfig }> {
        const config = this.getConfig();
        if (callerSignal?.aborted) {
            throw new SunchayRemoteError({
                status: 499,
                code: "REQUEST_CANCELLED",
                retryable: false,
                message: "Request was cancelled.",
            });
        }

        const timeoutSignal = AbortSignal.timeout(timeoutMs);
        const signal = callerSignal
            ? AbortSignal.any([timeoutSignal, callerSignal])
            : timeoutSignal;
        const rpcId = this.nextRequestId;
        this.nextRequestId += 1;

        let response: Response;
        try {
            response = await this.fetchImpl(`${config.baseUrl}/mcp`, {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${config.token}`,
                    "User-Agent": config.userAgent,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                    "MCP-Protocol-Version": REMOTE_MCP_PROTOCOL_VERSION,
                },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: rpcId,
                    method,
                    params,
                }),
                redirect: "error",
                signal,
            });
        } catch (error) {
            if (callerSignal?.aborted) {
                throw new SunchayRemoteError({
                    status: 499,
                    code: "REQUEST_CANCELLED",
                    retryable: false,
                    message: "Request was cancelled.",
                });
            }
            if (error instanceof Error && error.name === "TimeoutError") {
                throw new SunchayRemoteError({
                    status: 504,
                    code: "REQUEST_TIMEOUT",
                    retryable: true,
                    message: `Sunchay MCP request timed out after ${timeoutMs}ms.`,
                });
            }
            const rawMsg =
                error instanceof Error
                    ? error.message
                    : "Network request failed";
            throw new SunchayRemoteError({
                status: 503,
                code: "NETWORK_ERROR",
                retryable: true,
                message: `Unable to reach Sunchay MCP endpoint (${redactSecrets(rawMsg, config.token)}).`,
            });
        }

        if (!response.ok) {
            const errBody = await readStreamWithinLimit(
                response,
                MAX_REMOTE_ERROR_BYTES,
            );
            throw mapRemoteHttpFailure(
                response.status,
                errBody.ok ? errBody.text : "",
                config,
            );
        }

        const bodyRes = await readStreamWithinLimit(
            response,
            MAX_REMOTE_RESPONSE_BYTES,
        );
        if (!bodyRes.ok) {
            throw new SunchayRemoteError({
                status: 502,
                code: "RESPONSE_TOO_LARGE",
                retryable: false,
                message:
                    "Sunchay MCP response exceeded maximum allowed payload size.",
            });
        }

        let payload: unknown;
        try {
            payload = JSON.parse(bodyRes.text);
        } catch {
            throw new SunchayRemoteError({
                status: 502,
                code: "INVALID_JSON",
                retryable: true,
                message: "Invalid JSON response from Sunchay MCP endpoint.",
            });
        }

        if (!isRecord(payload) || payload.jsonrpc !== "2.0") {
            throw new SunchayRemoteError({
                status: 502,
                code: "INVALID_JSON_RPC",
                retryable: true,
                message:
                    "Unexpected JSON-RPC envelope from Sunchay MCP endpoint.",
            });
        }

        if (isRecord(payload.error)) {
            const errCode =
                typeof payload.error.code === "number"
                    ? payload.error.code
                    : -32000;
            const errMsg =
                typeof payload.error.message === "string"
                    ? redactSecrets(payload.error.message, config.token)
                    : "Remote MCP request failed.";
            throw new SunchayRemoteError({
                status: errCode === -32002 ? 404 : 400,
                code: `RPC_${errCode}`,
                retryable: false,
                message: errMsg,
            });
        }

        return { result: payload.result, config };
    }

    async executeTool(
        call: ValidatedToolCall,
        signal?: AbortSignal,
    ): Promise<McpToolResult> {
        const config = this.getConfig();
        const requiredScope = REQUIRED_TOOL_SCOPE[call.name];
        if (config.readOnly && requiredScope === "mcp:write") {
            return {
                content: [
                    {
                        type: "text",
                        text: formatInsufficientToolScopeMessage("mcp:write"),
                    },
                ],
                isError: true,
            };
        }

        const timeoutMs =
            call.name === "ask_library"
                ? config.askTimeoutMs
                : config.requestTimeoutMs;
        const { result } = await this.sendJsonRpc(
            "tools/call",
            {
                name: call.name,
                arguments: serializeToolArguments(call),
            },
            timeoutMs,
            signal,
        );
        return parseRemoteToolResult(result, config.token);
    }

    async readResource(
        target: ValidatedResourceTarget,
        signal?: AbortSignal,
    ): Promise<McpResourceContent> {
        const config = this.getConfig();
        try {
            const { result } = await this.sendJsonRpc(
                "resources/read",
                { uri: target.uri },
                config.requestTimeoutMs,
                signal,
            );
            return parseRemoteResourceResult(result, target.uri, config.token);
        } catch (error) {
            if (error instanceof SunchayRemoteError && error.status === 404) {
                throw new ResourceReadError(-32002, error.message);
            }
            throw error;
        }
    }
}
