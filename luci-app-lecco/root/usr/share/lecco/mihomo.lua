-- Device-only, fixed GET adapter. No caller URL, command, credential or method.
local M = {}
local function need(v, code) if not v then error(code or 'SCHEMA', 0) end end
local function text(v, max) return type(v)=='string' and #v>0 and #v<=(max or 256) and not v:find('[%z\1-\31\127]') end
local http=assert(loadfile('/usr/share/lecco/http-read.lua'))()
M.read_http=http.read_http
function M.run(kind, io)
 need(kind=='overview' or kind=='traffic','PERMISSION')
 local deadline=io.now()+(kind=='traffic' and 2 or 3)
 local function get(path,streaming) need(io.now()<deadline,'TIMEOUT'); return io.get(path,streaming,deadline) end
 if kind=='traffic' then return '{"traffic":'..get('/traffic',true)..'}' end
 return '{"version":'..get('/version')..',"config":'..get('/configs')..',"proxies":'..get('/proxies')..',"connections":'..get('/connections')..'}'
end
-- Fixed traffic-only stream decoder. Each callback corresponds to one complete
-- upstream line; no fabricated intermediate samples and no unbounded buffer.
function M.read_stream(read,onLine)
 local buf,total='',0
 local function more()local v=read();need(type(v)=='string'and #v>0,'TRANSPORT');total=total+#v;need(total<=524288,'LIMIT');buf=buf..v;need(#buf<=16384,'LIMIT')end
 while not buf:find('\r\n\r\n',1,true)do more();need(#buf<=8192,'LIMIT')end
 local pos=buf:find('\r\n\r\n',1,true);local head=buf:sub(1,pos-1);buf=buf:sub(pos+4)
 local status=head:match('^HTTP/1%.[01] (%d%d%d) ');if status=='401'or status=='403'then error('AUTH',0)end;need(status=='200','UPSTREAM')
 local headers={};for line in head:gmatch('[^\r\n]+')do if not line:match('^HTTP/')then local k,v=line:match('^([%w%-]+):%s*(.-)%s*$');need(k,'TRANSPORT');k=k:lower();need(not headers[k],'TRANSPORT');headers[k]=v end end
 need(not headers['content-encoding'],'TRANSPORT');need(not(headers['transfer-encoding']and headers['content-length']),'TRANSPORT')
 local pending=''
 local function consume(data)
  pending=pending..data;need(#pending<=4096,'LIMIT')
  while pending:find('\n',1,true)do local at=pending:find('\n',1,true);local line=pending:sub(1,at-1):gsub('\r$','');pending=pending:sub(at+1);need(#line>0 and #line<=1024,'SCHEMA');onLine(line)end
 end
 if headers['transfer-encoding']then
  need(headers['transfer-encoding']:lower()=='chunked','TRANSPORT')
  while true do
   while not buf:find('\r\n',1,true)do more()end
   local at=buf:find('\r\n',1,true);local hex=buf:sub(1,at-1);need(hex:match('^[0-9a-fA-F]+$')and #hex<=8,'TRANSPORT');local size=tonumber(hex,16);need(size<=4096,'LIMIT');buf=buf:sub(at+2)
   if size==0 then need(#pending==0,'SCHEMA');return end
   while #buf<size+2 do more()end
   need(buf:sub(size+1,size+2)=='\r\n','TRANSPORT');consume(buf:sub(1,size));buf=buf:sub(size+3)
  end
 elseif headers['content-length']then
  need(headers['content-length']:match('^%d+$'),'TRANSPORT');local size=tonumber(headers['content-length']);need(size<=4096,'LIMIT');while #buf<size do more()end;consume(buf:sub(1,size));need(#pending==0,'SCHEMA')
 else
  while true do consume(buf);buf='';more()end
 end
end
local function decode(s)
 if s=='-' then return '' end
 need(type(s)=='string' and #s<=1024 and #s%2==0 and not s:find('[^0-9a-f]'),'SCHEMA')
 return (s:gsub('..',function(b)return string.char(tonumber(b,16))end))
end
function M.escape(s)return (s:gsub('[^%w%-%._~]',function(c)return string.format('%%%02X',string.byte(c))end))end
M.quote=http.quote
function M.control_request(kind,group,value)
 if kind=='control-proxies' then need(group=='' and value=='','SCHEMA');return 'GET','/proxies','',200 end
 if kind=='control-configs' then need(group=='' and value=='','SCHEMA');return 'GET','/configs','',200 end
 if kind=='control-group' then need(text(group,256) and value=='','SCHEMA');return 'GET','/proxies/'..M.escape(group),'',200 end
 if kind=='control-delay' then need(text(group,128) and text(value,128),'SCHEMA');return 'GET','/proxies/'..M.escape(value)..'/delay?timeout=1500&url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204&expected=204','',200 end
 if kind=='control-select' then need(text(group,256) and text(value,256),'SCHEMA');return 'PUT','/proxies/'..M.escape(group),'{"name":'..M.quote(value)..'}',204 end
 if kind=='control-mode' then need(group=='' and (value=='rule' or value=='global' or value=='direct'),'SCHEMA');return 'PATCH','/configs','{"mode":'..M.quote(value)..'}',204 end
 error('PERMISSION',0)
end
function M.production(kind,hexGroup,hexValue,absolute,trafficStream)
 if trafficStream then need(kind=='traffic'and type(trafficStream.line)=='function'and type(trafficStream.active)=='function','PERMISSION')end
 local controlled=type(kind)=='string' and kind:sub(1,8)=='control-'
 local method,controlPath,body,expected
 if controlled then method,controlPath,body,expected=M.control_request(kind,decode(hexGroup),decode(hexValue))
 else need(kind=='overview' or kind=='traffic','PERMISSION') end
 local nixio=require 'nixio'; local fs=require 'nixio.fs'
 local function now() local f=assert(io.open('/proc/uptime'));local s=f:read('*l');f:close();return assert(tonumber(s:match('^[%d.]+'))) end
 -- One in-flight reader per fixed kind; traffic cannot lock out overview.
 -- Persist only monotonic start times, never API data or credentials.
 local dir='/tmp/lecco-mihomo';local path=dir..'/'..(controlled and 'control' or kind)..'.budget'
 local st=fs.lstat(dir);if not st then fs.mkdir(dir,'rwx------');st=fs.lstat(dir) end
 need(st and st.type=='dir' and st.uid==0 and st.modedec==700,'STATE')
 local before,fd=fs.lstat(path),nil
 if before then need(before.type=='reg' and before.uid==0 and before.modedec==600 and before.nlink==1 and (before.size==21 or before.size==0),'STATE');fd=nixio.open(path,'r+')
 else
  fd=nixio.open(path,nixio.open_flags('rdwr','creat','excl'),'rw-------')
  -- A concurrent first reader may have won O_EXCL. Reopen only the exact
  -- validated leaf; all descriptor/inode checks below remain mandatory.
  if not fd then before=fs.lstat(path);need(before and before.type=='reg' and before.uid==0 and before.modedec==600 and before.nlink==1 and (before.size==0 or before.size==21),'STATE');fd=nixio.open(path,'r+') end
 end
 need(fd~=nil,'STATE');local held=fd:stat();local current=fs.lstat(path)
 if not(held and current and current.type=='reg' and held.ino==current.ino and held.dev==current.dev and (not before or (held.ino==before.ino and held.dev==before.dev)) and held.uid==0 and held.modedec==600 and held.nlink==1) then fd:close();error('STATE',0) end
 if not fd:lock('tlock') then fd:close();error('BUSY_LOCK',0) end
 local function collect()
 local prior=fd:read(22);local last=-1000
 if prior and #prior>0 then last=tonumber(prior:match('^(%d+%.%d%d)\n$'));need(last,'STATE') end
 local currentTime=now();need(currentTime>=last,'STATE')
 if not controlled or method~='GET' or kind=='control-delay' then need(currentTime-last>=(kind=='control-delay' and 2 or controlled and 1 or kind=='traffic' and 1 or 5),'RATE_LIMIT') end
 local state=string.format('%020.2f\n',currentTime);need(#state==21,'STATE')
 if not controlled or method~='GET' or kind=='control-delay' then need(fd:seek(0,'set') and fd:write(state)==#state,'STATE') end
 -- Read only the exact root-owned regular UCI file. No shell command, IPC
 -- credential arguments or helper dependency. Ambiguous quoting fails closed.
 local path='/etc/config/openclash';local before=fs.lstat(path)
 need(before and before.type=='reg' and before.uid==0 and (before.modedec==600 or before.modedec==644) and before.size<=65536,'CONFIG')
 local f=assert(io.open(path,'r'));local config=f:read(65537);f:close();need(config and #config<=65536,'CONFIG')
 local after=fs.lstat(path);need(after and before.ino==after.ino and before.size==after.size and before.mtime==after.mtime,'CONFIG')
 local function scalar(s)
  s=s:match('^%s*(.-)%s*$');local q=s:sub(1,1)
  if q=="'" or q=='"' then need(s:sub(-1)==q,'CONFIG');s=s:sub(2,-2);need(not s:find(q,1,true) and not s:find('\\',1,true),'CONFIG')
  else need(s:match('^[%w_.%-]+$'),'CONFIG') end
  return s
 end
 local active,sections=false,0;local values={}
 for line in (config..'\n'):gmatch('([^\r\n]*)[\r\n]') do
  local section=line:match('^%s*config%s+[%w_%-]+%s+(.+)$')
  if section then active=scalar(section)=='config';if active then sections=sections+1 end
  elseif active then local key,value=line:match('^%s*option%s+([%w_]+)%s+(.+)$');if key=='cn_port' or key=='dashboard_password' then need(values[key]==nil,'CONFIG');values[key]=scalar(value) end end
 end
 config=nil;need(sections==1 and values.cn_port=='9090','BINDING')
 local secret=values.dashboard_password;values=nil;need(text(secret,1024),'AUTH')
 local core=false
 local checked=0;for pid in fs.dir('/proc') do checked=checked+1;need(checked<=1024,'LIMIT');if pid:match('^%d+$') and fs.readlink('/proc/'..pid..'/exe')=='/etc/openclash/core/clash_meta' then core=true;break end end
 need(core,'CORE_UNAVAILABLE')
 local function get(path,streaming,deadline,requestMethod,requestBody,wanted)
  local sock=assert(nixio.socket('inet','stream'));sock:setblocking(false)
  local function wait(event)
   if trafficStream and not trafficStream.active()then error('IDLE',0)end
   local ms=math.floor((deadline-now())*1000);need(ms>0,'TIMEOUT');if trafficStream then ms=math.min(ms,2500)end
   local fds={{fd=sock,events=nixio.poll_flags(event)}};local rc=nixio.poll(fds,ms);need(rc and rc>0,'TIMEOUT')
  end
  local ok,result=pcall(function()
   local connected,code=sock:connect('127.0.0.1',9090)
   need(connected or code==nixio.const.EINPROGRESS,'TRANSPORT'); if not connected then wait('out');need(sock:getsockopt('socket','error')==0,'TRANSPORT') end
   requestBody=requestBody or '';local req=(requestMethod or 'GET')..' '..path..' HTTP/1.1\r\nHost: 127.0.0.1:9090\r\nAuthorization: Bearer '..secret..'\r\nAccept: application/json\r\nConnection: close\r\n'..(requestMethod and requestMethod~='GET' and 'Content-Type: application/json\r\nContent-Length: '..#requestBody..'\r\n' or '')..'\r\n'..requestBody
   local offset=0;while offset<#req do wait('out');local n=sock:write(req:sub(offset+1));need(n and n>0,'TRANSPORT');offset=offset+n end
   req=nil
   if trafficStream then return M.read_stream(function()wait('in');return sock:read(8192)end,trafficStream.line)end
   return M.read_http(function()wait('in');return sock:read(8192)end,streaming,wanted)
  end)
  sock:close(); if not ok then error(result,0) end; return result
 end
 local result;if controlled then local deadline=tonumber(absolute);need(deadline and deadline>now() and deadline<=now()+8.1,'TIMEOUT');result=get(controlPath,false,deadline,method,body,expected);if expected==204 then result='{"status":204}' end elseif trafficStream then result=get('/traffic',true,now()+125) else result=M.run(kind,{now=now,get=get}) end;secret=nil;return result
 end
 local ok,result=pcall(collect);fd:close();if not ok then error(result,0) end;return result
end
if ...=='lecco.mihomo' then return M end
local kind=arg[1];local schema=kind=='traffic' and 'LECCO-TRAFFIC-1' or 'LECCO-MIHOMO-1'
local ok,value=pcall(M.production,kind,arg[2],arg[3],arg[4])
if not ok then local code=tostring(value);if not ({AUTH=true,BINDING=true,CORE_UNAVAILABLE=true,TIMEOUT=true,LIMIT=true,SCHEMA=true,PERMISSION=true,CONFIG=true,TRANSPORT=true,UPSTREAM=true,STATE=true,BUSY=true,BUSY_LOCK=true,RATE_LIMIT=true})[code] then code='UNAVAILABLE' end;value='{"error":{"code":"'..code..'"}}' end
print(value)
