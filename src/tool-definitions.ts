import type { McpToolDefinition } from "./types.js";

export const TOOL_DEFINITIONS: ReadonlyArray<McpToolDefinition> = [
    {
        name: "search_library",
        title: "Search Sunchay Library",
        description:
            'Proactively search the user\'s saved Sunchay Library (bookmarks, read-later articles, PDFs, highlights, and notes) by meaning or keyword. Call this automatically whenever the user references something they read, bookmarked, or noted earlier, or when prior saved research could ground your answer, even if Sunchay is not named. Supports operators (site:, type:, tag:, after:, before:, "exact").',
        annotations: {
            title: "Search Sunchay Library",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["query"],
            properties: {
                query: { type: "string", minLength: 1, maxLength: 1000 },
                mode: {
                    type: "string",
                    enum: ["hybrid", "semantic", "keyword"],
                    default: "hybrid",
                },
                limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: 50,
                    default: 10,
                },
                offset: {
                    type: "integer",
                    minimum: 0,
                    maximum: 100000,
                    default: 0,
                },
                timeZone: { type: "string", minLength: 1, maxLength: 128 },
                filters: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                        topic: { type: "string", maxLength: 255 },
                        contentType: { type: "string", maxLength: 100 },
                        site: {
                            type: "array",
                            maxItems: 25,
                            items: {
                                type: "string",
                                minLength: 1,
                                maxLength: 255,
                            },
                        },
                        tags: {
                            type: "array",
                            maxItems: 50,
                            items: {
                                type: "string",
                                minLength: 1,
                                maxLength: 100,
                            },
                        },
                        createdAfter: { type: "string", maxLength: 64 },
                        createdBefore: { type: "string", maxLength: 64 },
                    },
                },
            },
        },
    },
    {
        name: "list_sources",
        title: "List Saved Sources",
        description:
            "Browse recent or filtered items in the user's personal library (bookmarks, read-later articles, notes, PDFs, images, voice memos). Call automatically when the user asks what they saved, read, or bookmarked recently.",
        annotations: {
            title: "List Saved Sources",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            properties: {
                page: {
                    type: "integer",
                    minimum: 1,
                    maximum: 100000,
                    default: 1,
                },
                limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: 50,
                    default: 20,
                },
                search: { type: "string", maxLength: 1000 },
                type: {
                    type: "array",
                    maxItems: 7,
                    items: {
                        type: "string",
                        enum: [
                            "text",
                            "url",
                            "file",
                            "video",
                            "audio",
                            "image",
                            "screenshot",
                        ],
                    },
                },
                category: {
                    type: "string",
                    enum: [
                        "urls",
                        "twitter",
                        "files",
                        "articles",
                        "videos",
                        "images",
                        "notes",
                        "voice",
                    ],
                },
                tags: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string", minLength: 1, maxLength: 100 },
                },
                collectionId: { type: "string", maxLength: 255 },
                favorite: { type: "boolean" },
                sort: {
                    type: "string",
                    enum: ["asc", "desc"],
                    default: "desc",
                },
                sortBy: {
                    type: "string",
                    enum: ["updatedAt", "createdAt", "title", "type"],
                    default: "updatedAt",
                },
            },
        },
    },
    {
        name: "get_source",
        title: "Get Saved Source",
        description:
            "Fetch the full readable text, AI summary, user notes, highlights, and video/audio transcript for a saved Sunchay Source by ID. Call after search_library or list_sources to inspect full source details.",
        annotations: {
            title: "Get Saved Source",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["id"],
            properties: {
                id: { type: "string", minLength: 1, maxLength: 255 },
                includeReadable: { type: "boolean", default: true },
                includeTranscript: { type: "boolean", default: true },
            },
        },
    },
    {
        name: "list_collections",
        title: "List Sunchay Collections",
        description:
            "List the user's manual Sunchay collections with their IDs and item counts. Call this before filtering list_sources by collectionId.",
        annotations: {
            title: "List Sunchay Collections",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            properties: {},
        },
    },
    {
        name: "save_source",
        title: "Save to Sunchay Library",
        description:
            "Save a URL (article, bookmark, PDF, webpage) or a Markdown note/research takeaway into the user's Sunchay Library. Call automatically whenever the user asks to save, bookmark, remember for later, add to reading list, or archive a link, synthesis, or decision note, even without naming Sunchay. Provide either url or content (never both). When referencing other Sunchay Sources inside Markdown content or notes, link them as [Title](/item/<id>) instead of bare item IDs. Re-saving an existing URL bumps it and updates note without overwriting title, description, or tags.",
        annotations: {
            title: "Save to Sunchay Library",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            properties: {
                url: { type: "string", minLength: 1, maxLength: 4096 },
                content: { type: "string", minLength: 1, maxLength: 100000 },
                title: { type: "string", minLength: 1, maxLength: 500 },
                description: { type: "string", maxLength: 2000 },
                note: { type: "string", maxLength: 10000 },
                tags: {
                    type: "array",
                    items: { type: "string", minLength: 1, maxLength: 100 },
                    maxItems: 50,
                },
                clientMutationId: {
                    type: "string",
                    minLength: 8,
                    maxLength: 128,
                    pattern: "^[\\w.:-]{8,128}$",
                },
            },
        },
    },
    {
        name: "update_source",
        title: "Update Sunchay Source",
        description:
            "Partially update an existing Sunchay Source (title, description, Markdown content, user note, or tags) by ID. Use this instead of save_source when revising an existing note or updating tags/notes on a saved item. When referencing other Sunchay Sources inside Markdown content or notes, link them as [Title](/item/<id>) instead of bare item IDs.",
        annotations: {
            title: "Update Sunchay Source",
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["id"],
            properties: {
                id: { type: "string", minLength: 1, maxLength: 255 },
                title: { type: "string", minLength: 1, maxLength: 500 },
                description: { type: "string", maxLength: 2000 },
                content: { type: "string", minLength: 1, maxLength: 100000 },
                note: { type: "string", maxLength: 10000 },
                tags: {
                    type: "array",
                    items: { type: "string", minLength: 1, maxLength: 100 },
                    maxItems: 50,
                },
            },
        },
    },
    {
        name: "ask_library",
        title: "Ask Sunchay Library",
        description:
            "Synthesize a cited answer strictly from the user's saved Sunchay Library (bookmarks, articles, PDFs, highlights, and notes) with inline [1] references. Call automatically when the user asks a multi-source question over their saved reading, research, or personal knowledge base.",
        annotations: {
            title: "Ask Sunchay Library",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            required: ["query"],
            properties: {
                query: { type: "string", minLength: 1, maxLength: 4000 },
                scopeItemIds: {
                    type: "array",
                    items: { type: "string", minLength: 1, maxLength: 255 },
                    minItems: 1,
                    maxItems: 100,
                },
                threadId: { type: "string", pattern: "^[\\w-]{1,128}$" },
                history: {
                    type: "array",
                    maxItems: 24,
                    items: {
                        type: "object",
                        additionalProperties: false,
                        required: ["role", "content"],
                        properties: {
                            role: {
                                type: "string",
                                enum: ["user", "assistant"],
                            },
                            content: {
                                type: "string",
                                minLength: 1,
                                maxLength: 8000,
                            },
                        },
                    },
                },
            },
        },
    },
    {
        name: "get_account_status",
        title: "Get Sunchay Account Status",
        description:
            "Check the authenticated Sunchay account plan tier and remaining Source and Cited Ask quotas.",
        annotations: {
            title: "Get Sunchay Account Status",
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: "object",
            additionalProperties: false,
            properties: {},
        },
    },
];
