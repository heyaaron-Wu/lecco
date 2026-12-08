const MODES = Object.freeze(['record', 'mock', 'live']);
const MOCK_SCENARIOS = Object.freeze(['WAN_DOWN', 'WAN_UP', 'unknown', 'read-failed', 'permission']);
const BYTE_PER_MIB = 1024 * 1024;
const OVERVIEW_SCHEMA = 'LECCO-G4-OVERVIEW-1';
const OVERVIEW_STATES = Object.freeze(['ready', 'unavailable', 'denied', 'error']);

const own = (value, key) => Object.prototype.hasOwnProperty.call(value ?? {}, key);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, fallback = 'UNKNOWN') => typeof value === 'string' && value.length > 0 ? value : fallback;
const boolOrNull = value => typeof value === 'boolean' ? value : null;
const numberOrNull = value => Number.isFinite(value) ? value : null;

export { MODES, MOCK_SCENARIOS, BYTE_PER_MIB, OVERVIEW_SCHEMA, OVERVIEW_STATES };

export function bytesToMiB(value) {
  return Number.isFinite(value) && value >= 0 ? value / BYTE_PER_MIB : null;
}

export function formatMiB(value, digits = 2) {
  const mib = bytesToMiB(value);
  return mib === null ? 'UNKNOWN' : `${mib.toFixed(digits)} MiB`;
}

function sourceFor(packet, mode) {
  if (mode === 'mock') return { source: 'mock', evidenceKind: 'mock', archived: false, live: false };
  if (mode === 'record') return { source: 'archived-real', evidenceKind: 'archived-real', archived: true, live: false };
  return { source: 'live', evidenceKind: 'live', archived: false, live: packet?.live === true };
}

function cardBase(id, title, packet, mode) {
  const source = sourceFor(packet, mode);
  return Object.freeze({ id, title, ...source, packetStatus: text(packet?.status, 'unavailable'), capturedAtUTC: packet?.capturedAtUTC ?? null });
}

function resultOrNull(packet) {
  return plain(packet?.results) ? packet.results : null;
}

function unavailableState(packet) {
  if (packet?.status === 'loading' || packet?.code === 'LOADING' || packet?.reason === 'LOADING') return 'loading';
  if (packet?.status === 'denied' || /permission|auth|acl|denied/i.test(text(packet?.reason, '') + text(packet?.code, ''))) return 'permission';
  if (packet?.status === 'error' || packet?.status === 'failed' || /read-failed|error|timeout/i.test(text(packet?.reason, '') + text(packet?.code, ''))) return 'read-failed';
  return 'unknown';
}

export function projectG4Packet(packet, { mode = packet?.mode ?? 'record' } = {}) {
  if (!MODES.includes(mode)) throw new RangeError(`Unsupported G4 data mode: ${mode}`);
  const normalized = plain(packet) ? packet : { mode, status: 'unavailable', results: null };
  if (normalized.mode !== mode) throw Object.assign(new Error('G4_MODE_MISMATCH'), { code: 'G4_SCHEMA' });
  if (mode === 'record' && normalized.source !== 'archived-real') throw Object.assign(new Error('G4_RECORD_SOURCE'), { code: 'G4_SCHEMA' });
  if (mode === 'live' && normalized.source !== 'live') throw Object.assign(new Error('G4_LIVE_SOURCE'), { code: 'G4_SCHEMA' });
  const results = resultOrNull(normalized);
  const hasResults = results !== null && normalized.status === 'available';
  const unavailable = unavailableState(normalized);
  const capturedAtUTC = normalized.capturedAtUTC ?? results?.receivedAtUTC ?? null;
  const common = { mode, status: text(normalized.status, 'unavailable'), capturedAtUTC, fresh: normalized.fresh === true };

  const system = cardBase('system', '系统概览', normalized, mode);
  const board = results?.board;
  const info = results?.info;
  const wan = results?.wan;
  const systemCard = Object.freeze({ ...system, ...common, state: hasResults ? 'available' : unavailable, values: Object.freeze({
    system: text(board?.system), kernel: text(board?.kernel), releaseVersion: text(board?.releaseVersion), model: text(board?.model), productionSupport: text(board?.productionSupport)
  }) });

  const deviceCard = Object.freeze({ ...cardBase('device', '设备信息', normalized, mode), ...common, state: hasResults ? 'available' : unavailable, values: Object.freeze({
    model: text(board?.model), system: text(board?.system), kernel: text(board?.kernel), releaseVersion: text(board?.releaseVersion),
    target:text(board?.target), architecture:text(board?.architecture), productionSupport: text(board?.productionSupport)
  }) });

  const memory = info?.memory;
  const resourcesCard = Object.freeze({ ...cardBase('resources', '运行资源', normalized, mode), ...common, state: hasResults ? 'available' : unavailable, values: Object.freeze({
    uptimeSeconds: numberOrNull(info?.uptime?.value), uptime: numberOrNull(info?.uptime?.value) === null ? 'UNKNOWN' : `${info.uptime.value} s`,
    memoryTotal: memory?.total?.value ?? null, memoryFree: memory?.free?.value ?? null, memoryAvailable: memory?.available?.value ?? null,
    memoryTotalMiB: formatMiB(memory?.total?.value), memoryFreeMiB: formatMiB(memory?.free?.value), memoryAvailableMiB: formatMiB(memory?.available?.value),
    overlayAvailable: memory ? (info?.overlayAvailable?.value === null || info?.overlayAvailable?.value === undefined ? 'UNKNOWN' : formatMiB(info.overlayAvailable.value)) : 'UNKNOWN',
    cpu: Array.isArray(info?.load?.averages)&&info.load.averages.length===3?info.load.averages.map(v=>v.toFixed(2)).join(' / ')+'（1/5/15分钟负载，非使用率）':'UNKNOWN（API未提供使用率）', sampledAt: info?.sampledAt ?? null, unitEvidence: text(info?.unitEvidence)
  }) });

  const suppliedWanState=wan?.policySchema==='LECCO-G4-WAN-LOGICAL-1'?wan.logicalState:wan?.readonlyAcceptance?.state;
  const wanState=hasResults&&['WAN_DOWN','WAN_UP'].includes(suppliedWanState)?suppliedWanState:unavailable;
  const wanLabel = wanState === 'WAN_DOWN' ? 'WAN_DOWN · 逻辑未连接 · 读取成功' : wanState === 'WAN_UP' ? 'WAN_UP · 接口已连接（互联网未验证）' : wanState === 'permission' ? '权限不足' : wanState === 'read-failed' ? '读取失败' : 'UNKNOWN';
  const wanCard = Object.freeze({ ...cardBase('wan', 'WAN', normalized, mode), ...common, state: wanState, values: Object.freeze({
    state: wanState, label: wanLabel, logical: text(wan?.logical), configuredDevice: text(wan?.configuredDevice), proto: text(wan?.status?.proto), device: text(wan?.status?.device, 'UNKNOWN'),
    interfaceUp: boolOrNull(wan?.status?.up), pending: boolOrNull(wan?.status?.pending), available: boolOrNull(wan?.status?.available), runtimeMappingProven: wan?.runtimeMapping?.proven === true,
    runtimeMappingState: text(wan?.runtimeMapping?.state), l3State: text(wan?.connectivity?.l3State), internetReachability: text(wan?.connectivity?.internetReachability),
    devicePresent: boolOrNull(wan?.deviceEvidence?.present), carrier: boolOrNull(wan?.deviceEvidence?.carrier), evidenceSource: text(wan?.deviceEvidence?.evidenceSource)
  }) });

  return Object.freeze({ schema: text(normalized.schema, 'g4-data-v1'), mode, status: common.status, source: sourceFor(normalized, mode), capturedAtUTC, fresh: common.fresh, cards: Object.freeze([systemCard, deviceCard, resourcesCard, wanCard]), packet: normalized });
}

function mockResults(scenario, now) {
  const wanUp = scenario === 'WAN_UP';
  const unknown = scenario === 'unknown';
  const wanState = wanUp ? 'WAN_UP' : 'WAN_DOWN';
  return {
    board: { system: 'Synthetic OpenWrt', kernel: '5.15.synthetic', releaseVersion: '23.05.4-synthetic', model: 'Synthetic router', productionSupport: 'UNKNOWN' },
    info: { uptime: { value: 1234, unit: 's' }, memory: { total: { value: 255852544, unit: 'B' }, free: { value: 31457280, unit: 'B' }, available: { value: 58510540, unit: 'B' } }, overlayAvailable: { value: null, unit: null }, sampledAt: now, unitEvidence: 'synthetic-mock' },
    wan: { logical: 'wan', configuredDevice: 'wan', policySchema: 'LECCO-G3-WAN-STATE-3', readonlyAcceptance: { accepted: !unknown, state: unknown ? 'UNKNOWN' : wanState }, connectivity: { l3Established: wanUp, l3State: wanUp ? 'UP' : 'DOWN', internetReachability: 'NOT_TESTED' }, deviceEvidence: { carrier: wanUp, name: 'wan', present: true, up: wanUp, evidenceSource: 'synthetic-mock' }, status: { up: wanUp, pending: false, available: true, uptime: wanUp ? 1234 : 0, proto: 'dhcp', device: 'wan', l3_device: wanUp ? 'wan' : null }, runtimeMapping: { proven: true, state: wanState, reason: null } },
    receivedAtUTC: now, sampledAt: now
  };
}

export function createMockPacket(scenario = 'WAN_DOWN', now = new Date().toISOString()) {
  if (!MOCK_SCENARIOS.includes(scenario)) throw new RangeError(`Unsupported mock scenario: ${scenario}`);
  if (scenario === 'read-failed' || scenario === 'permission') return Object.freeze({ schema: 'g4-data-v1', mode: 'mock', source: 'mock', evidenceKind: 'mock', live: false, fresh: false, capturedAtUTC: null, results: null, status: scenario === 'permission' ? 'denied' : 'error', reason: scenario === 'permission' ? 'PERMISSION' : 'READ_FAILED', scenario });
  return Object.freeze({ schema: 'g4-data-v1', mode: 'mock', source: 'mock', evidenceKind: 'mock', live: false, fresh: true, capturedAtUTC: now, results: mockResults(scenario, now), status: 'available', scenario });
}

function strictOverviewKeys(packet) {
  const keys = Object.keys(packet).sort();
  // The backend may attach immutable archive provenance; it is retained only as metadata and never displayed as data.
  const allowed = ['capturedAtUTC', 'data', 'error', 'fresh', 'live', 'mode', 'provenance', 'schema', 'source', 'state'];
  if (keys.some(key => !allowed.includes(key)) || !['schema', 'mode', 'source', 'state', 'live', 'fresh', 'capturedAtUTC', 'data'].every(key => own(packet, key))) throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
  if (own(packet, 'error') && packet.error !== undefined && !plain(packet.error)) throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
  if (plain(packet.error) && (Object.keys(packet.error).some(key => key !== 'code') || typeof packet.error.code !== 'string' || packet.error.code.length === 0)) throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
}

export function normalizeOverviewPacket(packet, requestedMode) {
  if (!plain(packet) || !MODES.includes(requestedMode) || requestedMode === 'mock') throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
  strictOverviewKeys(packet);
  if (packet.schema !== OVERVIEW_SCHEMA || packet.mode !== requestedMode || !OVERVIEW_STATES.includes(packet.state) || typeof packet.live !== 'boolean' || typeof packet.fresh !== 'boolean') throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
  if (requestedMode === 'record' && (packet.source !== 'archived-real' || packet.live !== false || packet.fresh !== false)) throw Object.assign(new Error('G4_RECORD_SOURCE'), { code: 'G4_SCHEMA' });
  if (requestedMode === 'live' && packet.source !== 'live') throw Object.assign(new Error('G4_LIVE_SOURCE'), { code: 'G4_SCHEMA' });
  if (packet.state === 'ready') {
    if (!plain(packet.data) || !plain(packet.data.board) || !plain(packet.data.info) || !plain(packet.data.wan) || typeof packet.capturedAtUTC !== 'string' || !Number.isFinite(Date.parse(packet.capturedAtUTC))) throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
    if (requestedMode === 'live' && packet.live !== true) throw Object.assign(new Error('G4_LIVE_NOT_READY'), { code: 'G4_SCHEMA' });
  } else if (packet.data !== null) throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' });
  const code = packet.error?.code ?? (packet.state === 'denied' ? 'PERMISSION' : packet.state === 'error' ? 'READ_FAILED' : packet.state === 'unavailable' ? 'UNAVAILABLE' : null);
  return Object.freeze({ schema: 'g4-data-v1', mode: requestedMode, source: packet.source, evidenceKind: packet.source, live: packet.live, fresh: packet.fresh, capturedAtUTC: packet.capturedAtUTC ?? null, results: packet.state === 'ready' ? { ...packet.data, receivedAtUTC: packet.capturedAtUTC, sampledAt: packet.data.info?.sampledAt ?? null } : null, status: packet.state === 'ready' ? 'available' : packet.state, reason: code, code, backendState: packet.state });
}

function combinedSignal(signal) {
  const timeoutSignal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(5000) : null;
  if (!signal) return timeoutSignal;
  if (timeoutSignal && typeof AbortSignal?.any === 'function') return AbortSignal.any([signal, timeoutSignal]);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (timeoutSignal) timeoutSignal.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

async function boundedBody(response, maxBytes = 32768) {
  if (response.body?.getReader) {
    const reader = response.body.getReader(); const chunks = []; let total = 0;
    try { while (true) { const next = await reader.read(); if (next.done) break; total += next.value.byteLength; if (total > maxBytes) throw Object.assign(new Error('G4_RESPONSE_LIMIT'), { code: 'G4_RESPONSE_LIMIT' }); chunks.push(next.value); } }
    finally { reader.releaseLock?.(); }
    const joined = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(joined);
  }
  const body = await response.text();
  if (new TextEncoder().encode(body).byteLength > maxBytes) throw Object.assign(new Error('G4_RESPONSE_LIMIT'), { code: 'G4_RESPONSE_LIMIT' });
  return body;
}

function hasDuplicateKeys(json) {
  let index = 0;
  const whitespace = () => { while (/\s/u.test(json[index] ?? '')) index += 1; };
  const string = () => { if (json[index] !== '"') throw Error('JSON'); index += 1; while (index < json.length) { const char = json[index++]; if (char === '\\') index += 1; else if (char === '"') return; } throw Error('JSON'); };
  const value = () => { whitespace(); const char = json[index]; if (char === '{') { index += 1; whitespace(); const keys = new Set(); if (json[index] === '}') { index += 1; return; } while (index < json.length) { whitespace(); const start = index; string(); const key = JSON.parse(json.slice(start,index)); if (keys.has(key)) throw Object.assign(new Error('G4_DUPLICATE_FIELD'), { code: 'G4_DUPLICATE_FIELD' }); keys.add(key); whitespace(); if (json[index++] !== ':') throw Error('JSON'); value(); whitespace(); if (json[index] === '}') { index += 1; return; } if (json[index++] !== ',') throw Error('JSON'); } } else if (char === '[') { index += 1; whitespace(); if (json[index] === ']') { index += 1; return; } while (index < json.length) { value(); whitespace(); if (json[index] === ']') { index += 1; return; } if (json[index++] !== ',') throw Error('JSON'); } } else if (char === '"') string(); else { const start = index; while (index < json.length && !/[\s,\]}]/u.test(json[index])) index += 1; if (index === start) throw Error('JSON'); } };
  value(); whitespace(); return index !== json.length;
}

export async function fetchG4Overview(mode, { fetchImpl = globalThis.fetch, signal } = {}) {
  if (!['record', 'live'].includes(mode)) throw new RangeError('Only record/live modes use the overview endpoint');
  if (typeof fetchImpl !== 'function') throw Object.assign(new Error('FETCH_UNAVAILABLE'), { code: 'FETCH_UNAVAILABLE' });
  const response = await fetchImpl(`/api/g4/overview?mode=${encodeURIComponent(mode)}`, { method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: combinedSignal(signal) });
  const status = response?.status ?? 0;
  if (status === 401 || status === 403) throw Object.assign(new Error(`G4_HTTP_${status}`), { code: 'PERMISSION', status });
  if (!response?.ok) throw Object.assign(new Error(`G4_HTTP_${status}`), { code: 'READ_FAILED', status });
  let packet; try { const body = await boundedBody(response); if (hasDuplicateKeys(body)) throw Object.assign(new Error('G4_DUPLICATE_FIELD'), { code: 'G4_DUPLICATE_FIELD' }); packet = JSON.parse(body); } catch (error) { if (error?.code === 'G4_RESPONSE_LIMIT' || error?.code === 'G4_DUPLICATE_FIELD') throw error; throw Object.assign(new Error('G4_SCHEMA'), { code: 'G4_SCHEMA' }); }
  return normalizeOverviewPacket(packet, mode);
}
