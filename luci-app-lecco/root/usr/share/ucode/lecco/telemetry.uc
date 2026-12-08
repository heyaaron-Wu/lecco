// Native adapter IDs: historical Mihomo99e68e9 uses UUIDv6; current Meta also uses UUIDv4. No name/history-derived identity.
'use strict';
function need(v){if(!v)die('SCHEMA');}
function obj(v){return type(v)=='object';}
function text(v,n){return type(v)=='string'&&length(v)>0&&length(v)<=(n??256)&&!match(v,/[[:cntrl:]]/);}
function uuid(v){return type(v)=='string'&&match(v,/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);}
function num(v,max){return (type(v)=='int'||type(v)=='double')&&v>=0&&v==int(v)&&v<=max;}
export function project_telemetry(kind,r){
 need(obj(r));
 if(r.error){need(obj(r.error)&&index(['AUTH','BINDING','CORE_UNAVAILABLE','TIMEOUT','LIMIT','SCHEMA','PERMISSION','CONFIG','TRANSPORT','UPSTREAM','UNAVAILABLE','STATE','BUSY','BUSY_LOCK','RATE_LIMIT'],r.error.code)>=0);return {error:{code:r.error.code}};}
 if(kind=='traffic'){need(obj(r.traffic)&&num(r.traffic.up,1000000000000)&&num(r.traffic.down,1000000000000));return {data:{up:r.traffic.up,down:r.traffic.down}};}
 need(obj(r.version)&&text(r.version.version,128)&&type(r.version.meta)=='bool'&&obj(r.config)&&index(['rule','global','direct'],r.config.mode)>=0);
 need(obj(r.proxies)&&obj(r.proxies.proxies)&&length(keys(r.proxies.proxies))<=2048&&obj(r.connections)&&index(keys(r.connections),'connections')>=0);
 // Mihomo encodes its nil connection slice as JSON null when no trackers exist.
 let connections=r.connections.connections;
 need(connections===null||type(connections)=='array'&&length(connections)<=4096);
 let groups=[],nodes=[],proxies=r.proxies.proxies,totalMembers=0;
 for(let name,p in proxies){need(text(name,128)&&obj(p)&&text(p.type,64));let h=p.history??[];need(type(h)=='array'&&length(h)<=128);let last=null;for(let x in h){need(obj(x)&&num(x.delay,3600000)&&text(x.time,64));last=x;}let provider=p['provider-name']??null;need(provider==null||type(provider)=='string');if(provider==='')provider=null;need(provider==null||text(provider,128));push(nodes,{name,type:p.type,delayMs:last?last.delay:null,delayAt:last?last.time:null,providerName:provider,proxyId:uuid(p.id)?p.id:null});}
 for(let name,g in proxies){
  need(obj(g));
  if(index(['Selector','URLTest','Fallback','LoadBalance','Relay'],g.type)<0)continue;
  need(text(name)&&type(g.all)=='array'&&length(g.all)<=2048);
  for(let member in g.all)need(text(member,128)&&obj(proxies[member]));totalMembers+=length(g.all);need(totalMembers<=8192);
  need(g.now==null||(text(g.now)&&index(g.all,g.now)>=0));
  let history=g.history??[],selected=g.now?proxies[g.now]:null;
  if(obj(selected)&&selected.history!=null)history=selected.history;
  need(type(history)=='array'&&length(history)<=128);
  let last=null;for(let h in history){need(obj(h)&&num(h.delay,3600000)&&text(h.time,64));last=h;}
  push(groups,{name,type:g.type,selected:g.now??null,delayMs:last?last.delay:null,delayAt:last?last.time:null,members:g.all});need(length(groups)<=64);
 }
 return {data:{version:r.version.version,meta:r.version.meta,mode:r.config.mode,connections:connections===null?0:length(connections),groups,nodes}};
};
// Shared projection and local fail-closed gate; CGI children do not block rpcd.
export function create_telemetry(io) {
 let last={overview:-5000,traffic:-1000},busy={overview:false,traffic:false};
 return function(kind,args) {
  let schema=kind=='traffic'?'LECCO-TRAFFIC-1':'LECCO-MIHOMO-1';
  function fail(code){return {schema,error:{code}};}
  if(index(['overview','traffic'],kind)<0 || length(keys(args??{})))return fail('PERMISSION');
  if(!io.enabled())return fail('DISABLED');
  if(io.cache)try{let hit=io.cache.get(io.afterSample);if(hit)return io.enabled()?hit:fail('DISABLED');}catch(e){return fail('STATE');}
  let now=io.now();if(busy[kind])return fail('BUSY_LOCK');if(now-last[kind]<(kind=='traffic'?1000:5000))return fail('RATE_LIMIT');
  last[kind]=now;busy[kind]=true;
  let result,phase='transport';
  try { let raw=io.run(kind);if(!io.enabled())die('DISABLED');phase='projection';if(type(raw)!='string' || length(raw)>1048576)die('LIMIT');let p=project_telemetry(kind,json(raw));p.schema=schema;if(!p.error){let ended=io.now();p.source=kind=='traffic'?'Mihomo /traffic':'Mihomo loopback API';p.sample={uptimeMs:ended,startedUptimeMs:now,elapsedMs:ended-now};}if(length(sprintf('%J',p))>262144)die('LIMIT');result=p; }
  catch(e){result=fail(io.enabled()?(phase=='transport'?'UNAVAILABLE':'SCHEMA'):'DISABLED');}
  busy[kind]=false;if(!result.error&&io.cache)try{io.cache.put(result);}catch(e){return fail('STATE');}return result;
 };
};

// Bounded, device-private cache contains ONLY the already projected allowlist.
// Lua's per-kind tlock is retained; the cache is not a caller-controlled proxy.
export function create_projected_cache(fs,now,kind) {
 if(index(['overview','traffic'],kind)<0)die('PERMISSION');
 // UUIDv4/v6 projection cannot share a disk cache with v4-only12.4 readers.
 // A rollback leaves the old namespace readable; source identity checks stay strict.
 const dir=kind=='overview'?'/tmp/lecco-telemetry-native-id-v1':'/tmp/lecco-telemetry-v9',path=dir+'/'+kind+'.json';
 function directory(){let s=fs.lstat(dir);if(!s){fs.mkdir(dir,0o700);s=fs.lstat(dir);}need(s?.type=='directory'&&s.uid==0&&s.gid==0&&(s.mode&0o7777)==0o700);}
 function regular(p){let s=fs.lstat(p);if(!s)return null;need(s.type=='file'&&s.uid==0&&s.gid==0&&s.nlink==1&&(s.mode&0o7777)==0o600&&s.size<=262144);return s;}
 function only(o,names){need(obj(o)&&length(keys(o))==length(names));for(let k in keys(o))need(index(names,k)>=0);}
 function validate(p){only(p,['schema','source','sample','data']);need(p.schema==(kind=='traffic'?'LECCO-TRAFFIC-1':'LECCO-MIHOMO-1')&&p.source==(kind=='traffic'?'Mihomo /traffic':'Mihomo loopback API'));only(p.sample,['uptimeMs','startedUptimeMs','elapsedMs']);for(let k in keys(p.sample))need(num(p.sample[k],1000000000000));need(p.sample.uptimeMs-p.sample.startedUptimeMs==p.sample.elapsedMs);let d=p.data;if(kind=='traffic'){only(d,['up','down']);need(num(d.up,1000000000000)&&num(d.down,1000000000000));}else{only(d,['version','meta','mode','connections','groups','nodes']);need(type(d.nodes)=='array'&&length(d.nodes)<=2048);for(let n in d.nodes){let fields=['name','type','delayMs','delayAt'];if(index(keys(n),'providerName')>=0)push(fields,'providerName');if(index(keys(n),'proxyId')>=0)push(fields,'proxyId');only(n,fields);need(n.proxyId==null||uuid(n.proxyId));need(n.providerName==null||text(n.providerName,128));need(text(n.name,128)&&text(n.type,64)&&(n.delayMs==null||num(n.delayMs,3600000))&&(n.delayAt==null||text(n.delayAt,64)));}need(text(d.version,128)&&type(d.meta)=='bool'&&index(['rule','global','direct'],d.mode)>=0&&num(d.connections,4096)&&type(d.groups)=='array'&&length(d.groups)<=64);for(let g in d.groups){only(g,['name','type','selected','delayMs','delayAt','members']);need(type(g.members)=='array'&&length(g.members)<=2048);for(let m in g.members)need(text(m,128));need(text(g.name)&&text(g.type,64)&&(g.selected==null||text(g.selected))&&(g.delayMs==null||num(g.delayMs,3600000))&&(g.delayAt==null||text(g.delayAt,64)));}}return p;}
 function get(afterSample){directory();let s=regular(path);if(!s)return null;let f=fs.open(path,'re');need(f);let raw;try{let held=fs.stat('/proc/self/fd/'+f.fileno());if(held?.inode!=s.inode||held.dev?.major!=s.dev?.major||held.dev?.minor!=s.dev?.minor){f.close();return null;}raw=f.read(s.size+1);need(type(raw)=='string'&&length(raw)==s.size);f.close();f=null;}catch(e){if(f)f.close();die('STATE');}let after=regular(path);if(after?.inode!=s.inode||after.size!=s.size||after.mtime!=s.mtime)return null;let p=validate(json(raw));need(p?.sample&&num(p.sample.uptimeMs,1000000000000)&&num(p.sample.startedUptimeMs,1000000000000));let age=now()-p.sample.uptimeMs;need(age>=0);let period=kind=='traffic'?1000:5000;if(age>=period)return null;if(afterSample==p.sample.uptimeMs&&now()-p.sample.startedUptimeMs>=period)return null;p.sample.ageMs=age;p.sample.reused=true;return p;}
 function put(packet){directory();let old=regular(path);let temp=path+'.'+fs.readlink('/proc/self')+'.new';need(!fs.lstat(temp));let raw=sprintf('%J',packet);need(length(raw)<=262144);let f=fs.open(temp,'wx',0o600);need(f);try{need(f.write(raw)==length(raw));need(f.close());f=null;need(regular(temp));let current=regular(path);if(current&&(!old||old.inode!=current.inode)){fs.unlink(temp);return packet;}need(fs.rename(temp,path));}catch(e){if(f)f.close();if(fs.lstat(temp))fs.unlink(temp);die('STATE');}return packet;}
 return {get,put};
};
