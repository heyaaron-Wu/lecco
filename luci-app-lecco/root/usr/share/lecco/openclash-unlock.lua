-- OpenClash configuration and selected log fields. Never loads the unlock script.
local M = {}

local services = {
 {"netflix","Netflix"}, {"disney","Disney Plus"}, {"hbo_max","HBO Max"},
 {"ytb","YouTube Premium"}, {"tvb_anywhere","TVB Anywhere+"}, {"prime_video","Amazon Prime Video"},
 {"dazn","DAZN"}, {"paramount_plus","Paramount Plus"}, {"discovery_plus","Discovery Plus"},
 {"bilibili","Bilibili"}, {"google_not_cn","Google"}, {"openai","OpenAI"},
}
local log_limit = 65536
local event_limit = 16

local function label(s)
 if type(s)~="string" or #s==0 or #s>96 or s:find("[%z\1-\31\127?=&@]") or
    s:find("://",1,true) or s:find(string.rep("%x",32)) or s:find(string.rep("%d",12)) then return nil end
 return s
end

local templates = {
 {"unlock node auto selected failed, no node available, rolled back to the", "ROLLBACK_REPORTED"},
 {"unlock node auto selected failed, no node match the regex, rolled back to other full support node", "REGION_FALLBACK_REPORTED"},
 {"unlock node auto selected successfully, no node match the old region, rolled back to other full support node", "REGION_FALLBACK_REPORTED"},
 {"unlock node auto selected successfully, the current selected is", "SELECTION_REPORTED"},
}
local function parse_line(line)
 if #line>512 then return nil end
 local stamp,rest=line:match("^(%d%d%d%d%-%d%d%-%d%d %d%d:%d%d:%d%d) (.+)$")
 if not stamp then return nil end
 for _,service in ipairs(services) do
  local prefix=service[2].." Group:【"
  if rest:sub(1,#prefix)==prefix then
   local stop=rest:find("】",#prefix+1,true)
   local group=stop and label(rest:sub(#prefix+1,stop-1))
   if not group then return nil end
   local phrase=rest:sub(stop+#"】")
   for _,template in ipairs(templates) do
    if phrase:sub(1,#template[1])==template[1] then
     local output=phrase:sub(#template[1]+1)
     local finish=output:find("】",#"【"+1,true)
     local target=output:sub(1,#"【")=="【" and finish and label(output:sub(#"【"+1,finish-1)) or nil
     return {time=stamp,service=service[2],group=group,target=target,result=template[2],
       source="OPENCLASH_UNLOCK_LOG",writeAcknowledged=false}
    end
   end
   -- Group: alone can describe a test or its observed path. It cannot prove a control target.
   return nil
  end
 end
end

function M.project(config, log)
 if type(config)~="table" then return {state="UNAVAILABLE"} end
 local enabled=config.stream_auto_select=="1"
 local interval=tonumber(config.stream_auto_select_interval or "30")
 if not interval or interval<1 or interval>1440 or interval%1~=0 then interval=nil end
 local events,seen,targets={},{},{}
 if type(log)=="string" and #log<=log_limit then
  for line in log:gmatch("([^\r\n]+)") do
   local event=parse_line(line)
   if event then
    local key=table.concat({event.time,event.service,event.group,event.target or "",event.result},"\n")
    if not seen[key] then
     seen[key]=true
     events[#events+1]=event
     targets[event.service]={group=event.group,time=event.time}
     if #events>event_limit then table.remove(events,1) end
    end
   end
  end
 end
 local checks={}
 for _,service in ipairs(services) do
  local key,name=service[1],service[2]
  if config["stream_auto_select_"..key]=="1" or targets[name] then
   local current=targets[name]
   checks[#checks+1]={service=name,enabled=config["stream_auto_select_"..key]=="1",
     target=current and current.group,targetTime=current and current.time,
     configuredMatcher=type(config["stream_auto_select_group_key_"..key])=="string" and config["stream_auto_select_group_key_"..key]~=""}
  end
 end
 for i=1,math.floor(#events/2) do events[i],events[#events-i+1]=events[#events-i+1],events[i] end
 return {state="AVAILABLE",enabled=enabled,intervalMinutes=interval,
  expandGroups=config.stream_auto_select_expand_group=="1",checks=checks,events=events,
  logAvailable=type(log)=="string"}
end

local function log_tail(fs)
 local path="/tmp/openclash.log"
 local meta=fs.lstat(path)
 if not meta or meta.type~="reg" or meta.uid~=0 or meta.nlink~=1 then return nil end
 local file=io.open(path,"rb")
 if not file then return nil end
 local start=math.max(0,meta.size-log_limit)
 if not file:seek("set",start) then file:close();return nil end
 local text=file:read(log_limit)
 file:close()
 local after=fs.lstat(path)
 if not after or after.ino~=meta.ino or after.dev~=meta.dev then return nil end
 if start>0 and text then text=text:match("^[^\n]*\n(.*)$") end
 return text or ""
end

local function current_config()
 -- One fixed local UCI read. Unrelated options are discarded before projection.
 local reader=io.popen("/sbin/uci -q show openclash.config 2>/dev/null","r")
 if not reader then return nil end
 local raw=reader:read(32769)
 reader:close()
 if not raw or #raw>32768 or not raw:match("^openclash%.config=[^\n]+\n") then return nil end
 local config={}
 for line in raw:gmatch("[^\r\n]+") do
  local key,value=line:match("^openclash%.config%.(stream_auto_select[%w_]*)='(.*)'$")
  if key and #value<=244 then config[key]=value end
 end
 return config
end

if ...=="lecco.openclash-unlock" then return M end
local ok,packet=pcall(function()
 return M.project(current_config(),log_tail(require "nixio.fs"))
end)
print(require("luci.jsonc").stringify(ok and packet or {state="UNAVAILABLE"}))

