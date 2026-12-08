'use strict';
import * as fs from 'fs';
import {read_json,root_dir,DISK} from 'lecco.precision-store';
import {decode,encode,MAX_BYTES} from 'lecco.usage-ledger';
import {init_continuity} from 'lecco.usage-continuity';
import {settings,traffic_operation} from 'lecco.precision-traffic';

import {selector_event_detail} from 'lecco.selector-observation';

const SECTIONS=['traffic','history','eventArchive','qualityHistory','ledger'];
function fields(obj,keys_){
 return type(obj)=='object'&&length(keys(obj))==length(keys_)&&
  !length(filter(keys(obj),key=>index(keys_,key)<0));
}
function text(v,max){
 return type(v)=='string'&&length(v)<=max&&!match(v,/[[:cntrl:]]/)?v:null;
}
function number(v){
 return (type(v)=='int'||type(v)=='double')&&v>=-1000000000000&&v<=1000000000000?v:null;
}
function event(r){
 const selection=r.kind=='代理选择'?selector_event_detail(r.selection):null;
 return {kind:text(r.kind,48),state:text(r.state,72),source:text(r.source,80),
  detail:text(r.detail,320),observedAt:number(r.observedAt),severity:text(r.severity,12),...(selection?{selection}:{})};
}
function radio(r){
 const point={index:number(r.index),arfcnRaw:number(r.arfcnRaw)??text(r.arfcnRaw,24),pciRaw:number(r.pciRaw)??text(r.pciRaw,24),
  rsrpRaw:number(r.rsrpRaw),observedAt:number(r.observedAt)};
 return point;
}
function serving(r){
 return {technology:text(r.technology,16),arfcn:number(r.arfcn),pci:number(r.pci),observedAt:number(r.observedAt),
  lastObservedAt:number(r.lastObservedAt),observedSeconds:number(r.observedSeconds),observationCount:number(r.observationCount),
  source:'OFONO_SERVING_OBSERVATION',scope:'OBSERVATION_NOT_GLOBAL_ID',
  signalRaw:r.signalRaw?{ssRsrp:number(r.signalRaw.ssRsrp),ssRsrq:number(r.signalRaw.ssRsrq),ssSinr:number(r.signalRaw.ssSinr)}:null};
}
function quality(row){
 return {state:text(row.state,24),path:text(row.path,16),target:text(row.target,48),observedAt:number(row.observedAt),
  latencyMs:number(row.latencyMs),jitterMs:number(row.jitterMs),lossPct:number(row.lossPct)};
}
export function validate_offline(key,item) {
 if(!fields(item,['section','version','value','exportedAt','restoreMode'])||item.section!=key||
   item.version!=1||item.restoreMode!='OFFLINE'||item.value==null)die('SCHEMA');
 const value=item.value;
 function rows(values,limit,project){
  if(type(values)!='array'||length(values)>limit)die('SCHEMA');
  return map(values,row=>{
   let clean=project(row);
   if(type(row)!='object'||type(clean.observedAt)!='int'||clean.observedAt<1704067200||clean.observedAt>=4102444800)die('SCHEMA');
   for(let field in keys(row))if(index(keys(clean),field)<0||row[field]!=null&&clean[field]==null)die('SCHEMA');
   if(row.selection&&length(keys(row.selection))!=length(keys(clean.selection)))die('SCHEMA');
   if(row.selection)for(let key in keys(row.selection))if(index(keys(clean.selection),key)<0)die('SCHEMA');
   return clean;
  });
 }
 if(key=='ledger'){
  if(!fields(value,['checkpoint','sequence','savedAt','gaps']))die('SCHEMA');
  const r=decode(value.checkpoint);
  if(!r||r.seq!=value.sequence||r.savedAt!=value.savedAt||r.gaps!=value.gaps||
   length(filter(keys(r),k=>index(['version','seq','since','savedAt','clean','gaps','total','unassigned','days','monthBoundary','continuity'],k)<0)))die('SCHEMA');
  if(r.continuity){
   const initial=sprintf('%J',r.continuity),c=r.continuity;
   if(!fields(c,['version','tracked','through','months','recent'])||type(c.recent)!='array'||
    length(filter(c.recent,v=>!fields(v,['number','at','endedAt','active','effect','reasons','bytes']))))die('SCHEMA');
   init_continuity(r);
   if(initial!=sprintf('%J',r.continuity))die('SCHEMA');
  }
  return value.checkpoint;
 }
 if(key=='eventArchive')return sprintf('%J',{version:1,events:rows(value,180,event)});
 if(key=='qualityHistory')return sprintf('%J',{version:1,rows:rows(value,960,quality)});
 if(key!='history'||!fields(value,['version','events','radio','serving'])||value.version!=1)die('SCHEMA');
 return sprintf('%J',{version:1,events:rows(value.events,180,event),radio:rows(value.radio,320,radio),serving:rows(value.serving,96,serving)});
};
function records(dir,file,array,project,limit) {
 const doc=read_json(dir,file);
 if(!doc)return null;
 if(doc.version!=1||type(doc[array])!='array'||length(doc[array])>limit)die('STORAGE');
 return map(doc[array],project);
}
function newest_ledger() {
 const dir='/etc/lecco-usage';
 if(!root_dir(dir,false))return null;
 let newest=null;
 for(let slot in [0,1]){
  const path=dir+'/ledger.'+slot,st=fs.lstat(path);
  if(!st)continue;
  if(st.type!='file'||st.uid!=0||st.gid!=0||st.nlink!=1||(st.mode&0o7777)!=0o600||st.size>MAX_BYTES)die('STORAGE');
  let current=decode(fs.readfile(path,MAX_BYTES+1));
  if(!current||current.seq===newest?.seq)die('STORAGE');
  if(!newest||current.seq>newest.seq)newest=current;
 }
 if(!newest)return null;
 const ledger={version:1,seq:newest.seq,since:newest.since,savedAt:newest.savedAt,clean:newest.clean,
  gaps:newest.gaps,total:newest.total,unassigned:newest.unassigned,days:newest.days,monthBoundary:newest.monthBoundary};
 if(newest.continuity){
  const c=newest.continuity;
  if(type(c.recent)!='array')die('STORAGE');
  ledger.continuity={version:c.version,tracked:c.tracked,through:c.through,months:c.months,
   recent:map(c.recent,r=>({number:r.number,at:r.at,endedAt:r.endedAt,active:r.active,effect:r.effect,reasons:r.reasons,bytes:r.bytes}))};
  const previous=sprintf('%J',ledger.continuity);
  init_continuity(ledger);
  if(previous!=sprintf('%J',ledger.continuity))die('STORAGE');
 }
 const raw=encode(ledger);
 if(length(raw)>MAX_BYTES)die('STORAGE');
 return {checkpoint:raw,sequence:ledger.seq,savedAt:ledger.savedAt,gaps:ledger.gaps};
}
export function backup_operation(action,args){
 if(action=='backup-export'){
  if(!fields(args,['section'])||index(SECTIONS,args.section)<0)die('SCHEMA');
  const section=args.section;
  let value,restoreMode='OFFLINE';
  if(section=='traffic'){
   value=settings();
   restoreMode='SETTINGS';
  }else if(section=='ledger')value=newest_ledger();
  else if(section=='eventArchive')value=records(DISK,'event-history-v1-backup.json','events',event,180);
  else if(section=='qualityHistory')value=records(DISK,'quality.json','rows',quality,1440);
  else {
   const doc=read_json(DISK,'history.json');
   if(doc&&(doc.version!=1||type(doc.events)!='array'||length(doc.events)>180||
    type(doc.radio)!='array'||length(doc.radio)>320||doc.serving!=null&&(type(doc.serving)!='array'||length(doc.serving)>96)))die('STORAGE');
   value=doc?{version:1,events:map(doc.events,event),radio:map(doc.radio,radio),serving:map(doc.serving??[],serving)}:null;
  }
  return {section,version:1,restoreMode,value,exportedAt:time()};
 }
 if(action!='backup-plan-restore'||!fields(args,['revision','plan'])||
    !fields(args.plan,['enabled','quota','unit','day','threshold','showHome']))die('SCHEMA');
 const data={revision:args.revision,quota:args.plan.quota,unit:args.plan.unit,day:args.plan.day,
  threshold:args.plan.threshold,showHome:args.plan.showHome};
 // The import reuses the protected plan writer. Existing reset and counters stay intact.
 if(type(args.plan.enabled)!='bool')die('SCHEMA');
 return args.plan.enabled?traffic_operation('save-plan',{...data,calibrate:null}):
  traffic_operation('clear-plan',{revision:args.revision});
};
