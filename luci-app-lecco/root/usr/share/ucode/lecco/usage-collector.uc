'use strict';
import * as fs from 'fs';
import {account,byte_delta,decode,encode,new_ledger,project_usage,advance_clock,MAX_BYTES} from 'lecco.usage-ledger';
import {init_continuity,identical_sample,observe_continuity,project_continuity} from 'lecco.usage-continuity';
import {uptime_ms} from 'lecco.usage-source';
import {create_traffic_reader} from 'lecco.traffic-reader';
import {ACCOUNTING_PERIOD_MS,decode_boundary,rate_parity,segment_break} from 'lecco.usage-boundary';

const DISK='/etc/lecco-usage', RUN='/var/run/lecco-usage';
const CHECKPOINT_SECONDS=900, PUBLISH_SECONDS=30;
const readPoint=create_traffic_reader(fs,()=>uptime_ms(fs),'uplink').accounting_point;
function need(x) { if(!x)die('USAGE_STORAGE'); }
function directory(path) {
 let s=fs.lstat(path);
 need(s&&s.type=='directory'&&s.uid==0&&s.gid==0&&(s.mode&0o7777)==0o700);
}
function read_record(path) {
 let st=fs.lstat(path);
 if(!st)return {present:false,data:null};
 if(st.type!='file'||st.uid!=0||st.gid!=0||(st.mode&0o7777)!=0o600||st.nlink!=1||st.size>MAX_BYTES)
  return {present:true,data:null};
 return {present:true,data:decode(fs.readfile(path,MAX_BYTES+1))};
}
function atomic(name,raw) {
 let target=RUN+'/'+name,temp=target+'.new';
 fs.unlink(temp);
 let f=fs.open(temp,'wx',0o600);
 if(!f)return false;
 let ok=f.write(raw)==length(raw),closed=f.close();
 return ok&&closed&&fs.rename(temp,target);
}
directory(RUN);
let lock=fs.open(RUN+'/collector.lock','a+',0o600);
if(!lock||!lock.lock('xn'))die('USAGE_ALREADY_RUNNING');
let diskOK=true;
try{directory(DISK);}catch(e){diskOK=false;}
let a=diskOK?read_record(DISK+'/ledger.0'):{present:false},b=diskOK?read_record(DISK+'/ledger.1'):{present:false};
let slot=a.data&&(!b.data||a.data.seq>b.data.seq)?0:1,state=slot==0?a.data:b.data;
let corrupt=(a.present&&!a.data)||(b.present&&!b.data)||(a.data&&b.data&&a.data.seq==b.data.seq);
let persistence=!diskOK?'STORAGE_UNAVAILABLE':corrupt?(state?'CORRUPT_RECOVERED':'CORRUPT'):'OK';
let noHistory=corrupt&&!state;
const clock={anchor:null,probe:null};
let resumed=!!state;
let last=null,lastWall=null,lastResult='BASELINE', lastPublish=-PUBLISH_SECONDS;
const started=uptime_ms(fs)??0;
let nextCheckpoint=int(started/1000)+CHECKPOINT_SECONDS;
let nextRead=started;
let dirty=!!state;
if(!state)state=new_ledger();
init_continuity(state);
let recordRestart=resumed;
let interval=null, durable=state.seq>0?{sequence:state.seq,savedAt:state.savedAt,total:slice(state.total,0,2),interval:null}:null;

function counter_point(sample) {
 return {wall:sample.wall,mono:sample.mono,readThroughMono:sample.readThroughMono,rx:sample.rx,tx:sample.tx,
  monoMs:sample.monoMs,readThroughMonoMs:sample.readThroughMonoMs};
}

function read_boundary(now) {
 try{
  const raw=readPoint();
  return decode_boundary(raw,uptime_ms(fs)??now);
 }catch(ignore){return null;}
}

function checkpoint(wall,clean) {
 if(persistence!='OK'&&persistence!='PERSISTENCE_FAILED')return false;
 if(state.seq>=2147483647||wall<1704067200||wall>=4102416000)return false;
 let next={...state,seq:state.seq+1,savedAt:wall,clean},raw=encode(next);
 if(length(raw)>MAX_BYTES){persistence='LEDGER_LIMIT';return false;}
 let p=fs.popen('/usr/bin/lua /usr/share/lecco/usage-checkpoint.lua '+(1-slot),'w');
 if(!p){persistence='PERSISTENCE_FAILED';return false;}
 let written=p.write(raw),rc=p.close();
 if(written!=length(raw)||rc!=0){persistence='PERSISTENCE_FAILED';return false;}
 slot=1-slot;state=next;dirty=false;persistence='OK';
 durable={sequence:state.seq,savedAt:state.savedAt,total:slice(state.total,0,2),interval};
 return true;
}
function publish(wall,mono,stopped) {
 let calendar=wall>=1704067200&&wall<4102416000;
 let data=!noHistory&&calendar?project_usage(state,wall):null;
 if(data)data.continuity=project_continuity(state,wall);
 let published=atomic('status.json',sprintf('%J',{
  schema:'LECCO-USAGE-1',source:'KERNEL_MAIN_IPV4_DEVICE',timezone:'UTC+08:00',
  generatedUptime:mono,lastSample:lastWall,device:last?.device,condition:stopped?'STOPPED':lastResult,
  persistence, resumed, data
 }));
 // Root-only, bounded RAM receipt. Keep separate from the public status
 // so even an older CGI during downgrade cannot expose the counters.
 if(published)try{
  atomic('accounting.json',sprintf('%J',{schema:'LECCO-USAGE-ACCOUNTING-1',generatedUptime:mono,
   condition:stopped?'STOPPED':lastResult,persistence,interval,durable}));
 }catch(ignore){}
 return published;
}
while(true) {
 let now=uptime_ms(fs),wall=time(),stop=!!fs.lstat(RUN+'/stop');
 if(now==null)die('USAGE_CLOCK');
 if(!stop&&now<nextRead){sleep(nextRead-now);continue;}
 nextRead+=ACCOUNTING_PERIOD_MS;
 if(nextRead<=now)nextRead=now+ACCOUNTING_PERIOD_MS;
 let mono=int(now/1000);
 const clockStatus=advance_clock(clock,mono,wall),trusted=clockStatus!='QUARANTINE';
 let boundary=trusted?read_boundary(now):null;
 let sample=boundary?.sample,before=length(state.days),rx=state.total[0],tx=state.total[1];
 // A still-fresh cache may precede a wall clock correction. Do not use its
 // previous calendar segment as a sample in the newly accepted clock epoch.
 const skew=sample?(wall-sample.wall)-(mono-sample.mono):0;
 const aligned=skew>=-2&&skew<=2;
 if(!aligned)sample=null;
 const previous=clockStatus=='REBASED'?null:last;
 const duplicate=identical_sample(previous,sample);
 let discontinuity=segment_break(previous,sample);
 if(discontinuity=='SOURCE_CHANGED'&&sample?.identity!=previous?.identity)discontinuity=null;
 let result=duplicate?lastResult:noHistory||corrupt?'STORAGE_RECOVERY_REQUIRED':
  !trusted||!aligned?'CLOCK_OR_DELAY':!sample&&!last&&now-started<ACCOUNTING_PERIOD_MS?'BASELINE':
  !boundary?'CLOCK_OR_DELAY':discontinuity??account(state,previous,sample);
 if(!duplicate)interval=null;
 if(!duplicate&&(result=='OK'||result=='DAY_BOUNDARY'||result=='CALENDAR_BEHIND')){
  lastWall=sample.wall;
  let delta=[byte_delta(previous.rx,sample.rx),byte_delta(previous.tx,sample.tx)];
  interval={device:sample.device,ifindex:sample.ifindex??null,condition:result,
   start:counter_point(previous),end:counter_point(sample),
   delta,
   ledgerBefore:[rx,tx],ledgerAfter:slice(state.total,0,2),durableSequenceBefore:state.seq,
   rateParity:rate_parity(previous,sample,delta)};
 }
 const eventWall=sample?.wall??wall;
 const dateTrusted=trusted&&(!recordRestart||state.savedAt==null||eventWall>=state.savedAt);
 if(observe_continuity(state,result,previous,sample,{at:dateTrusted?eventWall:null,clock:clockStatus,
                                                  resumed:recordRestart,duplicate}))dirty=true;
 recordRestart=false;
 if(length(state.days)!=before||rx!=state.total[0]||tx!=state.total[1])dirty=true;
 last=sample;lastResult=result;
 let calendar=trusted?wall:clock.anchor?.wall??0;
 if(stop) {
  let saved=!dirty||checkpoint(calendar,true);
  publish(calendar,mono,true);
  atomic('stopped',saved?'saved\n':'unavailable\n');
  break;
 }
 if(mono>=nextCheckpoint) {
  if(dirty&&trusted)checkpoint(wall,false);
  nextCheckpoint=mono+CHECKPOINT_SECONDS;
 }
 if(mono-lastPublish>=PUBLISH_SECONDS&&publish(calendar,mono,false))lastPublish=mono;
}
lock.close();
