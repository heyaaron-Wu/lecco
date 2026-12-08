'use strict';
import {execute_proxy} from 'lecco.proxy-exec';
import {authenticate} from 'lecco.auth';
import {allowed_control} from 'lecco.proxy-control';
import {execute_precision} from 'lecco.precision-action';
// Existing LuCI cookie is scoped to /cgi-bin/luci/. No cookie copying/widening.
return {auth:function(){
 let e={...http.getenv()},r;
 if(e.PATH_INFO!='/lecco_api/auth')r={packet:{schema:'LECCO-CONTROL-AUTH-1',authenticated:false,error:{code:'REQUEST'}}};
 else {e.PATH_INFO='';r=allowed_control(e)?authenticate(e,http.content()):{packet:{schema:'LECCO-CONTROL-AUTH-1',authenticated:false,error:{code:'REQUEST'}}};}
 http.status(!r.packet.error?200:r.packet.error.code=='AUTH'?401:r.packet.error.code=='SESSION_CONFLICT'?409:index(['REQUEST','PERMISSION'],r.packet.error.code)>=0?403:503);
 http.header('Content-Type','application/json; charset=utf-8');http.header('Cache-Control','no-store');http.header('Referrer-Policy','no-referrer');http.header('Cross-Origin-Resource-Policy','same-origin');if(r.cookie&&!r.packet.error)http.header('Set-Cookie',r.cookie);http.write_json(r.packet);
},proxy:function(){
 let e={...http.getenv()},len=+(e.CONTENT_LENGTH??'0'),r;
 if(e.REQUEST_METHOD!='POST'||lc(e.CONTENT_TYPE??'')!='application/json; profile="lecco-control-1"'||(e.QUERY_STRING??'')!=''||e.PATH_INFO!='/lecco_api/proxy'||!match(e.CONTENT_LENGTH??'',/^[1-9][0-9]{0,3}$/)||len>2048)r={schema:'LECCO-PROXY-CONTROL-1',error:{code:'PERMISSION',stage:'LUCI_REQUEST'}};
 else {e.PATH_INFO='';e.QUERY_STRING='';r=execute_proxy(e,http.content());}
 http.status(!r.error?200:r.error.code=='PERMISSION'?403:index(['BUSY_LOCK','RATE_LIMIT'],r.error.code)>=0?429:503);
 http.header('Content-Type','application/json; charset=utf-8');http.header('Cache-Control','no-store');http.header('Referrer-Policy','no-referrer');http.header('Cross-Origin-Resource-Policy','same-origin');http.write_json(r);
},precision:function(){
 let env={...http.getenv()},result;
 if(env.PATH_INFO!='/lecco_api/precision')result={schema:'LECCO-PRECISION-1',error:{code:'PERMISSION'}};
 else {
  env.PATH_INFO='';
  result=allowed_control(env)?execute_precision(env,http.content()):{schema:'LECCO-PRECISION-1',error:{code:'PERMISSION'}};
 }
 let error=result.error?.code;
 http.status(!error?200:error=='PERMISSION'?403:error=='SCHEMA'||error=='INVALID_TARGET'?400:error=='CONFLICT'?409:error=='BUSY'?429:503);
 http.header('Content-Type','application/json; charset=utf-8');http.header('Cache-Control','no-store');
 http.header('Referrer-Policy','no-referrer');http.header('Cross-Origin-Resource-Policy','same-origin');http.write_json(result);
}};
