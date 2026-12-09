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
   const response=await onRequest({request,env:{DB:db},params:{path:route.split('/')}});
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
test('passkey registration, recovery, existing account enrollment, username friends, replay protection and sign-out',async()=>{
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('schema.sql','utf8'));
 const db=fakeD1(sqlite),a=client(db),b=client(db),auth=authenticator();
 const {options}=await a('passkey/register-options',{name:'Alice',enroll:false});
 const created=await a('passkey/register',{enroll:false,response:auth.register(options)},201);
 assert.equal(created.profile.username,'Alice');assert.equal((await a('me')).profile.id,created.profile.id);
 await a('score',{game:'quickfire',score:7,event:'00000000-0000-4000-8000-000000000001',source:'manual'});
 await b('passkey/register-options',{name:'ALICE',enroll:false},409);
 await a('logout',{});await a('me',undefined,401);
 let o=(await a('passkey/login-options',{})).options;
 await a('passkey/login',{response:auth.login(o,true)},401);
 o=(await a('passkey/login-options',{})).options;const assertion=auth.login(o);
 const logged=await a('passkey/login',{response:assertion});assert.equal(logged.scores[0].best,7);
 await a('passkey/login',{response:assertion},400);
 const legacyId='00000000-0000-4000-8000-000000000002',legacyKey=randomBytes(32).toString('hex');
 sqlite.prepare('INSERT INTO profiles(id,name,key_hash) VALUES(?,?,?)').run(legacyId,'Bob',sha(legacyKey).toString('hex'));
 const migrated=await b('login',{key:legacyKey});assert.equal(migrated.profile.id,legacyId);
 await b('username',{username:'alice'},409);
 await b('username',{username:'Bob'});
 const second=authenticator(),reg=(await b('passkey/register-options',{enroll:true})).options;
 await b('passkey/register',{enroll:true,response:second.register(reg)});
 await b('logout',{});await b('me',undefined,401);
 const opts=(await b('passkey/login-options',{})).options;
 assert.equal((await b('passkey/login',{response:second.login(opts)})).profile.id,legacyId);
 await a('friends',{action:'request',username:'@bOB'});
 const list=await b('friends');assert.equal(list.friends[0].username,'Alice');assert.equal(list.friends[0].status,'pending');
 await b('friends',{action:'accept',id:created.profile.id});
 assert.equal((await a('friends')).friends[0].status,'accepted');
 await a('friends',{action:'remove',id:legacyId});assert.equal((await b('friends')).friends.length,0);
 await a('logout',{});await a('me',undefined,401);
 assert.equal((await a('login',{key:created.recoveryKey})).profile.id,created.profile.id);
 sqlite.close();
});
