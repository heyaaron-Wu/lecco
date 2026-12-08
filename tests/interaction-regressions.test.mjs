import assert from 'node:assert/strict';
import test from 'node:test';
import {formatManualTiming} from '../luci-app-lecco/htdocs/lecco/manual-at.js';
import {mergeLanDevices} from '../luci-app-lecco/htdocs/lecco/lan-devices.js';

test('manual AT shows the modem and browser times separately',()=>{
 assert.equal(formatManualTiming(651.54,25),'网页请求 652 ms · Bridge 调用 25 ms');
 assert.equal(formatManualTiming(5200,undefined),'网页请求 5200 ms');
 assert.equal(formatManualTiming(200,-1),'网页请求 200 ms');
});

test('a malformed row or origin does not suppress valid devices',()=>{
 const rows=mergeLanDevices([null,42,[],{ip:'192.0.2.1',source:{name:'wrong'}},
  {ip:'192.0.2.1',source:'邻居表',observation:'NEIGHBOUR_RECORD'},{ip:'2001:db8::2',source:'设备关联',observation:'ASSOCIATED'}]);
 assert.deepEqual(rows.map(r=>[r.state,r.sources]),[['recent',['邻居表']],['online',['设备关联']]]);
 assert.deepEqual(rows[1].ipv6,['2001:db8::2']);
});

test('multiple sightings enrich one device while a lease alone stays non-live',()=>{
 const laptop='02:00:00:00:00:11',tablet='02:00:00:00:00:22';
 const annotations={['mac:'+laptop]:{name:'保留备注',category:'电脑',note:'',favorite:true}};
 const rows=mergeLanDevices([
  {mac:laptop,ip:'192.0.2.9',hostname:'laptop',source:'DHCP 租约',observation:'LEASE_ONLY'},
  {mac:laptop,ipv6:'2001:db8:30::a',source:'IPv6 邻居表',observation:'NEIGHBOUR_RECORD'},
  {mac:laptop,source:'无线关联',observation:'ASSOCIATED'},
  {mac:laptop,source:'无线关联',observation:'ASSOCIATED'},
  {mac:tablet,ip:'192.0.2.10',hostname:'tablet',source:'DHCP 租约',observation:'LEASE_ONLY'},
 ],annotations);
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0].ipv4,['192.0.2.9']);
 assert.deepEqual(rows[0].ipv6,['2001:db8:30::a']);
 assert.deepEqual(rows[0].sources,['DHCP 租约','IPv6 邻居表','无线关联']);
 assert.equal(rows[0].state,'online');
 assert.equal(rows[0].annotation.name,'保留备注');
 assert.equal(rows[1].state,'lease');
});

