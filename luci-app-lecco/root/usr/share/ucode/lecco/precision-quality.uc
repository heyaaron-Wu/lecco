'use strict';
import * as fs from 'fs';
import {parse_routes} from 'lecco.uplink';
import {get_lock,read_json,write_persistent,RUN,DISK} from 'lecco.precision-store';

const DEFAULT={version:1,revision:0,enabled:false,path:'gateway',target:null};
function fields(v,keys_){return type(v)=='object'&&length(keys(v))==length(keys_)&&!length(filter(keys(v),k=>index(keys_,k)<0));}
function integer(v,min,max){return type(v)=='int'&&v>=min&&v<=max;}
export function public_ip(v){
 if(type(v)!='string'||!match(v,/^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$/))return false;
 let octets=map(split(v,'.'),x=>+x);
 for(let x in octets)if(x>255)return false;
 let a=octets[0],b=octets[1],c=octets[2],d=octets[3];
 if(a==0||a==10||a==127||a>=224||d==0||d==255)return false;
 if(a==169&&b==254||a==172&&b>=16&&b<=31||a==100&&b>=64&&b<=127||a==198&&(b==18||b==19))return false;
 if(a==192&&(b==168||b==0&&(c==0||c==2)||b==88&&c==99)||a==198&&b==51&&c==100||a==203&&b==0&&c==113)return false;
 return true;
};
export function quality_settings(){
 const s=read_json(DISK,'quality-settings.json',1024)??{...DEFAULT};
 if(!fields(s,['version','revision','enabled','path','target'])||s.version!=1||!integer(s.revision,0,2147483647)||
    type(s.enabled)!='bool'||index(['gateway','internet'],s.path)<0||s.target!=null&&!public_ip(s.target)||
    s.path=='gateway'&&s.target!=null||s.enabled&&s.path=='internet'&&!s.target)die('STORAGE');
 return s;
};
function route(){
 const r=parse_routes(fs.readfile('/proc/net/route',32769));
 return r.state=='PREFERRED_MAIN_DEFAULT'?r.preferred:null;
}
export function parse_probe(raw,target,path,wall){
 const result={observedAt:wall,target,path,state:'UNKNOWN',latencyMs:null,jitterMs:null,lossPct:null};
 let times=[],tx=null,rx=null;
 for(let line in split(raw,'\n')){
  let val=match(line,/time=([0-9]+([.][0-9]+)?) ms/);
  if(val&&+val[1]<=4500&&length(times)<4)push(times,+val[1]);
  let counts=match(line,/^([0-9]+) packets transmitted, ([0-9]+) (packets )?received,/);
  if(counts){tx=+counts[1];rx=+counts[2];}
 }
 if(tx!=3||!integer(rx,0,3))return result;
 result.state='CURRENT';result.lossPct=(3-rx)*100.0/3;
 if(length(times)!=rx||!rx)return result;
 let total=0.0,jitter=0.0;
 for(let x in times)total+=x;
 for(let i=1;i<rx;i++){
  let difference=times[i]-times[i-1];jitter+=difference<0?-difference:difference;
 }
 result.latencyMs=total/rx;
 if(rx>1)result.jitterMs=jitter/(rx-1);
 return result;
};
export function probe_quality(s){
 const before=s.path=='gateway'?route():null;
 let target=s.path=='gateway'?before?.gateway:s.target;
 if(!target||!match(target,/^[0-9.]{7,15}$/))return {state:'UNKNOWN',code:'NO_ROUTE',sample:null};
 // Addresses are resolved by the kernel route parser or the canonical public
 // IPv4 validator. No DNS, shell metacharacters, redirects or user flags.
 let p=fs.popen('/bin/ping -c 3 -W 2 -w 4 -i 1 '+target+' 2>/dev/null','r');
 if(!p)return {state:'UNAVAILABLE',sample:null};
 let raw=p.read(8193)??'';
 p.close();
 if(length(raw)>8192)return {state:'UNAVAILABLE',sample:null};
 const after=s.path=='gateway'?route():null;
 if(s.path=='gateway'&&sprintf('%J',before)!=sprintf('%J',after))return {state:'UNKNOWN',code:'NO_ROUTE',sample:null};
 let sample=parse_probe(raw,target,s.path,time());
 return {state:sample.state,sample};
};
export function quality_operation(action,args){
 let s=quality_settings();
 if(action=='quality'){
  if(!fields(args,[]))die('SCHEMA');
  let snapshot=read_json(RUN,'quality-current.json',4096),h=read_json(RUN,'quality.json')??read_json(DISK,'quality.json');
  let rows=h?.version==1&&type(h.rows)=='array'?filter(h.rows,r=>r.observedAt>=time()-604800&&r.path==s.path&&(s.path=='gateway'?r.target==snapshot?.sample?.target:r.target==s.target)):[];
  if(length(rows)>1440)rows=slice(rows,-1440);
  const alive=snapshot?.revision===s.revision&&snapshot.observedAt>=time()-75&&snapshot.observedAt<=time();
  return {config:s,rows,state:!s.enabled?'DISABLED':alive?snapshot.state:'UNKNOWN',current:alive&&s.enabled?snapshot.sample:null,warning:h?.storageError===true};
 }
 if(action!='configure-quality'||!fields(args,['revision','enabled','path','target'])||!integer(args.revision,0,2147483646)||
    type(args.enabled)!='bool'||index(['gateway','internet'],args.path)<0)die('SCHEMA');
 if(args.path=='gateway'&&args.target!=null||args.target!=null&&!public_ip(args.target)||args.enabled&&args.path=='internet'&&!args.target)die('INVALID_TARGET');
 let lock=get_lock(RUN,'quality-settings.lock');if(!lock)die('BUSY');
 const apply=()=>{
  s=quality_settings();
  if(args.revision!==s.revision)die('CONFLICT');
  if(s.enabled===args.enabled&&s.path===args.path&&s.target===args.target)return {config:s};
  s={version:1,revision:s.revision+1,enabled:args.enabled,path:args.path,target:args.target};
  write_persistent('quality-settings',s);
  return {config:s};
 };
 let result;
 try{result=apply();}catch(e){lock.close();die(''+e);}
 lock.close();return result;
};
