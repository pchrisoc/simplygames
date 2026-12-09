// Resolve public publisher-declared icons; do not proxy gameplay or credentials.
const pages={krillocity:"https://playdaily.org/krillocity",noillirk:"https://playdaily.org/noillirk",farflung:"https://farflung.game/",jinxed:"https://jinxed.party/"};
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":status===200?"public, max-age=3600":"no-store"}});
export async function onRequestGet({request,params}){
 const id=params.id,page=pages[id];if(!page)return json({error:"Unknown game"},404);
 const cache=caches.default,key=new Request(new URL("/api/game-icon/"+id,request.url));
 const cached=await cache.match(key);if(cached)return cached;
 try{
 const res=await fetch(page,{redirect:"follow",headers:{Accept:"text/html","User-Agent":"SimplyGames icon discovery"},signal:AbortSignal.timeout(7000)});
 if(!res.ok||!res.headers.get("content-type")?.includes("html"))return json({error:"Publisher unavailable"},502);
 const icons=[],images=[];let base=res.url||page;
 const parse=new HTMLRewriter().on("link[href]",{element(e){const rel=(e.getAttribute("rel")||"").toLowerCase(),href=e.getAttribute("href");if(rel.split(/\s+/).some(x=>x==="icon"||x==="apple-touch-icon"||x==="apple-touch-icon-precomposed"))icons.push({href,rel,sizes:e.getAttribute("sizes")||""})}}).on("meta[content]",{element(e){const property=(e.getAttribute("property")||e.getAttribute("name")||"").toLowerCase();if(["og:image","og:image:secure_url","twitter:image","twitter:image:src"].includes(property))images.push(e.getAttribute("content"))}});
 await parse.transform(res).arrayBuffer();
 const absolute=s=>{try{const u=new URL(s,base);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null}catch{return null}};
 const unique=a=>[...new Set(a.filter(Boolean))];
 const priority=x=>x.rel.includes("apple-touch")?500:x.sizes==="any"?400:Math.max(0,...x.sizes.split(/\s+/).map(s=>Number(s.split("x")[0])||0));
 icons.sort((a,b)=>priority(b)-priority(a));
 const declared=unique(icons.map(x=>absolute(x.href))),artwork=unique(images.map(absolute));
 const specific=declared.filter(u=>u.toLowerCase().includes(id));
 // PlayDaily uses one site-wide favicon; prefer a game-specific declared icon,
 // then publisher social artwork, before the shared favicon.
 const candidates=id==="krillocity"||id==="noillirk"?unique([...specific,...artwork,...declared,absolute("/favicon.ico")]):unique([...declared,...artwork,absolute("/favicon.ico")]);
 const out=json({candidates,declared,artwork});await cache.put(key,out.clone());return out;
 }catch{return json({error:"Publisher icon discovery failed"},502)}
}
