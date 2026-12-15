import type {
    JsonRpcErrorObject,
    JsonRpcErrorResponse,
    JsonRpcId,
    JsonRpcResponse,
    JsonRpcSuccessResponse,
    McpPromptArgument,
    McpPromptDefinition,
    McpPromptMessage,
    McpProtocolVersion,
    McpResourceContent,
    McpResourceDefinition,
    McpResourceTemplateDefinition,
    McpScope,
    McpToolAnnotations,
    McpToolDefinition,
    McpToolResult,
} from "./mcp-types.js";

export type SunchayApiToken = string & {
    readonly __brand: "SunchayApiToken";
};

export type SunchayBaseUrl = string & {
    readonly __brand: "SunchayBaseUrl";
};

export type SourceId = string & {
    readonly __brand: "SourceId";
};

export type SunchayConfigErrorCode =
    | "MISSING_TOKEN"
    | "INVALID_TOKEN"
    | "INVALID_BASE_URL"
    | "INVALID_READ_ONLY";

export class SunchayConfigError extends Error {
    readonly code: SunchayConfigErrorCode;

    constructor(code: SunchayConfigErrorCode, message: string) {
        super(message);
        this.name = "SunchayConfigError";
        this.code = code;
    }
}

export class SunchayRemoteError extends Error {
    readonly status: number;
    readonly code: string;
    readonly retryable: boolean;

    constructor(params: {
        message: string;
        status: number;
        code: string;
        retryable: boolean;
    }) {
        super(params.message);
        this.name = "SunchayRemoteError";
        this.status = params.status;
        this.code = params.code;
        this.retryable = params.retryable;
    }
}

export interface SunchayMcpConfig {
    readonly baseUrl: SunchayBaseUrl;
    readonly token: SunchayApiToken;
    readonly readOnly: boolean;
    readonly requestTimeoutMs: number;
    readonly askTimeoutMs: number;
    readonly userAgent: string;
}

export type ConfigResolution =
    | { readonly kind: "ok"; readonly config: SunchayMcpConfig }
    | { readonly kind: "error"; readonly error: SunchayConfigError };

export type SearchMode = "hybrid" | "semantic" | "keyword";

export interface RetrievalFilters {
    topic?: string;
    contentType?: string;
    site?: string[];
    tags?: string[];
    createdAfter?: string;
    createdBefore?: string;
}

export interface SearchParams {
    query: string;
    mode?: SearchMode;
    limit?: number;
    offset?: number;
    filters?: RetrievalFilters;
    timeZone?: string;
}

export type ItemType =
    | "text"
    | "url"
    | "file"
    | "video"
    | "audio"
    | "image"
    | "screenshot";

export type ContentCategory =
    | "urls"
    | "twitter"
    | "files"
    | "articles"
    | "videos"
    | "images"
    | "notes"
    | "voice";

export type ItemSortDirection = "asc" | "desc";
export type ItemSortField = "updatedAt" | "createdAt" | "title" | "type";

export interface ListItemsParams {
    page?: number;
    limit?: number;
    search?: string;
    type?: ItemType[];
    category?: ContentCategory;
    tags?: string[];
    collectionId?: string;
    favorite?: boolean;
    sort?: ItemSortDirection;
    sortBy?: ItemSortField;
}

export interface GetSourceParams {
    readonly id: SourceId;
    readonly includeReadable: boolean;
    readonly includeTranscript: boolean;
}

export type SaveSourceParams =
    | {
          readonly kind: "url";
          readonly url: string;
          readonly title?: string;
          readonly description?: string;
          readonly note?: string;
          readonly tags?: string[];
          readonly clientMutationId?: string;
      }
    | {
          readonly kind: "note";
          readonly content: string;
          readonly title?: string;
          readonly description?: string;
          readonly note?: string;
          readonly tags?: string[];
          readonly clientMutationId?: string;
      };

export interface UpdateSourceParams {
    readonly id: SourceId;
    readonly title?: string;
    readonly description?: string;
    readonly content?: string;
    readonly note?: string;
    readonly tags?: string[];
}

export interface AskHistoryTurn {
    role: "user" | "assistant";
    content: string;
}

export interface AskParams {
    query: string;
    scopeItemIds?: SourceId[];
    threadId?: string;
    history?: AskHistoryTurn[];
}

export type ToolName =
    | "search_library"
    | "list_sources"
    | "list_collections"
    | "get_source"
    | "save_source"
    | "update_source"
    | "ask_library"
    | "get_account_status";

export type ValidatedToolCall =
    | { readonly name: "search_library"; readonly args: SearchParams }
    | { readonly name: "list_sources"; readonly args: ListItemsParams }
    | {
          readonly name: "list_collections";
          readonly args: Record<string, never>;
      }
    | { readonly name: "get_source"; readonly args: GetSourceParams }
    | { readonly name: "save_source"; readonly args: SaveSourceParams }
    | { readonly name: "update_source"; readonly args: UpdateSourceParams }
    | { readonly name: "ask_library"; readonly args: AskParams }
    | {
          readonly name: "get_account_status";
          readonly args: Record<string, never>;
      };

export type ValidatedResourceTarget =
    | { readonly kind: "recent"; readonly uri: "sunchay://library/recent" }
    | { readonly kind: "source"; readonly uri: string; readonly id: SourceId };

export interface SunchayMcpBackend {
    executeTool(
        call: ValidatedToolCall,
        signal?: AbortSignal,
    ): Promise<McpToolResult>;
    readResource(
        target: ValidatedResourceTarget,
        signal?: AbortSignal,
    ): Promise<McpResourceContent>;
}

export type {
    JsonRpcErrorObject,
    JsonRpcErrorResponse,
    JsonRpcId,
    JsonRpcResponse,
    JsonRpcSuccessResponse,
    McpPromptArgument,
    McpPromptDefinition,
    McpPromptMessage,
    McpProtocolVersion,
    McpResourceContent,
    McpResourceDefinition,
    McpResourceTemplateDefinition,
    McpScope,
    McpToolAnnotations,
    McpToolDefinition,
    McpToolResult,
};
