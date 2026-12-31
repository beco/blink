const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const RESERVED = new Set(["admin", "api", "robots", "favicon", "cdn-cgi", "health", "logout"]);

export class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
export function generateSlug(length = 6) {
    if (!Number.isInteger(length) || length < 4 || length > 32) throw new Error("SLUG_LENGTH must be 4–32");
    let slug = "";
    while (slug.length < length) {
        for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
            if (byte >= 248) continue;
            slug += ALPHABET[byte % ALPHABET.length];
            if (slug.length === length) break;
        }
    }
    return slug;
}
export function validateSlug(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value) || RESERVED.has(value.toLowerCase())) {
        throw new HttpError(400, "Slug must be 1–64 letters, digits, hyphens or underscores, and not reserved.");
    }
    return value;
}
export function validateUrl(value) {
    if (typeof value !== "string" || value.length > 4096) throw new HttpError(400, "Invalid destination URL.");
    try {
        const url = new URL(value);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error();
        return url.href;
    } catch { throw new HttpError(400, "Destination must be an absolute HTTP or HTTPS URL without credentials."); }
}
function validateTitle(value = "") {
    if (typeof value !== "string" || value.length > 200) throw new HttpError(400, "Title is limited to 200 characters.");
    return value.trim();
}
export async function createLink(db, data, email, length = 6) {
    const url = validateUrl(data.url);
    const title = validateTitle(data.title);
    const custom = data.slug !== undefined && data.slug !== "";
    const tries = custom ? 1 : 5;
    for (let i = 0; i < tries; i++) {
        const slug = custom ? validateSlug(data.slug) : generateSlug(length);
        if (RESERVED.has(slug.toLowerCase())) continue;
        const result = await db.prepare(`
            INSERT INTO links (slug,url,title,created_by,updated_by)
            VALUES (?,?,?,?,?) ON CONFLICT(slug) DO NOTHING
        `).bind(slug,url,title,email,email).run();
        if (result.meta.changes === 1) return db.prepare("SELECT * FROM links WHERE slug = ?").bind(slug).first();
    }
    throw new HttpError(custom ? 409 : 503, custom ? "Slug already exists (including deleted links)." : "Could not generate a unique slug; retry.");
}
export async function updateLink(db, id, data, email) {
    const fields = [], params = [];
    if ("url" in data) { fields.push("url=?"); params.push(validateUrl(data.url)); }
    if ("title" in data) { fields.push("title=?"); params.push(validateTitle(data.title)); }
    if ("active" in data) {
        if (typeof data.active !== "boolean") throw new HttpError(400, "active must be boolean.");
        fields.push("active=?"); params.push(Number(data.active));
    }
    if ("slug" in data) throw new HttpError(400, "Published slugs are immutable.");
    if (!fields.length) throw new HttpError(400, "No fields to update.");
    const result = await db.prepare(`UPDATE links SET ${fields.join(",")}, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`)
        .bind(...params,email,id).run();
    if (!result.meta.changes) throw new HttpError(404, "Link not found.");
    return db.prepare("SELECT * FROM links WHERE id=?").bind(id).first();
}
export async function deleteLink(db,id,email) {
    const result = await db.prepare("UPDATE links SET active=0, deleted_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP, updated_by=? WHERE id=? AND deleted_at IS NULL").bind(email,id).run();
    if (!result.meta.changes) throw new HttpError(404, "Link not found.");
}
