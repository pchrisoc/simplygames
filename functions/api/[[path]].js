// Cloudflare Pages Function. Bind a D1 database as DB.
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers}});
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,"0")).join("");
const cookie=s=>"__Host-sg="+s+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000";
const getKey=r=>r.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-sg=([a-f0-9]{64})(?:;|$)/)?.[1];
const validKey=k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k);
async function profile(db,key){return validKey(key)?db.prepare("SELECT id,name FROM profiles WHERE key_hash=?").bind(await hash(key)).first():null}
async function state(db,id){const scores=await db.prepare("SELECT game,best,played,updated FROM scores WHERE profile_id=? ORDER BY updated DESC").bind(id).all();return {scores:scores.results}}
export async function onRequest({request,env,params}){
 try{
 const db=env.DB;if(!db)return json({error:"Account storage is not configured"},503);
 const route=Array.isArray(params.path)?params.path.join("/"):params.path||"";
 if(request.method==="POST"&&request.headers.get("Origin")!==new URL(request.url).origin)return json({error:"Invalid origin"},403);
 if(request.method==="POST"&&!(request.headers.get("Content-Type")||"").startsWith("application/json"))return json({error:"JSON required"},415);
 if(request.method==="POST"&&route==="create"){
   const body=await request.json(),name=typeof body.name==="string"?body.name.trim():"";
   if(!name||name.length>40)return json({error:"Name must be 1–40 characters"},400);
   const key=token(),id=crypto.randomUUID();
   await db.prepare("INSERT INTO profiles(id,name,key_hash) VALUES(?,?,?)").bind(id,name,await hash(key)).run();
   return json({profile:{id,name},key,scores:[]},201,{"Set-Cookie":cookie(key)});
 }
 if(request.method==="POST"&&route==="login"){
   const {key}=await request.json(),p=await profile(db,key);
   if(!p)return json({error:"Invalid sign-in key"},401);
   return json({profile:p,...await state(db,p.id)},200,{"Set-Cookie":cookie(key)});
 }
 if(request.method==="POST"&&route==="logout")return json({ok:true},200,{"Set-Cookie":"__Host-sg=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0"});
 // Public curation feed: no account identifiers or private profile information.
 if(request.method==="GET"&&route==="suggestion-feed"){
   const u=new URL(request.url),after=Number(u.searchParams.get("after")||0);
   if(!Number.isSafeInteger(after)||after<0)return json({error:"Invalid cursor"},400);
   const rows=await db.prepare("SELECT id,title,url FROM game_suggestions WHERE id>? ORDER BY id LIMIT 51").bind(after).all();
   const list=rows.results.slice(0,50);return json({suggestions:list,next:rows.results.length>50?list.at(-1).id:null});
 }
 const p=await profile(db,getKey(request));if(!p)return json({error:"Not signed in"},401);
 const url=new URL(request.url);
 const validRoom=s=>typeof s==="string"&&/^[a-z0-9-]{1,50}$/.test(s);
 const nativeGames=new Set(["crowdline","quickfire"]);
 if(request.method==="POST"&&route==="suggestions"){
   const b=await request.json(),title=typeof b.title==="string"?b.title.trim():"";
   if(!title||title.length>100||/[\u0000-\u001f\u007f]/.test(title))return json({error:"Enter a game title of 1–100 characters."},400);
   let gameUrl;try{
     if(typeof b.url!=="string"||b.url.length>500)throw Error();
     const u=new URL(b.url.trim());
     if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||u.hostname.endsWith(".local")||u.hostname.endsWith(".internal")||u.hostname.endsWith(".localhost")||/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)||u.hostname.includes(":"))throw Error();
     u.search="";u.hash="";gameUrl=u.href;
   }catch{return json({error:"Enter a public HTTPS game website (no private links)."},400)}
   const cutoff=new Date(Date.now()-86400000).toISOString(),created=new Date().toISOString();
   const prior=await db.prepare("SELECT id FROM game_suggestions WHERE url=?").bind(gameUrl).first();
   if(prior)return json({error:"This game URL has already been suggested."},409);
   const result=await db.prepare("INSERT OR IGNORE INTO game_suggestions(profile_id,title,url,created) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM game_suggestions WHERE profile_id=? AND created>=?) < 3").bind(p.id,title,gameUrl,created,p.id,cutoff).run();
   if(!result.meta.changes)return json({error:"Suggestion already submitted or daily limit reached."},429);
   return json({ok:true},201);
 }
 if(request.method==="GET"&&route==="suggestions"){
   const rows=await db.prepare("SELECT id,title,url,created FROM game_suggestions WHERE profile_id=? ORDER BY id DESC LIMIT 50").bind(p.id).all();return json({suggestions:rows.results});
 }

 if(request.method==="GET"&&route==="chat"){
   const room=url.searchParams.get("room")||"general";if(!validRoom(room))return json({error:"Invalid room"},400);
   const rows=await db.prepare("SELECT m.id,p.name,m.body,m.game,m.score,m.created,m.profile_id=? AS mine FROM social_messages m JOIN profiles p ON p.id=m.profile_id WHERE m.room=? ORDER BY m.id DESC LIMIT 60").bind(p.id,room).all();
   return json({messages:rows.results.reverse().map(m=>({...m,source:m.game?(nativeGames.has(m.game)?"Native · unverified":"External · self-reported"):null}))});
 }
 if(request.method==="GET"&&route==="leaderboard"){
   const game=url.searchParams.get("game");if(!validRoom(game))return json({error:"Invalid game"},400);
   const period=url.searchParams.get("period")||"all";if(!["all","week","today","month"].includes(period))return json({error:"Invalid period"},400);
   const since=new Date();if(period==="week")since.setUTCDate(since.getUTCDate()-6);if(period==="month")since.setUTCDate(since.getUTCDate()-29);since.setUTCHours(0,0,0,0);
   const rows=period==="all"?await db.prepare("SELECT p.name,s.best,s.updated,p.id=? AS mine,COALESCE((SELECT t.source FROM score_events e LEFT JOIN score_event_sources t ON t.profile_id=e.profile_id AND t.event_id=e.event_id WHERE e.profile_id=s.profile_id AND e.game=s.game AND e.score=s.best AND e.created<=s.updated ORDER BY e.created ASC,e.event_id ASC LIMIT 1),'unknown') AS source FROM shared_bests s JOIN profiles p ON p.id=s.profile_id WHERE s.game=? ORDER BY s.best DESC,s.updated ASC,p.id ASC LIMIT 50").bind(p.id,game).all():await db.prepare("WITH ranked AS (SELECT e.profile_id,e.score,e.created,COALESCE(t.source,'unknown') AS source,ROW_NUMBER() OVER (PARTITION BY e.profile_id ORDER BY e.score DESC,e.created ASC,e.event_id ASC) AS n FROM score_events e JOIN shared_bests s ON s.profile_id=e.profile_id AND s.game=e.game LEFT JOIN score_event_sources t ON t.profile_id=e.profile_id AND t.event_id=e.event_id WHERE e.game=? AND e.created>=?) SELECT p.name,r.score AS best,r.created AS updated,r.source,p.id=? AS mine FROM ranked r JOIN profiles p ON p.id=r.profile_id WHERE r.n=1 ORDER BY r.score DESC,r.created ASC,p.id ASC LIMIT 50").bind(game,since.toISOString(),p.id).all();
   return json({entries:rows.results,source:"Community scores · unverified"});
 }
 if(request.method==="POST"&&(route==="chat"||route==="share")){
   const b=await request.json(),room=b.room||"general";if(!validRoom(room))return json({error:"Invalid room"},400);
   const now=new Date().toISOString(),cutoff=new Date(Date.now()-10000).toISOString();
   let body="",game=null,score=null;
   if(route==="chat"){body=typeof b.body==="string"?b.body.trim():"";if(!body||body.length>500)return json({error:"Message must be 1–500 characters"},400)}
   else {game=b.game;if(!validRoom(game))return json({error:"Invalid game"},400);const record=await db.prepare("SELECT best FROM scores WHERE profile_id=? AND game=?").bind(p.id,game).first();if(!record)return json({error:"Play or log a score first"},400);score=record.best}
   const inserted=await db.prepare("INSERT INTO social_messages(profile_id,room,body,game,score,created) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM social_messages WHERE profile_id=? AND created>=?) < 4").bind(p.id,room,body,game,score,now,p.id,cutoff).run();
   if(!inserted.meta.changes)return json({error:"Too many messages. Try again shortly."},429);
   if(game)await db.prepare("INSERT INTO shared_bests(profile_id,game,best,updated) VALUES(?,?,?,?) ON CONFLICT(profile_id,game) DO UPDATE SET best=MAX(best,excluded.best),updated=CASE WHEN excluded.best>best THEN excluded.updated ELSE updated END").bind(p.id,game,score,now).run();
   return json({ok:true});
 }
 if(request.method==="POST"&&route==="unshare"){
   const b=await request.json();if(!validRoom(b.game))return json({error:"Invalid game"},400);
   await db.batch([db.prepare("DELETE FROM shared_bests WHERE profile_id=? AND game=?").bind(p.id,b.game),db.prepare("DELETE FROM social_messages WHERE profile_id=? AND game=?").bind(p.id,b.game)]);return json({ok:true});
 }
 if(request.method==="POST"&&route==="delete-message"){
   const b=await request.json();if(!Number.isSafeInteger(b.id)||b.id<1)return json({error:"Invalid message"},400);
   await db.prepare("DELETE FROM social_messages WHERE profile_id=? AND id=?").bind(p.id,b.id).run();return json({ok:true});
 }
 if(request.method==="GET"&&route==="me")return json({profile:p,...await state(db,p.id)});
 if(request.method==="POST"&&route==="score"){
   const b=await request.json();if(typeof b.game!=="string"||!/^[a-z0-9-]{1,50}$/.test(b.game)||typeof b.event!=="string"||!/^[0-9a-f-]{36}$/.test(b.event)||!Number.isSafeInteger(b.score)||b.score<0||b.score>100000000)return json({error:"Invalid score"},400);
   const source=["manual","automatic"].includes(b.source)?b.source:"unknown",created=new Date().toISOString();
   await db.batch([db.prepare("INSERT OR IGNORE INTO score_events(profile_id,event_id,game,score,created) VALUES(?,?,?,?,?)").bind(p.id,b.event,b.game,b.score,created),db.prepare("INSERT OR IGNORE INTO score_event_sources(profile_id,event_id,source) SELECT profile_id,event_id,? FROM score_events WHERE profile_id=? AND event_id=? AND created=?").bind(source,p.id,b.event,created)]);
   return json({profile:p,...await state(db,p.id)});
 }
 return json({error:"Not found"},404);
 }catch(e){return json({error:"Account service could not complete the request"},500)}
}
