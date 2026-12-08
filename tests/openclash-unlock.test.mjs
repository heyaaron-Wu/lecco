import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {unlockView} from '../luci-app-lecco/htdocs/lecco/openclash-unlock.js';
import {displayAtParameters} from '../luci-app-lecco/htdocs/lecco/manual-at.js';

test('OpenClash status distinguishes an actual reported target from an unobserved setting',()=>{
 const row={service:'HBO Max',group:'媒体',time:'2026-12-07 11:41:53',result:'ROLLBACK_REPORTED',target:'香港 01F'};
 const v=unlockView({state:'AVAILABLE',enabled:true,intervalMinutes:10,checks:[{service:'HBO Max',enabled:true,target:'媒体'},{service:'Netflix',enabled:true}],events:[row]});
 assert.equal(v.checks[0].target,'媒体');assert.equal(v.checks[1].target,null);
 assert.equal(v.events[0].result,'脚本报告回退');
 assert.equal(unlockView({state:'UNAVAILABLE'}),null);
});

test('streaming details read on open or explicit refresh without a polling loop',()=>{
 const src=readFileSync(new URL('../luci-app-lecco/htdocs/lecco/openclash-unlock.js',import.meta.url),'utf8');
 assert.match(src,/panel\.addEventListener\('toggle'/);assert.match(src,/if\(pending\)return/);
 assert.match(src,/if\(readOnly\)/);assert.doesNotMatch(src,/setInterval|fetch\(/);
});

test('CCID only renders a structured acknowledgement when the returned identifier is masked',()=>{
 assert.deepEqual(displayAtParameters('AT+CCID',null,'+CCID: [redacted]\nOK','FILTERED'),[['SIM 卡标识（ICCID）','已脱敏']]);
 assert.deepEqual(displayAtParameters('AT+CCID',null,'+CCID: [redacted]\nERROR','FILTERED'),[]);
 assert.deepEqual(displayAtParameters('AT+CCID',null,'OK','TERMINAL_ONLY'),[]);
});

