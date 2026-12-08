-- Fixed, read-only cellular source adapter. No URL, command or credential input.
local M = {}
local function need(v, code) if not v then error(code or 'SCHEMA', 0) end end
local function safe_text(v, max) return type(v) == 'string' and #v > 0 and #v <= (max or 256) and not v:find('[%z\1-\31\127]') end

local http=assert(loadfile('/usr/share/lecco/http-read.lua'))()
function M.read_http(read, limit, expected)
 local total=0
 return http.read_http(function()
  local part=read();need(type(part)=='string','TRANSPORT');total=total+#part;need(total<=(limit or 131072),'LIMIT');return part
 end,false,expected)
end

local codes={BRIDGE_REJECTED=true,AUTH=true,TIMEOUT=true,LIMIT=true,SCHEMA=true,PERMISSION=true,CONFIG=true,TRANSPORT=true,UPSTREAM=true,STATE=true,BUSY=true}
local function code(e) return codes[tostring(e)] and tostring(e) or 'UNAVAILABLE' end
function M.host(host)
 if type(host)~='string' then return false end
 local a,b,c,d=host:match('^(%d+)%.(%d+)%.(%d+)%.(%d+)$'); if not a then return false end
 for _,v in ipairs({a,b,c,d}) do if #v>3 or (#v>1 and v:sub(1,1)=='0') or tonumber(v)>255 then return false end end
 a,b=tonumber(a),tonumber(b); return a==10 or a==192 and b==168 or a==172 and b>=16 and b<=31
end
local function thermal_profile(body)
 -- Validate the fixed original service profile before making the optional GET.
 local ok,ver=pcall(function()return require('luci.jsonc').parse(body).sys.ver end)
 return ok and type(ver)=='string' and ver:match('^%s*(.-)%s*$')=='2024-10-24 12:09 [sms only]'
end
local function timing(started, ended)
 local first,last=math.floor(started*1000),math.floor(ended*1000)
 return string.format('{"startedUptimeMs":%d,"uptimeMs":%d,"elapsedMs":%d}',first,last,last-first)
end
function M.run(host,io)
 need(M.host(host),'CONFIG')
 local began=io.now();local deadline=began+4;local samples={}
 -- Bridge gets its own bounded slot before the supplemental HTTP requests.
 local bridge_body,bridge_read,bridge_timing
 if type(io.bridge)=='function' then
  local started=io.now()
  local until_at=math.min(deadline,started+0.2)
  local function failure(name)return '{"schema":"LECCO-CELLULAR-BRIDGE-1","error":{"code":"'..name..'"}}' end
  bridge_body,bridge_read=failure('TIMEOUT'),0
  if started<until_at then
   local ok,value=pcall(io.bridge,until_at)
   local finished=io.now()
   bridge_timing=timing(started,finished)
   if finished<=until_at and finished>=started then
    if not ok then bridge_body=failure(code(value))
    elseif type(value)~='string' or #value>4096 then bridge_body=failure('SCHEMA')
    else bridge_body,bridge_read=value,math.ceil((finished-started)*1000) end
   end
  end
 end
 local function get(port,path)
  local started=io.now()
  local ok,v=pcall(function()
   need(started<deadline,'TIMEOUT')
   local value=io.get(host,port,path,math.min(deadline,started+2))
   need(type(value)=='string','SCHEMA')
   need(#value<=131072,'LIMIT')
   return value
  end)
  samples[#samples+1]=timing(started,io.now())
  if not ok then return '{"error":{"code":"'..code(v)..'"}}' end
  return v
 end
 local network=get(8080,'/api/get/network');local shell=get(9527,'/api/sysinfo')
 local thermal,thermal_timing
 if thermal_profile(shell) then
  local failure='TIMEOUT'
  local started=io.now()
  if started<deadline then
   local ok,v=pcall(io.get,host,9527,'/api/sys/temp',math.min(deadline,started+0.25),8192)
   thermal_timing=timing(started,io.now())
   if not ok then failure=code(v)
   elseif type(v)~='string' then failure='SCHEMA'
   elseif #v>4096 then failure='LIMIT'
   else thermal=v end
  end
  thermal=thermal or '{"error":{"code":"'..failure..'"}}'
 end
 -- Frame each body as data. A malformed network response must not corrupt a
 -- valid sysinfo body; UCode parses and projects the two independently.
 local sample=timing(began,io.now()):sub(1,-2)..',"network":'..samples[1]..',"shell":'..samples[2]..
  (thermal_timing and ',"thermal":'..thermal_timing or '')..
  (bridge_timing and ',"bridge":'..bridge_timing or '')..'}'
 return '{"network":'..http.quote(network)..',"shell":'..http.quote(shell)..',"sample":'..sample..
  (thermal and ',"thermal":'..http.quote(thermal) or '')..
  (bridge_body and ',"bridge":'..http.quote(bridge_body)..',"bridge_read_ms":'..bridge_read or '')..'}'
end
local function now()
 local f=assert(io.open('/proc/uptime'));local s=f:read('*l');f:close();return assert(tonumber(s:match('^[%d.]+')))
end
local function bridge_token(fs,nixio)
 local dir=fs.lstat('/etc/lecco');local path='/etc/lecco/cellular-bridge.token'
 if not(dir and dir.type=='dir' and dir.uid==0 and dir.gid==0 and dir.modedec==700) then return end
 local st=fs.lstat(path)
 if not st then return end
 local function valid(s)
  return s and s.type=='reg' and s.uid==0 and s.gid==0 and s.modedec==600 and
   s.nlink==1 and (s.size==64 or s.size==65)
 end
 if not valid(st) then return nil,'CONFIG' end
 local fd=nixio.open(path,'r')
 if not fd then return nil,'CONFIG' end
 local held=fd:stat()
 if not(valid(held) and held.ino==st.ino and held.dev==st.dev and held.size==st.size) then
  fd:close();return nil,'CONFIG'
 end
 local raw=fd:read(66);fd:close()
 local token=type(raw)=='string' and raw:match('^([0-9a-f]+)\n?$')
 if not token or #token~=64 then return nil,'CONFIG' end
 return token
end
local function request(nixio,host,port,path,deadline,limit,token,method,private)
 local sock=assert(nixio.socket('inet','stream'));sock:setblocking(false)
 local function wait(ev)
  local ms=math.floor((deadline-now())*1000);need(ms>0,'TIMEOUT')
  local fds={{fd=sock,events=nixio.poll_flags(ev)}};local n=nixio.poll(fds,ms);need(n and n>0,'TIMEOUT')
 end
 local ok,result=pcall(function()
  if token then need(sock:setsockopt('socket','bindtodevice','usb0'),'CONFIG') end
  local connected,err=sock:connect(host,port);need(connected or err==nixio.const.EINPROGRESS,'TRANSPORT')
  if not connected then wait('out');need(sock:getsockopt('socket','error')==0,'TRANSPORT') end
  local auth=token and 'Authorization: Bearer '..token..'\r\n' or ''
  local body=method=='POST' and 'Content-Length: 0\r\n' or ''
  if private then body=body..'X-Lecco-AT-Response: private-v1\r\n' end
  local message=(method or 'GET')..' '..path..' HTTP/1.1\r\nHost: '..host..':'..port..'\r\n'..auth..body..'Accept: application/json\r\nConnection: close\r\n\r\n'
  local offset=0;while offset<#message do wait('out');local n=sock:write(message:sub(offset+1));need(n and n>0,'TRANSPORT');offset=offset+n end
  return M.read_http(function()wait('in');return sock:read(4096)end,limit,method=='POST' and 'diagnostics' or nil)
 end)
 sock:close();if not ok then error(result,0) end;return result
end
local manual_ids={cesq=true,cereg=true,c5greg=true,cgmr=true,csq=true,cgmi=true,cgmm=true,cfun=true,cpin=true,cops=true}
function M.manual_at(host,id,hex,private)
 local path
 if hex then
  need(type(id)=='string' and #id==32 and id:match('^[0-9a-f]+$') and #hex>=4 and #hex<=160 and #hex%2==0
    and hex:match('^[0-9a-f]+$'),'CONFIG')
  path='/v1/terminal/'..id..'/1/'..hex
 else
  need(manual_ids[id],'CONFIG')
  path='/v1/diagnostics/'..id
 end
 need(M.host(host),'CONFIG')
 local nixio=require 'nixio'; local fs=require 'nixio.fs'
 local token,invalid=bridge_token(fs,nixio)
 need(token,invalid or 'UNAVAILABLE')
 return request(nixio,host,17681,path,now()+3.8,private and 9216 or 4096,token,'POST',private)
end
function M.production(host)
 need(M.host(host),'CONFIG')
 local nixio=require 'nixio';local fs=require 'nixio.fs'
 local dir,path='/tmp/lecco-cellular','/tmp/lecco-cellular/budget'
 local ds=fs.lstat(dir);if not ds then fs.mkdir(dir,'rwx------');ds=fs.lstat(dir) end
 need(ds and ds.type=='dir' and ds.uid==0 and ds.modedec==700,'STATE')
 local before=fs.lstat(path);local fd
 if before then need(before.type=='reg' and before.uid==0 and before.modedec==600 and before.nlink==1 and (before.size==0 or before.size==21),'STATE');fd=nixio.open(path,'r+')
 else
  fd=nixio.open(path,nixio.open_flags('rdwr','creat','excl'),'rw-------')
  -- Another first reader may have won O_EXCL. Reopen only the same exact,
  -- validated private leaf; descriptor identity and the lock are checked below.
  if not fd then before=fs.lstat(path);need(before and before.type=='reg' and before.uid==0 and before.modedec==600 and before.nlink==1 and (before.size==0 or before.size==21),'STATE');fd=nixio.open(path,'r+') end
 end
 need(fd,'STATE');local held=fd:stat();local current=fs.lstat(path)
 if not(held and current and current.type=='reg' and held.ino==current.ino and held.dev==current.dev and (not before or held.ino==before.ino and held.dev==before.dev) and held.uid==0 and held.modedec==600 and held.nlink==1) then fd:close();error('STATE',0) end
 if not fd:lock('tlock') then fd:close();error('BUSY',0) end
 local function collect()
  local prior=fd:read(22);local last=-1000
  if prior and #prior>0 then last=tonumber(prior:match('^(%d+%.%d%d)\n$'));need(last,'STATE') end
  local start=now();need(start>=last,'STATE');need(start-last>=10,'BUSY')
  local state=string.format('%020.2f\n',start);need(#state==21 and fd:seek(0,'set') and fd:write(state)==#state,'STATE')
  local function get(...) return request(nixio,...) end
  local token,invalid=bridge_token(fs,nixio)
  local sample={now=now,get=get}
  if token then
   sample.bridge=function(deadline)return get(host,17681,'/v1/cellular',deadline,4096,token)end
  elseif invalid then
   sample.bridge=function()error(invalid,0)end
  end
  return M.run(host,sample)
 end
 local ok,result=pcall(collect);fd:close();if not ok then error(result,0) end;return result
end
if ...=='lecco.cellular' then return M end
local ok,value
if arg[1]=='--manual-at' or arg[1]=='--manual-at-private' then ok,value=pcall(M.manual_at,arg[2],arg[3],arg[4],arg[1]=='--manual-at-private') else ok,value=pcall(M.production,arg[1]) end
if not ok then value='{"error":{"code":"'..code(value)..'"}}' end
print(value)
