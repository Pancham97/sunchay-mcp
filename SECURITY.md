# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.2.x` | Yes |
| `< 1.2.0` | Upgrade to `>= 1.2.0` |

## Security Model

- **Zero runtime dependencies:** `@sunchay/mcp` relies solely on Node.js standard library APIs.
- **Transport & redirect safety:** Outbound calls target `${SUNCHAY_BASE_URL}/mcp` over HTTPS (`http://` is restricted to loopback) with HTTP redirects disabled (`redirect: "error"`).
- **Least privilege:** Hosted OAuth 2.1 (`https://sunchay.com/mcp`) supports read-only (`mcp:read`) grants; local `stdio` setups can enforce read-only operation via `SUNCHAY_READ_ONLY=true`.
- **Input & resource bounds:** All tool arguments, URLs, Source IDs, stdio line lengths, HTTP request/response bodies, and JSON-RPC batches are strictly bounded before execution.
- **Credential redaction:** Bearer tokens and Sunchay credentials are scrubbed from error responses and diagnostic streams.

## Reporting a Vulnerability

Please **do not** open public GitHub issues for suspected security vulnerabilities.

Email security reports to **support@sunchay.com** (or **talktopancham@gmail.com**) with reproduction steps and impact details. We acknowledge reports within 48 hours and coordinate disclosure once a fix is released.
