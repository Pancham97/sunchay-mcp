import {
    findUnknownArgs,
    isRecord,
    readBoundedString,
    readIntRange,
    readStringArray,
    type ParseResult,
} from "./arg-validation.js";
import type {
    ContentCategory,
    ItemSortDirection,
    ItemSortField,
    ItemType,
    ListItemsParams,
    RetrievalFilters,
    SearchMode,
    SearchParams,
} from "./types.js";

const SEARCH_ALLOWED_KEYS = new Set([
    "query",
    "mode",
    "limit",
    "offset",
    "filters",
    "timeZone",
]);
const SEARCH_FILTER_ALLOWED_KEYS = new Set([
    "topic",
    "contentType",
    "site",
    "tags",
    "createdAfter",
    "createdBefore",
]);
const LIST_ALLOWED_KEYS = new Set([
    "page",
    "limit",
    "search",
    "type",
    "category",
    "tags",
    "collectionId",
    "favorite",
    "sort",
    "sortBy",
]);

const VALID_SEARCH_MODES = new Set<SearchMode>([
    "hybrid",
    "semantic",
    "keyword",
]);
const VALID_ITEM_TYPES = new Set<ItemType>([
    "text",
    "url",
    "file",
    "video",
    "audio",
    "image",
    "screenshot",
]);
const VALID_CATEGORIES = new Set<ContentCategory>([
    "urls",
    "twitter",
    "files",
    "articles",
    "videos",
    "images",
    "notes",
    "voice",
]);
const VALID_SORTS = new Set<ItemSortDirection>(["asc", "desc"]);
const VALID_SORT_FIELDS = new Set<ItemSortField>([
    "updatedAt",
    "createdAt",
    "title",
    "type",
]);

export function parseSearchArgs(
    args: Record<string, unknown>,
): ParseResult<SearchParams> {
    const unknownErr = findUnknownArgs(args, SEARCH_ALLOWED_KEYS);
    if (unknownErr) {
        return unknownErr;
    }
    const query = args.query;
    if (
        typeof query !== "string" ||
        query.trim().length === 0 ||
        query.length > 1000
    ) {
        return {
            ok: false,
            error: 'Parameter "query" is required (1 to 1000 characters).',
        };
    }

    const rawMode = args.mode;
    let mode: SearchMode = "hybrid";
    if (rawMode !== undefined) {
        if (
            typeof rawMode !== "string" ||
            !VALID_SEARCH_MODES.has(rawMode as SearchMode)
        ) {
            return {
                ok: false,
                error: 'Parameter "mode" must be one of: hybrid, semantic, keyword.',
            };
        }
        mode = rawMode as SearchMode;
    }

    const limitRes = readIntRange(args.limit, "limit", 1, 50, 10);
    if (!limitRes.ok) return limitRes;
    const offsetRes = readIntRange(args.offset, "offset", 0, 100_000, 0);
    if (!offsetRes.ok) return offsetRes;

    const tzRes = readBoundedString(args.timeZone, "timeZone", 128, true);
    if (!tzRes.ok) {
        return {
            ok: false,
            error: 'Parameter "timeZone" must be a non-empty IANA timezone (max 128 characters).',
        };
    }

    let filters: RetrievalFilters | undefined;
    const rawFilters = args.filters;
    if (rawFilters !== undefined) {
        if (!isRecord(rawFilters)) {
            return {
                ok: false,
                error: 'Parameter "filters" must be an object.',
            };
        }
        const unknownFilterErr = findUnknownArgs(
            rawFilters,
            SEARCH_FILTER_ALLOWED_KEYS,
            "filters",
        );
        if (unknownFilterErr) {
            return unknownFilterErr;
        }
        const topic = readBoundedString(
            rawFilters.topic,
            "filters.topic",
            255,
            false,
        );
        if (!topic.ok) return topic;
        const contentType = readBoundedString(
            rawFilters.contentType,
            "filters.contentType",
            100,
            false,
        );
        if (!contentType.ok) return contentType;
        const createdAfter = readBoundedString(
            rawFilters.createdAfter,
            "filters.createdAfter",
            64,
            false,
        );
        if (!createdAfter.ok) return createdAfter;
        const createdBefore = readBoundedString(
            rawFilters.createdBefore,
            "filters.createdBefore",
            64,
            false,
        );
        if (!createdBefore.ok) return createdBefore;
        const site = readStringArray(rawFilters.site, "filters.site", {
            maxItems: 25,
            maxItemLength: 255,
        });
        if (!site.ok) return site;
        const tags = readStringArray(rawFilters.tags, "filters.tags", {
            maxItems: 50,
            maxItemLength: 100,
        });
        if (!tags.ok) return tags;

        filters = {
            ...(topic.value !== undefined ? { topic: topic.value } : {}),
            ...(contentType.value !== undefined
                ? { contentType: contentType.value }
                : {}),
            ...(site.value ? { site: site.value } : {}),
            ...(tags.value ? { tags: tags.value } : {}),
            ...(createdAfter.value !== undefined
                ? { createdAfter: createdAfter.value }
                : {}),
            ...(createdBefore.value !== undefined
                ? { createdBefore: createdBefore.value }
                : {}),
        };
    }

    return {
        ok: true,
        value: {
            query: query.trim(),
            mode,
            limit: limitRes.value,
            offset: offsetRes.value,
            ...(tzRes.value ? { timeZone: tzRes.value } : {}),
            ...(filters ? { filters } : {}),
        },
    };
}

export function parseListArgs(
    args: Record<string, unknown>,
): ParseResult<ListItemsParams> {
    const unknownErr = findUnknownArgs(args, LIST_ALLOWED_KEYS);
    if (unknownErr) {
        return unknownErr;
    }
    const pageRes = readIntRange(args.page, "page", 1, 100_000, 1);
    if (!pageRes.ok) return pageRes;
    const limitRes = readIntRange(args.limit, "limit", 1, 50, 20);
    if (!limitRes.ok) return limitRes;

    const searchRes = readBoundedString(args.search, "search", 1000, false);
    if (!searchRes.ok) return searchRes;

    const collectionRes = readBoundedString(
        args.collectionId,
        "collectionId",
        255,
        false,
    );
    if (!collectionRes.ok) return collectionRes;

    const typeRes = readStringArray(args.type, "type", {
        maxItems: 7,
        maxItemLength: 32,
    });
    if (!typeRes.ok) return typeRes;
    let validatedTypes: ItemType[] | undefined;
    if (typeRes.value) {
        validatedTypes = [];
        for (const t of typeRes.value) {
            if (!VALID_ITEM_TYPES.has(t as ItemType)) {
                return {
                    ok: false,
                    error: `Invalid item type filter: "${t}".`,
                };
            }
            validatedTypes.push(t as ItemType);
        }
    }

    let category: ContentCategory | undefined;
    if (args.category !== undefined) {
        const rawCat = args.category;
        if (
            typeof rawCat !== "string" ||
            !VALID_CATEGORIES.has(rawCat as ContentCategory)
        ) {
            return { ok: false, error: 'Parameter "category" is invalid.' };
        }
        category = rawCat as ContentCategory;
    }

    const tagsRes = readStringArray(args.tags, "tags", {
        maxItems: 50,
        maxItemLength: 100,
    });
    if (!tagsRes.ok) return tagsRes;

    if (args.favorite !== undefined && typeof args.favorite !== "boolean") {
        return { ok: false, error: 'Parameter "favorite" must be a boolean.' };
    }

    let sort: ItemSortDirection = "desc";
    if (args.sort !== undefined) {
        const rawSort = args.sort;
        if (
            typeof rawSort !== "string" ||
            !VALID_SORTS.has(rawSort as ItemSortDirection)
        ) {
            return {
                ok: false,
                error: 'Parameter "sort" must be "asc" or "desc".',
            };
        }
        sort = rawSort as ItemSortDirection;
    }

    let sortBy: ItemSortField = "updatedAt";
    if (args.sortBy !== undefined) {
        const rawSortBy = args.sortBy;
        if (
            typeof rawSortBy !== "string" ||
            !VALID_SORT_FIELDS.has(rawSortBy as ItemSortField)
        ) {
            return {
                ok: false,
                error: 'Parameter "sortBy" must be updatedAt, createdAt, title, or type.',
            };
        }
        sortBy = rawSortBy as ItemSortField;
    }

    return {
        ok: true,
        value: {
            page: pageRes.value,
            limit: limitRes.value,
            sort,
            sortBy,
            ...(searchRes.value !== undefined
                ? { search: searchRes.value }
                : {}),
            ...(validatedTypes ? { type: validatedTypes } : {}),
            ...(category ? { category } : {}),
            ...(tagsRes.value ? { tags: tagsRes.value } : {}),
            ...(collectionRes.value !== undefined
                ? { collectionId: collectionRes.value }
                : {}),
            ...(typeof args.favorite === "boolean"
                ? { favorite: args.favorite }
                : {}),
        },
    };
}
