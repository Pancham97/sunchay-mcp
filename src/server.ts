import {
    MCP_PACKAGE_NAME,
    MCP_PACKAGE_VERSION,
    redactSecrets,
} from "./config.js";
import { filterPromptsByScopes, getPromptByName } from "./prompts.js";
import {
    ALL_MCP_SCOPES,
    MAX_BATCH_CONCURRENCY,
    MAX_JSON_RPC_BATCH_SIZE,
    MCP_SERVER_INSTRUCTIONS,
    REQUIRED_TOOL_SCOPE,
    errorJsonRpcResponse,
    filterToolsByScopes,
    formatInsufficientToolScopeMessage,
    isJsonRpcRecord,
    jsonRpcIdKey,
    negotiateMcpProtocolVersion,
    okJsonRpcResponse,
    parseJsonRpcEnvelope,
    runBoundedConcurrency,
    withTrackedRequestSignal,
} from "./protocol.js";
import {
    RESOURCE_DEFINITIONS,
    RESOURCE_TEMPLATE_DEFINITIONS,
    ResourceReadError,
    readResourceUri,
} from "./resources.js";
import {
    TOOL_DEFINITIONS,
    executeToolCall,
    isKnownToolName,
} from "./tools.js";
import {
    SunchayConfigError,
    SunchayRemoteError,
    type JsonRpcId,
    type JsonRpcResponse,
    type McpScope,
    type SunchayMcpBackend,
} from "./types.js";

export type JsonRpcPayloadOutcome =
    | JsonRpcResponse
    | ReadonlyArray<JsonRpcResponse>
    | null;

export interface SunchayMcpServer {
    handleRawLine(
        rawLine: string,
        signal?: AbortSignal,
    ): Promise<JsonRpcPayloadOutcome>;
    handleMessage(
        message: unknown,
        signal?: AbortSignal,
    ): Promise<JsonRpcResponse | null>;
    handlePayload(
        payload: unknown,
        signal?: AbortSignal,
        maxBatchSize?: number,
    ): Promise<JsonRpcPayloadOutcome>;
}

const DEFAULT_GRANTED_SCOPES: ReadonlySet<McpScope> = new Set(ALL_MCP_SCOPES);

export function createSunchayMcpServer(options: {
    backend: SunchayMcpBackend;
    grantedScopes?: ReadonlySet<McpScope>;
    externalSignal?: AbortSignal;
    onDiagnostic?: (message: string) => void;
}): SunchayMcpServer {
    const { backend, externalSignal, onDiagnostic } = options;
    const effectiveScopes = options.grantedScopes ?? DEFAULT_GRANTED_SCOPES;
    const inFlight = new Map<string, AbortController>();

    const handleNotification = (method: string, params: unknown): null => {
        if (method === "notifications/cancelled" && isJsonRpcRecord(params)) {
            const rawId = params.requestId;
            if (
                typeof rawId === "string" ||
                (typeof rawId === "number" && Number.isFinite(rawId))
            ) {
                inFlight
                    .get(jsonRpcIdKey(rawId))
                    ?.abort(new Error("Request cancelled by client."));
            }
        }
        return null;
    };

    const handleRequest = async (
        id: JsonRpcId,
        method: string,
        params: unknown,
        callSignal?: AbortSignal,
    ): Promise<JsonRpcResponse> => {
        if (method === "initialize") {
            if (params !== undefined && !isJsonRpcRecord(params)) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    "Invalid initialize params.",
                );
            }
            const protocolVersion = negotiateMcpProtocolVersion(
                isJsonRpcRecord(params) ? params.protocolVersion : undefined,
            );
            return okJsonRpcResponse(id, {
                protocolVersion,
                capabilities: {
                    tools: { listChanged: false },
                    resources: { subscribe: false, listChanged: false },
                    prompts: { listChanged: false },
                },
                serverInfo: {
                    name: MCP_PACKAGE_NAME,
                    version: MCP_PACKAGE_VERSION,
                },
                instructions: MCP_SERVER_INSTRUCTIONS,
            });
        }

        if (method === "ping") {
            return okJsonRpcResponse(id, {});
        }

        if (method === "tools/list") {
            return okJsonRpcResponse(id, {
                tools: filterToolsByScopes(TOOL_DEFINITIONS, effectiveScopes),
            });
        }

        if (method === "tools/call") {
            if (!isJsonRpcRecord(params)) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    "Invalid tools/call params.",
                );
            }
            const toolName = params.name;
            const rawArgs = params.arguments;
            if (typeof toolName !== "string" || !isKnownToolName(toolName)) {
                return errorJsonRpcResponse(id, -32602, "Unknown tool.");
            }
            if (rawArgs !== undefined && !isJsonRpcRecord(rawArgs)) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    "Tool arguments must be a JSON object.",
                );
            }
            const requiredScope = REQUIRED_TOOL_SCOPE[toolName];
            if (!effectiveScopes.has(requiredScope)) {
                return okJsonRpcResponse(id, {
                    content: [
                        {
                            type: "text",
                            text: formatInsufficientToolScopeMessage(
                                requiredScope,
                            ),
                        },
                    ],
                    isError: true,
                });
            }
            const result = await withTrackedRequestSignal(
                inFlight,
                id,
                [externalSignal, callSignal],
                (sig) =>
                    executeToolCall(
                        toolName,
                        rawArgs ?? {},
                        backend,
                        sig,
                        onDiagnostic,
                    ),
            );
            return okJsonRpcResponse(id, result);
        }

        if (method === "prompts/list") {
            if (params !== undefined && !isJsonRpcRecord(params)) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    "Invalid prompts/list params.",
                );
            }
            return okJsonRpcResponse(id, {
                prompts: filterPromptsByScopes(effectiveScopes),
            });
        }

        if (method === "prompts/get") {
            if (
                !isJsonRpcRecord(params) ||
                typeof params.name !== "string" ||
                params.name.trim().length === 0
            ) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    'Parameter "name" is required for prompts/get.',
                );
            }
            const rawPromptArgs = params.arguments;
            if (
                rawPromptArgs !== undefined &&
                !isJsonRpcRecord(rawPromptArgs)
            ) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    "Prompt arguments must be a JSON object.",
                );
            }
            const promptResult = getPromptByName(
                params.name,
                rawPromptArgs ?? {},
                effectiveScopes,
            );
            if (!promptResult.ok) {
                return errorJsonRpcResponse(
                    id,
                    promptResult.code,
                    promptResult.message,
                );
            }
            return okJsonRpcResponse(id, {
                description: promptResult.description,
                messages: promptResult.messages,
            });
        }

        if (method === "resources/list") {
            return okJsonRpcResponse(id, {
                resources: effectiveScopes.has("mcp:read")
                    ? RESOURCE_DEFINITIONS
                    : [],
            });
        }

        if (method === "resources/templates/list") {
            return okJsonRpcResponse(id, {
                resourceTemplates: effectiveScopes.has("mcp:read")
                    ? RESOURCE_TEMPLATE_DEFINITIONS
                    : [],
            });
        }

        if (method === "resources/read") {
            if (
                !isJsonRpcRecord(params) ||
                typeof params.uri !== "string" ||
                params.uri.trim().length === 0
            ) {
                return errorJsonRpcResponse(
                    id,
                    -32602,
                    'Parameter "uri" is required for resources/read.',
                );
            }
            if (!effectiveScopes.has("mcp:read")) {
                return errorJsonRpcResponse(
                    id,
                    -32001,
                    formatInsufficientToolScopeMessage("mcp:read"),
                );
            }
            const uri = params.uri.trim();
            try {
                const content = await withTrackedRequestSignal(
                    inFlight,
                    id,
                    [externalSignal, callSignal],
                    (sig) => readResourceUri(uri, backend, sig),
                );
                return okJsonRpcResponse(id, { contents: [content] });
            } catch (error) {
                if (error instanceof ResourceReadError) {
                    return errorJsonRpcResponse(id, error.code, error.message);
                }
                if (error instanceof SunchayConfigError) {
                    return errorJsonRpcResponse(id, -32000, error.message);
                }
                if (error instanceof SunchayRemoteError) {
                    return errorJsonRpcResponse(
                        id,
                        error.status === 404 ? -32002 : -32000,
                        error.message,
                    );
                }
                if (error instanceof Error) {
                    onDiagnostic?.(
                        `resources/read unexpected error: ${redactSecrets(error.message)}`,
                    );
                }
                return errorJsonRpcResponse(
                    id,
                    -32603,
                    "Internal MCP server error.",
                );
            }
        }

        return errorJsonRpcResponse(id, -32601, "Method not found.");
    };

    const handleMessage = async (
        message: unknown,
        signal?: AbortSignal,
    ): Promise<JsonRpcResponse | null> => {
        const envelope = parseJsonRpcEnvelope(message);
        if (envelope.kind === "error") return envelope.response;
        if (envelope.kind === "notification") {
            return handleNotification(envelope.method, envelope.params);
        }
        return handleRequest(
            envelope.id,
            envelope.method,
            envelope.params,
            signal,
        );
    };

    const handlePayload = async (
        payload: unknown,
        signal?: AbortSignal,
        maxBatchSize = MAX_JSON_RPC_BATCH_SIZE,
    ): Promise<JsonRpcPayloadOutcome> => {
        if (Array.isArray(payload)) {
            if (payload.length === 0) {
                return errorJsonRpcResponse(
                    null,
                    -32600,
                    "Invalid JSON-RPC 2.0 batch: array must not be empty.",
                );
            }
            if (payload.length > maxBatchSize) {
                return errorJsonRpcResponse(
                    null,
                    -32600,
                    `JSON-RPC batch exceeds maximum of ${maxBatchSize} messages.`,
                );
            }
            const batchResults = await runBoundedConcurrency(
                payload,
                MAX_BATCH_CONCURRENCY,
                (entry) => handleMessage(entry, signal),
            );
            const responses = batchResults.filter(
                (entry): entry is JsonRpcResponse => entry !== null,
            );
            return responses.length === 0 ? null : responses;
        }
        return handleMessage(payload, signal);
    };

    const handleRawLine = async (
        rawLine: string,
        signal?: AbortSignal,
    ): Promise<JsonRpcPayloadOutcome> => {
        let parsed: unknown;
        try {
            parsed = JSON.parse(rawLine);
        } catch {
            return errorJsonRpcResponse(
                null,
                -32700,
                "Parse error: invalid JSON.",
            );
        }
        return handlePayload(parsed, signal);
    };

    return { handleRawLine, handleMessage, handlePayload };
}
