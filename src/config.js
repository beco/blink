// Runtime bindings may be plain text (dashboard / .dev.vars) or JSON values.
export function getSlugLength(env) {
    const raw = env.SLUG_LENGTH ?? "";
    const length = String(raw).trim() === "" ? 6 : Number(raw);
    if (!Number.isInteger(length) || length < 4 || length > 32) {
        throw new Error("SLUG_LENGTH must be an integer between 4 and 32.");
    }
    return length;
}

function httpUrl(value) {
    if (typeof value !== "string" || !value.trim()) return null;
    try {
        const url = new URL(value.trim());
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
        return url;
    } catch { return null; }
}

export function getBaseUrl(env, request) {
    if (!env.BASE_URL?.trim()) return new URL(request.url).origin;
    const url = httpUrl(env.BASE_URL);
    if (!url || url.pathname !== "/" || url.search || url.hash) {
        throw new Error("BASE_URL must be an absolute HTTP(S) origin, without a path, query or fragment.");
    }
    return url.origin;
}

export function getTelegramAllowedUsers(value) {
    let list = value;
    if (typeof value === "string") {
        const text = value.trim();
        if (!text) return new Set();
        try { list = text.startsWith("[") ? JSON.parse(text) : text.split(",").map(x => x.trim()); }
        catch { return new Set(); }
    }
    if (!Array.isArray(list)) return new Set();
    const ids = list.map(x => typeof x === "string" || Number.isSafeInteger(x) ? String(x).trim() : "");
    if (ids.some(id => !/^[1-9][0-9]*$/.test(id))) return new Set();
    return new Set(ids);
}

export function getFallbackUrl(env, request, kind) {
    const value = kind === "root" ? (env.ROOT_URL || env.NOT_FOUND_URL)
        : kind === "inactive" ? env.INACTIVE_URL : env.NOT_FOUND_URL;
    const url = httpUrl(value);
    if (!url) return null;
    // Never send fallback traffic back to the shortener host (including HTTP vs HTTPS).
    const current = new URL(request.url).hostname;
    const canonical = httpUrl(env.BASE_URL)?.hostname;
    if (url.hostname === current || url.hostname === canonical) return null;
    return url.href;
}
