import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const candidateRoot = path.resolve(process.argv[3] ?? path.join(import.meta.dirname,'..'));
const baselineInput = process.argv[2] ?? process.env.LECCO_PREFERENCE_BASELINE;
const baselineRoot = baselineInput ? path.resolve(baselineInput) : null;
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'lecco-pref-gate-'));
async function loadSource(label, output) {
  const source = path.join(output, 'luci-app-lecco', 'htdocs', 'lecco');
  const destination = path.join(temp, label);
  await fs.cp(source, destination, { recursive: true });
  await fs.writeFile(path.join(destination, 'package.json'), '{"type":"module"}');
  const load = async name => import(pathToFileURL(path.join(destination, name + '.js')).href);
  return {
    storage: await load('preference-storage'),
    transfer: await load('preference-transfer'),
    groups: await load('group-layout'),
    selector: await load('selector-summary')
  };
}
const base = baselineRoot ? await loadSource('baseline', baselineRoot) : null;
const candidate = await loadSource('candidate', candidateRoot);
const { createPreferenceStorage, PREFERENCE_KEY } = candidate.storage;
const { buildPreferenceTransfer, parsePreferenceTransfer } = candidate.transfer;
const { describeGroupLayout, orderedGroupDescriptors } = candidate.groups;
const { summaryGroupIdentity, projectSelectorSummary } = candidate.selector;

class MemoryStorage {
  values = new Map();
  writes = [];
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); this.writes.push([key, String(value)]); }
}

const seed = {
  schema: 2, theme: 'dark',
  homeCards: { clash: false, cellular: true, first: 'cellular' },
  wan: { name: '上联', monitor: 'wan', showTechnical: false },
  proxyLayout: { order: ['u:Selector:11111111-1111-4111-8111-111111111111'], hidden: [] },
  cellularDisplay: { important: ['rsrp', 'arfcn'], showRadioDetails: false },
  reachabilityTargets: [
    { id: 'bilibili', preset: 'bilibili', name: '哔哩哔哩', region: '国内服务', url: 'https://s1.hdslb.com/bfs/static/jinkela/long/images/favicon.ico', mode: 'cors', hidden: true },
    { id: 'baidu', preset: 'baidu', name: '百度', region: '国内服务', url: 'https://www.baidu.com/favicon.ico', mode: 'cors', hidden: false },
    { id: 'github', preset: 'github', name: 'GitHub', region: '国际服务', url: 'https://github.githubassets.com/favicons/favicon.svg', mode: 'cors', hidden: false },
    { id: 'jsdelivr', preset: 'jsdelivr', name: 'jsDelivr', region: '国际服务', url: 'https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js', mode: 'cors', hidden: false }
  ],
  summarySelector: 'Manual',
  summarySelectorIdentity: '["stable identity"]',
  plugins: [{ name: 'Router', group: 'Admin', icon: 'R', url: 'https://router.example/', hidden: true, mode: 'external' }]
};

function test(name, run) {
  try { run(); console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}: ${error.message}`); process.exitCode = 1; }
}

test('same-origin read, refresh-equivalent construction has no storage writes', () => {
  const storage = new MemoryStorage();
  const raw = JSON.stringify(seed);
  storage.values.set(PREFERENCE_KEY, raw);
  const before = storage.writes.length;
  const store = createPreferenceStorage(storage);
  assert.equal(store.status, 'READY');
  assert.deepEqual(store.preferences.proxyLayout, seed.proxyLayout);
  assert.equal(storage.getItem(PREFERENCE_KEY), raw);
  assert.equal(storage.writes.length, before);
});

test('recharge is optional and an existing browser shortcut stays under user control', () => {
  const fresh = new MemoryStorage();
  assert.deepEqual(createPreferenceStorage(fresh).preferences.plugins, []);
  assert.equal(fresh.writes.length, 0);

  const storage = new MemoryStorage();
  const shortcut = { name: '运营商充值', group: '个人', icon: '充', url: 'https://portal.example/credits', hidden: true, mode: 'external' };
  const raw = JSON.stringify({ ...seed, plugins: [shortcut, ...seed.plugins] });
  storage.values.set(PREFERENCE_KEY, raw);
  const store = createPreferenceStorage(storage);
  assert.deepEqual(store.preferences.plugins, [shortcut, ...seed.plugins]);
  assert.equal(storage.getItem(PREFERENCE_KEY), raw);
  assert.equal(storage.writes.length, 0);
  store.preferences.theme = 'light';
  assert.equal(store.save(), true);
  assert.deepEqual(JSON.parse(storage.getItem(PREFERENCE_KEY)).plugins, [shortcut, ...seed.plugins]);
});

if (!base) console.log('SKIP archived cross-version preference replay (LECCO_PREFERENCE_BASELINE absent)');
if (base) test('baseline → candidate → baseline → candidate retains same-origin preference bytes on open', () => {
  const storage = new MemoryStorage();
  const before = JSON.stringify(seed); storage.values.set(PREFERENCE_KEY, before);
  const oldStore = base.storage.createPreferenceStorage(storage);
  assert.equal(oldStore.status, 'READY');
  const candidateStore = candidate.storage.createPreferenceStorage(storage);
  assert.deepEqual(candidateStore.preferences.homeCards, seed.homeCards);
  assert.deepEqual(candidateStore.preferences.proxyLayout, seed.proxyLayout);
  assert.equal(storage.getItem(PREFERENCE_KEY), before);
  const rollbackStore = base.storage.createPreferenceStorage(storage);
  assert.equal(rollbackStore.status, 'READY');
  assert.deepEqual(rollbackStore.preferences.plugins, seed.plugins);
  const repeatStore = candidate.storage.createPreferenceStorage(storage);
  assert.deepEqual(repeatStore.preferences.reachabilityTargets, seed.reachabilityTargets);
  assert.equal(storage.getItem(PREFERENCE_KEY), before);
});

test('normal save preserves unrelated preference groups and deterministic values', () => {
  const storage = new MemoryStorage();
  storage.values.set(PREFERENCE_KEY, JSON.stringify(seed));
  const store = createPreferenceStorage(storage);
  store.preferences.theme = 'light';
  assert.equal(store.save(), true);
  const saved = JSON.parse(storage.getItem(PREFERENCE_KEY));
  assert.equal(saved.theme, 'light');
  for (const key of ['homeCards', 'wan', 'proxyLayout', 'cellularDisplay', 'reachabilityTargets', 'summarySelector', 'summarySelectorIdentity', 'plugins'])
    assert.deepEqual(saved[key], seed[key], `${key} changed during unrelated save`);
});

for (const [label, raw] of [
  ['corrupt JSON', '{broken'], ['wrong root type', '[]'], ['unsupported future schema', JSON.stringify({ schema: 99, theme: 'light' })]
]) test(`${label} remains byte-for-byte intact on ordinary save`, () => {
  const storage = new MemoryStorage(); storage.values.set(PREFERENCE_KEY, raw);
  const store = createPreferenceStorage(storage);
  const before = storage.writes.length;
  assert.equal(store.save(), false);
  assert.equal(storage.getItem(PREFERENCE_KEY), raw);
  assert.equal(storage.writes.length, before);
});

test('legacy migration is explicit, preserves original recovery bytes, and removes only obsolete density', () => {
  const legacy = JSON.stringify({ theme: 'dark', density: 'compact', homeCards: seed.homeCards, plugins: seed.plugins });
  const storage = new MemoryStorage(); storage.values.set(PREFERENCE_KEY, legacy);
  const store = createPreferenceStorage(storage);
  assert.equal(store.status, 'LEGACY');
  assert.equal(storage.getItem(PREFERENCE_KEY), legacy, 'construction must not migrate');
  assert.equal(store.migrate(), true);
  assert.equal(JSON.parse(storage.getItem(PREFERENCE_KEY)).theme, 'dark');
  assert.equal(Object.hasOwn(JSON.parse(storage.getItem(PREFERENCE_KEY)), 'density'), false);
  assert.deepEqual(JSON.parse(storage.getItem(PREFERENCE_KEY + '.recovery-v1')), [legacy]);
});

test('explicit recovery reset keeps the invalid original before replacing it', () => {
  const raw = '{unrecoverable-but-preserved';
  const storage = new MemoryStorage(); storage.values.set(PREFERENCE_KEY, raw);
  const store = createPreferenceStorage(storage);
  assert.equal(store.status, 'INVALID');
  assert.equal(store.reset(), true);
  assert.deepEqual(JSON.parse(storage.getItem(PREFERENCE_KEY + '.recovery-v1')), [raw]);
  assert.equal(JSON.parse(storage.getItem(PREFERENCE_KEY)).schema, 2);
});

test('concurrent same-origin edit is detected and not overwritten', () => {
  const storage = new MemoryStorage(); storage.values.set(PREFERENCE_KEY, JSON.stringify(seed));
  const store = createPreferenceStorage(storage);
  const external = JSON.stringify({ ...seed, theme: 'light' });
  storage.values.set(PREFERENCE_KEY, external);
  store.preferences.theme = 'system';
  assert.equal(store.save(), false);
  assert.equal(storage.getItem(PREFERENCE_KEY), external);
  assert.equal(store.status, 'CONFLICT');
});

test('different origin has isolated storage; migration is explicit and credential-free', () => {
  const source = new MemoryStorage(); source.values.set(PREFERENCE_KEY, JSON.stringify(seed));
  const destination = new MemoryStorage();
  const exported = buildPreferenceTransfer(createPreferenceStorage(source).preferences);
  const packet = parsePreferenceTransfer(exported);
  assert.equal(destination.getItem(PREFERENCE_KEY), null, 'origins must not share localStorage');
  assert.equal(Object.hasOwn(packet, 'plugins'), false);
  assert.equal(/cookie|password|token|secret|credential|proxyLayout|summarySelector/i.test(exported), false);
  assert.throws(() => parsePreferenceTransfer(exported + ' ' + exported));
  const target = createPreferenceStorage(destination);
  assert.equal(target.importDisplay({ ...target.preferences, theme: packet.theme, homeCards: packet.homeCards,
    cellularDisplay: packet.cellularDisplay, wan: { ...target.preferences.wan, showTechnical: packet.wanTechnical } }), true);
  assert.equal(JSON.parse(destination.getItem(PREFERENCE_KEY)).theme, 'dark');
});

test('backend operational settings stay separate and their write API remains authorization-gated', async () => {
  const root = path.join(candidateRoot, 'luci-app-lecco');
  const read = relative => fs.readFile(path.join(root, relative), 'utf8');
  const [action, traffic, writer, store] = await Promise.all([
    read('root/usr/share/ucode/lecco/precision-action.uc'),
    read('root/usr/share/ucode/lecco/precision-traffic.uc'),
    read('root/usr/share/lecco/precision-write-traffic.lua'),
    read('root/usr/share/ucode/lecco/precision-store.uc')
  ]);
  const gate = action.indexOf('if(!allowed_control(env))');
  const session = action.indexOf("let sid=cookie_sid(env.HTTP_COOKIE)");
  const auth = action.indexOf('dependencies.authorize(sid)');
  const actionParse = action.indexOf('req=json(raw)');
  assert.ok(gate >= 0 && gate < session && session < auth && auth < actionParse,
    'every precision action must pass request-origin/control ACL, session and authorization before action parsing');
  assert.match(action, /'traffic-settings','reset-usage','save-plan','clear-plan'/);
  assert.match(traffic, /const DEFAULT=\{version:1,revision:0,reset:null,plan:null\}/);
  assert.match(traffic, /const DIR='\/etc\/lecco-precision-traffic'/);
  assert.match(writer, /local dir = '\/etc\/lecco-precision-traffic'/);
  assert.match(writer, /settings\.json/);
  assert.match(store, /\['history','quality','quality-settings','event-history-v1-backup'\]/);
  assert.equal(action.includes('lecco.console.preferences'), false,
    'server-owned ledger/plan/history settings must not be stored in browser preferences');
});

test('stable UUID continuity preserves display order/visibility; type or UUID replacement does not inherit it', () => {
  const uuid = '11111111-1111-4111-8111-111111111111';
  const otherUuid = '22222222-2222-4222-8222-222222222222';
  const make = (type, id, members) => ({
    mode:'rule', connections:0,
    groups:[{name:'Manual',type,members,selected:members[0]}],
    nodes:[{name:'Manual',type,proxyId:id},...members.map((name,index)=>({name,type:'Direct',proxyId:`${String(index+1).repeat(8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`}))]
  });
  const baseline = make('Selector', uuid, ['A','B']);
  const stable = make('Selector', uuid, ['A','B']);
  const changedMembers = make('Selector', uuid, ['A','C']);
  const changedUuid = make('Selector', otherUuid, ['A','B']);
  const changedType = make('URLTest', uuid, ['A','B']);
  const old = describeGroupLayout(baseline)[0];
  const pref = {order:[old.id],hidden:[old.id]};
  assert.equal(describeGroupLayout(stable)[0].id, old.id);
  assert.equal(orderedGroupDescriptors(stable,pref,{includeHidden:true})[0].hidden,true,
    'same validated native UUID intentionally keeps display-only preference');
  for (const changed of [changedUuid,changedType]) {
    const current = describeGroupLayout(changed)[0];
    assert.notEqual(current.id, old.id);
    assert.equal(orderedGroupDescriptors(changed,pref,{includeHidden:true})[0].hidden,false,
      'replacement identity must not inherit old hidden state');
  }
  const oldHomeIdentity = summaryGroupIdentity(baseline,'Manual');
  const newHomeIdentity = summaryGroupIdentity(changedMembers,'Manual');
  assert.notEqual(newHomeIdentity,oldHomeIdentity,'home summary identity includes membership even with stable UUID');
  const projected = projectSelectorSummary({data:changedMembers,at:1000},{preferredGroup:'Manual',preferredIdentity:oldHomeIdentity,now:1000});
  assert.equal(projected.reason,'IDENTITY_CONFIRMATION');
  assert.equal(projected.selection,null);
  assert.equal(projected.status,'待确认');
  assert.equal(projected.headline,'请重新确认首页展示组');
});

console.log(`Preference key: ${PREFERENCE_KEY}`);
await fs.rm(temp, { recursive: true, force: true });
