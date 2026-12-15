import { findUnknownArgs } from "./arg-validation.js";
import {
    ALL_MCP_SCOPES,
    formatInsufficientToolScopeMessage,
} from "./protocol.js";
import type {
    McpPromptDefinition,
    McpPromptMessage,
    McpScope,
} from "./types.js";

const MAX_PROMPT_TOPIC_LENGTH = 1000;
const PROMPT_ALLOWED_KEYS = new Set(["topic"]);

const GROUND_IN_LIBRARY_PROMPT: McpPromptDefinition = {
    name: "ground-in-library",
    title: "Ground in Sunchay Library",
    description:
        "Search and synthesize saved bookmarks, articles, PDFs, highlights, and notes before answering a topic.",
    arguments: [
        {
            name: "topic",
            description:
                "Topic or question to ground in saved bookmarks, articles, PDFs, and notes",
            required: true,
        },
    ],
};

const SAVE_SESSION_TAKEAWAYS_PROMPT: McpPromptDefinition = {
    name: "save-session-takeaways",
    title: "Save Session Takeaways to Sunchay",
    description:
        "Distill key decisions, links, and takeaways from the current conversation into a Markdown note and save it to Sunchay.",
    arguments: [
        {
            name: "topic",
            description: "Optional title or focus for the note",
            required: false,
        },
    ],
};

export const PROMPT_DEFINITIONS: ReadonlyArray<McpPromptDefinition> = [
    GROUND_IN_LIBRARY_PROMPT,
    SAVE_SESSION_TAKEAWAYS_PROMPT,
];

const REQUIRED_PROMPT_SCOPE: Readonly<Record<string, McpScope>> = {
    "ground-in-library": "mcp:read",
    "save-session-takeaways": "mcp:write",
};

export function filterPromptsByScopes(
    scopes: ReadonlySet<McpScope>,
): McpPromptDefinition[] {
    return PROMPT_DEFINITIONS.filter((p) =>
        scopes.has(REQUIRED_PROMPT_SCOPE[p.name] ?? "mcp:write"),
    );
}

export type PromptLookupResult =
    | {
          readonly ok: true;
          readonly description: string;
          readonly messages: ReadonlyArray<McpPromptMessage>;
      }
    | {
          readonly ok: false;
          readonly code: -32602 | -32001;
          readonly message: string;
      };

const DEFAULT_PROMPT_SCOPES: ReadonlySet<McpScope> = new Set(ALL_MCP_SCOPES);

export function getPromptByName(
    name: string,
    args: Record<string, unknown>,
    scopes: ReadonlySet<McpScope> = DEFAULT_PROMPT_SCOPES,
): PromptLookupResult {
    if (name !== "ground-in-library" && name !== "save-session-takeaways") {
        return { ok: false, code: -32602, message: `Unknown prompt: ${name}.` };
    }
    const requiredScope = REQUIRED_PROMPT_SCOPE[name] ?? "mcp:write";
    if (!scopes.has(requiredScope)) {
        return {
            ok: false,
            code: -32001,
            message: formatInsufficientToolScopeMessage(requiredScope),
        };
    }
    const unknownErr = findUnknownArgs(args, PROMPT_ALLOWED_KEYS);
    if (unknownErr) {
        return {
            ok: false,
            code: -32602,
            message: `Unknown argument for ${name}.`,
        };
    }
    const rawTopic = args.topic;
    if (
        typeof rawTopic === "string" &&
        rawTopic.length > MAX_PROMPT_TOPIC_LENGTH
    ) {
        return {
            ok: false,
            code: -32602,
            message: `Prompt argument "topic" must be at most ${MAX_PROMPT_TOPIC_LENGTH} characters.`,
        };
    }
    if (name === "ground-in-library") {
        if (typeof rawTopic !== "string" || rawTopic.trim().length === 0) {
            return {
                ok: false,
                code: -32602,
                message:
                    'Missing required prompt argument "topic" for ground-in-library.',
            };
        }
        const topic = rawTopic.trim();
        return {
            ok: true,
            description: GROUND_IN_LIBRARY_PROMPT.description,
            messages: [
                {
                    role: "user",
                    content: {
                        type: "text",
                        text: `Ground your response on "${topic}" in my saved Sunchay Library. Run search_library and ask_library for "${topic}", hydrate the strongest matching Sources with get_source to inspect full readable text, highlights, notes, and transcripts, and synthesize an answer grounded in my saved context with clickable links (the Source's original URL or https://sunchay.com/item/<id>) rather than bare item IDs.`,
                    },
                },
            ],
        };
    }
    if (rawTopic !== undefined && typeof rawTopic !== "string") {
        return {
            ok: false,
            code: -32602,
            message: 'Prompt argument "topic" must be a string.',
        };
    }
    const focus =
        typeof rawTopic === "string" && rawTopic.trim().length > 0
            ? rawTopic.trim()
            : null;
    const instruction = focus
        ? `Distill the key decisions, links, open questions, and takeaways from our current conversation about "${focus}" into clean Markdown, linking any referenced Sunchay Sources as [Title](/item/<id>) instead of bare item IDs, and save it to my Sunchay Library via save_source with content, a clear title focused on "${focus}", and relevant tags.`
        : "Distill the key decisions, links, open questions, and takeaways from our current conversation into clean Markdown, linking any referenced Sunchay Sources as [Title](/item/<id>) instead of bare item IDs, and save it to my Sunchay Library via save_source with content, a descriptive title, and relevant tags.";
    return {
        ok: true,
        description: SAVE_SESSION_TAKEAWAYS_PROMPT.description,
        messages: [
            { role: "user", content: { type: "text", text: instruction } },
        ],
    };
}
