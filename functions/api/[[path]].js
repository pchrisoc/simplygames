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
 if(request.method==="GET"&&route==="me")return json({profile:p,...await state(db,p.id)});
 if(request.method==="POST"&&route==="score"){
   const b=await request.json();if(typeof b.game!=="string"||!/^[a-z0-9-]{1,50}$/.test(b.game)||!Number.isSafeInteger(b.score)||b.score<0||b.score>100000000)return json({error:"Invalid score"},400);
   await db.prepare("INSERT INTO scores(profile_id,game,best,played,updated) VALUES(?,?,?,1,?) ON CONFLICT(profile_id,game) DO UPDATE SET best=MAX(best,excluded.best),played=played+1,updated=excluded.updated").bind(p.id,b.game,b.score,new Date().toISOString()).run();
   return json({profile:p,...await state(db,p.id)});
 }
 return json({error:"Not found"},404);
 }catch(e){return json({error:"Account service could not complete the request"},500)}
}
