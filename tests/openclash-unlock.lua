local unlock=assert(loadfile('/usr/share/lecco/openclash-unlock.lua'))('lecco.openclash-unlock')
local function check(name,pass)
 assert(pass,name)
 print('PASS '..name)
end
local row='2026-12-07 11:41:53 HBO Max Group:【示例组】unlock node auto selected failed, no node available, rolled back to the【示例 01F】'
local testing='2026-12-07 11:42:53 HBO Max Group:【非写入目标 ➟ 节点】test started'
local secret='2026-12-07 11:43:53 HBO Max Group:【https://example.com/?token=secret】unlock node auto selected successfully, the current selected is【secret】'
local config={stream_auto_select='1',stream_auto_select_interval='10',stream_auto_select_hbo_max='1',
 stream_auto_select_group_key_hbo_max='HBO|HBO Max',stream_auto_select_disney='1'}
local observed=unlock.project(config,table.concat({row,row,testing,secret},'\n'))
check('deduplicated exact source log',#observed.events==1)
check('rollback source and group retained',observed.events[1].source=='OPENCLASH_UNLOCK_LOG' and observed.events[1].group=='示例组')
check('reported target and result preserved',observed.events[1].target=='示例 01F' and observed.events[1].result=='ROLLBACK_REPORTED')
check('a log does not claim HTTP acknowledgement',observed.events[1].writeAcknowledged==false)
check('settings and actual observed target are separate',observed.intervalMinutes==10 and observed.enabled and
 #observed.checks==2 and observed.checks[1].target==nil and observed.checks[2].target=='示例组')
check('missing settings remain unavailable',unlock.project(nil,row).state=='UNAVAILABLE')
check('invalid interval is not guessed',unlock.project({stream_auto_select_interval='not a number'},'').intervalMinutes==nil)
check('incomplete log yields no target',#unlock.project(config,testing).events==0)
local repeated={}
for i=1,30 do repeated[i]=row:gsub('11:41:53',string.format('11:41:%02d',i)) end
local limited=unlock.project(config,table.concat(repeated,'\n'))
check('log is newest first and has at most 16 rows',#limited.events==16 and limited.events[1].time=='2026-12-07 11:41:30')
check('oversize logs are ignored',#unlock.project(config,row..string.rep('a',65536)).events==0)
print('UNLOCK_NATIVE_PASS')

