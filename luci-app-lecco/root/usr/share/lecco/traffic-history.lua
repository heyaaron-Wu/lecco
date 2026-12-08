-- Bounded, device-local traffic history.  Numeric samples only; no raw
-- responses, credentials, or proxy metadata are persisted.
package.path='/usr/share/?.lua;'..package.path
local n=require'nixio';local fs=require'nixio.fs'
local M={}
local DIR='/tmp/lecco-traffic-v116';local FILE=DIR..'/history';local CAP=600;local TTL=300000;local MAX=1000000000000
-- Committed rows retain their identity while in the producer's rolling window.
-- Weak keys let pruned rows and their encodings be collected together.
local encodedRows=setmetatable({}, {__mode='k'})

local function fail(code) error(code or 'STATE',0) end
local function integer(v)
 if type(v)=='number' then if v<0 or v>MAX or v~=math.floor(v) then fail('STATE') end;return v end
 if type(v)~='string' or not v:match('^%d+$') or (#v>1 and v:sub(1,1)=='0') then fail('STATE') end
 local x=tonumber(v);if not x or x<0 or x>MAX or x~=math.floor(x) then fail('STATE') end;return x
end
local function uptime()
 local f=io.open('/proc/uptime','r');if not f then fail('STATE') end
 local s=f:read('*l');f:close();local x=s and tonumber(s:match('^([%d.]+)'));if not x then fail('STATE') end
 return math.floor(x*1000)
end
local function dir()
 local s=fs.lstat(DIR)
 if not s then fs.mkdir(DIR,'rwx------');s=fs.lstat(DIR) end
 if not s or s.type~='dir' or s.uid~=0 or s.gid~=0 or s.modedec~=700 then fail('STATE') end
end
local function leaf(path,allowMissing)
 local s;for i=1,4 do s=fs.lstat(path);if not s then if allowMissing then return nil end;fail('STATE')end;if s.type~='reg' or s.uid~=0 or s.gid~=0 or s.modedec~=600 or s.size>49152 then fail('STATE')end;if s.nlink~=0 then break end end
 if s.type~='reg' or s.uid~=0 or s.gid~=0 or s.modedec~=600 or s.nlink~=1 or s.size>49152 then fail('STATE') end
 return s
end
local function valid(v)
 return type(v)=='number' and v>=0 and v<=MAX and v==math.floor(v)
end
local function prune(h,at)
 local samples=h.samples
 local count=#samples
 local first=math.max(1,count-CAP+1)
 while first<=count and at-samples[first].uptimeMs>TTL do first=first+1 end
 if first==1 then return end
 local kept=count-first+1
 for i=1,kept do samples[i]=samples[i+first-1] end
 for i=kept+1,count do samples[i]=nil end
end
function M.new()
 return {samples={},capacity=CAP,windowMs=TTL,lastSequence=nil}
end
local function append(h,seq,at,up,down)
 seq=integer(seq);at=integer(at);up=integer(up);down=integer(down)
 if h.lastSequence and seq<=h.lastSequence then fail(seq==h.lastSequence and 'DUPLICATE' or 'STATE') end
 if #h.samples>0 and at<h.samples[#h.samples].uptimeMs then fail('STATE') end
 h.samples[#h.samples+1]={sequence=seq,uptimeMs=at,up=up,down=down}
 h.lastSequence=seq
 return at
end
function M.push(h,seq,at,up,down)
 if type(h)~='table' or type(h.samples)~='table' then return false,'STATE' end
 local ok,err=pcall(function()prune(h,append(h,seq,at,up,down))end)
 if not ok then return false,err end
 return true
end
function M.encode(h)
 if type(h)~='table' or type(h.samples)~='table' then fail('STATE') end
 if #h.samples>CAP then fail('STATE')end;local lines={'1'};local prev=nil
 for _,v in ipairs(h.samples) do
  local seq,at,up,down=v.sequence,v.uptimeMs,v.up,v.down
  if not(valid(seq) and valid(at) and valid(up) and valid(down)) then fail('STATE') end
  if prev and (v.sequence<=prev.sequence or v.uptimeMs<prev.uptimeMs) then fail('STATE') end
  local row=encodedRows[v]
  if not row or row[1]~=seq or row[2]~=at or row[3]~=up or row[4]~=down then
   row={seq,at,up,down,string.format('%.0f,%.0f,%.0f,%.0f',seq,at,up,down)}
   encodedRows[v]=row
  end
  lines[#lines+1]=row[5]
  prev=v
 end
 local raw=table.concat(lines,'\n')..'\n';if #raw>49152 then fail('STATE') end;return raw
end
function M.decode(raw)
 if type(raw)~='string' or #raw>49152 then return nil,'STATE' end
 local h=M.new();local count=0;local lastAt
 for line in raw:gmatch('([^\n]*)\n') do
  count=count+1;if count>CAP+1 then return nil,'STATE'end;if count==1 then if line~='1' then return nil,'STATE' end else
   local a,b,c,d=line:match('^(%d+),(%d+),(%d+),(%d+)$');if not a then return nil,'STATE' end
   local ok,at=pcall(append,h,a,b,c,d);if not ok then return nil,at end
   lastAt=at
  end
 end
 if count<1 or raw:sub(-1)~='\n' then return nil,'STATE' end
 if lastAt then prune(h,lastAt) end
 return h
end
function M.read()
 dir();for attempt=1,4 do
  local before=leaf(FILE,true);if not before then return M.new() end
  local f=n.open(FILE,'r');if not f then return nil,'STATE' end
  local held=f:stat();if held and held.ino==before.ino and held.dev==before.dev and held.nlink==1 and held.uid==0 and held.gid==0 and held.modedec==600 and held.size<=49152 then
   local raw='';while true do local p=f:read(4097);if not p or #p==0 then break end;raw=raw..p;if #raw>49152 then f:close();return nil,'STATE' end end
   f:close();local after=leaf(FILE,true);if #raw~=held.size then return nil,'STATE'end;if after and after.ino==before.ino and after.dev==before.dev then return M.decode(raw) end
  else f:close() end
 end
 return nil,'STATE'
end
function M.load()
 local h,e=M.read();if not h then return nil,e end
 -- A worker may resume after a long idle interval.  Re-prune against the
 -- current device uptime so the consumer never receives >5-minute history.
 local at=uptime();prune(h,at);return h
end
function M.save(h)
 dir();local raw=M.encode(h);local tmp=FILE..'.'..n.getpid()..'.'..uptime()..'.new';if fs.lstat(tmp) then fail('STATE') end
 local f=n.open(tmp,n.open_flags('wronly','creat','excl'),'rw-------');if not f then fail('STATE') end
 local ok,err=pcall(function()local i=0;while i<#raw do local k=f:write(raw:sub(i+1));if not k or k<=0 then fail('STATE') end;i=i+k end;f:close();f=nil;local s=leaf(tmp,false);if not s or s.nlink~=1 then fail('STATE') end;local old=leaf(FILE,true);if old and old.nlink~=1 then fail('STATE') end;if not fs.rename(tmp,FILE) then fail('STATE') end;local done=leaf(FILE,false);if not done then fail('STATE') end end)
 if f then f:close() end;if not ok then if fs.lstat(tmp) then pcall(fs.unlink,tmp) end;return false,err end
 return true
end
M.constants={capacity=CAP,windowMs=TTL,maxValue=MAX,path=FILE}
return M
