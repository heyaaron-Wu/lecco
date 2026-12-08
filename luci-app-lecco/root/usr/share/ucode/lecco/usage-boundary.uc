'use strict';
import {byte_delta,counter} from 'lecco.usage-ledger';

export const ACCOUNTING_PERIOD_MS=5000,MAX_RATE_FRAMES=6;
const MAX_AGE_MS=6500,MAX_TIMES=1000000000000,MAX_FRAME_BYTES=1000000000000;
const BREAKS=['NO_UPLINK','SOURCE_CHANGED','COUNTER_RESET_OR_WRAP','CLOCK_OR_DELAY'];

function uint(n,max) { return type(n)=='int'&&n>=0&&n<=max; }
function counter_decreased(a,b) { return length(b)<length(a)||(length(a)==length(b)&&b<a); }

export function counter_break(previous,point) {
 if(!previous)return null;
 if(!point)return 'NO_UPLINK';
 if(previous.identity!=point.identity)return 'SOURCE_CHANGED';
 if(counter_decreased(previous.rx,point.rx)||counter_decreased(previous.tx,point.tx))
  return 'COUNTER_RESET_OR_WRAP';
 if(point.mono-previous.mono>15000||point.mono<=previous.mono)return 'CLOCK_OR_DELAY';
 return null;
};

function rate_frame(xs) {
 return type(xs)=='array'&&length(xs)==5&&uint(xs[0],MAX_TIMES)&&xs[0]>0&&
  uint(xs[1],MAX_TIMES)&&uint(xs[2],MAX_TIMES)&&xs[2]-xs[1]>=250&&xs[2]-xs[1]<=2500&&
  counter(xs[3])&&+xs[3]<=MAX_FRAME_BYTES&&counter(xs[4])&&+xs[4]<=MAX_FRAME_BYTES;
}

export function decode_boundary(raw,now) {
 if(type(raw)!='string'||length(raw)>2048)return null;
 let data;
 try{data=json(raw);}catch(e){return null;}
 if(data?.version!=1||!uint(data.at,MAX_TIMES)||!uint(data.worker,MAX_TIMES)||data.worker>data.at||
    !uint(data.segment,MAX_TIMES)||data.at>now||now-data.at>MAX_AGE_MS||
    (data.breakReason!==null&&index(BREAKS,data.breakReason)<0)||
    type(data.frames)!='array'||length(data.frames)>MAX_RATE_FRAMES)return null;
 let p=data.point;
 if(p===null)return {sample:null};
 if(type(p)!='object'||type(p.device)!='string'||!match(p.device,/^[a-zA-Z0-9_.:-]{1,15}$/)||
    type(p.ifindex)!='string'||!match(p.ifindex,/^[1-9][0-9]{0,9}$/)||
    type(p.identity)!='string'||!length(p.identity)||length(p.identity)>256||
    !uint(p.mono,MAX_TIMES)||!uint(p.readThroughMono,MAX_TIMES)||p.mono<data.worker||
    p.readThroughMono<p.mono||p.readThroughMono-p.mono>1000||p.mono>data.at||data.at-p.mono>1000||
    !uint(p.wall,4102416000)||!counter(p.rx)||!counter(p.tx))return null;
 for(let frame in data.frames)if(!rate_frame(frame)||frame[2]>p.mono)return null;
 return {sample:{...p,monoMs:p.mono,readThroughMonoMs:p.readThroughMono,
   mono:int(p.mono/1000),readThroughMono:int(p.readThroughMono/1000),
   worker:data.worker,segment:data.segment,breakReason:data.breakReason,frames:data.frames}};
};

export function segment_break(previous,sample) {
 if(!previous||!sample)return null;
 if(previous.worker!=sample.worker)return 'CLOCK_OR_DELAY';
 if(previous.segment==sample.segment)return null;
 return sample.breakReason;
};

// Only complete groups of actually published one-second frames can be verified.
export function rate_parity(old,sample,delta) {
 if(!old||!sample||old.worker!=sample.worker||old.segment!=sample.segment)return null;
 let cursor=old.monoMs,seq=null,first=null,rx=0,tx=0,count=0;
 for(let frame in sample.frames){
  if(frame[2]<=cursor)continue;
  if(frame[1]!=cursor||(seq!==null&&frame[0]!=seq+1))return null;
  if(first===null)first=frame[0];
  seq=frame[0];cursor=frame[2];count++;
  // decode_boundary bounds each delta and the frame count. Only the
  // small deltas use integer addition; the raw counters remain strings.
  rx+=+frame[3];tx+=+frame[4];
 }
 if(!count||cursor!=sample.monoMs)return null;
 let sum=[sprintf('%.0f',rx),sprintf('%.0f',tx)];
 delta=delta??[byte_delta(old.rx,sample.rx),byte_delta(old.tx,sample.tx)];
 return {frames:count,firstSequence:first,lastSequence:seq,delta:sum,
   matches:sum[0]==delta[0]&&sum[1]==delta[1]};
};
