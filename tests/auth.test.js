import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { onRequest } from '../functions/api/[[path]].js';

const origin='https://games.simplyhost.org';
const b64=b=>Buffer.from(b).toString('base64url');
const sha=b=>createHash('sha256').update(b).digest();
function fakeD1(sqlite){
 const wrap=(sql,args=[])=>({bind:(...args)=>wrap(sql,args),first:async()=>sqlite.prepare(sql).get(...args)||null,all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}})});
 return {prepare:wrap,batch:async statements=>{sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}};
}
function client(db){
 const cookies=new Map();
 return async (route,body,expected=200)=>{
   const headers={'Origin':origin,'Content-Type':'application/json','Cookie':[...cookies].map(([k,v])=>k+'='+v).join('; ')};
   const request=new Request(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
   const response=await onRequest({request,env:{DB:db},params:{path:route.split('?')[0].split('/')}});
   for(const line of response.headers.getSetCookie()){const [k,v]=line.split(';')[0].split('=');if(v)cookies.set(k,v);else cookies.delete(k)}
   const data=await response.json();
   assert.equal(response.status,expected,route+' '+JSON.stringify(data));return data;
 };
}
const uint=n=>Buffer.from([n]);
function bytes(b){b=Buffer.from(b);return Buffer.concat([b.length<24?uint(0x40+b.length):Buffer.from([0x58,b.length]),b])}
function text(s){const b=Buffer.from(s);return Buffer.concat([uint(0x60+b.length),b])}
function map(pairs){return Buffer.concat([uint(0xa0+pairs.length),...pairs.flat()])}
function authenticator(){
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
 const jwk=publicKey.export({format:'jwk'}),id=randomBytes(32);
 const cose=map([[uint(1),uint(2)],[uint(3),uint(0x26)],[uint(0x20),uint(1)],[uint(0x21),bytes(Buffer.from(jwk.x,'base64url'))],[uint(0x22),bytes(Buffer.from(jwk.y,'base64url'))]]);
 let userHandle, counter=0;
 const clientData=(type,challenge)=>Buffer.from(JSON.stringify({type,challenge,origin,crossOrigin:false}));
 const prefix=flags=>{const n=Buffer.alloc(4);n.writeUInt32BE(counter);return Buffer.concat([sha('games.simplyhost.org'),uint(flags),n])};
 return {
   register(options){
     userHandle=options.user.id;const data=clientData('webauthn.create',options.challenge);
     const size=Buffer.alloc(2);size.writeUInt16BE(id.length);
     const auth=Buffer.concat([prefix(0x45),Buffer.alloc(16),size,id,cose]);
     const att=map([[text('fmt'),text('none')],[text('authData'),bytes(auth)],[text('attStmt'),map([])]]);
     return {id:b64(id),rawId:b64(id),type:'public-key',response:{clientDataJSON:b64(data),attestationObject:b64(att),transports:['internal']},clientExtensionResults:{}};
   },
   login(options,wrong=false){
     counter++;const data=clientData('webauthn.get',wrong?b64(randomBytes(32)):options.challenge),auth=prefix(0x05);
     return {id:b64(id),rawId:b64(id),type:'public-key',response:{clientDataJSON:b64(data),authenticatorData:b64(auth),signature:b64(sign('sha256',Buffer.concat([auth,sha(data)]),privateKey)),userHandle},clientExtensionResults:{}};
   }
 };
}
test('passkey registration, legacy login rejection, backup passkey enrollment, username friends, replay protection and sign-out',async()=>{
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('schema.sql','utf8'));
 const db=fakeD1(sqlite),a=client(db),b=client(db),auth=authenticator();
 const {options}=await a('passkey/register-options',{name:'Alice',enroll:false});
 const created=await a('passkey/register',{enroll:false,response:auth.register(options)},201);
 assert.equal(created.profile.username,'Alice');assert.equal('recoveryKey' in created,false);assert.equal((await a('me')).profile.id,created.profile.id);
 // A play-only publisher integration rejects direct score submissions as well as hiding the UI.
 const unranked=await a('score-status?game=minellion',undefined,400);
 assert.match(unranked.error,/not configured/);
 const denied=await a('score',{game:'minellion',score:42,event:'00000000-0000-4000-8000-000000000077',source:'manual'},400);
 assert.match(denied.error,/not configured/);
 assert.ok(!(await a('me')).scores.some(s=>s.game==='minellion'));
 await a('score-status?game=skribbl',undefined,400);
 await a('score',{game:'skribbl',score:42,event:'00000000-0000-4000-8000-000000000078',source:'manual'},400);
 assert.ok(!(await a('me')).scores.some(s=>s.game==='skribbl'));
 await a('score',{game:'quickfire',score:7,event:'00000000-0000-4000-8000-000000000001',source:'manual'});
 const daily=await a('score-status?game=quickfire');assert.equal(daily.submitted,true);assert.equal(daily.score,7);assert.ok(Date.parse(daily.resetAt)>Date.now());
 await a('score',{game:'quickfire',score:7,event:'00000000-0000-4000-8000-000000000001',source:'manual'});
 await a('score',{game:'quickfire',score:999,event:'00000000-0000-4000-8000-000000000009',source:'manual'},409);
 assert.equal((await a('me')).scores[0].played,1);
 assert.equal((await a('leaderboard?game=quickfire&period=today')).entries[0].best,7);
 assert.equal((await a('chat')).messages.length,0,'automatic ranking must not post to chat');
 await b('passkey/register-options',{name:'ALICE',enroll:false},409);
 await a('logout',{});await a('me',undefined,401);
 let o=(await a('passkey/login-options',{})).options;
 await a('passkey/login',{response:auth.login(o,true)},401);
 o=(await a('passkey/login-options',{})).options;const assertion=auth.login(o);
 const logged=await a('passkey/login',{response:assertion});assert.equal(logged.scores[0].best,7);
 await a('passkey/login',{response:assertion},400);
 const legacyId='00000000-0000-4000-8000-000000000002',legacyKey=randomBytes(32).toString('hex');
 sqlite.prepare('INSERT INTO profiles(id,name,key_hash) VALUES(?,?,?)').run(legacyId,'Old user',sha(legacyKey).toString('hex'));
 await b('login',{key:legacyKey},410);await b('me',undefined,401);
 const second=authenticator(),reg=(await b('passkey/register-options',{name:'Bob',enroll:false})).options;
 const bob=await b('passkey/register',{enroll:false,response:second.register(reg)},201);
 const backup=authenticator(),extra=(await b('passkey/register-options',{enroll:true})).options;
 await b('passkey/register',{enroll:true,response:backup.register(extra)});
 await b('logout',{});await b('me',undefined,401);
 const opts=(await b('passkey/login-options',{})).options;
 assert.equal((await b('passkey/login',{response:backup.login(opts)})).profile.id,bob.profile.id);
 await a('share',{game:'quickfire',room:'general'});
 await b('score',{game:'quickfire',score:7,event:'00000000-0000-4000-8000-000000000003',source:'manual'});
 await b('share',{game:'quickfire',room:'general'});
 await a('score',{game:'crowdline',score:500,event:'00000000-0000-4000-8000-000000000004',source:'manual'});
 for(const period of ['all','today','week','month']){
   const overview=await a('leaderboard-overview?period='+period);
   assert.equal(overview.personal.length,2);
   assert.equal(overview.games.length,2);
   const quick=overview.games.find(g=>g.game==='quickfire');
   assert.equal(quick.participants,2);assert.equal(quick.my_rank,1);
   assert.equal(overview.games.find(g=>g.game==='crowdline').participants,1);
   assert.equal(overview.players.length,2);
   assert.equal(overview.players.find(p=>p.name==='Alice').wins,2);
   assert.equal(overview.players.find(p=>p.name==='Alice').games,2);
   assert.equal(overview.players.find(p=>p.name==='Bob').wins,1);
   assert.equal(overview.players.find(p=>p.name==='Bob').games,1);
   const ranks=await a('leaderboard?game=quickfire&period='+period);
   assert.equal(ranks.personal.best,7);assert.equal(ranks.personal.played,1);assert.equal(ranks.my_rank,1);
   const scoped=await a('leaderboard-overview?period='+period+'&games=krillion');
   assert.equal(scoped.players.length,0);assert.equal(scoped.games.length,0);
 }
 await a('chat',{body:'Hello all',room:'quickfire'});
 await b('chat',{body:'Hello back'});
 const global=await a('chat');
 assert.ok(global.messages.some(m=>m.body==='Hello back'));
 assert.deepEqual((await b('chat?room=quickfire')).messages.map(m=>m.id),global.messages.map(m=>m.id));
 assert.equal(sqlite.prepare("SELECT room FROM social_messages WHERE body='Hello all'").get().room,'general');
 const ownMessage=global.messages.find(m=>m.body==='Hello all');assert.equal(ownMessage.mine,1);
 await b('delete-message',{id:ownMessage.id});assert.ok((await a('chat')).messages.some(m=>m.id===ownMessage.id),'other users cannot delete messages');
 await a('delete-message',{id:ownMessage.id});assert.ok(!(await b('chat')).messages.some(m=>m.id===ownMessage.id));
 await a('score',{game:'jinxed',score:11,event:'00000000-0000-4000-8000-000000000011',source:'manual'});
 await a('score',{game:'jinxed',score:22,event:'00000000-0000-4000-8000-000000000012',source:'manual'});
 await a('score',{game:'jinxed',score:22,event:'00000000-0000-4000-8000-000000000012',source:'manual'});
 const repeatable=await a('score-status?game=jinxed');assert.equal(repeatable.dailyLimited,false);assert.equal(repeatable.submitted,false);assert.equal(repeatable.resetAt,null);
 const jinxed=(await a('me')).scores.find(s=>s.game==='jinxed');assert.equal(jinxed.played,2);assert.equal(jinxed.best,22);assert.equal((await b('leaderboard?game=jinxed&period=today')).entries[0].best,22);
 // Guess-based games rank smallest successful result first in every period.
 for(const [game,first,second] of [['globle',6,3],['travle',4,0]]){
   await a('score',{game,score:first,event:randomBytes(18).toString('hex'),source:'manual'});
   await b('score',{game,score:second,event:randomBytes(18).toString('hex'),source:'manual'});
   for(const period of ['today','week','month','all']){
     const board=await a('leaderboard?game='+game+'&period='+period);
     assert.deepEqual(board.entries.map(x=>x.best),[second,first]);
     assert.equal(board.my_rank,2);assert.equal(board.personal.best,first);
     const overview=await a('leaderboard-overview?period='+period+'&games='+game);
     assert.equal(overview.games[0].best,second);assert.equal(overview.games[0].my_rank,2);
   }
 }
 await a('friends',{action:'request',username:'@bOB'});
 const list=await b('friends');assert.equal(list.friends[0].username,'Alice');assert.equal(list.friends[0].status,'pending');
 await b('friends',{action:'accept',id:created.profile.id});
 assert.equal((await a('friends')).friends[0].status,'accepted');
 await a('friends',{action:'remove',id:bob.profile.id});assert.equal((await b('friends')).friends.length,0);
 await a('logout',{});await a('me',undefined,401);
 await a('login',{key:legacyKey},410);
 sqlite.exec(readFileSync('maintenance/reset-users.sql','utf8'));assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM profiles').get().n,0);assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM passkeys').get().n,0);assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM scores').get().n,0);await b('me',undefined,401);sqlite.close();
});
