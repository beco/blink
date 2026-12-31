function clean(value, max = 120) {
    return typeof value === "string" && value.trim() ? value.trim().slice(0,max) : null;
}
export function classifyAgent(ua = "") {
    const bot = /bot|spider|crawl|preview|slack|discord|whatsapp|facebookexternalhit|curl|wget/i.test(ua);
    const device = bot ? "Bot / automated" : /ipad|tablet|android(?!.*mobile)/i.test(ua) ? "Tablet" : /mobile|iphone|android/i.test(ua) ? "Mobile" : ua ? "Desktop" : "Unknown";
    const browser = /edg(e|a|ios)?\//i.test(ua) ? "Edge" : /opr\//i.test(ua) ? "Opera" : /firefox|fxios/i.test(ua) ? "Firefox" : /chrome|crios/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "Other";
    const os = /iphone|ipad|ipod/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "Other";
    return {device,browser,os,bot: Number(bot)};
}
export function trackHit(request, env, ctx, link) {
    const url = new URL(request.url);
    let referer = null;
    try { referer = clean(new URL(request.headers.get("Referer")).hostname, 253); } catch {}
    const ua = classifyAgent(request.headers.get("User-Agent") || "");
    ctx.waitUntil(env.DB.prepare(`
        INSERT INTO link_hits (link_id,country,city,referer,device,browser,os,utm_source,utm_medium,utm_campaign,is_bot)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
    `).bind(link.id,clean(request.cf?.country, 2),clean(request.cf?.city),referer,ua.device,ua.browser,ua.os,
        clean(url.searchParams.get("utm_source")),clean(url.searchParams.get("utm_medium")),clean(url.searchParams.get("utm_campaign")),ua.bot)
        .run().catch(error => console.error("Analytics write failed", error.message)));
}
export async function getStats(db,id,days) {
    const link = await db.prepare("SELECT id, slug, title, deleted_at FROM links WHERE id=?").bind(id).first();
    if (!link) return null;
    const since = "-" + (days - 1) + " days";
    const total = await db.prepare("SELECT COUNT(*) AS hits, COALESCE(SUM(is_bot),0) AS suspected_bots FROM link_hits WHERE link_id=?").bind(id).first();
    const range = await db.prepare("SELECT COUNT(*) AS hits, COALESCE(SUM(is_bot),0) AS suspected_bots FROM link_hits WHERE link_id=? AND created_at >= date('now',?)").bind(id,since).first();
    const daily = await db.prepare("SELECT date(created_at) AS day, COUNT(*) AS hits FROM link_hits WHERE link_id=? AND created_at >= date('now',?) GROUP BY day ORDER BY day").bind(id,since).all();
    const breakdowns = {};
    for (const field of ["country","city","referer","device","browser","os","utm_source","utm_medium","utm_campaign"]) {
        breakdowns[field] = (await db.prepare(`SELECT COALESCE(${field},'Unknown') AS name, COUNT(*) AS hits FROM link_hits WHERE link_id=? AND created_at >= date('now',?) GROUP BY 1 ORDER BY hits DESC, name LIMIT 10`).bind(id,since).all()).results;
    }
    return { link, days, total, range, daily: daily.results, breakdowns };
}
