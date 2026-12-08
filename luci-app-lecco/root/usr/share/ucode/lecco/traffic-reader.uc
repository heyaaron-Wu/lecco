'use strict';
// Fixed, device-private numeric cache only. No upstream access or credentials.
const MAX=1000000000000;
export const TRAFFIC_CODES=['AUTH','BINDING','CORE_UNAVAILABLE','TIMEOUT','LIMIT','SCHEMA','PERMISSION','CONFIG','TRANSPORT','UPSTREAM','UNAVAILABLE','STATE','BUSY','BUSY_LOCK','RATE_LIMIT','BASELINE','NO_UPLINK','COUNTER_RESET_OR_WRAP','SAMPLE_DELAY'];
export const UPLINK_SOURCE='KERNEL_MAIN_IPV4_DEVICE';
function need(v){if(!v)die('STATE');}
function number(v){need(type(v)=='string'&&match(v,/^(0|[1-9][0-9]*)$/));let n=+v;need(type(n)=='int'&&n>=0&&n<=MAX);return n;}
export function create_traffic_reader(fs,now,profile){
 profile=profile??'proxy';
 need(profile=='proxy'||profile=='uplink');
 const kernel=profile=='uplink',DIR=kernel?'/tmp/lecco-uplink-traffic-v1':'/tmp/lecco-traffic-v116';
 const source=kernel?UPLINK_SOURCE:'Mihomo /traffic';
 function directory(){let s=fs.lstat(DIR);if(!s)return null;need(s.type=='directory'&&s.uid==0&&s.gid==0&&(s.mode&0o7777)==0o700);return s;}
 function meta(path,limit){for(let i=0;i<4;i++){let s=fs.lstat(path);if(!s)return null;need(s.type=='file'&&s.uid==0&&s.gid==0&&(s.mode&0o7777)==0o600&&s.size<=limit);if(s.nlink==1)return s;need(s.nlink==0);}die('STATE');}
 function same(a,b){return a&&b&&a.inode==b.inode&&a.dev?.major==b.dev?.major&&a.dev?.minor==b.dev?.minor;}
 function read(name,limit){let path=DIR+'/'+name;for(let i=0;i<4;i++){
  let before=meta(path,limit);if(!before)return null;let f=fs.open(path,'re');need(f);let raw='',retry=false;
  try{let held=fs.stat('/proc/self/fd/'+f.fileno());need(held&&held.type=='file'&&held.uid==0&&held.gid==0&&(held.mode&0o7777)==0o600&&held.size<=limit);if(!same(before,held)||held.nlink==0)retry=true;else{need(held.nlink==1);while(length(raw)<=limit){let left=limit-length(raw)+1,v=f.read(left>4096?4096:left);if(!v)break;raw+=v;}need(length(raw)==held.size&&length(raw)<=limit);}}catch(e){f.close();die('STATE');}f.close();
  if(!retry)return raw;
 }die('STATE');}
 function renew(at){let old=read('reader',512);if(old){let m=match(old,/^([0-9]+)\n$/);need(m);let previous=number(m[1]),current=now();need(current>=previous);if(current-previous<1000)return;at=current;}
  let path=DIR+'/reader',temp=path+'.cgi-'+fs.readlink('/proc/self')+'.new';need(!fs.lstat(temp));let f=fs.open(temp,'wx',0o600);need(f);try{let s=sprintf('%d\n',at);need(f.write(s)==length(s));need(f.close());f=null;need(meta(temp,512));meta(path,512);need(fs.rename(temp,path));}catch(e){if(f)f.close();if(meta(temp,512))fs.unlink(temp);die('STATE');}
 }
 function snapshot(){
  let raw=read('snapshot',512);if(!raw)return null;
  let fields=split(raw,'\n'),last=kernel?9:8;need(length(fields)==last+1&&fields[0]=='1'&&fields[last]=='');
  let values=[];for(let i=1;i<=7;i++)push(values,number(fields[i]));
  let device=kernel?fields[8]:null;
  if(kernel)need(match(device,/^[a-zA-Z0-9_.-]{1,15}$/));
  return {values,device};
 }
 let leaseDirectory=null;
 function get(after,withinWait){let began=now(),dir=directory();if(!dir)return null;
  // Rechecks inside the same 120 ms request can reuse its verified reader lease.
  // A replaced cache directory needs its own lease before serving any values.
  if(!withinWait||!same(dir,leaseDirectory)){renew(began);leaseDirectory=dir;}
  let error=read('error',512),code=null,failed=null;
  if(error){let m=match(error,/^([A-Z_]+)\n([0-9]+)\n$/);need(m&&index(TRAFFIC_CODES,m[1])>=0);code=m[1];failed=number(m[2]);need(now()>=failed);if(kernel||index(['AUTH','BINDING','PERMISSION','CONFIG','STATE','SCHEMA','LIMIT'],code)>=0)return{error:{code}};}
  let fixed=snapshot();if(!fixed)return null;let p=fixed.values;
  let observed=now();need(p[0]>=p[1]&&p[0]-p[1]<=130000&&p[3]<=p[0]&&observed>=p[0]);
  // Only exceptional/stale state invokes the existing Lua bootstrap/recovery.
  if(observed-p[0]>2500)return null;
  let commit=read('commit',512),confirmed=false;if(commit){let m=match(commit,/^([0-9]+)\n([0-9]+)\n$/);need(m);confirmed=number(m[1])==p[2];if(confirmed)p[6]=number(m[2]);}
  let rows=[],matched=false;
  // An up-to-date cursor needs only the fully validated fixed snapshot. That
  // snapshot is itself the producer's genuine numeric sample, not a fabricated
  // history point. Do not parse five minutes of unrelated rows for every 1Hz
  // reader. Full/older cursors still validate the complete bounded history.
  if(after!=null&&after>=p[1]){
   if(!meta(DIR+'/history',49152))return null;
   if(after<p[0])push(rows,[p[2],p[0],p[4],p[5]]);
   matched=true;
  }else{
  let history=read('history',49152);if(history==null)return null;
  let lines=split(history,'\n'),historyNow=now();need(length(lines)>=2&&length(lines)<=602&&lines[0]=='1'&&lines[length(lines)-1]=='');let seq=-1,stamp=-1;
  for(let i=1;i<length(lines)-1;i++){
   let m=match(lines[i],/^([0-9]+),([0-9]+),([0-9]+),([0-9]+)$/);need(m);let s=number(m[1]),at=number(m[2]),up=number(m[3]),down=number(m[4]);need(s>seq&&at>=stamp&&at<=historyNow);seq=s;stamp=at;
   if(s==p[2]){need(at==p[0]&&up==p[4]&&down==p[5]);matched=true;}
   if(at<=p[0]&&p[0]-at<=300000&&(after==null||at>after))push(rows,[s,at,up,down]);
  }
  }
  // Snapshot and history can be two adjacent atomic generations. A missing
  // anchor triggers the original bounded reader rather than invented history.
  if(!matched)return null;
  let ended=now(),age=ended-p[0];need(age>=0);return{schema:'LECCO-TRAFFIC-1',source,device:fixed.device,data:{up:p[4],down:p[5]},sample:{uptimeMs:p[0],startedUptimeMs:p[1],elapsedMs:p[0]-p[1],sequence:p[2],streamStartedUptimeMs:p[3],cacheCommittedUptimeMs:p[6],cacheCommitConfirmed:confirmed,ageMs:age,cached:true,reused:after==p[0],stale:age>2500},history:rows,historyLeaseMs:600000,producerError:code,delivery:{handlerStartedUptimeMs:began,returnedUptimeMs:ended}};
 }

 // Short same-cursor wait only; never bootstrap an upstream request here.
 // Slot records are empty files, not ownership records. Kernel flock is the
 // authority and is automatically released on process death. No waiter child.
 const WAIT_MS=120,STEP_MS=10,MAX_WAITERS=4;
 function slot(){
  for(let i=0;i<MAX_WAITERS;i++){
   let path=DIR+'/wait-slot-'+i,st=fs.lstat(path);
   function valid(v){return v?.type=='file'&&v.uid==0&&v.gid==0&&(v.mode&0o7777)==0o600&&v.nlink==1&&v.size==0;}
   if(st&&!valid(st))die('STATE');
   let fd=fs.open(path,st?'r+':'wx+',0o600);
   if(!fd&&!st){st=fs.lstat(path);if(valid(st))fd=fs.open(path,'r+');}
   need(fd);let after=fs.lstat(path),held=fs.stat('/proc/self/fd/'+fd.fileno());
   if(!valid(after)||!valid(held)||!same(after,held)){fd.close();die('STATE');}
   if(!fd.lock('xn')){let error=fs.error();fd.close();if(error=='Resource temporarily unavailable'||error=='Operation would block')continue;die('STATE');}
   let locked=fs.lstat(path);
   if(!valid(locked)||!same(held,locked)){fd.close();die('STATE');}
   return fd;
  }
  return null;
 }
 function wait_for_new(after,initial,pause,enabled){
  let packet=initial,started=now(),checks=0,outcome='NOT_NEEDED',held=null;
  function finish(){let ended=now();if(packet?.delivery){packet.delivery={...packet.delivery,handlerStartedUptimeMs:initial.delivery.handlerStartedUptimeMs,returnedUptimeMs:ended,waitStartedUptimeMs:started,waitEndedUptimeMs:ended,waitMs:ended-started,waitBudgetMs:WAIT_MS,waitChecks:checks,waitOutcome:outcome};}return packet;}
  if(after==null||packet?.error||!packet?.sample||packet.sample.stale||packet.sample.uptimeMs!=after)return finish();
  if(!directory())die('STATE');
  held=slot();if(!held){outcome='CAPACITY_REUSED';return finish();}
  let result;
  try{
   outcome='TIMEOUT_REUSED';let deadline=started+WAIT_MS,sequence=packet.sample.sequence;
   // Both wall-clock budget and attempt cap remain finite if the clock stalls.
   for(let i=0;i<12;i++){
    if(!enabled())die('DISABLED');let left=deadline-now();if(left<=0)break;
    pause(left<STEP_MS?left:STEP_MS);if(now()>deadline)break;checks++;
    if(kernel&&read('error',512)){
     let failure=get(after,true);
     if(failure?.error){packet=failure;break;}
    }
    let marker=read('commit',512);
    if(marker){let m=match(marker,/^([0-9]+)\n([0-9]+)\n$/);need(m);let next=number(m[1]);number(m[2]);
     if(next!=sequence){let candidate=get(after,true);if(candidate?.error){packet=candidate;break;}
      if(candidate?.sample&&!candidate.sample.stale&&candidate.sample.uptimeMs>after&&candidate.sample.sequence>sequence){packet=candidate;outcome='NEW_SNAPSHOT';break;}
     }
    }
   }
   if(!enabled())die('DISABLED');result=finish();
  }catch(e){held.close();die(''+e);}
  if(!held.close())die('STATE');return result;
 }
 function workspace(){
  need(kernel);
  if(!directory()){fs.mkdir(DIR,0o700);need(directory());}
  function write(name,raw){
   let limit=name=='history'?49152:name=='accounting-point'?2048:index(['snapshot','commit','error'],name)>=0?512:0;
   need(type(raw)=='string'&&limit>0&&length(raw)<=limit);
   let path=DIR+'/'+name,temp=path+'.worker-'+fs.readlink('/proc/self')+'.new';
   let f=fs.open(temp,'wx',0o600);need(f);
   try{
    need(f.write(raw)==length(raw)&&f.close());f=null;
    need(meta(temp,limit));meta(path,limit);need(fs.rename(temp,path));
   }catch(e){if(f)f.close();if(meta(temp,limit))fs.unlink(temp);die('STATE');}
  }
  function clear_error(){let path=DIR+'/error';if(meta(path,512))need(fs.unlink(path));}
  function lock(){
   let path=DIR+'/worker.lock';
   let f=fs.open(path,meta(path,0)?'r+':'wx+',0o600);
   if(!f&&meta(path,0))f=fs.open(path,'r+');
   need(f);
   if(!same(meta(path,0),fs.stat('/proc/self/fd/'+f.fileno()))||!f.lock('xn')){f.close();return null;}
   return f;
  }
  function lease(at){
   let stamp=read('reader',512);if(!stamp)return false;
   let m=match(stamp,/^([0-9]+)\n$/);need(m);
   let seen=number(m[1]),current=now();
   return current>=seen&&current-seen<=600000&&current>=at;
  }
  return {write,clear_error,lock,lease,snapshot};
 }
 function accounting_point(){
  if(!kernel||!directory())return null;
  return read('accounting-point',2048);
 }
 return{get,wait_for_new,workspace,accounting_point};
};
