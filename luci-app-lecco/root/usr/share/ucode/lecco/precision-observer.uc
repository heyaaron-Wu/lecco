'use strict';
import * as fs from 'fs';
import {read_json,write_runtime,write_persistent,root_dir,get_lock,RUN,DISK} from 'lecco.precision-store';
import {EVENT_LIMIT,append_event,retain_events} from 'lecco.precision-events';
import {uptime} from 'lecco.usage-source';
import {collect_uplink} from 'lecco.uplink';
import {OBSERVATION_BYTES,selection_changes,selection_control_event,join_selection_receipt,selection_receipt} from 'lecco.selector-observation';

const PERIOD=30, FLUSH=900, WEEK=604800, MONTH=2592000;
const MAX_RADIO=320, MAX_SERVING=96, LEGACY_EVENTS=180;
const lifetime=get_lock(RUN,'observer-writer.lock');
if(!lifetime)die('BUSY');
let stored;
try{stored=read_json(DISK,'history.json');}catch(e){stored={version:0};}
let healthy=!stored||stored.version==1&&type(stored.radio)=='array'&&length(stored.radio)<=MAX_RADIO&&
 type(stored.events)=='array'&&length(stored.events)<=LEGACY_EVENTS&&
 (!stored.serving||type(stored.serving)=='array'&&length(stored.serving)<=MAX_SERVING);
let radio=healthy?(stored?.radio??[]):[],events=healthy?retain_events(stored?.events??[]):[];
let serving=healthy?(stored?.serving??[]):[];
let migration=healthy&&length(stored?.events??[])>EVENT_LIMIT?{version:1,events:stored.events}:null;
let last={},seen={},previousProxy=null,controlsSeen={},dirty=!!migration,error=!healthy,lastCell=null,failures={};
let next=0,clock=null,radioSlot=null;
function keep(kind,state,source,at,detail){
 if(last[kind]===state)return;
 let previous=last[kind];last[kind]=state;
 if(previous==null)return;
 dirty=append_event(events,{kind,state,source,observedAt:at,detail})||dirty;
}
function purge(rows,age,wall){return filter(rows,r=>type(r.observedAt)=='int'&&r.observedAt>=wall-age);}
function radio_identity(row){
 if(type(row)!='object')return null;
 return sprintf('%J',[row.index,row.arfcnRaw,row.pciRaw,row.rsrpRaw]);
}
function track_read(kind,state,source,at) {
 if(state=='CURRENT'){failures[kind]=0;keep(kind,'已恢复',source,at,null);return;}
 failures[kind]=min((failures[kind]??0)+1,2);
 if(failures[kind]==2)keep(kind,'持续读取失败',source,at,'设备运行状态未确认');
}
function note_serving(cell){
 if(!cell.serving){lastCell=null;return;}
 const field=cell.serving, previous=lastCell,
  key=sprintf('%J',[field.technology,field.arfcn,field.pci]);
 const continuous=previous&&cell.mono>previous.mono&&cell.mono-previous.mono<=90&&cell.at>=previous.at;
 const changed=continuous&&key!==previous.key&&field.pci!=null&&previous.pci!=null;
 let recent=serving[length(serving)-1];
 if(changed)dirty=append_event(events,{kind:'蜂窝小区',state:'观测字段变化',source:'oFono 服务小区',
  observedAt:cell.at,detail:'频点或 PCI 变化，未核验全球小区身份'})||dirty;
 if(continuous&&previous.key===key&&recent?.observedAt===previous.start){
  recent.lastObservedAt=cell.at;
  recent.observedSeconds+=cell.mono-previous.mono;
  recent.observationCount++;
  if(field.signalRaw)recent.signalRaw=field.signalRaw;
 }else{
  if(recent&&cell.at<recent.observedAt){lastCell=null;return;}
  recent={...field,lastObservedAt:cell.at,observedSeconds:0,observationCount:1,
   source:'OFONO_SERVING_OBSERVATION',scope:'OBSERVATION_NOT_GLOBAL_ID'};
  push(serving,recent);
  if(length(serving)>MAX_SERVING)shift(serving);
 }
 lastCell={key,mono:cell.mono,at:cell.at,pci:field.pci,start:recent.observedAt};
 dirty=true;
}
function observe(mono,wall){
 let valid=wall>=1704067200&&wall<4102416000;
 if(!valid)return;
 let drift=clock?(wall-clock.wall)-(mono-clock.mono):0;
 let changed=clock&&(mono<clock.mono||drift>3||drift< -3);
 keep('系统时钟',changed?'时间跳变':'走时恢复','墙钟与单调时钟',wall,changed?'观测到两个时钟的增量不一致':'时间增量重新一致');
 clock={mono,wall};
 if(changed){radioSlot=null;lastCell=null;previousProxy=null;return;}
 const uplink=collect_uplink(fs,()=>int((uptime(fs)??0)*1000));
 if(uplink.state=='PREFERRED_MAIN_DEFAULT'||uplink.state=='NONE')
  keep('上行连接',uplink.state=='NONE'?'无默认路由':'已取得','主 IPv4 路由表',wall,null);
 if(uplink.usbLinksComplete){
  const carriers=filter(uplink.usbLinks,row=>row.carrier!=null);
  if(length(carriers))keep('USB 链路',length(filter(carriers,row=>row.carrier==1))?'已连接':'已断开','内核载波',wall,null);
 }
 let cell=read_json(RUN,'radio-observation.json',8192);
 if(cell&&cell.mono!==seen.radio&&mono>=cell.mono&&mono-cell.mono<=120){
  seen.radio=cell.mono;
  track_read('蜂窝读取',cell.state=='DISCONNECTED'?'CURRENT':cell.state,'已有蜂窝状态读取',cell.at);
  if(index(['registered','roaming','unregistered'],cell.registration)>=0)
   keep('网络连接',cell.registration=='unregistered'?'已断开':'已连接','蜂窝注册回执',cell.at,null);
  if(type(cell.shellUptime)=='int'){
   if(seen.shell!=null&&cell.shellUptime+5<seen.shell)
    dirty=append_event(events,{kind:'系统服务',state:'通信壳运行时间重置',source:'原厂系统状态',
     observedAt:cell.at,detail:'设备报告的运行时间变小，未归因重启主体'})||dirty;
   seen.shell=cell.shellUptime;
  }
  note_serving(cell);
  if(cell.technology)keep('蜂窝制式',cell.technology,'设备上报',cell.at,null);
  const slot=int(cell.at/600);
  if((radioSlot==null||slot>radioSlot)&&type(cell.rows)=='array'&&length(cell.rows)){
   let lastAt=radio[length(radio)-1]?.observedAt;
   if(lastAt==null||cell.at>=lastAt){
    let identities={};
    for(let old in radio){
     let key=radio_identity(old);
     if(key)identities[key+'|'+old.observedAt]=true;
    }
    for(let point in cell.rows){
     let key=radio_identity(point);
     let sampleKey=key&&key+'|'+point.observedAt;
     if(!sampleKey||identities[sampleKey])continue;
     push(radio,{...point,firstObservedAt:point.observedAt,lastObservedAt:point.observedAt,observationCount:1});
     identities[sampleKey]=true;
    }
    while(length(radio)>MAX_RADIO)shift(radio);
    radioSlot=slot;dirty=true;
   }
  }
 }
 let proxy=read_json(RUN,'mihomo-observation.json',OBSERVATION_BYTES);
 let journal;
 try{journal=read_json(RUN,'selector-control.json',8192);}catch(e){}
 const controls=filter(type(journal?.rows)=='array'?journal.rows:[],r=>type(r?.mono)=='int'&&
  type(r?.serial)=='int'&&type(r?.at)=='int'&&r.mono<=mono*1000+999&&mono*1000-r.mono<=90000&&
  selection_receipt(r.group,r.before,r.after,r.mono,r.at)!=null);
 let tracked={};
 for(let r in controls){
  const key=r.mono+':'+r.serial;
  tracked[key]=controlsSeen[key]??false;
 }
 if(proxy&&proxy.mono!==seen.mihomo&&mono>=proxy.mono&&mono-proxy.mono<=90){
  seen.mihomo=proxy.mono;
  track_read('代理读取',proxy.state,'已有 Mihomo 状态读取',proxy.at);
  for(let change in selection_changes(previousProxy,proxy)){
   const matched=join_selection_receipt(change,controls,previousProxy.sample,proxy.sampleStarted);
   if(matched){
    const key=matched.receipt.mono+':'+matched.receipt.serial;
    if(!tracked[key])dirty=append_event(events,matched.event)||dirty;
    tracked[key]=true;
   }else dirty=append_event(events,change)||dirty;
  }
  previousProxy=proxy;
 }
 for(let r in controls){
  const key=r.mono+':'+r.serial;
  if(!tracked[key])dirty=append_event(events,selection_control_event(r))||dirty;
  tracked[key]=true;
 }
 controlsSeen=tracked;
 let usage=read_json('/var/run/lecco-usage','status.json',196608);
 if(usage?.schema=='LECCO-USAGE-1'&&usage.generatedUptime!==seen.usage&&mono>=usage.generatedUptime&&mono-usage.generatedUptime<=75){
  seen.usage=usage.generatedUptime;
  keep('流量采集',usage.condition=='OK'?'已恢复':usage.condition,'既有流量账本',wall,null);
  keep('流量存储',usage.persistence=='OK'?'已恢复':usage.persistence,'既有流量账本',wall,null);
  const gaps=usage.data?.gaps,lastGap=seen.gaps;
  if(type(gaps)=='int'&&gaps>=0&&(lastGap==null||gaps>=lastGap)){
   if(lastGap!=null&&gaps>lastGap)
    dirty=append_event(events,{kind:'账本缺口',state:'新增 '+(gaps-lastGap)+' 条',source:'流量账本累计计数',
     observedAt:wall,detail:'累计序号 '+(lastGap+1)+'–'+gaps})||dirty;
   seen.gaps=gaps;
  }
 }
 let quality=read_json(RUN,'quality-current.json',32768);
 if(quality?.sample?.observedAt&&quality.sample.observedAt!==seen.quality&&quality.sample.state=='CURRENT'){
  seen.quality=quality.sample.observedAt;
  let target=quality.sample.target,loss=quality.sample.lossPct;
  if(last.target!==target){last.target=target;last['网络质量']=null;}
  keep('网络质量',loss==0?'目标探测恢复':loss==100?'目标未应答':'目标出现丢包',
    '路由器 ICMP 探测',quality.sample.observedAt,target);
 }
}
function publish(mono,wall,stop) {
 let saveNow=(stop||mono>=next)&&wall>=1704067200&&wall<4102416000;
 if(saveNow){
  let kept=purge(radio,WEEK,wall),retained=purge(events,MONTH,wall),cells=filter(serving,r=>r.lastObservedAt>=wall-WEEK);
  dirty=dirty||length(kept)!=length(radio)||length(retained)!=length(events)||length(cells)!=length(serving);
  radio=kept;events=retained;serving=cells;
 }
 const data={version:1,radio,events,serving};
 if(healthy&&dirty&&saveNow){
  try{
   if(migration){write_persistent('event-history-v1-backup',migration);migration=null;}
   write_persistent('history',data);dirty=false;error=false;
  }catch(e){error=true;}
 }
 if(saveNow)next=mono+FLUSH;
 write_runtime('history.json',{...data,storageError:error});
}
root_dir(RUN,true);
next=(uptime(fs)??0)+(migration?0:FLUSH);
while(true){
 const mono=uptime(fs);
 if(mono==null)die('TIME');
 const wall=time(),stop=!!fs.lstat(RUN+'/stop-history');
 try{observe(mono,wall);publish(mono,wall,stop);}catch(e){error=true;try{publish(mono,wall,false);}catch(ignore){}}
 if(stop){write_runtime('history-stopped.json',{saved:!error&&!dirty});break;}
 for(let waited=0;waited<PERIOD&&!fs.lstat(RUN+'/stop-history');waited++)sleep(1000);
}
