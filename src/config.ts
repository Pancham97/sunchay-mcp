import {
    SunchayConfigError,
    type ConfigResolution,
    type SourceId,
    type SunchayApiToken,
    type SunchayBaseUrl,
    type SunchayMcpConfig,
} from "./types.js";

export const DEFAULT_SUNCHAY_BASE_URL = "https://sunchay.com";
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_ASK_TIMEOUT_MS = 60_000;
export const MCP_PACKAGE_NAME = "@sunchay/mcp";
export const MCP_PACKAGE_VERSION = "1.2.0";
export const MCP_USER_AGENT = `${MCP_PACKAGE_NAME}/${MCP_PACKAGE_VERSION}`;

const TOKEN_FORMAT_PATTERN = /^sunchay_ext_[a-f0-9]{64}$/;
const EXT_TOKEN_REDACT_PATTERN = /sunchay_ext_[a-z0-9_-]+/gi;
const OAUTH_TOKEN_REDACT_PATTERN = /sunchay_(?:at|rt|ac|cid)\.[a-z0-9._-]+/gi;
const BEARER_HEADER_REDACT_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const TRUTHY_READ_ONLY = new Set(["1", "true", "yes"]);
const FALSY_READ_ONLY = new Set(["0", "false", "no", ""]);

export function hasAsciiControlChar(text: string): boolean {
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code <= 31 || code === 127) {
            return true;
        }
    }
    return false;
}

export function redactSecrets(text: string, token?: string): string {
    let sanitized = text
        .replace(EXT_TOKEN_REDACT_PATTERN, "[REDACTED]")
        .replace(OAUTH_TOKEN_REDACT_PATTERN, "[REDACTED]")
        .replace(BEARER_HEADER_REDACT_PATTERN, "Bearer [REDACTED]");
    if (token && token.length > 0) {
        sanitized = sanitized.split(token).join("[REDACTED]");
        const encoded = encodeURIComponent(token);
        if (encoded !== token) {
            sanitized = sanitized.split(encoded).join("[REDACTED]");
        }
    }
    return sanitized;
}

export function parseReadOnlyFlag(rawValue?: string): boolean {
    if (rawValue === undefined) {
        return false;
    }
    const normalized = rawValue.trim().toLowerCase();
    if (TRUTHY_READ_ONLY.has(normalized)) {
        return true;
    }
    if (FALSY_READ_ONLY.has(normalized)) {
        return false;
    }
    throw new SunchayConfigError(
        "INVALID_READ_ONLY",
        'SUNCHAY_READ_ONLY must be "true" ("1") or "false" ("0").',
    );
}

export function parseBaseUrl(rawBaseUrl?: string): SunchayBaseUrl {
    const candidate = (rawBaseUrl ?? DEFAULT_SUNCHAY_BASE_URL).trim();
    if (!candidate) {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL must not be empty.",
        );
    }
    if (hasAsciiControlChar(candidate)) {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL contains invalid control characters.",
        );
    }

    let parsed: URL;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL must be a valid URL (for example https://sunchay.com).",
        );
    }

    if (parsed.username || parsed.password) {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL must not contain embedded username or password credentials.",
        );
    }

    if (
        parsed.search ||
        parsed.hash ||
        candidate.includes("?") ||
        candidate.includes("#")
    ) {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL must not contain query parameters or hash fragments.",
        );
    }

    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol === "http:") {
        if (!LOCALHOST_HOSTS.has(hostname)) {
            throw new SunchayConfigError(
                "INVALID_BASE_URL",
                "SUNCHAY_BASE_URL must use https:// (http:// is allowed only for localhost, 127.0.0.1, or ::1).",
            );
        }
    } else if (parsed.protocol !== "https:") {
        throw new SunchayConfigError(
            "INVALID_BASE_URL",
            "SUNCHAY_BASE_URL must use https:// (or http:// on localhost).",
        );
    }

    const normalized = parsed.toString().replace(/\/+$/, "");
    return normalized as SunchayBaseUrl;
}

export function parseApiToken(
    rawToken: string | undefined,
    baseUrl: string,
): SunchayApiToken {
    const token = rawToken?.trim() ?? "";
    if (!token) {
        throw new SunchayConfigError(
            "MISSING_TOKEN",
            `Missing SUNCHAY_API_TOKEN. Generate a personal MCP token at ${baseUrl}/connectors/mcp and set SUNCHAY_API_TOKEN in your MCP client config.`,
        );
    }

    if (!TOKEN_FORMAT_PATTERN.test(token)) {
        throw new SunchayConfigError(
            "INVALID_TOKEN",
            `Invalid SUNCHAY_API_TOKEN format. Expected sunchay_ext_<64-hex>. Create a valid token at ${baseUrl}/connectors/mcp.`,
        );
    }

    return token as SunchayApiToken;
}

export function parseSourceId(rawId: string): SourceId | null {
    const trimmed = rawId.trim();
    if (
        !trimmed ||
        trimmed === "." ||
        trimmed.length > 255 ||
        hasAsciiControlChar(trimmed) ||
        /\s/.test(trimmed) ||
        trimmed.includes("/") ||
        trimmed.includes("\\") ||
        trimmed.includes("?") ||
        trimmed.includes("#") ||
        trimmed.includes("%") ||
        trimmed.includes("..")
    ) {
        return null;
    }
    return trimmed as SourceId;
}

export function parseSunchayConfig(
    env: Record<string, string | undefined> = process.env,
): SunchayMcpConfig {
    const baseUrl = parseBaseUrl(env.SUNCHAY_BASE_URL);
    const readOnly = parseReadOnlyFlag(env.SUNCHAY_READ_ONLY);
    const token = parseApiToken(env.SUNCHAY_API_TOKEN, baseUrl);

    return {
        baseUrl,
        token,
        readOnly,
        requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
        askTimeoutMs: DEFAULT_ASK_TIMEOUT_MS,
        userAgent: MCP_USER_AGENT,
    };
}

export function resolveRuntimeConfig(
    env: Record<string, string | undefined> = process.env,
): ConfigResolution {
    try {
        return { kind: "ok", config: parseSunchayConfig(env) };
    } catch (error) {
        if (error instanceof SunchayConfigError) {
            return { kind: "error", error };
        }
        return {
            kind: "error",
            error: new SunchayConfigError(
                "INVALID_BASE_URL",
                redactSecrets(
                    error instanceof Error
                        ? error.message
                        : "Invalid Sunchay MCP configuration.",
                    env.SUNCHAY_API_TOKEN,
                ),
            ),
        };
    }
}
