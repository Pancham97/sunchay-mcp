import {
    findUnknownArgs,
    isRecord,
    readStringArray,
    type ParseResult,
} from "./arg-validation.js";
import { parseSourceId } from "./config.js";
import { parseSaveSourceArgs } from "./save-source-parser.js";
import { parseListArgs, parseSearchArgs } from "./search-list-parsers.js";
import type {
    AskHistoryTurn,
    AskParams,
    GetSourceParams,
    SourceId,
    ToolName,
    ValidatedToolCall,
} from "./types.js";
import { parseUpdateSourceArgs } from "./update-source-parser.js";

const THREAD_ID_PATTERN = /^[\w-]{1,128}$/;
const GET_SOURCE_ALLOWED_KEYS = new Set([
    "id",
    "includeReadable",
    "includeTranscript",
]);
const ASK_ALLOWED_KEYS = new Set([
    "query",
    "scopeItemIds",
    "threadId",
    "history",
]);
const ASK_HISTORY_TURN_ALLOWED_KEYS = new Set(["role", "content"]);
const EMPTY_ALLOWED_KEYS = new Set<string>();

function parseGetSourceArgs(
    args: Record<string, unknown>,
): ParseResult<GetSourceParams> {
    const unknownErr = findUnknownArgs(args, GET_SOURCE_ALLOWED_KEYS);
    if (unknownErr) {
        return unknownErr;
    }
    const rawId = args.id;
    if (typeof rawId !== "string") {
        return {
            ok: false,
            error: 'Parameter "id" is required and must be a string.',
        };
    }
    const id = parseSourceId(rawId);
    if (!id) {
        return {
            ok: false,
            error: 'Parameter "id" is empty or contains invalid path characters.',
        };
    }
    const rawInclude = args.includeReadable;
    if (rawInclude !== undefined && typeof rawInclude !== "boolean") {
        return {
            ok: false,
            error: 'Parameter "includeReadable" must be a boolean.',
        };
    }
    const rawIncludeTranscript = args.includeTranscript;
    if (
        rawIncludeTranscript !== undefined &&
        typeof rawIncludeTranscript !== "boolean"
    ) {
        return {
            ok: false,
            error: 'Parameter "includeTranscript" must be a boolean.',
        };
    }
    return {
        ok: true,
        value: {
            id,
            includeReadable: rawInclude ?? true,
            includeTranscript: rawIncludeTranscript ?? true,
        },
    };
}

function parseAskArgs(
    args: Record<string, unknown>,
): ParseResult<AskParams> {
    const unknownErr = findUnknownArgs(args, ASK_ALLOWED_KEYS);
    if (unknownErr) {
        return unknownErr;
    }
    const query = args.query;
    if (
        typeof query !== "string" ||
        query.trim().length === 0 ||
        query.length > 4000
    ) {
        return {
            ok: false,
            error: 'Parameter "query" is required (1 to 4000 characters).',
        };
    }

    const scopeRes = readStringArray(args.scopeItemIds, "scopeItemIds", {
        maxItems: 100,
        maxItemLength: 255,
    });
    if (!scopeRes.ok) {
        return scopeRes;
    }
    let validatedScopeIds: SourceId[] | undefined;
    if (scopeRes.value) {
        if (scopeRes.value.length === 0) {
            return {
                ok: false,
                error: 'Parameter "scopeItemIds" must contain between 1 and 100 IDs.',
            };
        }
        validatedScopeIds = [];
        for (const rawScopeId of scopeRes.value) {
            const parsedScopeId = parseSourceId(rawScopeId);
            if (!parsedScopeId) {
                return {
                    ok: false,
                    error: 'Each entry in "scopeItemIds" must be a valid Source ID.',
                };
            }
            validatedScopeIds.push(parsedScopeId);
        }
    }

    let threadId: string | undefined;
    if (args.threadId !== undefined) {
        if (
            typeof args.threadId !== "string" ||
            !THREAD_ID_PATTERN.test(args.threadId)
        ) {
            return {
                ok: false,
                error: 'Parameter "threadId" must match ^[\\w-]{1,128}$.',
            };
        }
        threadId = args.threadId;
    }

    let history: AskHistoryTurn[] | undefined;
    if (args.history !== undefined) {
        if (!Array.isArray(args.history) || args.history.length > 24) {
            return {
                ok: false,
                error: 'Parameter "history" must be an array of at most 24 turns.',
            };
        }
        history = [];
        for (const turn of args.history) {
            if (!isRecord(turn)) {
                return {
                    ok: false,
                    error: "Each history turn must be an object.",
                };
            }
            const unknownTurnErr = findUnknownArgs(
                turn,
                ASK_HISTORY_TURN_ALLOWED_KEYS,
                "history[]",
            );
            if (unknownTurnErr) {
                return unknownTurnErr;
            }
            const role = turn.role;
            const content = turn.content;
            if (
                (role !== "user" && role !== "assistant") ||
                typeof content !== "string" ||
                content.trim().length === 0 ||
                content.length > 8000
            ) {
                return {
                    ok: false,
                    error: 'Each history turn requires role ("user" | "assistant") and content (1..8000 chars).',
                };
            }
            history.push({ role, content });
        }
    }

    return {
        ok: true,
        value: {
            query: query.trim(),
            ...(validatedScopeIds ? { scopeItemIds: validatedScopeIds } : {}),
            ...(threadId !== undefined ? { threadId } : {}),
            ...(history ? { history } : {}),
        },
    };
}

export function parseValidatedToolCall(
    name: ToolName,
    args: Record<string, unknown>,
): ParseResult<ValidatedToolCall> {
    switch (name) {
        case "search_library": {
            const res = parseSearchArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "list_sources": {
            const res = parseListArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "list_collections": {
            const unknownErr = findUnknownArgs(args, EMPTY_ALLOWED_KEYS);
            if (unknownErr) {
                return {
                    ok: false,
                    error: "list_collections does not accept arguments.",
                };
            }
            return { ok: true, value: { name, args: {} } };
        }
        case "get_source": {
            const res = parseGetSourceArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "save_source": {
            const res = parseSaveSourceArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "update_source": {
            const res = parseUpdateSourceArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "ask_library": {
            const res = parseAskArgs(args);
            return res.ok ? { ok: true, value: { name, args: res.value } } : res;
        }
        case "get_account_status": {
            const unknownErr = findUnknownArgs(args, EMPTY_ALLOWED_KEYS);
            if (unknownErr) {
                return {
                    ok: false,
                    error: "get_account_status does not accept arguments.",
                };
            }
            return { ok: true, value: { name, args: {} } };
        }
        default: {
            const _exhaustive: never = name;
            return {
                ok: false,
                error: `Unsupported tool: ${String(_exhaustive)}`,
            };
        }
    }
}
