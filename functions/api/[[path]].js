import {dailyCycle,resetZones,isDailyLimited,unrankedGames,scoreMaximums,lowerWinsGames} from './daily.js';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
// Cloudflare Pages Function. Bind a D1 database as DB.
// Fixed, server-owned identifiers only; never interpolate a user-supplied game ID into SQL.
const lowerList=[...lowerWinsGames].map(g=>"'"+g+"'").join(",");
const rankValue=(game,value)=>"CASE WHEN "+game+" IN ("+lowerList+") THEN -"+value+" ELSE "+value+" END";
const bestValue=(game,value)=>"CASE WHEN "+game+" IN ("+lowerList+") THEN MIN("+value+") ELSE MAX("+value+") END";
// Whole-word profanity filter; applied on write and read to cover existing chat.
const profanityWords=["fuck(?:s|ed|ing|er|ers)?","motherfuck(?:er|ers|ing)?","shit(?:s|ty|ting|head|heads)?","bullshit","asshole(?:s)?","bitch(?:es|y|ing)?","bastard(?:s)?","dick(?:s|head|heads)?","cunt(?:s)?","piss(?:ed|ing)?","whore(?:s)?","slut(?:s)?","twat(?:s)?","cock(?:sucker|suckers|s)?","fag(?:s|got|gots)?","nigg(?:er|ers|a|as)","retard(?:ed|s)?","damn(?:ed|it)?","crap","ass"];
const profanityPattern=new RegExp("(?<![\\p{L}\\p{N}_])(?:"+profanityWords.join("|") + ")(?![\\p{L}\\p{N}_])","giu");
const profanityObfuscated=/(?<![\p{L}\p{N}_])(?:f[\W_]*[u*@][\W_]*c?[\W_]*k|sh[\W_]*[i1!*][\W_]*t|b[\W_]*[i1!*][\W_]*t[\W_]*c[\W_]*h)(?![\p{L}\p{N}_])/giu;
function censorChat(body){return String(body??"").replace(profanityPattern,m=>"*".repeat([...m].length)).replace(profanityObfuscated,m=>"*".repeat([...m].length))}
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers}});
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,"0")).join("");
const cookie=s=>"__Host-sg="+s+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000";
const getKey=r=>r.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-sg=([a-f0-9]{64})(?:;|$)/)?.[1];
const validKey=k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k);
async function profile(db,key){
 if(!validKey(key))return null;
 return db.prepare("SELECT p.id,p.name FROM auth_sessions s JOIN profiles p ON p.id=s.profile_id WHERE s.token_hash=? AND s.expires>?").bind(await hash(key),Date.now()).first()
}
const rpID="games.simplyhost.org",rpOrigin="https://games.simplyhost.org";
const normalizeUsername=s=>typeof s==="string"?s.trim().replace(/^@/,""):"";
const validUsername=s=>/^[a-zA-Z0-9_.-]{2,32}$/.test(s);
async function usernameFor(db,id){return (await db.prepare("SELECT username FROM profile_usernames WHERE profile_id=?").bind(id).first())?.username||null}
async function usernameOwner(db,name){return db.prepare("SELECT profile_id FROM profile_usernames WHERE username=? COLLATE NOCASE").bind(name).first()}
async function usernameStatement(db,id,name){return db.prepare("INSERT INTO profile_usernames(profile_id,username) VALUES(?,?)").bind(id,name)}
async function withUsername(db,p){return {...p,username:await usernameFor(db,p.id)}}
const encode=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const flowCookie=k=>"__Host-sg-flow="+k+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=300";
const getFlow=r=>r.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-sg-flow=([a-f0-9]{64})(?:;|$)/)?.[1];
async function newFlow(db,kind,challenge,id=null,name=null){
 const k=token();await db.batch([db.prepare("DELETE FROM webauthn_flows WHERE expires<=?").bind(Date.now()),db.prepare("INSERT INTO webauthn_flows(flow_hash,kind,challenge,profile_id,name,expires) VALUES(?,?,?,?,?,?)").bind(await hash(k),kind,challenge,id,name,Date.now()+300000)]);return k
}
async function takeFlow(db,request,kind){
 const k=getFlow(request);if(!validKey(k))return null;
 return db.prepare("DELETE FROM webauthn_flows WHERE flow_hash=? AND kind=? AND expires>? RETURNING kind,challenge,profile_id,name").bind(await hash(k),kind,Date.now()).first()
}
async function sessionStatement(db,id,k){return db.prepare("INSERT INTO auth_sessions(token_hash,profile_id,expires) VALUES(?,?,?)").bind(await hash(k),id,Date.now()+2592000000)}
function transports(value){return Array.isArray(value)?value.filter(x=>["usb","nfc","ble","internal","hybrid","smart-card"].includes(x)):[]}
async function passkeyRoute(db,request,route){
 if(new URL(request.url).origin!==rpOrigin)return json({error:"Passkeys are available at "+rpOrigin},400);
 if(request.method!=="POST")return json({error:"Method not allowed"},405);
 const b=await request.json();
 if(route==="passkey/register-options"){
   const enroll=b.enroll===true,p=await profile(db,getKey(request));
   if(enroll&&!p)return json({error:"Sign in before adding a passkey"},401);
   if(!enroll&&p)return json({error:"Use Add passkey for your existing profile"},409);
   const name=enroll?p.name:normalizeUsername(b.name);
   if(!enroll&&!validUsername(name))return json({error:"Choose a username of 2–32 letters, numbers, dots, hyphens or underscores"},400);
   if(!enroll&&await usernameOwner(db,name))return json({error:"Username is already taken"},409);
   const id=enroll?p.id:crypto.randomUUID();
   const old=enroll?(await db.prepare("SELECT credential_id,transports FROM passkeys WHERE profile_id=?").bind(id).all()).results:[];
   if(old.length>=10)return json({error:"Maximum of ten passkeys per profile"},400);
   const options=await generateRegistrationOptions({rpName:"SimplyGames",rpID,userID:new TextEncoder().encode(id),userName:enroll?(await usernameFor(db,id)||name):name,userDisplayName:name,attestationType:"none",timeout:60000,excludeCredentials:old.map(x=>({id:x.credential_id,transports:JSON.parse(x.transports)})),authenticatorSelection:{residentKey:"required",userVerification:"required"},supportedAlgorithmIDs:[-7,-257]});
   const flow=await newFlow(db,enroll?"enroll":"create",options.challenge,id,name);return json({options},200,{"Set-Cookie":flowCookie(flow)});
 }
 if(route==="passkey/register"){
   const enroll=b.enroll===true,p=await profile(db,getKey(request)),flow=await takeFlow(db,request,enroll?"enroll":"create");
   if(!flow||enroll&&p?.id!==flow.profile_id||!enroll&&p)return json({error:"Passkey registration expired. Try again."},400);
   let result;try{result=await verifyRegistrationResponse({response:b.response,expectedChallenge:flow.challenge,expectedOrigin:rpOrigin,expectedRPID:rpID,requireUserVerification:true})}catch{return json({error:"Passkey registration could not be verified"},400)}
   if(!result.verified||!result.registrationInfo)return json({error:"Passkey registration failed"},400);
   const c=result.registrationInfo.credential,id=flow.profile_id,now=new Date().toISOString(),k=token();
   const inserts=[];
   if(!enroll){if(await usernameOwner(db,flow.name))return json({error:"Username is already taken. Choose another."},409);inserts.push(db.prepare("INSERT INTO profiles(id,name,key_hash) VALUES(?,?,?)").bind(id,flow.name,"passkey-only:"+id),await usernameStatement(db,id,flow.name));}
   inserts.push(db.prepare("INSERT INTO passkeys(credential_id,profile_id,public_key,counter,transports,created) VALUES(?,?,?,?,?,?)").bind(c.id,id,encode(c.publicKey),c.counter,JSON.stringify(transports(c.transports)),now));
   if(!enroll)inserts.push(await sessionStatement(db,id,k));
   try{await db.batch(inserts)}catch(e){if(!enroll&&await usernameOwner(db,flow.name))return json({error:"Username is already taken. Choose another."},409);throw e}
   const data={profile:await withUsername(db,{id,name:flow.name}),...await state(db,id)};
   return json(data,enroll?200:201,enroll?{}:{"Set-Cookie":cookie(k)});
 }
 if(route==="passkey/login-options"){
   const options=await generateAuthenticationOptions({rpID,userVerification:"required",timeout:60000,allowCredentials:[]});
   const flow=await newFlow(db,"login",options.challenge);return json({options},200,{"Set-Cookie":flowCookie(flow)});
 }
 if(route==="passkey/login"){
   const flow=await takeFlow(db,request,"login");if(!flow)return json({error:"Passkey request expired. Try again."},400);
   const response=b.response;if(typeof response?.id!=="string"||response.id.length>2048)return json({error:"Invalid passkey"},400);
   const row=await db.prepare("SELECT k.*,p.name FROM passkeys k JOIN profiles p ON p.id=k.profile_id WHERE credential_id=?").bind(response.id).first();
   if(!row)return json({error:"Passkey not registered"},401);
   if(response.response?.userHandle!==encode(new TextEncoder().encode(row.profile_id)))return json({error:"Passkey account does not match"},401);
   let result;try{result=await verifyAuthenticationResponse({response,expectedChallenge:flow.challenge,expectedOrigin:rpOrigin,expectedRPID:rpID,credential:{id:row.credential_id,publicKey:decode(row.public_key),counter:row.counter,transports:JSON.parse(row.transports)},requireUserVerification:true})}catch{return json({error:"Passkey could not be verified"},401)}
   if(!result.verified)return json({error:"Passkey sign-in failed"},401);
   const updated=await db.prepare("UPDATE passkeys SET counter=? WHERE credential_id=? AND counter=?").bind(result.authenticationInfo.newCounter,row.credential_id,row.counter).run();if(!updated.meta.changes)return json({error:"Concurrent sign-in. Try again."},409);
   const k=token();await db.batch([db.prepare("DELETE FROM auth_sessions WHERE expires<=?").bind(Date.now()),await sessionStatement(db,row.profile_id,k)]);
   return json({profile:await withUsername(db,{id:row.profile_id,name:row.name}),...await state(db,row.profile_id)},200,{"Set-Cookie":cookie(k)});
 }
 return json({error:"Not found"},404)
}
async function state(db,id){const scores=await db.prepare("SELECT game,best,played,updated FROM scores WHERE profile_id=? ORDER BY updated DESC").bind(id).all();return {scores:scores.results}}
export async function onRequest({request,env,params}){
 try{
 const db=env.DB;if(!db)return json({error:"Account storage is not configured"},503);
 const route=Array.isArray(params.path)?params.path.join("/"):params.path||"";
 if(request.method==="POST"&&request.headers.get("Origin")!==new URL(request.url).origin)return json({error:"Invalid origin"},403);
 if(request.method==="POST"&&!(request.headers.get("Content-Type")||"").startsWith("application/json"))return json({error:"JSON required"},415);
 if(route.startsWith("passkey/"))return await passkeyRoute(db,request,route);
 if(request.method==="POST"&&route==="create")return json({error:"Create your account using a passkey. Refresh the website."},410);
 if(request.method==="POST"&&route==="login")return json({error:"Sign in with your passkey. Refresh the website."},410);
 if(request.method==="POST"&&route==="logout"){const k=getKey(request);if(validKey(k)){await db.prepare("DELETE FROM auth_sessions WHERE token_hash=?").bind(await hash(k)).run()}return json({ok:true},200,{"Set-Cookie":"__Host-sg=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0"});}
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
 if(request.method==="POST"&&route==="username"){
   const b=await request.json(),name=normalizeUsername(b.username);
   if(!validUsername(name))return json({error:"Choose a username of 2–32 letters, numbers, dots, hyphens or underscores"},400);
   const existing=await usernameFor(db,p.id);
   if(existing)return json({error:"Your username is already set"},409);
   if(await usernameOwner(db,name))return json({error:"Username is already taken"},409);
   try{await (await usernameStatement(db,p.id,name)).run()}catch(e){if(await usernameOwner(db,name)||await usernameFor(db,p.id))return json({error:"Username is already taken or set"},409);throw e}
   return json({profile:await withUsername(db,p),...await state(db,p.id)});
 }
 if(request.method==="GET"&&route==="friends"){
   const rows=await db.prepare("SELECT p.id,p.name,u.username,f.status,f.requested_by=? AS outgoing FROM friendships f JOIN profiles p ON p.id=CASE WHEN f.profile_a=? THEN f.profile_b ELSE f.profile_a END LEFT JOIN profile_usernames u ON u.profile_id=p.id WHERE f.profile_a=? OR f.profile_b=? ORDER BY CASE f.status WHEN 'pending' THEN 0 ELSE 1 END,p.name COLLATE NOCASE LIMIT 200").bind(p.id,p.id,p.id,p.id).all();
   return json({friends:rows.results,username:await usernameFor(db,p.id)});
 }
 if(request.method==="POST"&&route==="friends"){
   const b=await request.json(),action=b.action;
   let other=typeof b.id==="string"?b.id.trim():"";
   if(action==="request"){
     if(!await usernameFor(db,p.id))return json({error:"Choose your username in your profile first"},400);
     const name=normalizeUsername(b.username);if(!validUsername(name))return json({error:"Enter a valid username"},400);
     const target=await usernameOwner(db,name);if(!target)return json({error:"Username not found"},404);other=target.profile_id;
   }
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(other)||other===p.id||!["request","accept","remove"].includes(action))return json({error:"Invalid friend or action"},400);
   const [left,right]=[p.id,other].sort();
   if(action==="request"){
     const target=await db.prepare("SELECT id FROM profiles WHERE id=?").bind(other).first();
     if(!target)return json({error:"Member not found"},404);
     const existing=await db.prepare("SELECT status FROM friendships WHERE profile_a=? AND profile_b=?").bind(left,right).first();
     if(existing)return json({error:"A friendship or request already exists"},409);
     const cutoff=new Date(Date.now()-86400000).toISOString(),now=new Date().toISOString();
     const rate=await db.prepare("INSERT INTO friend_request_events(profile_id,created) SELECT ?,? WHERE (SELECT COUNT(*) FROM friend_request_events WHERE profile_id=? AND created>=?)<10").bind(p.id,now,p.id,cutoff).run();
     if(!rate.meta.changes)return json({error:"Daily friend request limit reached"},429);
     await db.prepare("INSERT OR IGNORE INTO friendships(profile_a,profile_b,requested_by,status,created) VALUES(?,?,?,'pending',?)").bind(left,right,p.id,now).run();
   }else if(action==="accept"){
     const result=await db.prepare("UPDATE friendships SET status='accepted' WHERE profile_a=? AND profile_b=? AND requested_by=? AND status='pending'").bind(left,right,other).run();
     if(!result.meta.changes)return json({error:"No incoming request to accept"},404);
   }else{
     await db.prepare("DELETE FROM friendships WHERE profile_a=? AND profile_b=?").bind(left,right).run();
   }
   return json({ok:true});
 }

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
   const rows=await db.prepare("SELECT m.id,COALESCE(u.username,p.name) AS name,m.body,m.game,m.score,m.created,m.profile_id=? AS mine FROM social_messages m JOIN profiles p ON p.id=m.profile_id LEFT JOIN profile_usernames u ON u.profile_id=p.id ORDER BY m.id DESC LIMIT 60").bind(p.id).all();
   return json({messages:rows.results.reverse().map(m=>({...m,body:censorChat(m.body),source:m.game?(nativeGames.has(m.game)?"Native · unverified":"External · self-reported"):null}))});
 }
 if(request.method==="GET"&&route==="leaderboard-overview"){
   const period=url.searchParams.get("period")||"all";if(!["all","week","today","month"].includes(period))return json({error:"Invalid period"},400);
   const since=new Date();if(period==="week")since.setUTCDate(since.getUTCDate()-6);if(period==="month")since.setUTCDate(since.getUTCDate()-29);since.setUTCHours(0,0,0,0);
   const cutoff=period==="all"?null:since.toISOString(),now=Date.now();
   const zoneGames=Object.keys(resetZones).filter(g=>resetZones[g]!=="UTC");
   const dailyArgs=zoneGames.flatMap(g=>[g,dailyCycle(g,now).start]);
   const boundary=period==="today"?"CASE e.game "+zoneGames.map(()=>"WHEN ? THEN ?").join(" ")+" ELSE ? END":"?";
   const cutoffArgs=cutoff?(period==="today"?[...dailyArgs,cutoff]:[cutoff]):[];
   const base=period==="all"?"SELECT profile_id,game,best,updated FROM shared_bests":"SELECT profile_id,game,score AS best,created AS updated FROM (SELECT e.profile_id,e.game,e.score,e.created,ROW_NUMBER() OVER(PARTITION BY e.profile_id,e.game ORDER BY "+rankValue("e.game","e.score")+" DESC,e.created ASC,e.event_id ASC) AS n FROM score_events e JOIN shared_bests s ON s.profile_id=e.profile_id AND s.game=e.game WHERE e.created>="+boundary+") WHERE n=1";
   // Equal weighting per game: never add incomparable scores across games.
   const requested=url.searchParams.get("games");
   const scope=requested===null?null:[...new Set(requested.split(",").filter(Boolean))];
   if(scope&&(scope.length>250||scope.some(g=>!validRoom(g))))return json({error:"Invalid game list"},400);
   if(scope&&!scope.length)return json({games:[],players:[],personal:[]});
   const filter=scope?" WHERE game IN ("+scope.map(()=>"?").join(",")+")":"";
   const cte="WITH eligible AS (SELECT * FROM ("+base+")"+filter+"), ranked AS (SELECT *,RANK() OVER(PARTITION BY game ORDER BY "+rankValue("game","best")+" DESC) AS place,ROW_NUMBER() OVER(PARTITION BY game ORDER BY "+rankValue("game","best")+" DESC,updated ASC,profile_id ASC) AS representative,COUNT(*) OVER(PARTITION BY game) AS participants FROM eligible)";
   const query=(sql,...args)=>db.prepare(cte+" "+sql).bind(...cutoffArgs,...(scope||[]),...args);
   const [games,players,personal]=await Promise.all([
     query("SELECT r.game,r.best,COALESCE(u.username,p.name) AS name,r.participants,r.profile_id=? AS mine,(SELECT place FROM ranked m WHERE m.game=r.game AND m.profile_id=?) AS my_rank,(SELECT best FROM ranked m WHERE m.game=r.game AND m.profile_id=?) AS my_shared_best FROM ranked r JOIN profiles p ON p.id=r.profile_id LEFT JOIN profile_usernames u ON u.profile_id=p.id WHERE representative=1 ORDER BY r.game",p.id,p.id,p.id).all(),
     query("SELECT COALESCE(u.username,p.name) AS name,r.profile_id=? AS mine,SUM(CASE WHEN place=1 THEN 1 ELSE 0 END) AS wins,COUNT(*) AS games FROM ranked r JOIN profiles p ON p.id=r.profile_id LEFT JOIN profile_usernames u ON u.profile_id=p.id GROUP BY r.profile_id ORDER BY wins DESC,games DESC,r.profile_id LIMIT 50",p.id).all(),
     period==="all"?db.prepare("SELECT game,best,played FROM scores WHERE profile_id=?").bind(p.id).all():db.prepare("SELECT e.game,"+bestValue("e.game","e.score")+" AS best,COUNT(*) AS played FROM score_events e WHERE e.profile_id=? AND e.created>="+boundary+" GROUP BY e.game").bind(p.id,...cutoffArgs).all()
   ]);
   return json({games:games.results,players:players.results,personal:personal.results});
 }
 if(request.method==="GET"&&route==="leaderboard"){
   const game=url.searchParams.get("game");if(!validRoom(game))return json({error:"Invalid game"},400);
   const period=url.searchParams.get("period")||"all";if(!["all","week","today","month"].includes(period))return json({error:"Invalid period"},400);
   const since=new Date();if(period==="week")since.setUTCDate(since.getUTCDate()-6);if(period==="month")since.setUTCDate(since.getUTCDate()-29);since.setUTCHours(0,0,0,0);const cutoff=period==="today"?dailyCycle(game).start:since.toISOString();
   const direction=lowerWinsGames.has(game)?"ASC":"DESC",aggregate=lowerWinsGames.has(game)?"MIN":"MAX";
   const rows=period==="all"?await db.prepare("SELECT COALESCE(u.username,p.name) AS name,s.best,s.updated,p.id=? AS mine,COALESCE((SELECT t.source FROM score_events e LEFT JOIN score_event_sources t ON t.profile_id=e.profile_id AND t.event_id=e.event_id WHERE e.profile_id=s.profile_id AND e.game=s.game AND e.score=s.best AND e.created<=s.updated ORDER BY e.created ASC,e.event_id ASC LIMIT 1),'unknown') AS source FROM shared_bests s JOIN profiles p ON p.id=s.profile_id LEFT JOIN profile_usernames u ON u.profile_id=p.id WHERE s.game=? ORDER BY s.best "+direction+",s.updated ASC,p.id ASC LIMIT 50").bind(p.id,game).all():await db.prepare("WITH ranked AS (SELECT e.profile_id,e.score,e.created,COALESCE(t.source,'unknown') AS source,ROW_NUMBER() OVER (PARTITION BY e.profile_id ORDER BY e.score "+direction+",e.created ASC,e.event_id ASC) AS n FROM score_events e JOIN shared_bests s ON s.profile_id=e.profile_id AND s.game=e.game LEFT JOIN score_event_sources t ON t.profile_id=e.profile_id AND t.event_id=e.event_id WHERE e.game=? AND e.created>=?) SELECT COALESCE(u.username,p.name) AS name,r.score AS best,r.created AS updated,r.source,p.id=? AS mine FROM ranked r JOIN profiles p ON p.id=r.profile_id LEFT JOIN profile_usernames u ON u.profile_id=p.id WHERE r.n=1 ORDER BY r.score "+direction+",r.created ASC,p.id ASC LIMIT 50").bind(game,cutoff,p.id).all();
   const personal=period==="all"?await db.prepare("SELECT best,played FROM scores WHERE profile_id=? AND game=?").bind(p.id,game).first():await db.prepare("SELECT "+aggregate+"(score) AS best,COUNT(*) AS played FROM score_events WHERE profile_id=? AND game=? AND created>=? HAVING COUNT(*)>0").bind(p.id,game,cutoff).first();
   const ranking=period==="all"?await db.prepare("SELECT place FROM (SELECT profile_id,RANK() OVER(ORDER BY best "+direction+") AS place FROM shared_bests WHERE game=?) WHERE profile_id=?").bind(game,p.id).first():await db.prepare("WITH eligible AS (SELECT e.profile_id,"+aggregate+"(e.score) AS best FROM score_events e JOIN shared_bests s ON s.profile_id=e.profile_id AND s.game=e.game WHERE e.game=? AND e.created>=? GROUP BY e.profile_id),ranked AS (SELECT profile_id,RANK() OVER(ORDER BY best "+direction+") AS place FROM eligible) SELECT place FROM ranked WHERE profile_id=?").bind(game,cutoff,p.id).first();
   return json({entries:rows.results,personal:personal||null,my_rank:ranking?.place||null,source:"Community scores · unverified"});
 }
 if(request.method==="POST"&&(route==="chat"||route==="share")){
   const b=await request.json(),room="general";
   const now=new Date().toISOString(),cutoff=new Date(Date.now()-10000).toISOString();
   let body="",game=null,score=null;
   if(route==="chat"){body=typeof b.body==="string"?b.body.trim():"";if(!body||body.length>500)return json({error:"Message must be 1–500 characters"},400);body=censorChat(body)}
   else {game=b.game;if(!validRoom(game))return json({error:"Invalid game"},400);const cycle=dailyCycle(game);const record=await db.prepare("SELECT "+(lowerWinsGames.has(game)?"MIN":"MAX")+"(score) AS best FROM score_events WHERE profile_id=? AND game=? AND created>=? AND created<? HAVING COUNT(*)>0").bind(p.id,game,cycle.start,cycle.next).first();if(!record)return json({error:"Submit a result in the current cycle first"},400);score=record.best}
   const inserted=await db.prepare("INSERT INTO social_messages(profile_id,room,body,game,score,created) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM social_messages WHERE profile_id=? AND created>=?) < 4").bind(p.id,room,body,game,score,now,p.id,cutoff).run();
   if(!inserted.meta.changes)return json({error:"Too many messages. Try again shortly."},429);
   return json({ok:true});
 }
 if(request.method==="POST"&&route==="publish-existing"){
   await db.prepare("INSERT INTO shared_bests(profile_id,game,best,updated) SELECT s.profile_id,s.game,s.best,COALESCE((SELECT MIN(e.created) FROM score_events e WHERE e.profile_id=s.profile_id AND e.game=s.game AND e.score=s.best),s.updated) FROM scores s WHERE s.profile_id=? ON CONFLICT(profile_id,game) DO UPDATE SET best=CASE WHEN excluded.game IN ("+lowerList+") THEN MIN(best,excluded.best) ELSE MAX(best,excluded.best) END,updated=CASE WHEN "+rankValue("excluded.game","excluded.best")+">"+rankValue("excluded.game","best")+" THEN excluded.updated WHEN excluded.best=best THEN MIN(updated,excluded.updated) ELSE updated END").bind(p.id).run();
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
 if(request.method==="GET"&&route==="score-status"){
   const game=url.searchParams.get("game");if(!validRoom(game))return json({error:"Invalid game"},400);
   if(unrankedGames.has(game))return json({error:"Ranked scoring is not configured for this game"},400);
   const cycle=dailyCycle(game),existing=await db.prepare("SELECT score,created FROM score_events WHERE profile_id=? AND game=? AND created>=? AND created<? ORDER BY created LIMIT 1").bind(p.id,game,cycle.start,cycle.next).first();
   return json({dailyLimited:isDailyLimited(game),submitted:isDailyLimited(game)&&!!existing,score:existing?.score??null,resetAt:isDailyLimited(game)?cycle.next:null,zone:cycle.zone});
 }
 if(request.method==="GET"&&route==="me")return json({profile:await withUsername(db,p),...await state(db,p.id)});
 if(request.method==="POST"&&route==="score"){
   const b=await request.json();if(typeof b.game!=="string"||!/^[a-z0-9-]{1,50}$/.test(b.game)||typeof b.event!=="string"||!/^[0-9a-f-]{36}$/.test(b.event)||!Number.isSafeInteger(b.score)||b.score<0||b.score>100000000)return json({error:"Invalid score"},400);
   if(unrankedGames.has(b.game))return json({error:"Ranked scoring is not configured for this game"},400);
   if(b.game==="globle"&&b.score<1)return json({error:"A solved Globle requires at least one guess"},400);
   if(b.score>(scoreMaximums[b.game]??100000000))return json({error:"Score exceeds the maximum for this game"},400);
   const lower=lowerWinsGames.has(b.game),source=["manual","automatic"].includes(b.source)?b.source:"unknown",now=Date.now(),created=new Date(now).toISOString(),cycle=dailyCycle(b.game,now);
   const prior=await db.prepare("SELECT game,score FROM score_events WHERE profile_id=? AND event_id=?").bind(p.id,b.event).first();
   if(prior&&(prior.game!==b.game||prior.score!==b.score))return json({error:"Score event already used"},409);
   if(!prior){
     const results=await db.batch([isDailyLimited(b.game)?db.prepare("INSERT OR IGNORE INTO score_events(profile_id,event_id,game,score,created) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM score_events WHERE profile_id=? AND game=? AND created>=? AND created<?)").bind(p.id,b.event,b.game,b.score,created,p.id,b.game,cycle.start,cycle.next):db.prepare("INSERT OR IGNORE INTO score_events(profile_id,event_id,game,score,created) VALUES(?,?,?,?,?)").bind(p.id,b.event,b.game,b.score,created),db.prepare("INSERT OR IGNORE INTO score_event_sources(profile_id,event_id,source) SELECT profile_id,event_id,? FROM score_events WHERE profile_id=? AND event_id=? AND created=?").bind(source,p.id,b.event,created),db.prepare("INSERT INTO shared_bests(profile_id,game,best,updated) SELECT profile_id,game,score,created FROM score_events WHERE profile_id=? AND event_id=? AND created=? ON CONFLICT(profile_id,game) DO UPDATE SET best=MAX(best,excluded.best),updated=CASE WHEN excluded.best>best THEN excluded.updated ELSE updated END").bind(p.id,b.event,created),...(lower?[db.prepare("UPDATE scores SET best=(SELECT MIN(e.score) FROM score_events e WHERE e.profile_id=scores.profile_id AND e.game=scores.game) WHERE profile_id=? AND game=? AND EXISTS(SELECT 1 FROM score_events WHERE profile_id=? AND event_id=? AND created=?)").bind(p.id,b.game,p.id,b.event,created),db.prepare("UPDATE shared_bests SET best=(SELECT MIN(e.score) FROM score_events e WHERE e.profile_id=shared_bests.profile_id AND e.game=shared_bests.game),updated=(SELECT MIN(e.created) FROM score_events e WHERE e.profile_id=shared_bests.profile_id AND e.game=shared_bests.game AND e.score=(SELECT MIN(x.score) FROM score_events x WHERE x.profile_id=e.profile_id AND x.game=e.game)) WHERE profile_id=? AND game=? AND EXISTS(SELECT 1 FROM score_events WHERE profile_id=? AND event_id=? AND created=?)").bind(p.id,b.game,p.id,b.event,created)]:[])]);
     if(!results[0].meta.changes){const duplicate=await db.prepare("SELECT game,score FROM score_events WHERE profile_id=? AND event_id=?").bind(p.id,b.event).first();if(!duplicate||duplicate.game!==b.game||duplicate.score!==b.score)return json({error:"You already submitted a score for this daily game.",resetAt:cycle.next},409)}
   }
   return json({profile:await withUsername(db,p),...await state(db,p.id)});
 }
 return json({error:"Not found"},404);
 }catch(e){return json({error:"Account service could not complete the request"},500)}
}
