import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { generateSlug, validateSlug, validateUrl } from "../src/links.js";

function setup() {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
    const DB={prepare(sql){const stmt=db.prepare(sql);function bound(args=[]){return {first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})};}return {...bound(),bind:(...args)=>bound(args)};}};
    const env={DB,ACCESS_AUD:"test-aud",SLUG_LENGTH:"6"}, pending=[];
    const ctx={access:{aud:"test-aud",getIdentity:async()=>({email:"tester@example.com"})},waitUntil(p){pending.push(p);}};
    const call=(path,method="GET",body,auth=ctx.access,origin="https://go.example.com")=>worker.fetch(new Request("https://go.example.com"+path,{method,headers:{Origin:origin,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined}),env,{...ctx,access:auth});
    return {call,db,pending,ctx};
}
test("slug and URL validation",()=>{
    for(let i=0;i<100;i++)assert.match(generateSlug(),/^[A-Za-z0-9]{6}$/);
    assert.throws(()=>validateSlug("ADMIN"));
    assert.throws(()=>validateSlug("space here"));
    assert.throws(()=>validateUrl("javascript:alert(1)"));
    assert.throws(()=>validateUrl("https://user:pass@example.com"));
});
test("admin fails closed, including API and assets; rejects cross-origin mutation",async()=>{
    const {call}=setup();
    for(const path of ["/admin","/admin/","/admin/app.js","/admin/api/links"])assert.equal((await call(path,"GET",undefined,null)).status,403);
    assert.equal((await call("/admin","GET",undefined,{aud:"wrong"})).status,403);
    assert.equal((await call("/admin/api/links","POST",{url:"https://example.com"},undefined,"https://evil.example")).status,403);
    assert.equal((await call("/admin")).status,200);
});
test("CRUD, case sensitivity, redirects, analytics, archive and pagination",async()=>{
    const {call,pending}=setup();
    let res=await call("/admin/api/links","POST",{slug:"Test",url:"https://example.com/path",title:"Test"});
    assert.equal(res.status,201);
    const link=await res.json();
    assert.equal(link.created_by,"tester@example.com");
    assert.equal((await call("/admin/api/links","POST",{slug:"Test",url:"https://example.com"})).status,409);
    assert.equal((await call("/admin/api/links","POST",{slug:"test",url:"https://example.org"})).status,201);
    const auto=await (await call("/admin/api/links","POST",{url:"https://example.net"})).json();
    assert.match(auto.slug,/^[A-Za-z0-9]{6}$/);
    res=await call("/Test?utm_source=newsletter","GET",undefined,null);
    assert.equal(res.status,302);assert.equal(res.headers.get("Location"),"https://example.com/path");assert.equal(res.headers.get("Cache-Control"),"no-store");
    assert.equal((await call("/Test","HEAD",undefined,null)).status,302);
    await Promise.all(pending);
    let stats=await (await call("/admin/api/links/"+link.id+"/stats?days=7")).json();
    assert.equal(stats.total.hits,1);assert.equal(stats.breakdowns.utm_source[0].name,"newsletter");
    assert.equal((await call("/admin/api/links/"+link.id,"PATCH",{active:false})).status,200);
    assert.equal((await call("/Test","GET",undefined,null)).status,410);
    assert.equal((await call("/admin/api/links/"+link.id,"PATCH",{active:true,url:"https://example.edu"})).status,200);
    assert.equal((await call("/Test","HEAD",undefined,null)).headers.get("Location"),"https://example.edu/");
    assert.equal((await call("/admin/api/links/"+link.id,"DELETE")).status,204);
    assert.equal((await call("/Test","GET",undefined,null)).status,404);
    assert.equal((await call("/admin/api/links","POST",{slug:"Test",url:"https://example.com"})).status,409);
    assert.equal((await (await call("/admin/api/links?archived=1")).json()).links[0].id,link.id);
    assert.equal((await (await call("/admin/api/links?archived=0")).json()).links.length,2);
    stats=await (await call("/admin/api/links/"+link.id+"/stats")).json();assert.equal(stats.total.hits,1);
});
