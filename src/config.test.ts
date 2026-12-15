import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    DEFAULT_SUNCHAY_BASE_URL,
    MCP_PACKAGE_NAME,
    MCP_PACKAGE_VERSION,
    MCP_USER_AGENT,
    parseApiToken,
    parseBaseUrl,
    parseReadOnlyFlag,
    parseSourceId,
    parseSunchayConfig,
    redactSecrets,
    resolveRuntimeConfig,
    SunchayConfigError,
} from "./index.js";

const VALID_TOKEN = `sunchay_ext_${"a1b2c3d4".repeat(8)}`;

describe("config validation and secret redaction", () => {
    it("enforces HTTPS outside localhost and rejects credentials, query, hash, and control chars", () => {
        assert.equal(parseBaseUrl(undefined), DEFAULT_SUNCHAY_BASE_URL);
        assert.equal(parseBaseUrl("https://sunchay.com///"), "https://sunchay.com");
        assert.equal(parseBaseUrl("http://localhost:5173/"), "http://localhost:5173");
        assert.equal(parseBaseUrl("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
        assert.equal(parseBaseUrl("http://[::1]:4000"), "http://[::1]:4000");

        for (const badUrl of [
            "",
            "   ",
            "not-a-url",
            "http://sunchay.com",
            "ftp://sunchay.com",
            "https://user:pass@sunchay.com",
            "https://sunchay.com?foo=1",
            "https://sunchay.com#frag",
            "https://sunchay.com/\u0000bad",
        ]) {
            assert.throws(
                () => parseBaseUrl(badUrl),
                (err: unknown) =>
                    err instanceof SunchayConfigError &&
                    err.code === "INVALID_BASE_URL",
            );
        }
    });

    it("validates SUNCHAY_API_TOKEN and fails closed on invalid SUNCHAY_READ_ONLY", () => {
        assert.equal(parseApiToken(`  ${VALID_TOKEN}  `, "https://sunchay.com"), VALID_TOKEN);
        assert.throws(
            () => parseApiToken("", "https://sunchay.com"),
            (err: unknown) =>
                err instanceof SunchayConfigError && err.code === "MISSING_TOKEN",
        );
        assert.throws(
            () => parseApiToken("sunchay_ext_short", "https://sunchay.com"),
            (err: unknown) =>
                err instanceof SunchayConfigError && err.code === "INVALID_TOKEN",
        );

        assert.equal(parseReadOnlyFlag(undefined), false);
        assert.equal(parseReadOnlyFlag("0"), false);
        assert.equal(parseReadOnlyFlag("false"), false);
        assert.equal(parseReadOnlyFlag("1"), true);
        assert.equal(parseReadOnlyFlag("TRUE"), true);
        assert.equal(parseReadOnlyFlag("yes"), true);
        assert.throws(
            () => parseReadOnlyFlag("ture"),
            (err: unknown) =>
                err instanceof SunchayConfigError &&
                err.code === "INVALID_READ_ONLY",
        );
    });

    it("scrubs extension tokens, OAuth tokens, Bearer headers, and custom secrets", () => {
        const oauthAt = "sunchay_at.eyJhbGciOiJIUzI1NiJ9.secret_sig";
        const oauthRt = "sunchay_rt.refresh_payload.sig_value";
        const bearerJwt = "Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9";
        const raw = `Auth failed: ${VALID_TOKEN} | ${oauthAt} | ${oauthRt} | ${bearerJwt} | custom%2Fsecret`;
        const scrubbed = redactSecrets(raw, "custom/secret");

        assert.ok(!scrubbed.includes(VALID_TOKEN));
        assert.ok(!scrubbed.includes("secret_sig"));
        assert.ok(!scrubbed.includes("refresh_payload"));
        assert.ok(!scrubbed.includes("eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9"));
        assert.ok(!scrubbed.includes("custom%2Fsecret"));
        assert.ok(scrubbed.includes("[REDACTED]"));
    });

    it("parses runtime config and rejects unsafe source IDs", () => {
        assert.equal(MCP_PACKAGE_NAME, "@sunchay/mcp");
        assert.equal(MCP_PACKAGE_VERSION, "1.2.0");
        assert.equal(MCP_USER_AGENT, "@sunchay/mcp/1.2.0");

        const cfg = parseSunchayConfig({
            SUNCHAY_BASE_URL: "https://sunchay.com/",
            SUNCHAY_API_TOKEN: VALID_TOKEN,
            SUNCHAY_READ_ONLY: "1",
        });
        assert.equal(cfg.baseUrl, "https://sunchay.com");
        assert.equal(cfg.readOnly, true);

        const missing = resolveRuntimeConfig({});
        assert.equal(missing.kind, "error");

        assert.equal(parseSourceId("01JRD1JWPKNXYHC5AM5FP5EW6Q"), "01JRD1JWPKNXYHC5AM5FP5EW6Q");
        for (const badId of [
            "",
            ".",
            "..",
            "../secret",
            "a/b",
            "a\\b",
            "a?b",
            "a#b",
            "a%2fb",
            "has space",
            "bad\u0007id",
            "x".repeat(256),
        ]) {
            assert.equal(parseSourceId(badId), null);
        }
    });
});
