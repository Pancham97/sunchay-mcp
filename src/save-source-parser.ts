import {
    findUnknownArgs,
    readBoundedString,
    readStringArray,
    type ParseResult,
} from "./arg-validation.js";
import type { SaveSourceParams } from "./types.js";
import { parsePublicHttpUrl } from "./url-safety.js";

const SAVE_SOURCE_ALLOWED_KEYS = new Set([
    "url",
    "content",
    "title",
    "description",
    "note",
    "tags",
    "clientMutationId",
]);

const MAX_CONTENT_LENGTH = 100_000;
const MAX_TITLE_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_NOTE_LENGTH = 10_000;
const MAX_TAGS_COUNT = 50;
const MAX_TAG_LENGTH = 100;
const MUTATION_ID_PATTERN = /^[\w.:-]{8,128}$/;

function parseClientMutationId(
    raw: unknown,
): ParseResult<string | undefined> {
    if (raw === undefined) {
        return { ok: true, value: undefined };
    }
    if (typeof raw !== "string") {
        return {
            ok: false,
            error: 'Parameter "clientMutationId" must be a string.',
        };
    }
    const trimmed = raw.trim();
    if (!MUTATION_ID_PATTERN.test(trimmed)) {
        return {
            ok: false,
            error: 'Parameter "clientMutationId" must be 8 to 128 alphanumeric, underscore, dot, colon, or hyphen characters.',
        };
    }
    return { ok: true, value: trimmed };
}

export function parseSaveSourceArgs(
    args: Record<string, unknown>,
): ParseResult<SaveSourceParams> {
    const unknownErr = findUnknownArgs(args, SAVE_SOURCE_ALLOWED_KEYS);
    if (unknownErr) {
        return unknownErr;
    }

    const hasUrl = args.url !== undefined;
    const hasContent = args.content !== undefined;

    if (hasUrl && hasContent) {
        return {
            ok: false,
            error: 'Provide either "url" or "content", not both.',
        };
    }
    if (!hasUrl && !hasContent) {
        return {
            ok: false,
            error: 'Either "url" or "content" is required.',
        };
    }

    const titleRes = readBoundedString(
        args.title,
        "title",
        MAX_TITLE_LENGTH,
        true,
    );
    if (!titleRes.ok) return titleRes;

    const descRes = readBoundedString(
        args.description,
        "description",
        MAX_DESCRIPTION_LENGTH,
        false,
    );
    if (!descRes.ok) return descRes;

    const noteRes = readBoundedString(
        args.note,
        "note",
        MAX_NOTE_LENGTH,
        false,
    );
    if (!noteRes.ok) return noteRes;

    const tagsRes = readStringArray(args.tags, "tags", {
        maxItems: MAX_TAGS_COUNT,
        maxItemLength: MAX_TAG_LENGTH,
    });
    if (!tagsRes.ok) return tagsRes;

    const mutationRes = parseClientMutationId(args.clientMutationId);
    if (!mutationRes.ok) return mutationRes;

    const shared = {
        ...(titleRes.value !== undefined ? { title: titleRes.value } : {}),
        ...(descRes.value !== undefined ? { description: descRes.value } : {}),
        ...(noteRes.value !== undefined ? { note: noteRes.value } : {}),
        ...(tagsRes.value && tagsRes.value.length > 0
            ? { tags: tagsRes.value }
            : {}),
        ...(mutationRes.value !== undefined
            ? { clientMutationId: mutationRes.value }
            : {}),
    };

    if (hasUrl) {
        const urlRes = parsePublicHttpUrl(args.url);
        if (!urlRes.ok) return urlRes;
        return {
            ok: true,
            value: { kind: "url", url: urlRes.value, ...shared },
        };
    }

    const contentRes = readBoundedString(
        args.content,
        "content",
        MAX_CONTENT_LENGTH,
        true,
    );
    if (!contentRes.ok || contentRes.value === undefined) {
        return contentRes.ok
            ? { ok: false, error: 'Parameter "content" must not be empty.' }
            : contentRes;
    }
    return {
        ok: true,
        value: { kind: "note", content: contentRes.value, ...shared },
    };
}
