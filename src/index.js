import { HttpError, createLink, updateLink, deleteLink } from "./links.js";
import { trackHit, getStats } from "./analytics.js";
import { HTML, JS, CSS } from "./dashboard.js";
import { handleTelegram } from "./telegram.js";

const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const respond = (body,status=200,extra={}) => new Response(body,{status,headers:{...headers,...extra}});
const json = (body,status=200) => respond(JSON.stringify(body),status,{"Content-Type":"application/json; charset=utf-8"});
const adminHeaders = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex, nofollow"
};

async function readBody(request) {
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) throw new HttpError(415,"JSON required.");
    // Bound actual bytes even if Content-Length is absent or incorrect.
    const reader = request.body?.getReader();
    if (!reader) throw new HttpError(400,"JSON body required.");
    const chunks = []; let size = 0;
    while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 16384) { await reader.cancel(); throw new HttpError(413,"Request too large."); }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const c of chunks) { bytes.set(c,offset); offset += c.length; }
    try {
        const body = JSON.parse(new TextDecoder().decode(bytes));
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
        return body;
    } catch { throw new HttpError(400,"Invalid JSON object."); }
}

async function admin(request,env,ctx,url) {
    if (!env.ACCESS_AUD || !ctx.access || ctx.access.aud !== env.ACCESS_AUD) throw new HttpError(403,"Access required.");
    const identity = await ctx.access.getIdentity();
    if (!identity?.email) throw new HttpError(403,"Verified email required.");
    const path = url.pathname, method = request.method;
    if (!["GET","HEAD"].includes(method) && request.headers.get("Origin") !== url.origin) {
        throw new HttpError(403,"Same-origin requests only.");
    }
    if (method === "GET") {
        if (path === "/admin" || path === "/admin/") return respond(HTML,200,{...adminHeaders,"Content-Type":"text/html; charset=utf-8"});
        if (path === "/admin/app.js") return respond(JS,200,{...adminHeaders,"Content-Type":"text/javascript; charset=utf-8"});
        if (path === "/admin/app.css") return respond(CSS,200,{...adminHeaders,"Content-Type":"text/css; charset=utf-8"});
        if (path === "/admin/api/me") return json({email:identity.email});
        if (path === "/admin/api/links") {
            const page = Number(url.searchParams.get("page") || 1);
            if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw new HttpError(400,"Invalid page.");
            const search = (url.searchParams.get("q") || "").slice(0,200);
            const archived = url.searchParams.get("archived") === "1";
            const filter = archived ? "deleted_at IS NOT NULL" : "deleted_at IS NULL";
            const rows = await env.DB.prepare(`
                SELECT links.*, (SELECT COUNT(*) FROM link_hits WHERE link_id=links.id) AS hits
                FROM links WHERE ${filter} AND (instr(lower(slug),lower(?)) > 0 OR instr(lower(title),lower(?)) > 0 OR instr(lower(url),lower(?)) > 0 OR ?='')
                ORDER BY id DESC LIMIT 51 OFFSET ?
            `).bind(search,search,search,search,(page-1)*50).all();
            return json({links:rows.results.slice(0,50),page,hasMore:rows.results.length>50});
        }
        const match = path.match(/^\/admin\/api\/links\/(\d+)\/stats$/);
        if (match) {
            const days = Number(url.searchParams.get("days") || 30);
            if (![7,30,90].includes(days)) throw new HttpError(400,"Days must be 7, 30 or 90.");
            const stats = await getStats(env.DB,Number(match[1]),days);
            if (!stats) throw new HttpError(404,"Link not found.");
            return json(stats);
        }
    }
    if (method === "POST" && path === "/admin/api/links") {
        return json(await createLink(env.DB,await readBody(request),identity.email,Number(env.SLUG_LENGTH || 6)),201);
    }
    const match = path.match(/^\/admin\/api\/links\/(\d+)$/);
    if (match) {
        const id = Number(match[1]);
        if (!Number.isSafeInteger(id)) throw new HttpError(400,"Invalid ID.");
        if (method === "PATCH") return json(await updateLink(env.DB,id,await readBody(request),identity.email));
        if (method === "DELETE") { await deleteLink(env.DB,id,identity.email); return respond(null,204); }
    }
    throw new HttpError(404,"Not found.");
}

export default {
    async fetch(request,env,ctx) {

        const url = new URL(request.url);

        try {
            if (url.pathname === "/webhooks/telegram")
              return await handleTelegram(request, env);

            if (url.pathname === "/admin" || url.pathname.startsWith("/admin/"))
              return await admin(request,env,ctx,url);

            if (!["GET","HEAD"].includes(request.method))
              return respond("Method not allowed",405,{"Allow":"GET, HEAD"});

            if (url.pathname === "/robots.txt")
              return respond("User-agent: *\nDisallow: /admin\n",200,{"Content-Type":"text/plain"});

            const slug = url.pathname.slice(1);

            if (!/^[A-Za-z0-9_-]{1,64}$/.test(slug)) {
              return env.NOT_FOUND_URL
                ? Response.redirect(env.NOT_FOUND_URL, 302)
                : respond("Not found. No redirect.", 404);
            }

            const link = await env.DB.prepare("SELECT id,url,active,deleted_at FROM links WHERE slug=?").bind(slug).first();

            if (!link || link.deleted_at) {
              return env.NOT_FOUND_URL
                ? Response.redirect(env.NOT_FOUND_URL, 302)
                : respond("Not found", 404);
            }

            if (!link.active) {
              return env.INACTIVE_URL
                ? Response.redirect(env.INACTIVE_URL, 302)
                : respond("Link inactive", 410);
            }

            if (request.method === "GET")
              trackHit(request,env,ctx,link);

            return respond(null,302,{"Location":link.url});
        } catch (error) {
            if (error instanceof HttpError)
              return json({error:error.message},error.status);

            console.error("Request failed",error.message);

            return json({error:"Internal server error"},500);
        }
    }
};
