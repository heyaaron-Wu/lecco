'use strict';
import {add_bytes,byte_delta,day_of,month_of,decimal,mark_gap} from 'lecco.usage-ledger';

const LIMIT=2147483647, RECENT=24;
const EFFECTS=['UNOBSERVED','INTERVAL_ONLY','DAY_UNASSIGNED','MONTH_UNASSIGNED'];
const REASONS=['COLLECTOR_RESTART','NO_UPLINK','SOURCE_CHANGED','COUNTER_RESET_OR_WRAP',
 'CLOCK_UNVERIFIED','SAMPLE_DELAY','CLOCK_OR_INTERVAL','LEDGER_LIMIT','STORAGE_RECOVERY_REQUIRED',
 'DAY_BOUNDARY','MONTH_BOUNDARY','CALENDAR_BEHIND'];
const ZERO=['0','0'];
function uint(v,limit) { return type(v)=='int'&&v>=0&&v<=limit; }
function trusted_time(v) { return type(v)=='int'&&v>=1704067200&&v<4102444800; }
function optional_time(v) { return v===null||trusted_time(v); }
function month_key(v) { return match(v,/^20(2[4-9]|[3-9][0-9])-(0[1-9]|1[0-2])$/); }
function uncertain(row) { return row?.effect=='UNOBSERVED'||row?.effect=='INTERVAL_ONLY'; }

function valid(c,gaps) {
 if(type(c)!='object'||c.version!=1||!uint(c.tracked,gaps)||!uint(c.through,gaps)||
    c.tracked>c.through||type(c.months)!='object'||length(keys(c.months))>912||
    type(c.recent)!='array'||length(c.recent)>RECENT||length(c.recent)>c.tracked)return false;
 let dated=0, prior=0;
 for(let key in keys(c.months)){
  const count=c.months[key];
  if(!month_key(key)||!uint(count,c.tracked)||count==0)return false;
  dated+=count;
  if(dated>c.tracked)return false;
 }
 for(let i=0;i<length(c.recent);i++){
  const r=c.recent[i];
  if(type(r)!='object'||!uint(r.number,c.through)||r.number<=prior||!optional_time(r.at)||
     !optional_time(r.endedAt)||type(r.active)!='bool'||(r.active&&(i!=length(c.recent)-1||r.endedAt!==null))||
     index(EFFECTS,r.effect)<0||type(r.reasons)!='array'||!length(r.reasons)||length(r.reasons)>length(REASONS)||
     type(r.bytes)!='array'||length(r.bytes)!=2||!decimal(r.bytes[0])||!decimal(r.bytes[1]))return false;
  let seen={};
  for(let reason in r.reasons){
   if(type(reason)!='string'||index(REASONS,reason)<0||seen[reason])return false;
   seen[reason]=true;
  }
  prior=r.number;
 }
 return true;
}

// This optional V1 ledger field travels with the existing two-slot checkpoint.
// An older writer may increment gaps without updating it. Preserve those
// increments as undated, and never extend an old episode across that interval.
export function init_continuity(s) {
 let c=s.continuity;
 if(!valid(c,s.gaps))c={version:1,tracked:0,through:s.gaps,months:{},recent:[]};
 if(c.through!=s.gaps){
  let recent=c.recent[length(c.recent)-1];
  if(recent?.active)recent.active=false;
  c.through=s.gaps;
 }
 s.continuity=c;
};

function close(c,at) {
 let row=c.recent[length(c.recent)-1];
 if(!row?.active)return false;
 row.active=false;
 row.endedAt=row.at!==null&&at!==null&&at<row.at?null:at;
 return true;
}

function event(s,reason,effect,at,bytes) {
 let c=s.continuity,row=c.recent[length(c.recent)-1];
 if(!row?.active||!(row.effect==effect||(uncertain(row)&&(effect=='INTERVAL_ONLY'||effect=='UNOBSERVED')))){
  let changed=close(c,at);
  if(s.gaps>=LIMIT)return changed;
  mark_gap(s);
  c.through=s.gaps;
  c.tracked++;
  row={number:s.gaps,at,endedAt:null,active:true,effect,reasons:[reason],bytes:bytes??[...ZERO]};
  if(length(c.recent)>=RECENT)shift(c.recent);
  push(c.recent,row);
  if(at!==null){
   const month=month_of(day_of(at));
   c.months[month]=(c.months[month]??0)+1;
  }
  return true;
 }
 let changed=false;
 if(effect=='UNOBSERVED'&&row.effect!=effect){row.effect=effect;changed=true;}
 if(index(row.reasons,reason)<0){push(row.reasons,reason);changed=true;}
 if(bytes&&(bytes[0]!='0'||bytes[1]!='0')){
  row.bytes=[add_bytes(row.bytes[0],bytes[0]),add_bytes(row.bytes[1],bytes[1])];
  changed=true;
 }
 return changed;
}

export function identical_sample(a,b) {
 return !!a&&!!b&&a.identity==b.identity&&a.mono==b.mono&&a.wall==b.wall&&a.rx==b.rx&&a.tx==b.tx;
};

export function observe_continuity(s,result,old,sample,context) {
 const at=trusted_time(context.at)?context.at:null;
 let changed=context.resumed?event(s,'COLLECTOR_RESTART','UNOBSERVED',at):false;
 if(context.duplicate)return changed;
 if(result=='OK')return close(s.continuity,at)||changed;
 if(result=='BASELINE'){
  if(old?.identity&&sample?.identity&&old.identity!=sample.identity)
   return event(s,'SOURCE_CHANGED','UNOBSERVED',at)||changed;
  return changed;
 }
 if(result=='DAY_BOUNDARY'||result=='CALENDAR_BEHIND'){
  const crossingMonth=result=='DAY_BOUNDARY'&&month_of(day_of(old.wall))!=month_of(day_of(sample.wall));
  const reason=crossingMonth?'MONTH_BOUNDARY':result;
  const effect=result=='DAY_BOUNDARY'&&!crossingMonth?'DAY_UNASSIGNED':'MONTH_UNASSIGNED';
  const bytes=[byte_delta(old.rx,sample.rx),byte_delta(old.tx,sample.tx)];
  return event(s,reason,effect,at,bytes)||changed;
 }
 if(result=='CLOCK_OR_DELAY'){
  if(context.clock=='QUARANTINE')return event(s,'CLOCK_UNVERIFIED','UNOBSERVED',null)||changed;
  const elapsed=old&&sample?sample.mono-old.mono:0;
  const clockSkew=old&&sample?sample.wall-old.wall-elapsed:null;
  const delayed=elapsed>15&&clockSkew!==null&&clockSkew>=-2&&clockSkew<=2;
  const unchanged=delayed&&old.rx==sample.rx&&old.tx==sample.tx;
  return event(s,delayed?'SAMPLE_DELAY':'CLOCK_OR_INTERVAL',unchanged?'INTERVAL_ONLY':'UNOBSERVED',at)||changed;
 }
 if(index(REASONS,result)>=0)return event(s,result,'UNOBSERVED',at)||changed;
 return changed;
};

export function project_continuity(s,wall) {
 const c=s.continuity,last=c.recent[length(c.recent)-1]??null;
 let dated=0;
 for(let month in keys(c.months))dated+=c.months[month];
 return {version:1,unclassified:s.gaps-c.tracked,undated:c.tracked-dated,
         monthCount:c.months[month_of(day_of(wall))]??0,tracked:c.tracked,
         latest:last,recent:slice(c.recent,0),activeUncertainty:!!last?.active&&uncertain(last)};
};
