-- Shared bounded HTTP parser for independent device-local adapters.
local M={}
local function need(v,code) if not v then error(code or 'SCHEMA',0) end end
function M.read_http(read, streaming, expected)
 local buf,total='',0
 local function more()
  local v=read(); need(type(v)=='string' and #v>0,'TRANSPORT'); total=total+#v; need(total<=524288,'LIMIT'); buf=buf..v
 end
 local pos=buf:find('\r\n\r\n',1,true)
 while not pos do
  need(#buf<8192,'LIMIT')
  more()
  pos=buf:find('\r\n\r\n',1,true)
 end
 need(pos+3<=8192,'LIMIT')
 local head=buf:sub(1,pos-1); buf=buf:sub(pos+4)
 local status=head:match('^HTTP/1%.[01] (%d%d%d) '); need(status~=nil,'TRANSPORT')
 if status=='401' or status=='403' then error('AUTH',0) end
 if expected=='diagnostics' and (status=='400' or status=='404' or status=='405' or status=='501') then error('BRIDGE_REJECTED',0) end
 if expected=='diagnostics' and (status=='400' or status=='404' or status=='405' or status=='501') then error('BRIDGE_REJECTED',0) end
 if expected==204 then need(status=='204' and #buf==0,'UPSTREAM');need(not head:lower():find('transfer%-encoding:'),'TRANSPORT');local size=head:lower():match('content%-length:%s*(%d+)');need(not size or tonumber(size)==0,'TRANSPORT');return '' end
 need(status=='200','UPSTREAM')
 local headers={}
 for line in head:gmatch('[^\r\n]+') do
  if not line:match('^HTTP/') then local k,v=line:match('^([%w%-]+):%s*(.-)%s*$'); need(k~=nil,'TRANSPORT'); k=k:lower(); need(headers[k]==nil,'TRANSPORT'); headers[k]=v end
 end
 need(not headers['content-encoding'],'TRANSPORT')
 local body=''
 if headers['transfer-encoding'] then
  need(headers['transfer-encoding']:lower()=='chunked' and not headers['content-length'],'TRANSPORT')
  local parts,body_size={},0
  while true do
   while not buf:find('\r\n',1,true) do more() end
   local e=buf:find('\r\n',1,true); local hex=buf:sub(1,e-1); need(hex:match('^[0-9a-fA-F]+$') and #hex<=8,'TRANSPORT')
   local size=tonumber(hex,16); buf=buf:sub(e+2)
   if size==0 then break end
   body_size=body_size+size;need(body_size<=524288,'LIMIT')
   while #buf<size+2 do more() end
   need(buf:sub(size+1,size+2)=='\r\n','TRANSPORT')
   local part=buf:sub(1,size);buf=buf:sub(size+3)
   if streaming then
    local line_end=part:find('\n',1,true)
    if line_end then
     parts[#parts+1]=part:sub(1,line_end-1)
     local line=table.concat(parts)
     return #line>0 and line or nil
    end
   end
   parts[#parts+1]=part
  end
  body=table.concat(parts)
 elseif headers['content-length'] then
  need(headers['content-length']:match('^%d+$'),'TRANSPORT');local size=tonumber(headers['content-length']);need(size<=524288,'LIMIT')
  while #buf<size do more() end; body=buf:sub(1,size)
 else
  need(streaming,'TRANSPORT');while not buf:find('\n',1,true) do more() end;body=buf:match('^([^\n]+)')
 end
 need(#body<=524288,'LIMIT'); return streaming and (body:match('^([^\n]+)') or body) or body
end
function M.quote(s)return '"'..s:gsub('[%z\1-\31\\"]',function(c)return string.format('\\u%04x',string.byte(c))end)..'"' end
return M
