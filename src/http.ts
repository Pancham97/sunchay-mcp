import {
    MAX_JSON_RPC_BATCH_SIZE,
    READ_ONLY_MCP_SCOPES,
    SUPPORTED_MCP_PROTOCOL_VERSIONS,
    isSupportedMcpProtocolVersion,
} from "./protocol.js";
import { createSunchayMcpServer } from "./server.js";
import type { McpScope, SunchayMcpBackend } from "./types.js";

const DEFAULT_MAX_BODY_BYTES = 262_144;
const DEFAULT_HTTP_SCOPES: ReadonlySet<McpScope> = new Set(
    READ_ONLY_MCP_SCOPES,
);
const NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
} as const;

function jsonRpcHttpError(
    status: number,
    code: number,
    message: string,
    extraHeaders?: Record<string, string>,
): Response {
    return Response.json(
        {
            jsonrpc: "2.0",
            id: null,
            error: { code, message },
        },
        {
            status,
            headers: { ...NO_STORE_HEADERS, ...extraHeaders },
        },
    );
}

function sanitizeReflectedHeaderToken(raw: string): string {
    return raw.replace(/[^\x20-\x7e]/g, "").slice(0, 32);
}

function isOriginAllowed(
    originHeader: string,
    allowedOrigins: ReadonlySet<string> | ((origin: string) => boolean),
): boolean {
    const trimmed = originHeader.trim();
    if (!trimmed || trimmed.length > 512) {
        return false;
    }
    let normalized: string;
    try {
        normalized = new URL(trimmed).origin;
    } catch {
        return false;
    }
    if (typeof allowedOrigins === "function") {
        return allowedOrigins(normalized);
    }
    return allowedOrigins.has(normalized);
}

async function readBodyWithinLimit(
    request: Request,
    maxBytes: number,
): Promise<
    { ok: true; text: string } | { ok: false; status: 413; message: string }
> {
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader !== null && contentLengthHeader.trim() !== "") {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxBytes) {
            return {
                ok: false,
                status: 413,
                message: `Payload Too Large: request body exceeds ${maxBytes} bytes.`,
            };
        }
    }

    if (!request.body) {
        return { ok: true, text: "" };
    }

    const reader = request.body.getReader();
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
                return {
                    ok: false,
                    status: 413,
                    message: `Payload Too Large: request body exceeds ${maxBytes} bytes.`,
                };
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

export async function handleMcpStreamableHttpRequest(
    request: Request,
    options: {
        backend: SunchayMcpBackend;
        grantedScopes?: ReadonlySet<McpScope>;
        allowedOrigins?: ReadonlySet<string> | ((origin: string) => boolean);
        onDiagnostic?: (message: string) => void;
        maxBodyBytes?: number;
        maxBatchSize?: number;
    },
): Promise<Response> {
    if (options.allowedOrigins !== undefined) {
        const originHeader = request.headers.get("origin");
        if (
            originHeader !== null &&
            !isOriginAllowed(originHeader, options.allowedOrigins)
        ) {
            return jsonRpcHttpError(
                403,
                -32600,
                "Forbidden: Origin is not allowed.",
            );
        }
    }

    if (request.method.toUpperCase() !== "POST") {
        return jsonRpcHttpError(
            405,
            -32600,
            "Method Not Allowed: POST required for MCP Streamable HTTP.",
            { Allow: "POST" },
        );
    }

    const rawProtocolHeader = request.headers.get("mcp-protocol-version");
    if (rawProtocolHeader !== null) {
        const trimmedVersion = rawProtocolHeader.trim();
        if (
            trimmedVersion.length > 0 &&
            !isSupportedMcpProtocolVersion(trimmedVersion)
        ) {
            const safeVersion = sanitizeReflectedHeaderToken(trimmedVersion);
            return jsonRpcHttpError(
                400,
                -32600,
                `Unsupported MCP-Protocol-Version "${safeVersion}". Supported versions: ${SUPPORTED_MCP_PROTOCOL_VERSIONS.join(", ")}.`,
            );
        }
    }

    const contentType =
        request.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("application/json")) {
        return jsonRpcHttpError(
            415,
            -32600,
            "Unsupported Media Type: Content-Type must include application/json.",
        );
    }

    const maxBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    const bodyResult = await readBodyWithinLimit(request, maxBytes);
    if (!bodyResult.ok) {
        return jsonRpcHttpError(bodyResult.status, -32600, bodyResult.message);
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(bodyResult.text);
    } catch {
        return jsonRpcHttpError(400, -32700, "Parse error: invalid JSON.");
    }

    const maxBatchSize = options.maxBatchSize ?? MAX_JSON_RPC_BATCH_SIZE;
    if (
        Array.isArray(parsed) &&
        (parsed.length === 0 || parsed.length > maxBatchSize)
    ) {
        const message =
            parsed.length === 0
                ? "Invalid JSON-RPC 2.0 batch: array must not be empty."
                : `JSON-RPC batch exceeds maximum of ${maxBatchSize} messages.`;
        return jsonRpcHttpError(400, -32600, message);
    }

    const server = createSunchayMcpServer({
        backend: options.backend,
        grantedScopes: options.grantedScopes ?? DEFAULT_HTTP_SCOPES,
        externalSignal: request.signal,
        ...(options.onDiagnostic !== undefined
            ? { onDiagnostic: options.onDiagnostic }
            : {}),
    });

    const outcome = await server.handlePayload(
        parsed,
        request.signal,
        maxBatchSize,
    );
    if (outcome === null) {
        return new Response(null, { status: 202, headers: NO_STORE_HEADERS });
    }
    return Response.json(outcome, {
        status: 200,
        headers: NO_STORE_HEADERS,
    });
}
