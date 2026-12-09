// Discover official publisher artwork for every game in the deployed catalog.
const json=(data,status=200,ttl=3600)=>Response.json(data,{status,headers:{"Cache-Control":status===200?"public, max-age="+ttl:"no-store"}});
const unique=a=>[...new Set(a.filter(Boolean))];
function absolute(value,base){if(typeof value!=="string"||!value.trim())return null;try{const u=new URL(value,base);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}}
const priority=x=>x.rel.includes("apple-touch")?500:x.sizes==="any"?400:Math.max(0,...x.sizes.split(/\s+/).map(s=>Number(s.split("x")[0])||0));
export async function onRequestGet({request,params,env}){
 const id=params.id;if(typeof id!=="string"||!(/^[a-z0-9-]{1,50}$/).test(id))return json({error:"Unknown game"},404);
 let catalog;try{
   const res=await env.ASSETS.fetch(new Request(new URL("/games.json",request.url)));
   if(!res.ok)throw Error("Catalog unavailable");catalog=await res.json();if(!Array.isArray(catalog))throw Error("Invalid catalog");
 }catch{return json({error:"Catalog unavailable"},503)}
 const game=catalog.find(g=>g.id===id),page=absolute(game?.url);
 if(!page)return json({error:"Unknown external game"},404);
 // Only curated catalog URLs are fetched, never an arbitrary URL supplied by a visitor.
 const known=unique([...(Array.isArray(game.iconCandidates)?game.iconCandidates:[]),game.artwork,game.favicon].map(x=>absolute(x,page)));
 const fallback=absolute("/favicon.ico",page);
 const cache=globalThis.caches?.default;
 const key=new Request(new URL("/api/game-icon/"+id+"?v=3&source="+encodeURIComponent(JSON.stringify([page,known])),request.url));
 try{const cached=await cache?.match(key);if(cached)return cached}catch{}
 const icons=[],images=[],manifests=[];let base=page,discovered=false;
 try{
   const res=await fetch(page,{redirect:"follow",headers:{Accept:"text/html","User-Agent":"Mozilla/5.0 (compatible; SimplyGames icon discovery)"},signal:AbortSignal.timeout(5000)});
   if(res.ok&&res.headers.get("content-type")?.includes("html")){
     base=res.url||page;
     const parse=new HTMLRewriter().on("base[href]",{element(e){const href=absolute(e.getAttribute("href"),base);if(href&&new URL(href).origin===new URL(base).origin)base=href}}).on("link[href]",{element(e){const rel=(e.getAttribute("rel")||"").toLowerCase(),href=e.getAttribute("href");if(rel.split(/\s+/).some(x=>["icon","apple-touch-icon","apple-touch-icon-precomposed","mask-icon"].includes(x)))icons.push({href,rel,sizes:e.getAttribute("sizes")||""});if(rel.split(/\s+/).includes("manifest"))manifests.push(href)}}).on("meta[content]",{element(e){const property=(e.getAttribute("property")||e.getAttribute("name")||"").toLowerCase();if(["og:image","og:image:secure_url","og:image:url","twitter:image","twitter:image:src","msapplication-tileimage"].includes(property))images.push(e.getAttribute("content"))}});
     await parse.transform(res).arrayBuffer();discovered=true;
   }
 }catch{}
 // Read a declared same-origin web app manifest for PWA artwork when available.
 const manifest=manifests.map(x=>absolute(x,base)).find(x=>x&&new URL(x).origin===new URL(base).origin);
 if(manifest&&icons.length<20){try{
   const r=await fetch(manifest,{redirect:"error",headers:{Accept:"application/manifest+json, application/json"},signal:AbortSignal.timeout(2000)});
   if(r.ok){const d=await r.json();for(const x of (Array.isArray(d.icons)?d.icons:[]).slice(0,20)){if(x&&typeof x.src==="string")icons.push({href:absolute(x.src,manifest),rel:"manifest icon",sizes:typeof x.sizes==="string"?x.sizes:""})}}
 }catch{}}
 icons.sort((a,b)=>priority(b)-priority(a));
 const declared=unique(icons.map(x=>absolute(x.href,base))),artwork=unique(images.map(x=>absolute(x,base)));
 const specific=declared.filter(u=>u.toLowerCase().includes(id));
 const sharedPublisher=new URL(page).pathname!=="/"&&catalog.some(g=>g.id!==id&&absolute(g.url)&&new URL(g.url).origin===new URL(page).origin);
 // Curated official overrides first, then game-specific icons. For shared
 // publisher domains, prefer page artwork over the generic site-wide icon.
 const candidates=unique([...known,...specific,...(sharedPublisher?[...artwork,...declared]:[...declared,...artwork]),fallback]).slice(0,30);
 const out=json({candidates,declared,artwork},200,discovered?3600:120);
 try{await cache?.put(key,out.clone())}catch{}
 return out;
}
