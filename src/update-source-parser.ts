import {
    findUnknownArgs,
    readStringArray,
    type ParseResult,
} from "./arg-validation.js";
import { parseSourceId } from "./config.js";
import type { UpdateSourceParams } from "./types.js";

const UPDATE_SOURCE_ALLOWED_KEYS = new Set([
    "id",
    "title",
    "description",
    "content",
    "note",
    "tags",
]);

const MAX_CONTENT_LENGTH = 100_000;
const MAX_TITLE_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_NOTE_LENGTH = 10_000;
const MAX_TAGS_COUNT = 50;
const MAX_TAG_LENGTH = 100;

function parsePatchTextField(
    raw: unknown,
    field: string,
    maxLength: number,
    requireNonEmpty: boolean,
): ParseResult<string | undefined> {
    if (raw === undefined) {
        return { ok: true, value: undefined };
    }
    if (typeof raw !== "string") {
        return { ok: false, error: `Parameter "${field}" must be a string.` };
    }
    const trimmed = raw.trim();
    if (requireNonEmpty && trimmed.length === 0) {
        return { ok: false, error: `Parameter "${field}" must not be empty.` };
    }
    if (raw.length > maxLength || trimmed.length > maxLength) {
        return {
            ok: false,
            error: `Parameter "${field}" must be at most ${maxLength} characters.`,
        };
    }
    return { ok: true, value: trimmed };
}

export function parseUpdateSourceArgs(
    args: Record<string, unknown>,
): ParseResult<UpdateSourceParams> {
    const unknownErr = findUnknownArgs(args, UPDATE_SOURCE_ALLOWED_KEYS);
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

    const titleRes = parsePatchTextField(
        args.title,
        "title",
        MAX_TITLE_LENGTH,
        true,
    );
    if (!titleRes.ok) return titleRes;

    const descRes = parsePatchTextField(
        args.description,
        "description",
        MAX_DESCRIPTION_LENGTH,
        false,
    );
    if (!descRes.ok) return descRes;

    const contentRes = parsePatchTextField(
        args.content,
        "content",
        MAX_CONTENT_LENGTH,
        true,
    );
    if (!contentRes.ok) return contentRes;

    const noteRes = parsePatchTextField(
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

    const hasPatch =
        titleRes.value !== undefined ||
        descRes.value !== undefined ||
        contentRes.value !== undefined ||
        noteRes.value !== undefined ||
        tagsRes.value !== undefined;
    if (!hasPatch) {
        return {
            ok: false,
            error: 'Provide at least one field to update ("title", "description", "content", "note", or "tags").',
        };
    }

    return {
        ok: true,
        value: {
            id,
            ...(titleRes.value !== undefined ? { title: titleRes.value } : {}),
            ...(descRes.value !== undefined
                ? { description: descRes.value }
                : {}),
            ...(contentRes.value !== undefined
                ? { content: contentRes.value }
                : {}),
            ...(noteRes.value !== undefined ? { note: noteRes.value } : {}),
            ...(tagsRes.value !== undefined ? { tags: tagsRes.value } : {}),
        },
    };
}
