'use strict';
import * as fs from 'fs';
import {uptime,uptime_ms} from 'lecco.usage-source';
import {read_json,get_lock,RUN,DISK,write_runtime} from 'lecco.precision-store';
import {retain_events} from 'lecco.precision-events';
import {OBSERVATION_BYTES,RECEIPT_LIMIT,selection_snapshot,selection_receipt,selection_label} from 'lecco.selector-observation';
function text(v,size){return type(v)=='string'&&length(v)>0&&length(v)<=size&&!match(v,/[[:cntrl:]]/);}
function timestamp(v){return type(v)=='int'&&v>=1704067200&&v<4102416000;}
function number(v){return (type(v)=='int'||type(v)=='double')&&v>=-1000000&&v<=1000000;}
function raw_value(v){return number(v)||text(v,24)?v:null;}
function bounded(io,path,max){
 let s=io.lstat(path);if(!s||s.type!='file'||s.uid!=0||s.gid!=0||s.nlink!=1||s.size>max)return null;
 try{let raw=io.readfile(path,max+1);return type(raw)=='string'&&length(raw)<=max?raw:null;}catch(e){return null;}
}
export function ipv4(v){
 if(!text(v,15)||!match(v,/^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$/))return false;
 for(let octet in split(v,'.'))if(+octet>255)return false;
 return true;
};
function mac(v){return text(v,17)&&match(lc(v),/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/)&&v!='00:00:00:00:00:00';}
export function collect_devices(io,now,device){
 const interfaces=filter(type(device)=='array'?device:[device],name=>
  type(name)=='string'&&match(name,/^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/));
 let leases=bounded(io,'/tmp/dhcp.leases',65536),arp=length(interfaces)?bounded(io,'/proc/net/arp',65536):null,rows={},order=[],limited=false;
 const take=(key,row)=>{
  if(!rows[key]) {
   if(length(order)>=128){limited=true;return;}
   push(order,key);
  }
  rows[key]=row;
 };
 if(leases!=null)for(let line in split(leases,'\n')){
  let a=split(replace(trim(line),/\s+/g,' '),' ');
  if(length(a)<4||!mac(a[1])||!ipv4(a[2])||!match(a[0],/^[0-9]{1,10}$/))continue;
  if(timestamp(now)&&+a[0]!=0&&+a[0]<=now)continue;
  let m=lc(a[1]),key=m+'/'+a[2],host=text(a[3],64)&&a[3]!='*'?a[3]:null;
  take(key,{hostname:host,ip:a[2],mac:m,source:'DHCP 租约',observation:'LEASE_ONLY'});
 }
 if(arp!=null)for(let line in split(arp,'\n')){
  let a=split(replace(trim(line),/\s+/g,' '),' ');
  if(length(a)<6||index(interfaces,a[5])<0||!ipv4(a[0])||!mac(a[3])||index(['0x2','0x6'],a[2])<0)continue;
  let m=lc(a[3]),key=m+'/'+a[0],old=rows[key];
  take(key,{hostname:old?.hostname??null,ip:a[0],mac:m,source:old?'DHCP 租约、邻居表':'邻居表',observation:'NEIGHBOUR_RECORD'});
 }
 return {state:leases==null&&arp==null?'UNAVAILABLE':'CURRENT',rows:map(order,k=>rows[k]),
         sources:{leases:leases!=null,arp:arp!=null},limited,observedAt:timestamp(now)?now:null};
};

function observation(name,build,limit) {
 let lock;
 try{
  const mono=uptime(fs),wall=time();
  if(mono==null||!timestamp(wall))return;
  lock=get_lock(RUN,name+'.lock');if(!lock)return;
  let previous=read_json(RUN,name+'.json',limit??8192),next=build(previous,mono,wall);
  if(next)write_runtime(name+'.json',next);
 }catch(e){}
 if(lock)lock.close();
}
export function note_cellular(packet) {
 if(index(['BUSY','BUSY_LOCK','RATE_LIMIT','PERMISSION'],packet?.error?.code)>=0)return;
 observation('radio-observation',(before,mono,wall)=>{
  let data=packet?.data?.network,bridge=packet?.data?.bridge,sourceAge=bridge?.ageMs,
   bridgeSample=packet?.sample?.bridge?.uptimeMs,networkSample=packet?.sample?.network?.uptimeMs;
  let bridgeFresh=bridge?.state=='available'&&type(sourceAge)=='int'&&sourceAge>=0&&sourceAge<=15000&&
   type(bridgeSample)=='int'&&bridgeSample>=0&&int(bridgeSample/1000)<=mono&&mono-int(bridgeSample/1000)<=15;
  let vendorFresh=data?.state=='available'&&type(networkSample)=='int'&&int(networkSample/1000)<=mono&&mono-int(networkSample/1000)<=45;
  let state=bridgeFresh||vendorFresh?'CURRENT':'UNAVAILABLE',fresh=networkSample;
  if(bridgeFresh&&bridge.registration=='unregistered')state='DISCONNECTED';
  let technology=bridgeFresh&&text(bridge.technology,48)&&bridge.technology!='UNKNOWN'?bridge.technology:
   vendorFresh&&text(data.technologyRaw,48)?data.technologyRaw:null;
  let target=bridgeFresh&&bridge.cellState=='CURRENT'?bridge.servingCell:null;
  let serving=target&&target.technology=='NR'&&type(target.nrArfcn)=='int'&&target.nrArfcn>=0&&target.nrArfcn<=3279165?
   {technology:target.technology,arfcn:target.nrArfcn,pci:type(target.pci)=='int'&&target.pci>=0&&target.pci<=1007?target.pci:null,
    observedAt:wall,signalRaw:target.signalRaw??null}:null;
  let sources={vendor:vendorFresh?'CURRENT':data?.code=='STALE'?'STALE':'UNAVAILABLE',
   bridge:bridgeFresh?'CURRENT':bridge?.code=='STALE'?'STALE':bridge?'UNAVAILABLE':'UNKNOWN'};
  if(before&&mono>=before.mono&&mono-before.mono<30&&before.state===state&&before.technology===technology&&
     before.sources?.vendor===sources.vendor&&before.sources?.bridge===sources.bridge&&
     before.serving?.arfcn===serving?.arfcn&&before.serving?.pci===serving?.pci)return null;
  let rows=[];
  if(vendorFresh&&(!before||fresh!==before.fresh)&&type(data.records)=='array'){
   for(let row in slice(data.records,0,16)){
    let rsrp=row.rsrpRaw;
    if(type(rsrp)=='string'&&match(rsrp,/^-?[0-9]{1,3}([.][0-9]{1,2})?$/))rsrp=+rsrp;
    if(!number(rsrp)||rsrp>=0||rsrp< -200)continue;
    push(rows,{observedAt:wall,index:row.index,arfcnRaw:raw_value(row.arfcnRaw),pciRaw:raw_value(row.pciRaw),rsrpRaw:rsrp});
   }
  }
  const shellUptime=packet?.data?.shell?.uptimeSeconds;
  return {mono,at:wall,state,technology,fresh,sources,serving,rows,
   registration:bridgeFresh?bridge.registration:null,
   shellUptime:type(shellUptime)=='int'&&shellUptime>=0?shellUptime:null};
 });
};
export function note_mihomo(packet) {
 if(index(['BUSY','BUSY_LOCK','RATE_LIMIT','PERMISSION'],packet?.error?.code)>=0)return;
 observation('mihomo-observation',(before,mono,wall)=>{
  if(before&&mono>=before.mono&&mono-before.mono<15)return null;
  if(packet?.error)return {mono,at:wall,state:'UNAVAILABLE'};
  const current=selection_snapshot(packet,mono,wall);
  return current&&before?.sample!==current.sample?current:null;
 },OBSERVATION_BYTES);
};
export function note_selection_control(group,before,after) {
 observation('selector-control',(previous,mono,wall)=>{
  const tick=uptime_ms(fs);
  const receipt=tick==null?null:selection_receipt(group,before,after,tick,wall);
  if(!receipt)return null;
  const recent=filter(previous?.rows??[],r=>r.mono<=receipt.mono&&receipt.mono-r.mono<=90000);
  // The previous control request may complete within the same clock tick.
  receipt.serial=(recent[length(recent)-1]?.serial??0)+1;
  push(recent,receipt);
  return {rows:slice(recent,length(recent)>RECEIPT_LIMIT?length(recent)-RECEIPT_LIMIT:0)};
 });
};
export function note_selection_failure(group,target,code) {
 const name=selection_label(group), selected=selection_label(target);
 if(!name||!selected)return;
 const result=index(['UPSTREAM','READBACK_MISMATCH','TIMEOUT','TRANSPORT'],code)>=0?code:'UNCONFIRMED';
 observation('selector-attempts',(before,mono,wall)=>{
  const rows=filter(type(before?.rows)=='array'?before.rows:[],r=>type(r?.at)=='int'&&r.at>=wall-900&&r.at<=wall);
  push(rows,{group:name,target:selected,result,at:wall});
  return {rows:slice(rows,length(rows)>8?length(rows)-8:0)};
 });
};
export function selection_failures() {
 try{
  const rows=read_json(RUN,'selector-attempts.json',8192)?.rows;
  const now=time();
  return type(rows)=='array'?sort(slice(filter(rows,r=>type(r?.at)=='int'&&
   r.at<=now&&r.at>=now-900&&selection_label(r.group)&&selection_label(r.target)&&
   index(['UPSTREAM','READBACK_MISMATCH','TIMEOUT','TRANSPORT','UNCONFIRMED'],r.result)>=0),-8),(a,b)=>b.at-a.at):[];
 }catch(e){return [];}
};
export function monitor(action,args,authorized){
 if(type(args)!='object'||length(keys(args)))die('SCHEMA');
 if(action=='devices')return collect_devices(fs,time());
 if(index(['events','radio'],action)<0)die('SCHEMA');
 let raw=read_json(RUN,'history.json')??read_json(DISK,'history.json');
 if(!raw)return {state:'EMPTY',rows:[]};
 if(raw.version!=1||type(raw[action])!='array')die('STORAGE');
 return {state:'CURRENT',rows:action=='events'?retain_events(raw.events):raw.radio,
         ...(action=='radio'&&authorized===true?{serving:type(raw.serving)=='array'?raw.serving:[]}:{}),
         warning:raw.storageError===true};
};
