import { redactSecrets } from "./config.js";
import { TOOL_DEFINITIONS } from "./tool-definitions.js";
import { parseValidatedToolCall } from "./tool-parsers.js";
import {
    SunchayConfigError,
    SunchayRemoteError,
    type McpToolResult,
    type SunchayMcpBackend,
    type ToolName,
} from "./types.js";

export { TOOL_DEFINITIONS };

export function isKnownToolName(name: string): name is ToolName {
    return (
        name === "search_library" ||
        name === "list_sources" ||
        name === "list_collections" ||
        name === "get_source" ||
        name === "save_source" ||
        name === "update_source" ||
        name === "ask_library" ||
        name === "get_account_status"
    );
}

function failTool(message: string): McpToolResult {
    return {
        content: [{ type: "text", text: redactSecrets(message) }],
        isError: true,
    };
}

export async function executeToolCall(
    name: ToolName,
    args: Record<string, unknown>,
    backend: SunchayMcpBackend,
    signal?: AbortSignal,
    onDiagnostic?: (message: string) => void,
): Promise<McpToolResult> {
    const parsed = parseValidatedToolCall(name, args);
    if (!parsed.ok) {
        return failTool(parsed.error);
    }

    try {
        const result = await backend.executeTool(parsed.value, signal);
        return {
            ...result,
            content: result.content.map((entry) => ({
                type: "text" as const,
                text: result.isError ? redactSecrets(entry.text) : entry.text,
            })),
        };
    } catch (error) {
        if (
            error instanceof SunchayConfigError ||
            error instanceof SunchayRemoteError
        ) {
            return failTool(error.message);
        }
        if (error instanceof Error) {
            onDiagnostic?.(
                `tools/call (${name}) unexpected error: ${redactSecrets(error.message)}`,
            );
        }
        return failTool("Unexpected MCP tool execution error.");
    }
}
