-- Invoked only by the local collector, with a fixed slot and bounded stdin.
local nixio = require 'nixio'
local fs = require 'nixio.fs'
local base = '/etc/lecco-usage'
local slot = arg[1]
assert(slot == '0' or slot == '1', 'slot')
local raw = io.stdin:read(393217)
assert(raw and #raw <= 393216 and #raw > 9,'size')
local function private(st, kind, mode)
  return st and st.type == kind and st.uid == 0 and st.gid == 0 and st.modedec == mode
end
assert(private(fs.lstat(base),'dir',700),'directory')
local target = base..'/ledger.'..slot
local temp = base..'/.checkpoint'
local function valid(path)
  local st = fs.lstat(path)
  return st == nil or (private(st,'reg',600) and st.nlink == 1)
end
assert(valid(target) and valid(temp),'identity')
if fs.lstat(temp) then assert(fs.unlink(temp),'stale temporary file') end
local directory = assert(nixio.open(base,'r'))
local parent = assert(nixio.open('/etc','r'))
local f = assert(nixio.open(temp,nixio.open_flags('wronly','creat','excl'),'rw-------'))
local at = 1
while at <= #raw do
  local n = assert(f:write(raw:sub(at,at+4095)))
  assert(n > 0,'short write')
  at = at + n
end
assert(f:sync(),'file sync')
assert(f:close(),'close')
assert(fs.rename(temp,target),'rename')
assert(directory:sync(),'directory sync')
assert(directory:close(),'directory close')
assert(parent:sync(),'parent sync')
assert(parent:close(),'parent close')
