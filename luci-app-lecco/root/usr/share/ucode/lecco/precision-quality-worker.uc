'use strict';
import * as fs from 'fs';
import {create_control} from 'lecco.control';
import {quality_settings,probe_quality} from 'lecco.precision-quality';
import {root_dir,read_json,write_persistent,write_runtime,get_lock,RUN,DISK} from 'lecco.precision-store';
import {uptime} from 'lecco.usage-source';

const interval=30,flush=900,maxRows=960;
const lifetime=get_lock(RUN,'quality-writer.lock');
if(!lifetime)die('BUSY');
let durable;
try{durable=read_json(DISK,'quality.json');}catch(e){durable={version:0};}
let healthy=!durable||durable.version==1&&type(durable.rows)=='array'&&length(durable.rows)<=maxRows;
let rows=healthy?(durable?.rows??[]):[],dirty=false,storageError=!healthy;
let nextProbe=0,nextFlush=0,last=null,slot=null,lastWall=null,lastRevision=null;
const control=create_control(fs);
root_dir(RUN,true);
while(true){
 const mono=uptime(fs),wall=time(),stop=!!fs.lstat(RUN+'/stop-quality'),clockOK=wall>=1704067200&&wall<4102416000;
 if(mono==null)die('TIME');
 try{
  if(!stop&&mono>=nextProbe){
   const s=quality_settings();
   let before=lastWall,lastPoint=rows[length(rows)-1]?.observedAt;
   let valid=clockOK&&(!before||wall>=before.wall&&wall-before.wall-(mono-before.mono)<=3&&wall-before.wall-(mono-before.mono)>=-3);
   lastWall={wall,mono};
   if(lastRevision!==s.revision){slot=null;lastRevision=s.revision;}
   last=!s.enabled||!control.enabled()?{state:'DISABLED',sample:null}:!valid?
    {state:'UNKNOWN',sample:null}:probe_quality(s);
   if(last.sample?.state=='CURRENT'&&(lastPoint==null||last.sample.observedAt>=lastPoint)){
    let t=int(last.sample.observedAt/300),sample=last.sample;
    if(slot!=null&&slot.time==t&&slot.target===sample.target)rows[length(rows)-1]=sample;
    else {
     push(rows,sample);
     while(length(rows)>maxRows)shift(rows);
     slot={time:t,target:sample.target};
    }
    dirty=true;
   }
   nextProbe=mono+interval;
   write_runtime('quality-current.json',{...last,revision:s.revision,observedAt:wall});
  }
  if((stop||mono>=nextFlush)&&clockOK){
   let trimmed=filter(rows,r=>r.observedAt>=wall-604800);
   dirty=dirty||length(trimmed)!=length(rows);rows=trimmed;
   if(healthy&&dirty){
    try{write_persistent('quality',{version:1,rows});dirty=false;storageError=false;}catch(e){storageError=true;}
   }
   nextFlush=mono+flush;
  }
  if(stop||nextProbe===mono+interval)write_runtime('quality.json',{version:1,rows,storageError});
 }catch(e){
  if(mono>=nextProbe)nextProbe=mono+interval;
  try{write_runtime('quality-current.json',{state:'UNAVAILABLE',observedAt:wall});}catch(ignore){}
 }
 if(stop){write_runtime('quality-stopped.json',{saved:!dirty&&!storageError});break;}
 sleep(1000);
}
