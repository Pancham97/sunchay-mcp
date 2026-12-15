export type ParseResult<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: string };

export type ParseFailure = { readonly ok: false; readonly error: string };

const FORBIDDEN_OBJECT_KEYS = new Set([
    "__proto__",
    "constructor",
    "prototype",
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function findUnknownArgs(
    args: Record<string, unknown>,
    allowedKeys: ReadonlySet<string>,
    context?: string,
): ParseFailure | null {
    const unknown = Object.keys(args).filter(
        (key) => FORBIDDEN_OBJECT_KEYS.has(key) || !allowedKeys.has(key),
    );
    if (unknown.length === 0) {
        return null;
    }
    const scope = context ? ` in "${context}"` : "";
    return {
        ok: false,
        error: `Unknown parameter(s)${scope}: ${unknown.join(", ")}.`,
    };
}

export function readIntRange(
    raw: unknown,
    field: string,
    min: number,
    max: number,
    fallback: number,
): ParseResult<number> {
    if (raw === undefined) {
        return { ok: true, value: fallback };
    }
    if (
        typeof raw !== "number" ||
        !Number.isInteger(raw) ||
        raw < min ||
        raw > max
    ) {
        return {
            ok: false,
            error: `Parameter "${field}" must be an integer between ${min} and ${max}.`,
        };
    }
    return { ok: true, value: raw };
}

export function readBoundedString(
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
        return {
            ok: false,
            error: `Parameter "${field}" must not be empty.`,
        };
    }
    if (raw.length > maxLength || trimmed.length > maxLength) {
        return {
            ok: false,
            error: `Parameter "${field}" must be at most ${maxLength} characters.`,
        };
    }
    return {
        ok: true,
        value: trimmed.length > 0 ? trimmed : undefined,
    };
}

export function readStringArray(
    raw: unknown,
    field: string,
    options?: { maxItems?: number; maxItemLength?: number },
): ParseResult<string[] | undefined> {
    if (raw === undefined) {
        return { ok: true, value: undefined };
    }
    if (!Array.isArray(raw)) {
        return {
            ok: false,
            error: `Parameter "${field}" must be an array of strings.`,
        };
    }
    if (options?.maxItems !== undefined && raw.length > options.maxItems) {
        return {
            ok: false,
            error: `Parameter "${field}" supports at most ${options.maxItems} entries.`,
        };
    }
    const items: string[] = [];
    for (const entry of raw) {
        if (typeof entry !== "string" || entry.trim().length === 0) {
            return {
                ok: false,
                error: `Parameter "${field}" must contain non-empty strings.`,
            };
        }
        const trimmed = entry.trim();
        if (
            options?.maxItemLength !== undefined &&
            trimmed.length > options.maxItemLength
        ) {
            return {
                ok: false,
                error: `Each entry in "${field}" must be at most ${options.maxItemLength} characters.`,
            };
        }
        items.push(trimmed);
    }
    return { ok: true, value: items };
}
