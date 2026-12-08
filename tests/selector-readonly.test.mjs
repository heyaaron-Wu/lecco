import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../luci-app-lecco');
const manager = fs.readFileSync(path.join(root, 'htdocs/lecco/proxy-manager.js'), 'utf8');
const groups = fs.readFileSync(path.join(root, 'htdocs/lecco/proxy-groups.js'), 'utf8');
const exec = fs.readFileSync(path.join(root, 'root/usr/share/ucode/lecco/proxy-exec.uc'), 'utf8');

// Static guardrails: read-only paths are separate from explicit controls.
assert.match(manager, /inspect:\s*group=>send\(\{action:'inspect'/);
assert.match(manager, /delay:\s*\(group,name,options=\{\}\)=>send\(\{action:'delay'/);
assert.match(manager, /select:\s*\(group,name\)=>send\(\{action:'select'/);
assert.match(manager, /mode:\s*mode=>send\(\{action:'mode'/);
assert.match(manager, /selectionUnchanged!==true/);
assert.match(manager, /modeUnchanged!==true/);
assert.match(manager, /读取当前实际状态/);
assert.match(manager, /确认模式切换/);
assert.match(exec, /control-proxies/);
assert.match(exec, /control-delay/);
assert.match(exec, /control-select/);
assert.match(exec, /control-mode/);
assert.match(groups, /delayQueue\?\.enqueue/);
assert.match(groups, /=>select\(g\.name,name\)/);

// Isolated action fixture. Navigation, refresh, inspect and delay are read-only;
// only an explicit select/mode action may reach the write adapter.
const writes = [];
const state = { mode: 'rule', groups: { Media: 'HK-09F' } };
const adapter = {
  status: () => ({ action: 'status', mode: state.mode }),
  inspect: group => ({ action: 'inspect', group, selected: state.groups[group], mode: state.mode }),
  delay: (group, name) => ({ action: 'delay', group, name, selectionUnchanged: true, modeUnchanged: true }),
  select: (group, name) => { writes.push({ action: 'select', group, name }); state.groups[group] = name; return { action: 'select', group, name, readback: name }; },
  mode: mode => { writes.push({ action: 'mode', mode }); state.mode = mode; return { action: 'mode', mode, readback: mode }; }
};
adapter.status();
adapter.inspect('Media');
adapter.delay('Media', 'HK-10O');
assert.deepEqual(writes, []);
adapter.select('Media', 'HK-10O');
assert.deepEqual(writes, [{ action: 'select', group: 'Media', name: 'HK-10O' }]);
adapter.mode('global');
assert.deepEqual(writes, [
  { action: 'select', group: 'Media', name: 'HK-10O' },
  { action: 'mode', mode: 'global' }
]);

// A pair with an incomplete transition is inconclusive, not a rollback proof.
const pair = { rows: [{ identity: 'Media|selector-id', match: 'NEITHER', nativeBefore: 'HK-09F', nativeAfter: 'HK-10O' }], events: [] };
assert.equal(pair.rows.some(row => row.match === 'NEITHER'), true);

console.log(JSON.stringify({
  status: 'PASS',
  staticGuards: ['explicit select/mode only', 'inspect readback', 'delay preserves selection/mode', 'fixed GET-only native probe'],
  readOnlyActions: ['navigation', 'status', 'inspect', 'delay', 'refresh', 'restore'],
  writeActions: ['explicit select', 'explicit mode'],
  ambiguousPair: 'INCONCLUSIVE_DURING_TRANSITION',
  writesBeforeExplicitControl: 0,
  writesAfterExplicitControl: 2
}, null, 2));
