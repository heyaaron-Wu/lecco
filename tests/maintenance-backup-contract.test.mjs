import assert from 'node:assert/strict';
import test from 'node:test';
import {parseMaintenanceBackup,validateFavorites,exportATFavorites,restoreATFavorites} from '../luci-app-lecco/htdocs/lecco/maintenance-backup.js';
const current={format:'LECCO-MAINTENANCE-BACKUP-1',version:1,createdAt:1796351000,sections:{}};
test('accepts independently versioned browser sections',()=>{
 const payload={...current,sections:{favorites:[{id:'csq',label:'信号'}]}};
 assert.deepEqual(parseMaintenanceBackup(JSON.stringify(payload)),payload);
});
test('rejects unknown versions, fields, commands and duplicate favorites',()=>{
 assert.throws(()=>parseMaintenanceBackup(JSON.stringify({...current,version:2,sections:{favorites:[]}})),/SCHEMA/);
 assert.throws(()=>parseMaintenanceBackup(JSON.stringify({...current,sections:{cookie:'value'}})),/SCHEMA/);
 assert.throws(()=>validateFavorites([{id:'freeform',label:''}]),/SCHEMA/);
 assert.throws(()=>validateFavorites([{id:'csq',label:''},{id:'csq',label:''}]),/SCHEMA/);
});

const oldKey='lecco.cellular.at-workspace.v1', customKey='lecco.cellular.at-custom.v1';
const shortcut={command:'AT+VENDORINFO?',label:'设备能力',category:'排障'};
const preset={command:'AT+CSQ',label:'信号',category:'无线'};
const archive={version:2,items:[shortcut,preset]};
function browserStorage(initial=[],fail=null){
 const state=new Map(initial);
 return {getItem:key=>state.get(key)??null,setItem(key,value){
  if(key===fail)throw Error('QUOTA');
  state.set(key,value);
 },removeItem:key=>state.delete(key),snapshot:()=>Object.fromEntries(state)};
}
test('custom backup round-trip preserves names, categories, order and target histories',()=>{
 const storage=browserStorage([[oldKey,JSON.stringify({version:1,favorites:[],history:['cops','cops']})],
  [customKey,JSON.stringify({version:1,favorites:[],history:['AT+CGMI','AT+VENDORINFO?']})]]);
 assert.deepEqual(parseMaintenanceBackup(JSON.stringify({...current,sections:{favorites:archive}})).sections.favorites,archive);
 restoreATFavorites(storage,archive);
 assert.deepEqual(exportATFavorites(storage),archive);
 assert.deepEqual(JSON.parse(storage.getItem(oldKey)).history,['cops','cops']);
 assert.deepEqual(JSON.parse(storage.getItem(customKey)).history,['AT+CGMI','AT+VENDORINFO?']);
 restoreATFavorites(storage,[{id:'cgmi',label:'制造商'}]);
 assert.deepEqual(exportATFavorites(storage).items,[shortcut,preset,{command:'AT+CGMI',label:'制造商',category:''}]);
});
test('backup rejects commands excluded from persistence and respects target conflicts',()=>{
 const storage=browserStorage();
 for(const command of ['AT+CCID','AT+SECRET=123','AT+CSQ;AT','at+csq']){
  assert.throws(()=>restoreATFavorites(storage,{version:2,items:[{...shortcut,command}]}),/SCHEMA/);
 }
 restoreATFavorites(storage,archive);
 const original=storage.snapshot();
 assert.throws(()=>restoreATFavorites(storage,{version:2,items:[{...preset,category:'替换'}]}),/CONFLICT/);
 assert.deepEqual(storage.snapshot(),original);
});
test('write failure or invalid storage leaves originals intact',()=>{
 const original=[[oldKey,JSON.stringify({version:1,favorites:[{id:'cops',label:'运营商'}],history:[]})]];
 const storage=browserStorage(original,customKey);
 assert.throws(()=>restoreATFavorites(storage,archive),/QUOTA/);
 assert.deepEqual(storage.snapshot(),Object.fromEntries(original));
 const future=browserStorage([[customKey,'{"version":3}']]);
 assert.throws(()=>restoreATFavorites(future,archive),/SCHEMA/);
 assert.deepEqual(future.snapshot(),{[customKey]:'{"version":3}'});
 const corrupt=browserStorage([[customKey,'{"version":1,"favorites":"wrong"}']]);
 assert.throws(()=>restoreATFavorites(corrupt,archive),/SCHEMA/);
 assert.deepEqual(corrupt.snapshot(),{[customKey]:'{"version":1,"favorites":"wrong"}'});
});
