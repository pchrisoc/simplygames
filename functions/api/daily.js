// Daily boundaries are server-authoritative and DST-aware.
export const resetZones={globle:"America/Los_Angeles",travle:"UTC",palette:"UTC",cosmillion:"America/New_York","outlier-duel":"UTC",krillocity:"UTC",noillirk:"UTC",krillion:"America/New_York",farflung:"America/Los_Angeles"};
// Repeatable games have no daily submission cap; UTC is only their Today reporting boundary.
export const repeatableGames=new Set(["jinxed"]);
export const unrankedGames=new Set(["geogrid","foodguessr","metazooa","bombparty","rare-five","podium","dialed","simplyseals","minellion","skribbl"]);
export const scoreMaximums={palette:10000,cosmillion:700,"outlier-duel":500};
export const lowerWinsGames=new Set(["globle","travle"]);
export const isDailyLimited=game=>!repeatableGames.has(game);
const dateKey=(ms,zone)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(ms);
export function dailyCycle(game,now=Date.now()){
 const zone=resetZones[game]||"UTC",day=dateKey(now,zone);
 // Binary search the boundaries of the civil day, including DST transitions.
 let lo=now-36*3600000,hi=now;
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(dateKey(mid,zone)===day)hi=mid;else lo=mid}
 const start=hi;lo=now;hi=now+36*3600000;
 while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(dateKey(mid,zone)===day)lo=mid;else hi=mid}
 return {zone,day,start:new Date(start).toISOString(),next:new Date(hi).toISOString()};
}
