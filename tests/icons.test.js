import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequestGet} from '../functions/api/game-icon/[id].js';
test('icon discovery reads catalog dynamically and uses official fallback even when publisher HTML fails',async()=>{
 const realFetch=globalThis.fetch;
 const catalog=JSON.parse(readFileSync('games.json','utf8'));
 assert.equal(catalog.some(g=>['crowdline','quickfire'].includes(g.id)),false);
 const krillion=catalog.find(g=>g.id==='krillion');assert.ok(krillion.iconCandidates.includes('https://krillion.io/tiers/krillion.png'));
 assert.deepEqual(catalog.map(g=>g.title),catalog.map(g=>g.title).sort((a,b)=>a.localeCompare(b)));
 catalog.push({id:'future-game',url:'https://example.com/play',iconCandidates:['https://example.com/official.png']});
 const env={ASSETS:{fetch:async req=>{assert.equal(new URL(req.url).pathname,'/games.json');return Response.json(catalog)}}};
 const resolve=id=>onRequestGet({request:new Request('https://games.simplyhost.org/api/game-icon/'+id),params:{id},env});
 const fetched=[];globalThis.fetch=async url=>{fetched.push(url);return new Response('',{status:503})};
 try{
   const a=await resolve('krillion');assert.equal(a.status,200);assert.equal((await a.json()).candidates[0],'https://krillion.io/tiers/krillion.png');
   const b=await resolve('future-game');assert.equal(b.status,200);assert.equal((await b.json()).candidates[0],'https://example.com/official.png');
   assert.equal((await resolve('unknown')).status,404);assert.deepEqual(fetched,['https://krillion.io/','https://example.com/play']);
 }finally{globalThis.fetch=realFetch}
});

test('scheduled discovery preserves curated artwork before newly discovered candidates',()=>{
 const script=readFileSync('scripts/discover-icons.py','utf8');
 assert.ok(script.includes('game.get("iconCandidates", []) + ordered + urls(["/favicon.ico"])'));
});
