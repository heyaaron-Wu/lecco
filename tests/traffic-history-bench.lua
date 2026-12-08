local baseline=dofile('/tmp/history-before.lua')
local candidate=dofile('/usr/share/lecco/traffic-history.lua')
local first,last=baseline.new(),candidate.new()
for seq=1,1000 do
 local at=seq*1000+(seq>450 and 300001 or 0)
 assert(baseline.push(first,seq,at,seq*5,seq*11))
 assert(candidate.push(last,seq,at,seq*5,seq*11))
 assert(baseline.encode(first)==candidate.encode(last))
end
local raw=baseline.encode(first)
for _,input in ipairs({'','1','1\n','2\n','1\n1,0,0,0\n1,1,1,1\n',
 '1\n1,3,0,0\n2,2,1,1\n','1\n01,0,0,0\n','1\n1,1,1,1000000000001\n',
 '1\n1,1,1,1\n2,300001,0,0\n3,300002,2,3\n','1\n'..string.rep('x',49152)}) do
 local a,err1=baseline.decode(input)
 local b,err2=candidate.decode(input)
 assert(err1==err2 and (a==nil)==(b==nil))
 if a then assert(baseline.encode(a)==candidate.encode(b) and a.lastSequence==b.lastSequence) end
end
local flat={ '1' }
for seq=1,601 do flat[seq+1]=seq..',0,0,0' end
local capped=table.concat(flat,'\n',1,601)..'\n'
assert(#candidate.decode(capped).samples==600)
assert(not baseline.decode(table.concat(flat,'\n')..'\n'))
assert(not candidate.decode(table.concat(flat,'\n')..'\n'))
last.samples[1].up=1000000000000
first.samples[1].up=1000000000000
assert(baseline.encode(first)==candidate.encode(last))
last.samples[1].up=-1
assert(not pcall(candidate.encode,last))
last.samples[1].up=0
last.samples[2].sequence=last.samples[1].sequence
assert(not pcall(candidate.encode,last))
local function bench(m)
 collectgarbage('collect')
 local startingHeap=collectgarbage('count')
 local h=assert(m.decode(raw))
 local start=os.clock()
 for seq=1001,1300 do
  assert(m.push(h,seq,seq*1000+300001,seq*5,seq*11))
  m.encode(h)
 end
 local encodeMs=(os.clock()-start)*1000
 collectgarbage('collect')
 local heapKiB=collectgarbage('count')-startingHeap
 start=os.clock()
 for _=1,160 do
  local decoded=assert(m.decode(raw))
  assert(decoded.lastSequence==1000 and #decoded.samples==301)
 end
 local decodeMs=(os.clock()-start)*1000
 return encodeMs,decodeMs,heapKiB
end
local eb,db,hb=bench(baseline)
local ec,dc,hc=bench(candidate)
assert(eb>0 and db>0 and ec>0 and dc>0)
print(string.format('HISTORY_BENCH:{"baseline":{"encodeRollingCpuMs":%.3f,"decodeCpuMs":%.3f,"liveLuaKiB":%.3f},"candidate":{"encodeRollingCpuMs":%.3f,"decodeCpuMs":%.3f,"liveLuaKiB":%.3f},"encodeIterations":300,"decodeIterations":160,"samplesPerWindow":301,"equivalence":"PASS"}',eb,db,hb,ec,dc,hc))
