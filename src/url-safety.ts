import net from "node:net";

import type { ParseResult } from "./arg-validation.js";
import { hasAsciiControlChar } from "./config.js";

const MAX_URL_LENGTH = 4096;
const RESERVED_HOST_SUFFIXES = [
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
];

function isPrivateOrReservedIpv4Octets(
    a: number,
    b: number,
    c: number,
): boolean {
    if (a === 0 || a === 10 || a === 127 || a >= 224) {
        return true;
    }
    if (a === 100 && b >= 64 && b <= 127) {
        return true;
    }
    if (a === 169 && b === 254) {
        return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
        return true;
    }
    if (a === 192 && b === 0 && (c === 0 || c === 2)) {
        return true;
    }
    if (a === 192 && b === 168) {
        return true;
    }
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) {
        return true;
    }
    if (a === 203 && b === 0 && c === 113) {
        return true;
    }
    return false;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
    const parts = ip.split(".");
    if (parts.length !== 4) {
        return true;
    }
    const octets = parts.map((p) => Number(p));
    if (
        octets.some(
            (n) => !Number.isInteger(n) || n < 0 || n > 255,
        )
    ) {
        return true;
    }
    return isPrivateOrReservedIpv4Octets(
        octets[0] ?? 0,
        octets[1] ?? 0,
        octets[2] ?? 0,
    );
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
    const bare = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
    if (bare.includes("%")) {
        return true;
    }
    if (bare === "::" || bare === "::1") {
        return true;
    }
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(bare);
    if (mappedHex) {
        const hi = parseInt(mappedHex[1] ?? "0", 16);
        const lo = parseInt(mappedHex[2] ?? "0", 16);
        return isPrivateOrReservedIpv4Octets(
            (hi >> 8) & 0xff,
            hi & 0xff,
            (lo >> 8) & 0xff,
        );
    }
    const mappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare);
    if (mappedDotted && mappedDotted[1]) {
        return isPrivateOrReservedIpv4(mappedDotted[1]);
    }
    if (
        bare.startsWith("fc") ||
        bare.startsWith("fd") ||
        bare.startsWith("ff") ||
        /^fe[89ab]/.test(bare) ||
        bare.startsWith("2001:db8:") ||
        bare.startsWith("100::")
    ) {
        return true;
    }
    return false;
}

function isRestrictedTargetHostname(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/\.+$/, "");
    if (!normalized) {
        return true;
    }
    if (normalized.startsWith("[") && normalized.endsWith("]")) {
        const inner = normalized.slice(1, -1);
        if (net.isIP(inner) !== 6) {
            return true;
        }
        return isPrivateOrReservedIpv6(inner);
    }
    const ipVersion = net.isIP(normalized);
    if (ipVersion === 4) {
        return isPrivateOrReservedIpv4(normalized);
    }
    if (ipVersion === 6) {
        return isPrivateOrReservedIpv6(normalized);
    }
    if (
        normalized === "localhost" ||
        !normalized.includes(".") ||
        RESERVED_HOST_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
    ) {
        return true;
    }
    return false;
}

function hasUrlAuthorityUserinfo(rawUrl: string, parsed: URL): boolean {
    if (parsed.username !== "" || parsed.password !== "") {
        return true;
    }
    const authority =
        rawUrl
            .replace(/[\t\r\n]/g, "")
            .replace(/^https?:[/\\]*/i, "")
            .split(/[/?#\\]/, 1)[0] ?? "";
    return authority.includes("@");
}

export function parsePublicHttpUrl(raw: unknown): ParseResult<string> {
    if (typeof raw !== "string") {
        return { ok: false, error: 'Parameter "url" must be a string.' };
    }
    if (raw.length > MAX_URL_LENGTH) {
        return {
            ok: false,
            error: `Parameter "url" must be 1 to ${MAX_URL_LENGTH} characters.`,
        };
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) {
        return {
            ok: false,
            error: `Parameter "url" must be 1 to ${MAX_URL_LENGTH} characters.`,
        };
    }
    if (hasAsciiControlChar(trimmed)) {
        return {
            ok: false,
            error: 'Parameter "url" contains invalid control characters.',
        };
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return {
            ok: false,
            error: 'Parameter "url" must be a valid http or https URL.',
        };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return {
            ok: false,
            error: 'Parameter "url" must use http:// or https://.',
        };
    }
    if (hasUrlAuthorityUserinfo(trimmed, parsed)) {
        return {
            ok: false,
            error: 'Parameter "url" must not contain embedded credentials.',
        };
    }
    if (isRestrictedTargetHostname(parsed.hostname)) {
        return {
            ok: false,
            error: 'Parameter "url" must target a public internet host (loopback, private, and link-local hosts are not allowed).',
        };
    }
    return { ok: true, value: trimmed };
}
