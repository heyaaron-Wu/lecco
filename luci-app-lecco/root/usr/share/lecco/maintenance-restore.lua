-- Local maintenance importer. A hard link provides create-only publication.
local nixio = require 'nixio'
local fs = require 'nixio.fs'
local paths = {
  ledger={'/etc/lecco-usage','ledger.0',393216},
  history={'/etc/lecco-precision','history.json',196608},
  eventArchive={'/etc/lecco-precision','event-history-v1-backup.json',196608},
  qualityHistory={'/etc/lecco-precision','quality.json',196608}
}
local path = assert(paths[arg[1]],'destination')
local dir, name, cap = path[1], path[2], path[3]
local dest, temp = dir..'/'..name, dir..'/.restore-'..name
local st = fs.lstat(dir)
assert(st and st.type=='dir' and st.uid==0 and st.gid==0 and st.modedec==700,'directory')
local value = io.stdin:read(cap+1)
assert(value and #value>0 and #value<=cap,'size')
assert(not fs.lstat(dest) and not fs.lstat(temp),'conflict')
local folder=assert(nixio.open(dir,'r'))
local parent=assert(nixio.open('/etc','r'))
local fp=assert(nixio.open(temp,nixio.open_flags('wronly','creat','excl'),'rw-------'))
local published=false
local ok, err=pcall(function()
  local at=1
  while at<=#value do
    local n=assert(fp:write(value:sub(at,at+4095)))
    assert(n>0,'short write');at=at+n
  end
  assert(fp:sync() and fp:close(),'file sync')
  assert(fs.link(temp,dest),'create only')
  published=true
  assert(fs.unlink(temp),'remove temporary link')
  assert(folder:sync() and parent:sync(),'directory sync')
end)
if not ok then
  pcall(function()fp:close()end)
  if published then fs.unlink(dest) end
  fs.unlink(temp)
  folder:sync()
end
folder:close();parent:close()
assert(ok,err)
