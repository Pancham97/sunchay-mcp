export type McpProtocolVersion =
    | "2025-11-25"
    | "2025-06-18"
    | "2025-03-26"
    | "2024-11-05";

export type McpScope = "mcp:read" | "mcp:write";

export type JsonRpcId = string | number | null;

export interface JsonRpcErrorObject {
    code: number;
    message: string;
    data?: unknown;
}

export interface JsonRpcSuccessResponse {
    jsonrpc: "2.0";
    id: JsonRpcId;
    result: unknown;
}

export interface JsonRpcErrorResponse {
    jsonrpc: "2.0";
    id: JsonRpcId;
    error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpToolAnnotations {
    title?: string;
    readOnlyHint: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
}

export interface McpToolDefinition {
    name: string;
    title?: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations: McpToolAnnotations;
}

export interface McpToolResult {
    content: ReadonlyArray<{ type: "text"; text: string }>;
    isError?: boolean;
}

export interface McpResourceDefinition {
    uri: string;
    name: string;
    description: string;
    mimeType: string;
}

export interface McpResourceTemplateDefinition {
    uriTemplate: string;
    name: string;
    description: string;
    mimeType: string;
}

export interface McpResourceContent {
    uri: string;
    mimeType: string;
    text: string;
}

export interface McpPromptArgument {
    name: string;
    description: string;
    required?: boolean;
}

export interface McpPromptDefinition {
    name: string;
    title: string;
    description: string;
    arguments?: ReadonlyArray<McpPromptArgument>;
}

export interface McpPromptMessage {
    role: "user" | "assistant";
    content: {
        type: "text";
        text: string;
    };
}
