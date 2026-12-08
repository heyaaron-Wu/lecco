-- Request-driven leased producer, not a service: one worker while a page renews interest.
-- A read renews a 10-minute lease; hidden/closed pages cannot extend it.
-- No browser heartbeat is needed during that lease; history remains bounded.
-- Only validated numeric traffic snapshots live on disk, never the API secret.
package.path='/usr/share/?.lua;'..package.path
local n=require'nixio';local fs=require'nixio.fs';local core=require'lecco.mihomo';local M={}
local history=require'lecco.traffic-history'
local DIR='/tmp/lecco-traffic-v116';local MAX=1000000000000
local function need(value,code)if not value then error(code or'STATE',0)end end
local function now()local f=assert(io.open('/proc/uptime'));local value=f:read('*l');f:close();local seconds=tonumber(value:match('^([%d.]+) '));need(seconds and seconds>=0,'STATE');return math.floor(seconds*1000)end
local function regular(path)
 -- A concurrent rename can unlink the inode held by lstat's path lookup
 -- before getattr copies nlink. Re-resolve that pathname, boundedly, only
 -- for an otherwise trusted regular file with nlink==0. No owner/mode/type
 -- or hard-link failure is made retryable or acceptable.
 for attempt=1,4 do
 local s=fs.lstat(path);if not s then return nil end
 need(s.type=='reg'and s.uid==0 and s.gid==0 and s.modedec==600 and s.size<=512)
 if s.nlink==1 then return s end
 need(s.nlink==0)
 end
 error('STATE',0)
end
local function directory()local s=fs.lstat(DIR);if not s then fs.mkdir(DIR,'rwx------');s=fs.lstat(DIR)end;need(s and s.type=='dir'and s.uid==0 and s.gid==0 and s.modedec==700)end
local function read(name)
 local path=DIR..'/'..name
 -- rename() can replace the pathname between lstat/open/fstat. Retry only
 -- that proven inode race; never relax owner/mode/type/size validation.
 for attempt=1,4 do
 local before=regular(path);if not before then return nil end
 local f=n.open(path,'r');need(f);local ok,value=pcall(function()
  local held=f:stat();need(held and held.type=='reg' and held.uid==0 and held.gid==0 and held.modedec==600 and held.size<=512)
  if held.ino~=before.ino or held.dev~=before.dev or held.nlink==0 then return nil end
  need(held.nlink==1)
  local data='';while true do local part=f:read(513-#data);if not part or #part==0 then break end;data=data..part;need(#data<=512)end;need(#data==held.size);regular(path);return data
 end);f:close();if not ok then error(value,0)end;if value then return value end
 end
 error('STATE',0)
end
local function numeric(value)need(type(value)=='string'and value:match('^%d+$')and(#value==1 or value:sub(1,1)~='0'));local v=tonumber(value);need(v and v>=0 and v<=MAX and v==math.floor(v));return v end
function M.decode(raw)
 if not raw then return nil end;local a={};for part in raw:gmatch('([^\n]+)\n')do a[#a+1]=part end
 need(#a==8 and table.concat(a,'\n')..'\n'==raw and a[1]=='1');local p={};for i=2,8 do p[i-1]=numeric(a[i])end
 need(p[1]>=p[2]and p[1]-p[2]<=130000 and p[4]<=p[1]);return p
end
function M.parse(line)
 local up,down=line:match('^%s*{%s*"up"%s*:%s*(%d+)%s*,%s*"down"%s*:%s*(%d+)%s*}%s*$')
 if not up then down,up=line:match('^%s*{%s*"down"%s*:%s*(%d+)%s*,%s*"up"%s*:%s*(%d+)%s*}%s*$')end
 need(up and down,'SCHEMA');return numeric(up),numeric(down)
end
local function atomic(name,raw)
 need(#raw<=512);local path=DIR..'/'..name;regular(path)
 local proc=assert(io.open('/proc/self/stat'));local start=proc:read('*l');proc:close();local ticks=start:match('^%d+ %b() . (.*)$');need(ticks);local fields={};for v in ticks:gmatch('%S+')do fields[#fields+1]=v end
 local temp=path..'.'..n.getpid()..'.'..fields[19]..'.new';need(not fs.lstat(temp));local fd=n.open(temp,n.open_flags('wronly','creat','excl'),'rw-------');need(fd)
 local ok,err=pcall(function()local pos=0;while pos<#raw do local count=fd:write(raw:sub(pos+1));need(count and count>0);pos=pos+count end;fd:close();fd=nil;regular(temp);regular(path);need(fs.rename(temp,path))end)
 if fd then fd:close()end;if not ok then if regular(temp)then fs.unlink(temp)end;error(err,0)end
end
local function lock()
 local path=DIR..'/producer.lock';local before=regular(path);local fd=before and n.open(path,'r+')or n.open(path,n.open_flags('rdwr','creat','excl'),'rw-------')
 if not fd then before=regular(path);need(before);fd=n.open(path,'r+')end;need(fd);local held=fd:stat();local current=regular(path)
 if not(held and current and held.ino==current.ino and held.dev==current.dev and held.size==0)then fd:close();error('STATE',0)end
 if not fd:lock('tlock')then fd:close();return nil end;return fd
end
local function enabled()local d=fs.lstat('/etc/lecco/dashboard.disabled');if not d then return true end;need(d.type=='reg'and d.uid==0 and d.modedec==600);return false end
local function error_state()
 local raw=read('error');if not raw then return nil end;local code,stamp=raw:match('^([A-Z_]+)\n(%d+)\n$');need(code and stamp);return code,numeric(stamp)
end
local function producer()
 local fd=lock();if not fd then return end
 local timeline=history.load();need(timeline,'STATE');local started=now();local previous=M.decode(read('snapshot'));local sequence=math.max(previous and previous[3]or 0,timeline.lastSequence or 0);local prior=started;need(not timeline.samples[#timeline.samples]or timeline.samples[#timeline.samples].uptimeMs<=started)
 local function active()
  if not enabled()then return false end
  local lease=read('reader');if not lease then return false end;local at=numeric(lease:match('^(%d+)\n$'));return now()>=at and now()-at<=600000
 end
 local function stream()return core.production('traffic',nil,nil,nil,{active=active,line=function(line)
  if not active()then error('IDLE',0)end
  local up,down=M.parse(line);local at=now();need(at>=prior);sequence=sequence+1;need(sequence<=MAX)
  need(history.push(timeline,sequence,at,up,down));need(history.save(timeline));local committed=now();atomic('snapshot',string.format('1\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n%.0f\n',at,prior,sequence,started,up,down,committed));atomic('commit',string.format('%.0f\n%.0f\n',sequence,now()));prior=at
  if regular(DIR..'/error')then need(fs.unlink(DIR..'/error'))end
 end})end
 while active()do
 local streamBegan=now();local ok,err=pcall(stream)
 if not ok and err~='IDLE'then
  local allowed={AUTH=true,BINDING=true,CORE_UNAVAILABLE=true,TIMEOUT=true,LIMIT=true,SCHEMA=true,PERMISSION=true,CONFIG=true,TRANSPORT=true,UPSTREAM=true,STATE=true,BUSY_LOCK=true,RATE_LIMIT=true}
  local code=allowed[tostring(err)]and tostring(err)or'UNAVAILABLE';atomic('error',code..'\n'..string.format('%.0f',now())..'\n')
  if ({AUTH=true,BINDING=true,PERMISSION=true,CONFIG=true,STATE=true,SCHEMA=true,LIMIT=true})[code]then break end
 end
 if active()and now()-streamBegan<120000 then n.nanosleep(1,0)end
 end
 fd:close()
end
local function start()
 local fd=lock();if not fd then return false end
 local previous=read('launch');local at=now();if previous then local last=numeric(previous:match('^(%d+)\n$'));need(at>=last);if at-last<250 then fd:close();return false end end
 atomic('launch',string.format('%.0f',at)..'\n')
 -- No owner-record guessing or removal: the OS lock is the authority.
 fd:lock('ulock');fd:close();local pid=n.fork();need(pid,'UNAVAILABLE')
 if pid==0 then
  -- Detach only this finite worker from the CGI pipe. Never a process-tree kill.
  local null=n.open('/dev/null','r+');need(null);n.dup(null,n.stdin);n.dup(null,n.stdout);n.dup(null,n.stderr);null:close()
  local ok=pcall(producer);if not ok then pcall(atomic,'error','STATE\n'..string.format('%.0f',now())..'\n')end;os.exit(0)
 end
 return true
end
function M.snapshot(afterSample)
 local began=now();directory();if not enabled()then return'{"error":{"code":"DISABLED"}}'end
 atomic('reader',string.format('%.0f',began)..'\n')
 local code,failed=error_state();local hard={AUTH=true,BINDING=true,PERMISSION=true,CONFIG=true,STATE=true,SCHEMA=true,LIMIT=true}
 if code and hard[code]then return'{"error":{"code":"'..code..'"}}'end
 if not failed or began-failed>=2000 then start()end
 local p=M.decode(read('snapshot'))
 if not p then return'{"error":{"code":"UNAVAILABLE"}}'end
 local commit=read('commit');local seq,committed;if commit then seq,committed=commit:match('^(%d+)\n(%d+)\n$')end;local confirmed=seq and numeric(seq)==p[3];if confirmed then p[7]=numeric(committed)end
 local age=now()-p[1];need(age>=0);local stale=age>2500
 local h=history.load();need(h);local points={};for _,v in ipairs(h.samples)do if v.uptimeMs<=p[1]and(not afterSample or v.uptimeMs>afterSample)then points[#points+1]=string.format('[%.0f,%.0f,%.0f,%.0f]',v.sequence,v.uptimeMs,v.up,v.down)end end;if #points==0 and not afterSample then points[1]=string.format('[%.0f,%.0f,%.0f,%.0f]',p[3],p[1],p[5],p[6])end
 local historyJSON='['..table.concat(points,',')..']'
 local result=string.format('{"schema":"LECCO-TRAFFIC-1","source":"Mihomo /traffic","data":{"up":%.0f,"down":%.0f},"sample":{"uptimeMs":%.0f,"startedUptimeMs":%.0f,"elapsedMs":%.0f,"sequence":%.0f,"streamStartedUptimeMs":%.0f,"cacheCommittedUptimeMs":%.0f,"cacheCommitConfirmed":%s,"ageMs":%.0f,"cached":true,"reused":%s,"stale":%s},"producerError":%s,"delivery":{"handlerStartedUptimeMs":%.0f,"returnedUptimeMs":%.0f}}',p[5],p[6],p[1],p[2],p[1]-p[2],p[3],p[4],p[7],confirmed and'true'or'false',age,afterSample==p[1]and'true'or'false',stale and'true'or'false',code and('"'..code..'"')or'null',began,now())
 return result:sub(1,-2)..',"history":'..historyJSON..',"historyLeaseMs":600000}'
end
if ...=='lecco.traffic-sampler'then return M end
if arg[1]~='snapshot'or arg[3]or(arg[2]and(not arg[2]:match('^%d+$')or #arg[2]>13 or tonumber(arg[2])>MAX))then print('{"error":{"code":"PERMISSION"}}');os.exit(0)end
local ok,value=pcall(M.snapshot,arg[2]and tonumber(arg[2]));if not ok then value='{"error":{"code":"STATE"}}'end;print(value)
