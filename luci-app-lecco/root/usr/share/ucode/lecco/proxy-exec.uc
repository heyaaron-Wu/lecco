'use strict';
import * as fs from 'fs';import {connect} from 'ubus';
import {acquire_control_lock} from 'lecco.control-lock';
import {create_control} from 'lecco.control';
import {allowed_control,cookie_sid,control_hex,create_proxy_control} from 'lecco.proxy-control';
import {note_selection_control,note_selection_failure} from 'lecco.precision-observe';
export function execute_proxy(env,raw){
const schema='LECCO-PROXY-CONTROL-1';
if(!allowed_control(env))return {schema,error:{code:'PERMISSION',stage:'ENVIRONMENT'}};
let sid=cookie_sid(env.HTTP_COOKIE),bus=sid?connect(null,2):null,access=null;
if(bus){try{access=bus.call('session','access',{ubus_rpc_session:sid,scope:'ubus',object:'lecco.mihomo-control',function:'control'});}catch(e){}bus.disconnect();}sid=null;
if(access?.access!==true){return {schema,error:{code:'PERMISSION',stage:'SESSION_ACCESS'}};}
let req;try{if(type(raw)!='string'||length(raw)!=+env.CONTENT_LENGTH)die('SCHEMA');req=json(raw);}catch(e){return {schema,error:{code:'SCHEMA',stage:'BODY'}};}
const now=()=>+split(fs.readfile('/proc/uptime',128),' ')[0],deadline=now()+8,control=create_control(fs);
function run(op,group,value){
 if(now()>=deadline)die('TIMEOUT');
 // op is an internal constant and arguments are hex, never shell syntax or secrets.
 if(index(['control-proxies','control-configs','control-group','control-select','control-mode','control-delay'],op)<0)die('PERMISSION');
 let command='/usr/bin/lua /usr/share/lecco/mihomo.lua '+op+' '+control_hex(group)+' '+control_hex(value)+' '+sprintf('%.2f',deadline);
 let p=fs.popen(command,'r');if(!p)die('TRANSPORT');let output='';try{while(true){let chunk=p.read(8192);if(!chunk)break;output+=chunk;if(length(output)>1048576)die('LIMIT');}let rc=p.close();p=null;if(rc!=0)die('TRANSPORT');let packet=json(output);if(packet?.error)die(packet.error.code);return packet;}catch(e){if(p)p.close();die(''+e);}
}
let handler=create_proxy_control({enabled:control.enabled,authorized:()=>true,noteSelection:note_selection_control,noteSelectionFailure:note_selection_failure,acquire:()=>acquire_control_lock(fs),get:function(kind,group){return run('control-'+kind,group,null);},measure:function(group,name){return run('control-delay',group,name);},write:function(action,group,value){return run('control-'+action,group,value)?.status;}});
return handler(req);
};
