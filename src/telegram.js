import { createLink } from "./links.js";
import { getBaseUrl, getSlugLength, getTelegramAllowedUsers } from "./config.js";

async function sendMessage(env, chatId, text) {
    let response;
    try { response = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                chat_id: chatId,
                text,
                link_preview_options: {
                    is_disabled: true
                }
            })
        }
    ); } catch { throw new Error("Telegram sendMessage network failure"); }

    const result = await response.json();

    if (!response.ok || !result.ok) {
        throw new Error("Telegram sendMessage failed");
    }
}

export async function handleTelegram(request, env) {
    if (request.method !== "POST") {
        return new Response("Method not allowed", {
            status: 405
        });
    }

    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response("Not found", { status: 404 });
    }

    const secret = request.headers.get(
        "X-Telegram-Bot-Api-Secret-Token"
    );

    if (
        !env.TELEGRAM_WEBHOOK_SECRET ||
        secret !== env.TELEGRAM_WEBHOOK_SECRET
    ) {
        return new Response("Forbidden", {
            status: 403
        });
    }

    const update = await request.json();
    const message = update.message;

    if (!message?.text || message.chat?.type !== "private") {
        return new Response("OK");
    }

    const userId = String(message.from?.id);
    const chatId = message.chat.id;

    if (!getTelegramAllowedUsers(env.TELEGRAM_ALLOWED_USERS).has(userId)) {
        return new Response("OK");
    }

    const text = message.text.trim();

    if (text === "/start" || text === "/help") {
        await sendMessage(
            env,
            chatId,
            "Send me a URL and I'll shorten it."
        );

        return new Response("OK");
    }

    let url = text;
    let slug;

    if (text.startsWith("/shorten ")) {
        const parts = text.slice(9).trim().split(/\s+/);

        if (parts.length === 2) {
            [slug, url] = parts;
        } else {
            url = parts[0];
        }
    }

    // Validate runtime configuration before mutating D1.
    const baseUrl = getBaseUrl(env, request);
    const slugLength = getSlugLength(env);
    let link;

    try {
        link = await createLink(
            env.DB,
            { url, slug },
            `telegram:${userId}`,
            slugLength
        );
    } catch (error) {
        await sendMessage(
            env,
            chatId,
            error.status >= 400 && error.status < 500
                ? error.message
                : "Unable to create link."
        );

        return new Response("OK");
    }

    const shortUrl =
        `${baseUrl}/${link.slug}`;

    await sendMessage(
        env,
        chatId,
        `✅ Link created\n\n${shortUrl}`
    );

    return new Response("OK");
}
