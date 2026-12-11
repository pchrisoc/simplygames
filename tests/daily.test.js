import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyCycle,isDailyLimited,unrankedGames} from '../functions/api/daily.js';
test('daily boundaries match each configured game, including daylight saving',()=>{
 const t=Date.parse('2026-12-09T02:00:00Z');
 assert.equal(dailyCycle('krillocity',t).start,'2026-12-09T00:00:00.000Z');
 assert.equal(dailyCycle('noillirk',t).next,'2026-12-10T00:00:00.000Z');
 assert.equal(dailyCycle('krillion',t).next,'2026-12-09T05:00:00.000Z');
 assert.equal(dailyCycle('jinxed',t).next,'2026-12-10T00:00:00.000Z');
 assert.equal(isDailyLimited('jinxed'),false);
 assert.equal(isDailyLimited('krillion'),true);
 assert.equal(dailyCycle('farflung',t).next,'2026-12-09T08:00:00.000Z');
 const spring=dailyCycle('krillion',Date.parse('2026-03-08T12:00:00Z'));
 assert.equal(Date.parse(spring.next)-Date.parse(spring.start),23*3600000);
 const fall=dailyCycle('farflung',Date.parse('2026-11-01T16:00:00Z'));
 assert.equal(Date.parse(fall.next)-Date.parse(fall.start),25*3600000);
});

test('SimplySeals is play-only without ranked scoring',()=>{
 assert.equal(unrankedGames.has('simplyseals'),true);
});
