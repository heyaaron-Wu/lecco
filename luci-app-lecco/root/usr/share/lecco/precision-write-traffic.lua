-- The authenticated LuCI operation owns the exclusive settings lock.
local nixio = require 'nixio'
local fs = require 'nixio.fs'
local dir = '/etc/lecco-precision-traffic'
local raw = io.stdin:read(4097)
assert(raw and #raw > 0 and #raw <= 4096, 'size')
local stat = fs.lstat(dir)
assert(stat and stat.type == 'dir' and stat.uid == 0 and stat.gid == 0 and stat.modedec == 700, 'directory')
local function safe(file)
  local s = fs.lstat(file)
  return s == nil or (s.type == 'reg' and s.uid == 0 and s.gid == 0 and s.modedec == 600 and s.nlink == 1)
end
local temp, dest = dir..'/.settings.new', dir..'/settings.json'
assert(safe(temp) and safe(dest), 'identity')
if fs.lstat(temp) then assert(fs.unlink(temp), 'temporary file') end
local file = assert(nixio.open(temp, nixio.open_flags('wronly','creat','excl'), 'rw-------'))
local offset = 1
while offset <= #raw do
  local written = assert(file:write(raw:sub(offset)))
  assert(written > 0, 'short write')
  offset = offset + written
end
assert(file:sync() and file:close(), 'file sync')
assert(fs.rename(temp,dest), 'rename')
for _, path in ipairs({dir, '/etc'}) do
  local folder = assert(nixio.open(path, 'r'))
  assert(folder:sync() and folder:close(), 'directory sync')
end
