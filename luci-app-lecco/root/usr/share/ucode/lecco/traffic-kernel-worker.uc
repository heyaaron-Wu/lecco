'use strict';
import * as fs from 'fs';
import {observe_precise,uptime_ms} from 'lecco.usage-source';
import {create_control} from 'lecco.control';
import {create_traffic_reader} from 'lecco.traffic-reader';
import {uplink_rate} from 'lecco.traffic-rate';
import {ACCOUNTING_PERIOD_MS,MAX_RATE_FRAMES,counter_break} from 'lecco.usage-boundary';

const control=create_control(fs),now=()=>{
 let at=uptime_ms(fs);if(at===null)die('STATE');return at;
};
const cache=create_traffic_reader(fs,now,'uplink').workspace();
const lock=cache.lock();
if(!lock)exit(0);
const prior=cache.snapshot();
const worker=now();
let sequence=prior?prior.values[2]:0,deadline=worker,nextBoundary=worker,epoch=null,last=null,rows=[];
let error=prior?'RECOVERING':null,previousPoint=null,segment=0,breakReason=null,frames=[];
let history='1\n';
function failure(code,stamp){
 if(code!=error){cache.write('error',sprintf('%s\n%.0f\n',code,stamp));error=code;}
}
function reset_rate(point){
 last=point;epoch=null;rows=[];frames=[];history='1\n';
}
function append_history(at,line){
 let removed=0;
 while(length(rows)&&(length(rows)>=600||at-rows[0][0]>300000)){
  removed+=rows[0][1];
  shift(rows);
 }
 if(removed)history='1\n'+substr(history,2+removed);
 history+=line;
 push(rows,[at,length(line)]);
 cache.write('history',history);
}
function publish_rate(point){
  let value=uplink_rate(last,point);
  if(value.code){
   failure(value.code,now());
   // Never connect a new interface, reset or unverifiable interval to the
   // previous history. Start a separate series after a fresh counter pair.
   reset_rate(point);
   return;
  }
  if(epoch===null)epoch=last.mono;
  if(sequence>=1000000000000)die('LIMIT');
  sequence++;
  let seen=point.mono;
  append_history(seen,sprintf('%.0f,%.0f,%.0f,%.0f\n',sequence,seen,value.up,value.down));
  cache.write('snapshot',sprintf('1\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n%s\n',
   seen,last.mono,sequence,epoch,value.up,value.down,now(),point.device));
  cache.write('commit',sprintf('%.0f\n%.0f\n',sequence,now()));
  if(error){cache.clear_error();error=null;}
  if(length(frames)>=MAX_RATE_FRAMES)shift(frames);
  push(frames,[sequence,last.mono,seen,value.rx,value.tx]);
  last=point;
}
try{
 while(true){
  let at=now();
  if(at<deadline){sleep(deadline-at);continue;}
  deadline+=1000;
  if(deadline<=at)deadline=at+1000;
  let active=control.enabled()&&cache.lease(at);
  let boundary=at>=nextBoundary;
  if(!active&&last)reset_rate(null);
  if(!active&&!boundary)continue;
  let wall=time(),point=observe_precise(fs);
  if(point)point.wall=wall;
  let reason=counter_break(previousPoint,point);
  if(reason){segment++;breakReason=reason;}
  previousPoint=point;
  if(active)try{
   publish_rate(point);
  }catch(e){
   reset_rate(null);
   try{failure('STATE',now());}catch(ignore){}
  }
  if(boundary){
   // The ledger consumes this exact kernel sample. Rate frames, when active
   // across the interval, carry exact deltas independently of displayed B/s.
   cache.write('accounting-point',sprintf('%J',{version:1,at:now(),worker,segment,breakReason,point,frames}));
   frames=[];
   nextBoundary+=ACCOUNTING_PERIOD_MS;
   if(nextBoundary<=at)nextBoundary=at+ACCOUNTING_PERIOD_MS;
  }
 }
}catch(e){
 lock.close();
 die(''+e);
}
