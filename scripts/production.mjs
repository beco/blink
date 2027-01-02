// Generates an account-specific Wrangler file from deployment environment variables.
// Runtime settings are managed in Cloudflare (keep_vars); never copy credentials here.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const filename = "wrangler.production.json";
const get = key => {
    const value = process.env[key]?.trim();
    if (!value) throw new Error(`Missing deployment variable: ${key}`);
    return value;
};

try {
    const [action = "config", ...args] = process.argv.slice(2);
    if (!["config", "deploy", "migrate", "export"].includes(action)) {
        throw new Error("Expected config, deploy, migrate or export.");
    }
    const name = get("BLINK_WORKER_NAME");
    const domain = get("BLINK_DOMAIN").toLowerCase();
    const databaseName = get("BLINK_D1_DATABASE_NAME");
    const databaseId = get("BLINK_D1_DATABASE_ID");
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) throw new Error("Invalid BLINK_WORKER_NAME.");
    if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) {
        throw new Error("BLINK_DOMAIN must be a hostname without scheme, port or path.");
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(databaseId) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(databaseId)) {
        throw new Error("BLINK_D1_DATABASE_ID must be the real D1 UUID.");
    }
    const base = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
    const config = {
        ...base,
        name,
        keep_vars: true,
        workers_dev: false,
        preview_urls: false,
        routes: [{ pattern: domain, custom_domain: true }],
        d1_databases: [{ binding: "DB", database_name: databaseName, database_id: databaseId, migrations_dir: "migrations" }]
    };
    // Never deploy a simulated Access identity or local runtime variables.
    delete config.access;
    delete config.vars;
    writeFileSync(new URL("../" + filename, import.meta.url), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
    console.log("Generated " + filename);
    const commands = {
        deploy: ["deploy"],
        migrate: ["d1", "migrations", "apply", "DB", "--remote"],
        export: ["d1", "export", "DB", "--remote", "--output", "backup.sql"]
    };
    if (action !== "config") {
        const result = spawnSync(process.platform === "win32" ? "wrangler.cmd" : "wrangler",
            [...commands[action], "--config", filename, ...args],
            { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
        if (result.error) throw result.error;
        process.exitCode = result.status ?? 1;
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
