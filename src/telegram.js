import { createLink } from "./links.js";

async function sendMessage(env, chatId, text) {
    const response = await fetch(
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
    );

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

    if (!message?.text || message.chat.type !== "private") {
        return new Response("OK");
    }

    const userId = String(message.from?.id);
    const chatId = message.chat.id;

    if (!env.TELEGRAM_ALLOWED_USERS?.includes(userId)) {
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

    let link;

    try {
        link = await createLink(
            env.DB,
            { url, slug },
            `telegram:${userId}`,
            Number(env.SLUG_LENGTH || 6)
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
        `${env.BASE_URL.replace(/\/$/, "")}/${link.slug}`;

    await sendMessage(
        env,
        chatId,
        `✅ Link created\n\n${shortUrl}`
    );

    return new Response("OK");
}
