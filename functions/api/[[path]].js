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
 const p=await profile(db,getKey(request));if(!p)return json({error:"Not signed in"},401);
 const url=new URL(request.url);
 const validRoom=s=>typeof s==="string"&&/^[a-z0-9-]{1,50}$/.test(s);
 const nativeGames=new Set(["crowdline","quickfire"]);
 if(request.method==="GET"&&route==="chat"){
   const room=url.searchParams.get("room")||"general";if(!validRoom(room))return json({error:"Invalid room"},400);
   const rows=await db.prepare("SELECT m.id,p.name,m.body,m.game,m.score,m.created,m.profile_id=? AS mine FROM social_messages m JOIN profiles p ON p.id=m.profile_id WHERE m.room=? ORDER BY m.id DESC LIMIT 60").bind(p.id,room).all();
   return json({messages:rows.results.reverse().map(m=>({...m,source:m.game?(nativeGames.has(m.game)?"Native · unverified":"External · self-reported"):null}))});
 }
 if(request.method==="GET"&&route==="leaderboard"){
   const game=url.searchParams.get("game");if(!validRoom(game))return json({error:"Invalid game"},400);
   const period=url.searchParams.get("period")||"all";if(!["all","week","today"].includes(period))return json({error:"Invalid period"},400);
   const since=new Date();if(period==="week")since.setUTCDate(since.getUTCDate()-6);since.setUTCHours(0,0,0,0);
   const rows=period==="all"?await db.prepare("SELECT p.name,s.best,s.updated FROM shared_bests s JOIN profiles p ON p.id=s.profile_id WHERE s.game=? ORDER BY s.best DESC,s.updated ASC,p.id ASC LIMIT 50").bind(game).all():await db.prepare("SELECT p.name,MAX(e.score) AS best,MIN(e.created) AS updated FROM score_events e JOIN profiles p ON p.id=e.profile_id JOIN shared_bests s ON s.profile_id=e.profile_id AND s.game=e.game WHERE e.game=? AND e.created>=? GROUP BY p.id,p.name ORDER BY best DESC,updated ASC,p.id ASC LIMIT 50").bind(game,since.toISOString()).all();
   return json({entries:rows.results,source:nativeGames.has(game)?"Native · client-reported":"External · self-reported"});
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
   await db.prepare("INSERT OR IGNORE INTO score_events(profile_id,event_id,game,score,created) VALUES(?,?,?,?,?)").bind(p.id,b.event,b.game,b.score,new Date().toISOString()).run();
   return json({profile:p,...await state(db,p.id)});
 }
 return json({error:"Not found"},404);
 }catch(e){return json({error:"Account service could not complete the request"},500)}
}
