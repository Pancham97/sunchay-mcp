import { parseSourceId } from "./config.js";
import type {
    McpResourceContent,
    McpResourceDefinition,
    McpResourceTemplateDefinition,
    SunchayMcpBackend,
    ValidatedResourceTarget,
} from "./types.js";

const RECENT_LIBRARY_URI = "sunchay://library/recent";
const SOURCE_URI_TEMPLATE = "sunchay://sources/{id}";
const SOURCE_URI_PREFIX = "sunchay://sources/";
const MAX_RESOURCE_URI_LENGTH = 512;

export const RESOURCE_DEFINITIONS: ReadonlyArray<McpResourceDefinition> = [
    {
        uri: RECENT_LIBRARY_URI,
        name: "Recent Library Sources",
        description:
            "Most recently updated non-private Sources saved in your Sunchay Library.",
        mimeType: "application/json",
    },
];

export const RESOURCE_TEMPLATE_DEFINITIONS: ReadonlyArray<McpResourceTemplateDefinition> =
    [
        {
            uriTemplate: SOURCE_URI_TEMPLATE,
            name: "Library Source",
            description:
                "Full Markdown view of a saved Sunchay Source including readable content, notes, highlights, and transcripts.",
            mimeType: "text/markdown",
        },
    ];

export class ResourceReadError extends Error {
    readonly code: number;

    constructor(code: number, message: string) {
        super(message);
        this.name = "ResourceReadError";
        this.code = code;
    }
}

export function parseResourceUri(uri: string): ValidatedResourceTarget {
    if (uri.length > MAX_RESOURCE_URI_LENGTH) {
        throw new ResourceReadError(-32602, "Resource URI exceeds maximum length.");
    }
    if (uri === RECENT_LIBRARY_URI) {
        return { kind: "recent", uri: RECENT_LIBRARY_URI };
    }

    if (uri.startsWith(SOURCE_URI_PREFIX)) {
        const rawSegment = uri.slice(SOURCE_URI_PREFIX.length);
        if (
            !rawSegment ||
            rawSegment.includes("/") ||
            rawSegment.includes("?") ||
            rawSegment.includes("#")
        ) {
            throw new ResourceReadError(-32602, "Invalid source URI path.");
        }
        let decodedId: string;
        try {
            decodedId = decodeURIComponent(rawSegment);
        } catch {
            throw new ResourceReadError(
                -32602,
                "Malformed source ID encoding.",
            );
        }
        const sourceId = parseSourceId(decodedId);
        if (!sourceId) {
            throw new ResourceReadError(
                -32602,
                "Invalid source ID in resource URI.",
            );
        }
        return { kind: "source", uri, id: sourceId };
    }

    throw new ResourceReadError(-32002, "Resource not found.");
}

export async function readResourceUri(
    uri: string,
    backend: SunchayMcpBackend,
    signal?: AbortSignal,
): Promise<McpResourceContent> {
    const target = parseResourceUri(uri);
    return backend.readResource(target, signal);
}
