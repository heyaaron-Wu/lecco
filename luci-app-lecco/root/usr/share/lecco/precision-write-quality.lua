-- Closed destination set. Callers own independent per-file writer locks.
local nixio = require 'nixio'
local fs = require 'nixio.fs'
local dir = '/etc/lecco-precision'
local allowed = {history=true, quality=true, ['quality-settings']=true, ['event-history-v1-backup']=true}
assert(allowed[arg[1]], 'destination')
local raw = io.stdin:read(196609)
assert(raw and #raw > 0 and #raw <= 196608, 'size')
local st = fs.lstat(dir)
assert(st and st.type == 'dir' and st.uid == 0 and st.gid == 0 and st.modedec == 700, 'directory')
local dest = dir..'/'..arg[1]..'.json'
local tmp = dest..'.new'
local function valid(path)
  local record = fs.lstat(path)
  return not record or (record.type == 'reg' and record.uid == 0 and record.gid == 0 and record.modedec == 600 and record.nlink == 1)
end
assert(valid(dest) and valid(tmp), 'identity')
if fs.lstat(tmp) then assert(fs.unlink(tmp), 'temporary file') end
local fd = assert(nixio.open(tmp,nixio.open_flags('wronly','creat','excl'),'rw-------'))
local i = 1
while i <= #raw do
  local n = assert(fd:write(raw:sub(i,i+4095)))
  assert(n > 0, 'short write')
  i = i + n
end
assert(fd:sync() and fd:close(), 'file sync')
assert(fs.rename(tmp,dest), 'rename')
for _, folder in ipairs({dir,'/etc'}) do
  local meta = assert(nixio.open(folder,'r'))
  assert(meta:sync() and meta:close(), 'directory sync')
end
