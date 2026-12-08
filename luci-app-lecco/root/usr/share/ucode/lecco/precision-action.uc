'use strict';
import * as fs from 'fs';
import {connect} from 'ubus';
import {allowed_control,cookie_sid,control_hex} from 'lecco.proxy-control';
import {create_control} from 'lecco.control';
import {traffic_operation} from 'lecco.precision-traffic';
import {monitor,selection_failures} from 'lecco.precision-observe';
import {quality_operation} from 'lecco.precision-quality';
import {loadconfig} from 'lecco.cellular';
import {diagnose} from 'lecco.network-diagnostics';
import {lan_devices} from 'lecco.lan-devices';
import {backup_operation} from 'lecco.maintenance-backup';

const SCHEMA='LECCO-PRECISION-1';
const ACTIONS=['quality','configure-quality','events','radio','devices','streaming-unlock','traffic-settings','reset-usage','save-plan','clear-plan','manual-at','manual-at-status','diagnose','backup-export','backup-plan-restore'];
const AT_IDS=['cesq','cereg','c5greg','cgmr','csq','cgmi','cgmm','cfun','cpin','cops'];
const AT_STATUSES=['OK','MODEM_ERROR','BUSY','TIMEOUT','STATE_UNKNOWN','UNAVAILABLE','DISABLED','DUPLICATE','RESTRICTED','BRIDGE_REJECTED'];
const PIN_STATES=['READY','SIM PIN','SIM PUK','SIM PIN2','SIM PUK2','PH-SIM PIN','PH-SIM PUK',
 'PH-FSIM PIN','PH-FSIM PUK','PH-NET PIN','PH-NET PUK','PH-NETSUB PIN','PH-NETSUB PUK',
 'PH-SP PIN','PH-SP PUK','PH-CORP PIN','PH-CORP PUK'];
const ERRORS=['SCHEMA','PERMISSION','BUSY','CONFLICT','DISABLED','NOT_READY','STORAGE','UNAVAILABLE','NO_ROUTE','INVALID_TARGET'];
function fail(code){return {schema:SCHEMA,error:{code}};}
function at_result(id,status,raw,elapsedMs){
 return {schema:'LECCO-MANUAL-AT-1',id,status,...(raw?{raw}:{}),...(elapsedMs!=null?{elapsedMs}:{})};
}
export function validate_manual_reply(id,reply){
 if(reply?.error?.code=='BRIDGE_REJECTED')return at_result(id,'BRIDGE_REJECTED');
 if(reply?.error?.code=='TIMEOUT')return at_result(id,'TIMEOUT');
 if(index(['CONFIG','AUTH','UNAVAILABLE'],reply?.error?.code)>=0)return at_result(id,'UNAVAILABLE');
 if(reply?.schema!='LECCO-MANUAL-AT-1'||reply.id!=id||index(AT_STATUSES,reply.status)<0)
  return at_result(id,'STATE_UNKNOWN');
 let raw=reply.raw,elapsed=reply.elapsedMs;
 if(elapsed!=null&&(type(elapsed)!='int'||elapsed<0||elapsed>3000))return at_result(id,'STATE_UNKNOWN');
 if(raw!=null){
  if(type(raw)!='string'||length(raw)>1024||match(raw,/[0-9]{7}|[^ -~\n]/))return at_result(id,'STATE_UNKNOWN');
  for(let line in split(raw,'\n')){
   if(index(['OK','ERROR'],line)>=0||match(line,/^\+(CME|CMS) ERROR: [0-9]{1,4}$/))continue;
   let prefix='+'+uc(id)+': ';
   if(index(line,prefix)!=0)return at_result(id,'STATE_UNKNOWN');
   let content=substr(line,length(prefix));
   if(index(['cesq','csq','cfun'],id)>=0&&match(content,/^[0-9, ]+$/))continue;
   if(index(['cereg','c5greg'],id)>=0&&match(content,/^([0-9, ]|"\[redacted\]")+$/))continue;
   if(index(['cgmi','cgmm','cgmr'],id)>=0&&match(content,/^[A-Za-z0-9][A-Za-z0-9._+/ -]{0,95}$/))continue;
   if(id=='cops'&&match(content,/^[0-9](,[0-9],"\[redacted\]"(,[0-9]{1,2})?)?$/))continue;
   if(id=='cpin'&&index(PIN_STATES,content)>=0)continue;
   return at_result(id,'STATE_UNKNOWN');
  }
 }
 return at_result(id,reply.status,raw,elapsed);
};
function terminal_result(id,status,stage,bodyState,raw,elapsedMs) {
 return {schema:'LECCO-MANUAL-AT-2',id,status,stage,bodyState,...(raw?{raw}:{}),...(elapsedMs!=null?{elapsedMs}:{})};
};
export function validate_terminal_reply(id,reply){
 const code=reply?.error?.code;
 if(code=='BRIDGE_REJECTED')return terminal_result(id,code,'BRIDGE','EMPTY');
 if(index(['AUTH','CONFIG','UNAVAILABLE'],code)>=0)return terminal_result(id,'UNAVAILABLE','BRIDGE','EMPTY');
 if(code=='TIMEOUT')return terminal_result(id,'TIMEOUT','UNKNOWN','EMPTY');
 const fallback=()=>terminal_result(id,'STATE_UNKNOWN','UNKNOWN','EMPTY');
 if(reply?.schema!='LECCO-MANUAL-AT-2'||reply.id!=id||index(AT_STATUSES,reply.status)<0||
    index(['BRIDGE','DISPATCH','MODEM'],reply.stage)<0||index(['EMPTY','TERMINAL_ONLY','DATA','FILTERED'],reply.bodyState)<0)
  return fallback();
 const raw=reply.raw,elapsed=reply.elapsedMs;
 if(raw!=null&&(type(raw)!='string'||length(raw)>1024||match(raw,/[0-9]{7}|[^ -~\n]/)))return fallback();
 if(elapsed!=null&&(type(elapsed)!='int'||elapsed<0||elapsed>3000))return fallback();
 return terminal_result(id,reply.status,reply.stage,reply.bodyState,raw,elapsed);
};
export function terminal_args(args){
 if(type(args)!='object'||length(keys(args))!=3||args.confirmed!==true||
    type(args.requestId)!='string'||!match(args.requestId,/^[a-f0-9]{32}$/)||
    type(args.command)!='string'||length(args.command)>80||
    !match(args.command,/^(AT|ATI|AT\+[A-Z][A-Z0-9_]{0,30}(\?|=[A-Za-z0-9 ._:+/@?",-]*)?)$/))
  return null;
 return {id:args.requestId,hex:control_hex(args.command)};
};
function private_proof(value){
 return type(value)=='string'&&length(value)==32&&match(value,/^[a-f0-9]{32}$/);
};
export function private_reply(result,reply){
 const raw=reply?.privateRaw;
 if(reply?.schema!=result.schema||reply?.id!=result.id||reply?.status!=result.status||
    reply?.stage!='MODEM'||index(['OK','MODEM_ERROR','STATE_UNKNOWN'],result.status)<0||
    type(raw)!='string'||!length(raw)||length(raw)>1023||index(raw,"\x00")>=0)return result;
 return {...result,stage:'MODEM',privateRaw:raw};
};
function manual_at(id,hex,private){
 const custom=hex!=null;
 const c=loadconfig(fs);
 const failure=status=>custom?terminal_result(id,status,'UNKNOWN','EMPTY'):at_result(id,status);
 if(!c)return failure('DISABLED');
 // Fixed identifiers and validated hex cross the subprocess boundary.
 const suffix=custom?' '+hex:'';
 const option=private?'--manual-at-private':'--manual-at';
 let pipe=fs.popen('/usr/bin/lua /usr/share/lecco/cellular.lua '+option+' '+c.host+' '+id+suffix,'r');
 if(!pipe)return failure('UNAVAILABLE');
 try{
  const limit=private?9216:4096;
  let raw=pipe.read(limit+1);
  let rc=pipe.close();pipe=null;
  if(rc!=0||type(raw)!='string'||length(raw)>limit)return failure('STATE_UNKNOWN');
  const reply=json(raw);
  const result=custom?validate_terminal_reply(id,reply):validate_manual_reply(id,reply);
  return private?private_reply(result,reply):result;
 }catch(e){if(pipe)pipe.close();return failure('STATE_UNKNOWN');}
}
function streaming_status() {
 let pipe=fs.popen('/usr/bin/lua /usr/share/lecco/openclash-unlock.lua 2>/dev/null','r');
 if(!pipe)die('UNAVAILABLE');
 let result;
 try{result=pipe.read(16385);}catch(e){pipe.close();die('UNAVAILABLE');}
 if(pipe.close()!=0)die('UNAVAILABLE');
 if(type(result)!='string'||length(result)>16384)die('UNAVAILABLE');
 const data=json(result);
 if(data?.state!='AVAILABLE')return {state:'UNAVAILABLE'};
 for(let key in ['checks','events']){
  if(type(data[key])=='object'&&!length(keys(data[key])))data[key]=[];
  if(type(data[key])!='array')die('UNAVAILABLE');
 }
 return {...data,recentUnverifiedWrites:selection_failures()};
}
export function request(env,raw,dependencies) {
 if(!allowed_control(env))return fail('PERMISSION');
 let sid=cookie_sid(env.HTTP_COOKIE);
 if(!sid)return fail('PERMISSION');
 let authorized=false;
 try{authorized=dependencies.authorize(sid);}catch(e){return fail('UNAVAILABLE');}
 if(authorized!==true)return fail('PERMISSION');
 try{
  if(!dependencies.enabled())return fail('DISABLED');
  if(type(raw)!='string'||length(raw)!=+env.CONTENT_LENGTH)die('SCHEMA');
  let req;try{req=json(raw);}catch(e){die('SCHEMA');}
  if(type(req)!='object'||length(keys(req))!=2||index(ACTIONS,req.action)<0||type(req.args)!='object')die('SCHEMA');
  let data;
  if(req.action=='manual-at-status'){
   const proof=req.args.proof;
   if(length(keys(req.args))!=(proof==null?0:1)||(proof!=null&&!private_proof(proof)))die('SCHEMA');
   if(proof!=null&&dependencies.privateSession(sid,proof,false)!==true)die('PERMISSION');
   data={authorized:true};
  }
  else if(index(['quality','configure-quality'],req.action)>=0)data=dependencies.quality(req.action,req.args);
  else if(req.action=='streaming-unlock'){
   if(length(keys(req.args)))die('SCHEMA');
   data=dependencies.streaming();
  }
  else if(req.action=='devices'&&dependencies.devices){
   if(length(keys(req.args)))die('SCHEMA');
   data=dependencies.devices();
  }
 else if(index(['events','radio','devices'],req.action)>=0)data=dependencies.monitor(req.action,req.args,true);
  else if(req.action=='manual-at'){
   const proof=req.args.proof;
   if('proof' in req.args){
    if(!private_proof(proof))die('SCHEMA');
    delete req.args.proof;
   }
   if(length(keys(req.args))==1&&index(AT_IDS,req.args.id)>=0)data=dependencies.manual(req.args.id,null,proof!=null);
   else {
    const custom=terminal_args(req.args);
    if(!custom)die('SCHEMA');
    data=dependencies.manual(custom.id,custom.hex,proof!=null);
   }
   if(data?.privateRaw!=null){
    if(proof==null)delete data.privateRaw;
    else if(dependencies.authorize(sid)!==true||dependencies.privateSession(sid,proof,true)!==true)die('PERMISSION');
   }
  }else if(req.action=='diagnose')data=dependencies.diagnose(req.args);
  else if(index(['backup-export','backup-plan-restore'],req.action)>=0)data=dependencies.backup(req.action,req.args);
  else data=dependencies.traffic(req.action,req.args);
  return {schema:SCHEMA,action:req.action,data};
 }catch(e){let code=''+e;return fail(index(ERRORS,code)>=0?code:'UNAVAILABLE');}
};
export function at_session(sid,proof,record){
 let bus=connect(null,2);
 if(!bus)die('UNAVAILABLE');
 let session;
 try{
  if(record)bus.call('session','set',{ubus_rpc_session:sid,values:{lecco_at_proof:proof}});
  session=bus.call('session','get',{ubus_rpc_session:sid,keys:['lecco_at_proof']});
 }catch(e){bus.disconnect();die('UNAVAILABLE');}
 bus.disconnect();
 return session?.values?.lecco_at_proof===proof;
};
export function execute_precision(env,raw) {
 return request(env,raw,{enabled:create_control(fs).enabled,traffic:traffic_operation,monitor,quality:quality_operation,manual:manual_at,diagnose,devices:lan_devices,backup:backup_operation,streaming:streaming_status,
  privateSession:at_session,
  authorize:sid=>{
   let bus=connect(null,2);
   if(!bus)die('UNAVAILABLE');
   let granted;
   try{granted=bus.call('session','access',{ubus_rpc_session:sid,scope:'ubus',object:'lecco.mihomo-control',function:'control'})?.access===true;}
   catch(e){bus.disconnect();die('UNAVAILABLE');}
   bus.disconnect();return granted;
  }});
};
