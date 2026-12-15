# `@sunchay/mcp`

Personal Library Model Context Protocol (MCP) server for [Sunchay](https://sunchay.com/features/mcp). Connect Claude, ChatGPT, Claude Code, Codex, Gemini CLI, Antigravity, OpenCode, Cursor, VS Code, or Windsurf to search, read, cite, save, and update your personal bookmarks, articles, PDFs, highlights, and notes.

## Recommended: Hosted Remote MCP (OAuth 2.1, zero tokens)

Most MCP clients connect directly to Sunchay's hosted Streamable HTTP server with browser OAuth 2.1 sign-in, per-client read or write scope consent, and no local Node.js process or API key:

```text
https://sunchay.com/mcp
```

Quick CLI commands:

```bash
# Claude Code
claude mcp add --scope user --transport http sunchay https://sunchay.com/mcp

# Codex
codex mcp add sunchay --url https://sunchay.com/mcp
codex mcp login sunchay

# Gemini CLI
gemini mcp add --scope user --transport http sunchay https://sunchay.com/mcp

# Antigravity
agy mcp add sunchay https://sunchay.com/mcp

# OpenCode
opencode mcp add sunchay --url https://sunchay.com/mcp --global
opencode mcp auth sunchay
```

For one-click Cursor and VS Code installs, Claude and ChatGPT connector setup, and active grant management, open [sunchay.com/connectors/mcp](https://sunchay.com/connectors/mcp) or read the [MCP Setup Guide](https://sunchay.com/docs/mcp-setup).

## Local `stdio` server via `npx`

For desktop clients that require a local `stdio` MCP process (such as Claude Desktop or Windsurf), `@sunchay/mcp` validates tool inputs locally and bridges requests over HTTPS to Sunchay's MCP endpoint:

1. Open [sunchay.com/connectors/mcp](https://sunchay.com/connectors/mcp), select **Other**, and generate a personal `sunchay_ext_` token.
2. Add `@sunchay/mcp` (or pin `@sunchay/mcp@1.2.0` for strict version pinning) to your client configuration and restart the app:

```json
{
  "mcpServers": {
    "sunchay": {
      "command": "npx",
      "args": ["-y", "@sunchay/mcp@1.2.0"],
      "env": {
        "SUNCHAY_API_TOKEN": "sunchay_ext_YOUR_PERSONAL_TOKEN",
        "SUNCHAY_READ_ONLY": "false",
        "SUNCHAY_BASE_URL": "https://sunchay.com"
      }
    }
  }
}
```

Common client config paths:

- **Claude Desktop (macOS):** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Claude Desktop (Windows):** `%APPDATA%\Claude\claude_desktop_config.json`
- **Windsurf:** `~/.codeium/windsurf/mcp_config.json`

### Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `SUNCHAY_API_TOKEN` | Yes (at tool/resource call time) | None | Personal Bearer token (`sunchay_ext_<64-hex>`). Grants read and write access unless `SUNCHAY_READ_ONLY=true` is set. |
| `SUNCHAY_READ_ONLY` | No | `false` | Set to `true` (`1`) to expose only read-only tools (`mcp:read`) and block `save_source` and `update_source` locally. |
| `SUNCHAY_BASE_URL` | No | `https://sunchay.com` | Sunchay server origin. Requires `https://` (`http://` is permitted only on `localhost`, `127.0.0.1`, or `::1`). |

Requires Node.js 20 or newer (24.x recommended). Zero runtime npm dependencies.

## Available Tools

- **`search_library`**: Hybrid semantic and keyword search across saved Sources, highlights, and notes, with Sunchay operators (`site:`, `type:`, `tag:`, `after:`, `before:`, `"exact"`).
- **`ask_library`**: Cited answers grounded strictly in your saved Sources with inline `[1]` references and clickable links.
- **`get_source`**: Full Markdown details for a Source by ID, including metadata, summary, user notes, highlights, reading bookmarks, readable text (`includeReadable`), and optional voice transcripts (`includeTranscript`).
- **`list_sources`**: Browse recent or filtered Sources (`page`, `limit`, `search`, `type`, `category`, `tags`, `collectionId`, `favorite`, `sort`, `sortBy`).
- **`list_collections`**: List manual collections with IDs and item counts for filtering `list_sources`.
- **`save_source`**: Save a public `http(s)` URL (`url`) or a Markdown note (`content`) into your Library with optional `title`, `description`, `note`, `tags` (max 50), and `clientMutationId`. Re-saving an existing URL bumps it and updates `note` without overwriting existing metadata.
- **`update_source`**: Partially update an existing Source (`title`, `description`, `content`, `note`, or `tags`) in place by ID.
- **`get_account_status`**: Check active plan tier (`free`, `plus`, `pro`) and remaining Free Source or Cited Ask quotas.

## Resources & Templates

- **`sunchay://library/recent`** (`application/json`): Top 20 recently updated non-private Sources.
- **`sunchay://sources/{id}`** (`text/markdown`): Full Markdown representation of a single Source.

## Privacy & Security

- **Granular access control:** Hosted OAuth 2.1 (`https://sunchay.com/mcp`) supports read-only (`mcp:read`) or read-and-save (`mcp:write`) grants per AI app, revocable anytime at [sunchay.com/connectors/mcp](https://sunchay.com/connectors/mcp). Local `stdio` users can enforce read-only mode with `SUNCHAY_READ_ONLY=true`.
- **Private Sources stay isolated:** Private Sources and PIN-locked Private Collections are strictly excluded from MCP.
- **YouTube API data stays isolated:** Data synced via YouTube API Services stays inside your private Sunchay web Library and is excluded from MCP and external APIs.
- **Zero runtime dependencies & strict boundaries:** Built strictly on Node.js built-ins with local SSRF host filtering, redirect blocking, payload/batch caps, and automatic token redaction (`[REDACTED]`).
- **HTTPS enforcement:** `SUNCHAY_BASE_URL` rejects embedded credentials, redirects, and non-HTTPS schemes outside localhost.

See [SECURITY.md](./SECURITY.md) to report a vulnerability.

## Pricing

Every Sunchay account starts with **50 full-craft Sources** across Web, extensions, WhatsApp, Telegram, and MCP plus **5 lifetime Cited Ask queries** free. Upgrade to **Plus ($4/mo)** for unlimited Sources and ongoing MCP access, or **Pro ($8/mo)** for unlimited Cited Ask queries. See [sunchay.com/pricing](https://sunchay.com/pricing).

## Glama MCP Listing

Sunchay's MCP server is listed on [Glama](https://glama.ai/mcp/servers/Pancham97/sunchay-mcp), where you can:

- Browse the server's tools and check its quality score
- Test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

<a href="https://glama.ai/mcp/servers/Pancham97/sunchay-mcp">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/Pancham97/sunchay-mcp/badge" alt="Sunchay MCP server" />
</a>
