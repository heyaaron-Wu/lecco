// Native adapter IDs: historical Mihomo99e68e9 uses UUIDv6; current Meta also uses UUIDv4. No name/history-derived identity.
import {probe_leaf} from 'lecco.proxy-delay';
'use strict';
const SCHEMA='LECCO-PROXY-CONTROL-1',MODES=['rule','global','direct'];
const CODES=['AUTH','PERMISSION','DISABLED','TIMEOUT','RATE_LIMIT','BUSY_LOCK','STATE','TRANSPORT','UPSTREAM','CORE_UNAVAILABLE','CONFIG','BINDING','LIMIT','SELECTOR_REQUIRED','MEMBER_NOT_ALLOWED','READBACK_MISMATCH','SCHEMA','LEAF_REQUIRED','DELAY_FAILED','STATE_CHANGED','READBACK_UNAVAILABLE'];
function fail(code,uncertain){let p={schema:SCHEMA,error:{code}};if(uncertain)p.writeMayHaveApplied=true;return p;}
function clean(s){return type(s)=='string'&&length(s)>0&&length(s)<=128&&!match(s,/[[:cntrl:]]/);}
function exact(o,names){if(type(o)!='object'||length(keys(o))!=length(names))return false;for(let k in keys(o))if(index(names,k)<0)return false;return true;}
export function allowed_control(e){
 return e.HTTPS=='on'&&e.SERVER_PORT=='443'&&e.SERVER_ADDR=='192.0.2.1'&&index(['192.0.2.1','192.0.2.1:443'],e.HTTP_HOST)>=0&&e.HTTP_ORIGIN=='https://192.0.2.1'&&(!e.HTTP_SEC_FETCH_SITE||e.HTTP_SEC_FETCH_SITE=='same-origin')&&e.REQUEST_METHOD=='POST'&&(e.QUERY_STRING??'')==''&&(e.PATH_INFO??'')==''&&lc(e.CONTENT_TYPE??'')=='application/json; profile="lecco-control-1"'&&match(e.CONTENT_LENGTH??'',/^[1-9][0-9]{0,3}$/)&&+e.CONTENT_LENGTH<=2048&&match(e.REMOTE_ADDR??'',/^192\.0\.2\.([1-9]|[1-9][0-9]|1[0-9][0-9]|2[0-4][0-9]|25[0-4])$/)&&!e.HTTP_FORWARDED&&!e.HTTP_X_FORWARDED_FOR&&!e.HTTP_X_FORWARDED_HOST;
};
export function cookie_sid(raw){
 if(type(raw)!='string'||length(raw)>4096)return null;let sid=null;
 for(let part in split(raw,';')){part=trim(part);if(index(part,'sysauth_https=')==0){let m=match(part,/^sysauth_https=([0-9a-f]{32})$/);if(!m||sid||m[1]=='00000000000000000000000000000000')return null;sid=m[1];}}
 return sid;
};
export function control_hex(s){let result='';for(let i=0;i<length(s??'');i++)result+=sprintf('%02x',ord(substr(s,i,1)));return length(result)?result:'-';};
export function create_proxy_control(io){return function(req){
 let writing=false,release=null,result,attempt=null;
 try{
  if(!io.enabled())return fail('DISABLED');if(!io.authorized())return fail('PERMISSION');
  if(exact(req,['action'])&&req.action=='status')return {schema:SCHEMA,capabilities:{select:true,mode:true}};
  if(req?.action=='inspect'){
   if(!(exact(req,['action'])||exact(req,['action','group'])&&clean(req.group)))return fail('SCHEMA');
   release=io.acquire();if(type(release)!='function')return fail('BUSY_LOCK');
   let config=io.get('configs');if(index(MODES,config?.mode)<0)die('SCHEMA');
   result={schema:SCHEMA,action:'inspect',mode:config.mode};
   if(req.group){let group=io.get('group',req.group);if(!clean(group?.now)||type(group.all)!='array'||index(group.all,group.now)<0)die('SCHEMA');result.group=req.group;result.selected=group.now;}
  }
  else if(req?.action=='delay'){if(!(exact(req,['action','group','name'])||exact(req,['action','group','name','proxyId'])&&type(req.proxyId)=='string'&&match(req.proxyId,/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))||!clean(req.group)||!clean(req.name))return fail('SCHEMA');}
  else if(req?.action=='select'){if(!exact(req,['action','group','name'])||!clean(req.group)||!clean(req.name))return fail('SCHEMA');}
  else if(req?.action=='mode'){if(!exact(req,['action','mode'])||index(MODES,req.mode)<0)return fail('SCHEMA');}else return fail('SCHEMA');
  if(req.action!='inspect') {release=io.acquire();if(type(release)!='function')return fail('BUSY_LOCK');}
  if(req.action=='inspect'){}
  else if(req.action=='delay'){result=probe_leaf(io,req);}
  else if(req.action=='select'){
   let p=io.get('proxies'),g=p?.proxies?.[req.group];
   if(g?.type!='Selector'||type(g.all)!='array'||length(g.all)>2048)die('SELECTOR_REQUIRED');
   if(index(g.all,req.name)<0)die('MEMBER_NOT_ALLOWED');
   if(g.now===req.name)result={schema:SCHEMA,action:'select',group:req.group,name:req.name,readback:req.name,noop:true};
   else{
    attempt={group:req.group,target:req.name};
    writing=true;
    let ack=io.write('select',req.group,req.name);
    if(ack!==204)die('UPSTREAM');
    let after=io.get('group',req.group);
    if(after?.type!='Selector'||after.now!==req.name||type(after.all)!='array'||index(after.all,req.name)<0)die('READBACK_MISMATCH');
    result={schema:SCHEMA,action:'select',group:req.group,name:req.name,readback:after.now};
    if(io.noteSelection)try{io.noteSelection(req.group,g.now,after.now);}catch(e){}
   }
  }else{
   let before=io.get('configs');if(index(MODES,before?.mode)<0)die('SCHEMA');
   if(before.mode===req.mode)result={schema:SCHEMA,action:'mode',mode:req.mode,readback:req.mode,noop:true};
   else{writing=true;let ack=io.write('mode',null,req.mode);if(ack!==204)die('UPSTREAM');let after=io.get('configs');if(after?.mode!==req.mode)die('READBACK_MISMATCH');result={schema:SCHEMA,action:'mode',mode:req.mode,readback:after.mode};}
  }
 }catch(e){
  let code=''+e;
  if(attempt&&io.noteSelectionFailure)try{io.noteSelectionFailure(attempt.group,attempt.target,code);}catch(ignore){}
  result=fail(index(CODES,code)>=0?code:'TRANSPORT',writing);
 }
 if(release)try{release();}catch(e){return fail('STATE',writing);}return result;
};};
