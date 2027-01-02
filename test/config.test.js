import test from "node:test";
import assert from "node:assert/strict";
import { getSlugLength, getBaseUrl, getTelegramAllowedUsers, getFallbackUrl } from "../src/config.js";

const request = new Request("https://go.example.com/webhooks/telegram");
test("runtime default slug length and validation", () => {
    assert.equal(getSlugLength({}),6);
    assert.equal(getSlugLength({SLUG_LENGTH:"8"}),8);
    assert.equal(getSlugLength({SLUG_LENGTH:10}),10);
    assert.throws(() => getSlugLength({SLUG_LENGTH:"0"}));
    assert.throws(() => getSlugLength({SLUG_LENGTH:"6.5"}));
});
test("BASE_URL is optional and validated", () => {
    assert.equal(getBaseUrl({},request),"https://go.example.com");
    assert.equal(getBaseUrl({BASE_URL:"https://short.example.org/"},request),"https://short.example.org");
    assert.throws(() => getBaseUrl({BASE_URL:"https://short.example.org/path"},request));
    assert.throws(() => getBaseUrl({BASE_URL:"javascript:alert(1)"},request));
});
test("Telegram allowlist uses exact identifiers and fails closed", () => {
    for (const input of ["123456,654321", '["123456","654321"]', ["123456",654321]]) {
        const ids=getTelegramAllowedUsers(input);
        assert.equal(ids.has("123456"),true);
        assert.equal(ids.has("123"),false);
    }
    for (const input of [undefined,"","[bad","123456,abc", ["123456",null],{}]) {
        assert.equal(getTelegramAllowedUsers(input).size,0);
    }
});
test("fallback URL validates schemes and prevents direct same-host loops", () => {
    const env={ROOT_URL:"https://example.com/",NOT_FOUND_URL:"https://example.com/missing",INACTIVE_URL:"https://example.com/inactive"};
    assert.equal(getFallbackUrl(env,request,"root"),env.ROOT_URL);
    assert.equal(getFallbackUrl({NOT_FOUND_URL:env.NOT_FOUND_URL},request,"root"),env.NOT_FOUND_URL);
    assert.equal(getFallbackUrl(env,request,"missing"),env.NOT_FOUND_URL);
    assert.equal(getFallbackUrl(env,request,"inactive"),env.INACTIVE_URL);
    assert.equal(getFallbackUrl({NOT_FOUND_URL:"http://go.example.com/"},request,"missing"),null);
    assert.equal(getFallbackUrl({BASE_URL:"https://short.example.org",NOT_FOUND_URL:"https://short.example.org/"},request,"missing"),null);
    assert.equal(getFallbackUrl({NOT_FOUND_URL:"javascript:alert(1)"},request,"missing"),null);
});
