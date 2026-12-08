'use strict';
import * as fs from 'fs';
import { connect, error } from 'ubus';
import { allowed_control, cookie_sid } from 'lecco.proxy-control';
const SCHEMA = 'LECCO-CONTROL-AUTH-1';
function valid_sid(s) { return type(s) == 'string' && match(s, /^[0-9a-f]{32}$/) && s != '00000000000000000000000000000000'; }
function clean(v, max) { return type(v) == 'string' && length(v) > 0 && length(v) <= max && !match(v, /[[:cntrl:]]/); }
function failure(code) { return { packet: { schema: SCHEMA, authenticated: false, error: { code } } }; }
function entropy() { let f = fs.open('/dev/urandom', 're'); if (!f) die('UNAVAILABLE'); let bytes = f.read(16); f.close(); if (length(bytes) != 16) die('UNAVAILABLE'); let value = ''; for (let i = 0; i < 16; i++) value += sprintf('%02x', ord(substr(bytes, i, 1))); return value; }

export function create_auth(io) { return function(env, raw) {
 let req = null, owned = null, token = null, token_written = false, result;
 const rpc = (method, args) => { try { return io.call('session', method, args); } catch (e) { die('UNAVAILABLE'); } };
 const session_list = () => { let value = rpc('list', {}); if (type(value) == 'object' && type(value.ubus_rpc_session) == 'string') return [value]; if (type(value) == 'array') return value; die('SESSION_STATE'); };
 const permitted = sid => rpc('access', {ubus_rpc_session:sid, scope:'ubus', object:'lecco.mihomo-control', function:'control'})?.access === true;
 try {
  if (!allowed_control(env) || type(raw) != 'string' || length(raw) != +(env.CONTENT_LENGTH ?? '0')) die('REQUEST');
  let existing = cookie_sid(env.HTTP_COOKIE);
  if (existing) { let current = rpc('get', {ubus_rpc_session:existing}); if (type(current?.values?.token) == 'string' && permitted(existing)) result = {packet:{schema:SCHEMA,authenticated:true,existing:true}}; }
  if (!result) {
   req = json(raw); if (type(req) != 'object' || length(keys(req)) != 2 || !clean(req.username,64) || !clean(req.password,512)) die('AUTH'); for (let key in keys(req)) if (index(['username','password'],key) < 0) die('AUTH');
   let listing=session_list(), before={}; if (length(listing)>128) die('SESSION_STATE'); for (let s in listing) { if (type(s)!='object'||type(s.ubus_rpc_session)!='string') die('SESSION_STATE'); if (s.ubus_rpc_session=='00000000000000000000000000000000') continue; if (!valid_sid(s.ubus_rpc_session)) die('SESSION_STATE'); before[s.ubus_rpc_session]=true; }
   let pending=rpc('get',{ubus_rpc_session:'00000000000000000000000000000000',keys:['rollback']}); if(type(pending?.values)!='object')die('SESSION_STATE'); if (pending?.values?.rollback?.session) die('SESSION_CONFLICT');
   let login=rpc('login',{username:req.username,password:req.password,timeout:900}); req.password=null; if (!valid_sid(login?.ubus_rpc_session)) die('AUTH'); let sid=login.ubus_rpc_session; if (before[sid]) die('SESSION_CONFLICT'); owned=sid;
   let current=rpc('get',{ubus_rpc_session:sid}); if (current?.values?.username!==req.username) die('SESSION_CONFLICT'); if (!permitted(sid)) die('PERMISSION'); token=io.random?io.random():entropy(); if (type(token)!='string'||!match(token,/^[0-9a-f]{32}$/)) die('UNAVAILABLE'); if (rpc('set',{ubus_rpc_session:sid,values:{token}}) != null) die('UNAVAILABLE'); token_written=true;
   current=rpc('get',{ubus_rpc_session:sid}); if (current?.values?.token!==token||current.values.username!==req.username||!permitted(sid)) die('AUTH'); result={packet:{schema:SCHEMA,authenticated:true,existing:false},cookie:'sysauth_https='+sid+'; Path=/cgi-bin/luci/; SameSite=Strict; HttpOnly; Secure'}; owned=null;
  }
 } catch(e) { let code=''+e; result=failure(index(['AUTH','PERMISSION','SESSION_STATE','SESSION_CONFLICT','REQUEST','UNAVAILABLE'],code)>=0?code:'AUTH'); }
 if (req) req.password=null; raw=null;
 if (owned) { try { let current=rpc('get',{ubus_rpc_session:owned}); if (current?.values?.username!==req?.username||(token_written&&current.values.token!==token)) die('OWNERSHIP'); if (rpc('destroy',{ubus_rpc_session:owned}) != null) die('CLEANUP'); let after=session_list(); for (let s in after) if (type(s)=='object'&&s.ubus_rpc_session===owned) die('CLEANUP'); } catch(e) { result=failure('CLEANUP_FAILED'); } }
 if (io.close) try { io.close(); } catch(e) { result=failure('CLEANUP_FAILED'); }
 return result;
}; };

export function authenticate(env, raw) { let c=connect(null,3); if (!c) return failure('UNAVAILABLE'); return create_auth({call:function(obj,method,args){let value=c.call(obj,method,args,method=='list'),rc=error(true);if(rc!=null&&rc!=0){if(method=='login'&&rc==6)return null;if(method=='get'&&args.ubus_rpc_session!='00000000000000000000000000000000'&&index([4,6],rc)>=0)return null;die('UNAVAILABLE');}return value;},close:()=>c.disconnect()})(env,raw); };
