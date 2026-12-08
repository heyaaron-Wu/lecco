'use strict';
import * as fs from 'fs';
import {decimal,decode,MAX_BYTES,add_bytes,month_of} from 'lecco.usage-ledger';
import {uptime} from 'lecco.usage-source';

const DIR='/etc/lecco-precision-traffic';
const FILE=DIR+'/settings.json';
const LIMIT=4096;
const DEFAULT={version:1,revision:0,reset:null,plan:null};
function object(v,fields) {
 return type(v)=='object'&&length(keys(v))==length(fields)&&!length(filter(keys(v),k=>index(fields,k)<0));
}
function integer(v,min,max){return type(v)=='int'&&v>=min&&v<=max;}
function pair(v){return type(v)=='array'&&length(v)==2&&decimal(v[0])&&decimal(v[1]);}
function private_file(s,size){return s?.type=='file'&&s.uid==0&&s.gid==0&&s.nlink==1&&(s.mode&0o7777)==0o600&&s.size<=size;}
function directory(path,create) {
 let s=fs.lstat(path);
 if(!s&&create){fs.mkdir(path,0o700);s=fs.lstat(path);}
 if(s&&(s.type!='directory'||s.uid!=0||s.gid!=0||(s.mode&0o7777)!=0o700))die('STORAGE');
 if(create&&!s)die('STORAGE');
 return !!s;
}
function valid_plan(p) {
 return object(p,['enabled','quota','unit','day','threshold','showHome','calibration']) &&
   type(p.enabled)=='bool'&&
   decimal(p.quota)&&p.quota!='0'&&length(p.quota)<=19&&index(['GB','GiB'],p.unit)>=0&&
   integer(p.day,1,31)&&integer(p.threshold,1,100)&&type(p.showHome)=='bool'&&
   (p.calibration==null||object(p.calibration,['start','value','measured','wall','gaps','today'])&&
     integer(p.calibration.start,19723,47481)&&decimal(p.calibration.value)&&length(p.calibration.value)<=19&&
     decimal(p.calibration.measured)&&integer(p.calibration.wall,1704067200,4102415999)&&
     integer(p.calibration.gaps,0,2147483647)&&integer(p.calibration.today,19723,47481));
}
function valid_reset(r) {
 return object(r,['seq','wall','total'])&&integer(r.seq,1,2147483647)&&
   integer(r.wall,1704067200,4102415999)&&pair(r.total);
}
export function settings() {
 if(!directory(DIR,false))return {...DEFAULT};
 let s=fs.lstat(FILE);
 if(!s)return {...DEFAULT};
 if(!private_file(s,LIMIT))die('STORAGE');
 let v;try{v=json(fs.readfile(FILE,LIMIT+1));}catch(e){die('STORAGE');}
 if(!object(v,['version','revision','reset','plan'])||v.version!=1||!integer(v.revision,0,2147483647)||
    (v.reset!=null&&!valid_reset(v.reset))||(v.plan!=null&&!valid_plan(v.plan)))die('STORAGE');
 return v;
};
function durable_point() {
 if(!directory('/etc/lecco-usage',false))die('NOT_READY');
 let a=null,b=null;
 for(let slot=0;slot<2;slot++){
  let path='/etc/lecco-usage/ledger.'+slot,st=fs.lstat(path);
  if(!st)continue;
  if(!private_file(st,MAX_BYTES))die('STORAGE');
  let current=decode(fs.readfile(path,MAX_BYTES+1));
  if(!current)die('STORAGE');
  if(slot==0)a=current;else b=current;
 }
 if(a&&b&&a.seq==b.seq)die('STORAGE');
 let r=a&&(!b||a.seq>b.seq)?a:b;
 if(!r||r.since==null||!integer(r.savedAt,1704067200,4102415999))die('NOT_READY');
 return {seq:r.seq,wall:r.savedAt,total:r.total};
}
function current_usage(){
 const dir='/var/run/lecco-usage',path=dir+'/status.json',limit=196608;
 if(!directory(dir,false)||!private_file(fs.lstat(path),limit))die('NOT_READY');
 let p;try{p=json(fs.readfile(path,limit+1));}catch(e){die('NOT_READY');}
 const mono=uptime(fs),wall=time();
 if(p?.schema!='LECCO-USAGE-1'||p.condition!='OK'||p.persistence!='OK'||!p.data||
    !integer(p.generatedUptime,0,2147483647)||mono==null||mono<p.generatedUptime||mono-p.generatedUptime>75||
    !integer(p.lastSample,1704067200,4102415999)||wall<p.lastSample||wall-p.lastSample>75)die('NOT_READY');
 return p;
}
export function cycle_start(day,settlement) {
 let parts=split(month_of(day),'-'),y=+parts[0],m=+parts[1];
 function first(year,month){
  const shifted=year-(month<=2?1:0),era=int(shifted/400),yoe=shifted-era*400;
  const doy=int((153*(month+(month>2?-3:9))+2)/5);
  return era*146097+yoe*365+int(yoe/4)-int(yoe/100)+doy-719468;
 }
 function start(year,month) {
  let from=first(year,month),next=first(month==12?year+1:year,month==12?1:month+1);
  return from+min(settlement,next-from)-1;
 }
 let thisMonth=start(y,m);
 return day>=thisMonth?thisMonth:start(m==1?y-1:y,m==1?12:m-1);
};
function measured_cycle(d,plan){
 if(!integer(d.day,19723,47481)||!integer(d.gaps,0,2147483647)||type(d.days)!='array'||length(d.days)>367)die('NOT_READY');
 const start=cycle_start(d.day,plan.day);
 let measured='0',count=0;
 for(let row in d.days) if(row[0]>=start&&row[0]<=d.day&&pair([row[1],row[2]])){
  measured=add_bytes(add_bytes(measured,row[1]),row[2]);count++;
 }
 return {start,measured,count};
}
function calibration(value,plan) {
 if(!decimal(value)||length(value)>19)die('SCHEMA');
 const p=current_usage(),d=p.data,r=measured_cycle(d,plan);
 return {start:r.start,value,measured:r.measured,wall:p.lastSample,gaps:d.gaps,today:d.day};
}

function store(value) {
 let raw=sprintf('%J',value),p=fs.popen('/usr/bin/lua /usr/share/lecco/precision-write-traffic.lua','w');
 if(!p)die('STORAGE');
 let count=p.write(raw),rc=p.close();
 if(count!=length(raw)||rc!=0)die('STORAGE');
}
function mutate(action,args) {
 directory(DIR,true);
 const lockPath=DIR+'/.lock';
 let known=fs.lstat(lockPath);
 if(known&&!private_file(known,0))die('STORAGE');
 let lock=fs.open(lockPath,known?'r+':'wx+',0o600);
 if(!lock&&!known&&private_file(fs.lstat(lockPath),0))lock=fs.open(lockPath,'r+');
 if(!lock)die('STORAGE');
 const apply=()=>{
  let metadata=fs.lstat(lockPath),held=fs.stat('/proc/self/fd/'+lock.fileno());
  if(!private_file(metadata,0)||!held||held.inode!=metadata.inode)die('STORAGE');
  if(!lock.lock('xn'))die('BUSY');
  let state=settings();
  if(state.revision!==args.revision)die('CONFLICT');
  let value;
  if(action=='reset-usage') {
   // Validate that the collector is currently healthy before accepting its
   // latest durable anchor. Never command a new checkpoint or edit the ledger.
   current_usage();
   value=durable_point();
   if(value.seq!==args.sequence)die('CONFLICT');
   if(state.reset?.seq===value.seq)return state;
   state.reset=value;
  } else if(action=='clear-plan') {
   if(!state.plan?.enabled)return state;
   state.plan={...state.plan,enabled:false};
  } else {
   value={enabled:true,quota:args.quota,unit:args.unit,day:args.day,threshold:args.threshold,showHome:args.showHome,calibration:null};
   if(!valid_plan(value))die('SCHEMA');
   if(state.plan?.day===value.day)value.calibration=state.plan.calibration;
   if(args.calibrate!==null)value.calibration=calibration(args.calibrate,value);
   if(sprintf('%J',state.plan)==sprintf('%J',value))return state;
   state.plan=value;
  }
  if(state.revision>=2147483647)die('STORAGE');
  state.revision++;
  store(state);
  return state;
 };
 let result;
 try{result=apply();}catch(e){lock.close();die(''+e);}
 lock.close();return result;
}
export function traffic_operation(action,args) {
 if(action=='traffic-settings'){
  if(!object(args,[]))die('SCHEMA');
  let point=null;try{current_usage();point=durable_point();}catch(e){}
  return {settings:settings(),anchor:point};
 }
 if(!integer(args?.revision,0,2147483646))die('SCHEMA');
 if(action=='reset-usage'){
  if(!object(args,['revision','sequence','confirm'])||args.confirm!==true||!integer(args.sequence,1,2147483647))die('SCHEMA');
 }else if(action=='clear-plan'){
  if(!object(args,['revision']))die('SCHEMA');
 }else if(action=='save-plan'){
  if(!object(args,['revision','quota','unit','day','threshold','showHome','calibrate']))die('SCHEMA');
 }else die('SCHEMA');
 return {settings:mutate(action,args)};
};
function compare(a,b){return length(a)==length(b)?(a==b?0:a>b?1:-1):length(a)-length(b);}
function subtract(a,b){
 let out='',borrow=0;
 for(let i=length(a)-1,j=length(b)-1;i>=0;i--,j--){
  let n=ord(a,i)-48-(j>=0?ord(b,j)-48:0)-borrow;
  borrow=n<0?1:0;
  out=sprintf('%d',borrow?n+10:n)+out;
 }
 return replace(out,/^0+/,'')||'0';
}
export function public_traffic(packet) {
 const p=settings().plan;
 if(!p?.enabled||!p.showHome||!packet?.data||packet.ageSeconds>75||packet.condition!='OK'||packet.persistence!='OK')return null;
 let r=measured_cycle(packet.data,p),used=r.measured,c=p.calibration;
 if(!r.count&&c?.start!==r.start)return null;
 if(c?.start===r.start){
  if(compare(r.measured,c.measured)<0||packet.lastSample<c.wall)return null;
  used=add_bytes(c.value,subtract(r.measured,c.measured));
 }
 let under=compare(p.quota,used)>=0;
 return {unit:p.unit,remaining:under?subtract(p.quota,used):'0',over:under?'0':subtract(used,p.quota),
  incomplete:r.count!==packet.data.day-r.start+1||packet.data.gaps>0};
};
