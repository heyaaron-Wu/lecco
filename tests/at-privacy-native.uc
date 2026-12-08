'use strict';
import {request,at_session,private_reply,validate_manual_reply} from 'lecco.precision-action';
import {connect} from 'ubus';

function check(label,passed){
 if(!passed)die(label);
 print('PASS ',label,'\n');
};
const proof='bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const sample={status:'OK',stage:'MODEM',raw:'[redacted]\nOK',privateRaw:'+CCID: 99999999999999999999\r\nOK\r\n'};
let mayRead=true, expireDuringAT=false, calls=0;
const env={HTTPS:'on',SERVER_PORT:'443',SERVER_ADDR:'192.0.2.1',HTTP_HOST:'192.0.2.1',
 HTTP_ORIGIN:'https://192.0.2.1',REQUEST_METHOD:'POST',CONTENT_TYPE:'application/json; profile="lecco-control-1"',
 REMOTE_ADDR:'192.0.2.2'};
const bus=connect(null,2);
const first=bus.call('session','create',{timeout:60}).ubus_rpc_session;
const second=bus.call('session','create',{timeout:60}).ubus_rpc_session;
const deps={enabled:()=>true,authorize:()=>mayRead,privateSession:at_session,manual:(id,hex,allow)=>{
 calls++;
 if(expireDuringAT)mayRead=false;
 return {...sample,id,allow};
}};
function call(action,args,options,sid){
 sid=sid??first;
 const body=sprintf('%J',{action,args});
 return request({...env,HTTP_COOKIE:'sysauth_https='+sid,CONTENT_LENGTH:''+length(body),...(options??{})},body,deps);
};
check('plain HTTP refuses before AT',call('manual-at',{id:'csq',proof},{HTTPS:''}).error.code=='PERMISSION'&&calls==0);
check('cross origin refuses before AT',call('manual-at',{id:'csq',proof},{HTTP_ORIGIN:'https://192.0.2.2'}).error.code=='PERMISSION'&&calls==0);
mayRead=false;
check('logged out refuses before AT',call('manual-at',{id:'csq',proof}).error.code=='PERMISSION'&&calls==0);
mayRead=true;
check('malformed proof refuses before AT',call('manual-at',{id:'csq',proof:'broken'}).error.code=='SCHEMA'&&calls==0);
check('status probe does not execute AT',call('manual-at-status',{}).data.authorized===true&&calls==0);
check('legacy request gets masked only',call('manual-at',{id:'csq'}).data.privateRaw==null&&calls==1);
const privateResult=call('manual-at',{requestId:proof,command:'AT+CCID',confirmed:true,proof});
check('same session receives full synthetic modem response',privateResult.data.privateRaw==sample.privateRaw&&privateResult.data.raw==sample.raw&&privateResult.data.allow===true&&calls==2);
const status=call('manual-at-status',{proof}).data;
check('status response carries authorization only',status.authorized===true&&length(keys(status))==1);
check('other authorized session cannot use proof',call('manual-at-status',{proof},{},second).error.code=='PERMISSION');
const fixed={schema:'LECCO-MANUAL-AT-1',id:'cereg',raw:'+CEREG: 2,1,"[redacted]","[redacted]",11\nOK',
 status:'OK',stage:'MODEM',privateRaw:'+CEREG: 2,1,112233,FEEDFACE,11\r\nOK\r\n'};
const validated=validate_manual_reply('cereg',fixed);
check('fixed command retains safe parser and private original',private_reply(validated,fixed).privateRaw==fixed.privateRaw&&validated.raw==fixed.raw);
check('mismatched receipt cannot provide original',private_reply(validated,{...fixed,id:'csq'}).privateRaw==null);
check('dispatch or timeout cannot provide original',private_reply(validated,{...fixed,stage:'DISPATCH'}).privateRaw==null);
expireDuringAT=true;
check('lost permission during execution never receives raw',call('manual-at',{id:'csq',proof}).error.code=='PERMISSION'&&calls==3);
mayRead=true;
bus.call('session','destroy',{ubus_rpc_session:first});
let revoked=false;
try{revoked=at_session(first,proof,false)!==true;}catch(e){revoked=true;}
check('destroyed rpcd session has no proof',revoked);
bus.call('session','destroy',{ubus_rpc_session:second});
bus.disconnect();
print('AT_PRIVACY_NATIVE_PASS\n');
