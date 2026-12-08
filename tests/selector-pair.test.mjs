import assert from 'node:assert/strict';
import test from 'node:test';
import {compareSelectorPair} from '../tools/compare-selector-pair.mjs';
const row={nameHash:'a',type:'Selector',selectedHash:'a',membersHash:'b',memberCount:2};
const native=(groups,start,end)=>({status:'PASS',native:{groups,mode:'rule',core:{pid:9,startTick:10},receipts:{proxies:{beganUptimeMs:start,endedUptimeMs:end}}}});
const before=native([row],21,24);
const after=native([row],40,42);
const view=(group=row,sample={uptimeMs:32,startedUptimeMs:28})=>({status:'PASS',groups:[group],mode:'rule',sample});
test('native omitted null ids compare equal to projected explicit null ids',()=>assert.equal(
 compareSelectorPair(before,view({...row,groupNativeIdHash:null,selectedNativeIdHash:null}),after).status,'PASS_COMPARABLE'));
test('older cached projection is not display divergence',()=>assert.equal(
 compareSelectorPair(before,view({...row,selectedHash:'different'},{uptimeMs:23,startedUptimeMs:20,reused:true}),after).status,'SAMPLE_TIME_NOT_COMPARABLE'));
test('stable bounded triple exposes projection divergence',()=>assert.equal(
 compareSelectorPair(before,view({...row,selectedHash:'different'}),after).status,'PROJECTION_DIVERGENCE_OBSERVED'));
test('current selection moving between observations stays unattributed',()=>assert.equal(
 compareSelectorPair(before,view(),native([{...row,selectedHash:'changed'}],40,42)).status,'NATIVE_CHANGED_DURING_PAIR'));
test('failed read stays incomplete',()=>assert.equal(
 compareSelectorPair(before,{status:'BLOCKED',receipt:{httpStatus:429,error:'RATE_LIMIT'}},after).status,'INCOMPLETE'));

