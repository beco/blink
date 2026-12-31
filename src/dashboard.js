export const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shortener</title><link rel="stylesheet" href="/admin/app.css"></head>
<body><main><header><div><h1>Shortener</h1><p id="identity"></p></div><a href="/cdn-cgi/access/logout">Sign out</a></header>
<section><h2 id="form-heading">Create link</h2><form id="editor">
<label>Destination URL<input id="url" type="url" required maxlength="4096" placeholder="https://example.com/article"></label>
<div class="form-row"><label>Custom slug (optional)<input id="slug" maxlength="64" placeholder="Auto-generated"></label><label>Title<input id="title" maxlength="200" placeholder="Optional label"></label></div>
<div class="actions"><button id="save" type="submit">Create link</button><button id="cancel" type="button" hidden>Cancel edit</button></div></form>
<p id="notice" role="status"></p></section>
<section><div class="section-head"><h2>Links</h2><label class="check"><input id="archive" type="checkbox"> Archived</label></div>
<form id="search-form" class="form-row"><input id="search" placeholder="Search links" aria-label="Search links"><button>Search</button></form>
<div id="links"></div><div class="pagination"><button id="previous">Previous</button><span id="page"></span><button id="next">Next</button></div></section>
<section id="stats" hidden><div class="section-head"><h2 id="stats-title">Statistics</h2><button id="close-stats">Close</button></div><label>Range<select id="range"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option></select></label><p class="muted">UTC · successful GET redirects, including suspected bots; not unique visitors.</p><div id="stats-content"></div></section>
</main><script type="module" src="/admin/app.js"></script></body></html>`;

export const CSS = `
:root{font-family:system-ui,sans-serif;color:#17212b;background:#f5f6f8;line-height:1.5;color-scheme:light}
*{box-sizing:border-box} main{max-width:950px;padding:24px;margin:auto} header,.section-head,.form-row,.actions,.pagination,.link-row,.metric-row{display:flex;gap:12px;align-items:center} header,.section-head,.pagination{justify-content:space-between} header{margin-bottom:16px} h1{font-size:32px;letter-spacing:-1.4px;margin:0} h2{font-size:18px;margin:0 0 10px} p{margin:4px 0} section{background:white;border:1px solid #dce0e6;border-radius:12px;padding:20px;margin-bottom:18px} label{display:block;font-size:13px;font-weight:600} label input,label select{display:block;margin:5px 0 12px} .form-row>label,.form-row>input{flex:1;min-width:0} input,select,button{font:inherit} input:not([type=checkbox]),select{width:100%;border:1px solid #c8cdd5;border-radius:7px;padding:9px;color:inherit;background:white} button{border:1px solid #c8cdd5;border-radius:7px;background:#fff;padding:8px 12px;cursor:pointer;color:inherit;white-space:nowrap} button:disabled{opacity:.45;cursor:default} button[type=submit],#save{background:#162b45;color:white;border-color:#162b45} a{color:#245b9e} .check{display:flex;gap:6px;align-items:center;white-space:nowrap}.check input{margin:0} .link-row{padding:14px 0;border-bottom:1px solid #e7eaf0;justify-content:space-between;flex-wrap:wrap}.link-main{flex:1;min-width:180px;overflow-wrap:anywhere}.link-main a{font-weight:700}.muted,#identity{color:#657183;font-size:13px}.destination{font-size:13px;color:#657183;overflow-wrap:anywhere}.status{font-size:12px;font-weight:600;color:#227354}.inactive{color:#9b5916}.archived{color:#64748b}.link-actions{display:flex;gap:6px;flex-wrap:wrap}.link-actions button{font-size:13px}.pagination{margin-top:16px}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0}.metric{padding:12px;background:#f4f6f9;border-radius:8px;color:#586477}.metric strong{display:block;font-size:25px;color:#17212b}.bar-row{display:grid;grid-template-columns:minmax(90px,130px) 1fr 50px;gap:8px;align-items:center;margin:5px 0;font-size:12px}.bar-row span{overflow-wrap:anywhere}.bar-row meter{width:100%;height:16px;accent-color:#3777ac}.breakdowns{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:20px 0} .breakdown h3{font-size:14px;margin:0 0 8px} #notice{min-height:1.5em;color:#227354} #notice.error{color:#a61f32} [hidden]{display:none!important} @media(max-width:600px){main{padding:12px}section{padding:14px}.form-row{flex-wrap:wrap}.form-row>label{flex-basis:100%}.metrics,.breakdowns{grid-template-columns:1fr}.link-actions{width:100%}h1{font-size:26px}}
`;

export const JS = String.raw`
const $ = id => document.getElementById(id);
let editing = null, selected = null, page = 1, statsVersion = 0, listVersion = 0;
const notice = (message, error=false) => { $("notice").textContent=message; $("notice").className=error?"error":""; };
function el(tag,text,cls) {
    const node=document.createElement(tag); if(text!==undefined) node.textContent=text; if(cls) node.className=cls; return node;
}
function button(text, action) {
    const b=el("button",text); b.type="button"; b.addEventListener("click",async()=>{b.disabled=true;try{await action();}catch(e){notice(e.message,true);}finally{b.disabled=false;}});return b;
}
async function api(path,method="GET",data) {
    const response=await fetch("/admin/api"+path,{method,headers:data?{"Content-Type":"application/json"}:{},body:data?JSON.stringify(data):undefined});
    if(response.status===204)return null;
    if(!(response.headers.get("content-type")||"").includes("application/json"))throw Error("Session may have expired. Reload to sign in again.");
    const result=await response.json(); if(!response.ok)throw Error(result.error||"Request failed"); return result;
}
function resetEditor(){
    editing=null;$("editor").reset();$("slug").disabled=false;$("form-heading").textContent="Create link";$("save").textContent="Create link";$("cancel").hidden=true;
}
function edit(link){
    editing=link.id;$("url").value=link.url;$("slug").value=link.slug;$("slug").disabled=true;$("title").value=link.title;$("form-heading").textContent="Edit /"+link.slug;$("save").textContent="Save changes";$("cancel").hidden=false;$("editor").scrollIntoView({behavior:"smooth"});$("url").focus();
}
async function loadLinks(){
    const version=++listVersion;
    const q=new URLSearchParams({q:$("search").value,page,archived:$("archive").checked?"1":"0"});
    const data=await api("/links?"+q);if(version!==listVersion)return;
    const view=$("links");view.replaceChildren();
    if(!data.links.length)view.append(el("p","No links found.","muted"));
    for(const link of data.links){
        const row=el("div",undefined,"link-row"),main=el("div",undefined,"link-main"),actions=el("div",undefined,"link-actions");
        const short=location.origin+"/"+link.slug,a=el("a","/"+link.slug);a.href=short;a.target="_blank";a.rel="noopener noreferrer";
        main.append(a,el("div",link.title||link.url,"destination"));
        if(link.title)main.append(el("div",link.url,"destination"));
        main.append(el("div",link.hits+" hits · "+(link.deleted_at?"Archived":link.active?"Active":"Inactive"),"status "+(link.deleted_at?"archived":link.active?"":"inactive")));
        actions.append(button("Copy",async()=>{await navigator.clipboard.writeText(short);notice("Copied "+short);}),button("Stats",()=>showStats(link.id)));
        if(!link.deleted_at)actions.append(button("Edit",()=>edit(link)),button(link.active?"Deactivate":"Activate",async()=>{await api("/links/"+link.id,"PATCH",{active:!link.active});await loadLinks();}),button("Delete",async()=>{if(!confirm("Archive /"+link.slug+"? It will stop redirecting and the slug stays reserved."))return;await api("/links/"+link.id,"DELETE");if(editing===link.id)resetEditor();notice("Link archived.");await loadLinks();}));
        row.append(main,actions);view.append(row);
    }
    $("page").textContent="Page "+data.page;$("previous").disabled=page===1;$("next").disabled=!data.hasMore;
}
function bars(items){
    const wrap=el("div"),max=Math.max(1,...items.map(i=>i.hits));
    if(!items.length)wrap.append(el("p","No recorded hits.","muted"));
    for(const item of items){
        const row=el("div",undefined,"bar-row"),meter=el("meter");meter.min=0;meter.max=max;meter.value=item.hits;
        row.append(el("span",item.name),meter,el("span",String(item.hits)));wrap.append(row);
    }return wrap;
}
async function showStats(id){
    selected=id;const version=++statsVersion;
    $("stats").hidden=false;$("stats-content").replaceChildren(el("p","Loading…"));
    const data=await api("/links/"+id+"/stats?days="+$("range").value);if(version!==statsVersion)return;
    $("stats-title").textContent="Statistics /"+data.link.slug;
    const content=$("stats-content"),metrics=el("div",undefined,"metrics");content.replaceChildren();
    for(const [label,count] of [["All-time hits",data.total.hits],["Period hits",data.range.hits],["Suspected bots (period)",data.range.suspected_bots]]){
        const m=el("div",label,"metric");m.append(el("strong",String(count)));metrics.append(m);
    }
    content.append(metrics,el("h3","Daily hits"));
    const counts=new Map(data.daily.map(x=>[x.day,x.hits])),days=[];
    for(let i=data.days-1;i>=0;i--){const date=new Date();date.setUTCDate(date.getUTCDate()-i);const name=date.toISOString().slice(0,10);days.push({name,hits:counts.get(name)||0});}
    content.append(bars(days));
    const grid=el("div",undefined,"breakdowns");
    for(const [key,label] of Object.entries({country:"Countries",city:"Cities",referer:"Referrers",device:"Devices",browser:"Browsers",os:"Operating systems",utm_source:"UTM sources",utm_medium:"UTM media",utm_campaign:"UTM campaigns"})){
        const group=el("div",undefined,"breakdown");group.append(el("h3",label),bars(data.breakdowns[key]));grid.append(group);
    }
    content.append(grid);$("stats").scrollIntoView({behavior:"smooth"});
}
$("editor").addEventListener("submit",async e=>{
    e.preventDefault();$("save").disabled=true;
    try{const data={url:$("url").value,title:$("title").value};if(editing){await api("/links/"+editing,"PATCH",data);notice("Link updated.");}else{data.slug=$("slug").value;const link=await api("/links","POST",data);notice("Created "+location.origin+"/"+link.slug);}
    resetEditor();page=1;$("archive").checked=false;$("search").value="";await loadLinks();}catch(e){notice(e.message,true);}finally{$("save").disabled=false;}
});
$("cancel").addEventListener("click",resetEditor);
function refresh(){loadLinks().catch(e=>notice(e.message,true));}
$("search-form").addEventListener("submit",e=>{e.preventDefault();page=1;refresh();});
$("archive").addEventListener("change",()=>{page=1;refresh();});$("previous").addEventListener("click",()=>{page--;refresh();});$("next").addEventListener("click",()=>{page++;refresh();});
$("close-stats").addEventListener("click",()=>{selected=null;statsVersion++;$("stats").hidden=true;});
$("range").addEventListener("change",()=>{if(selected)showStats(selected).catch(e=>notice(e.message,true));});
api("/me").then(data=>{$("identity").textContent=data.email;return loadLinks();}).catch(e=>notice(e.message,true));
`;
