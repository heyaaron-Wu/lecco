import {validateUplink} from '../../../lecco/uplink.js';
import { projectLiveWan, projectG4LogicalWanPacket } from './live-wan.js';

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const error = code => Object.assign(new Error(code), { code });
const number = v => Number.isSafeInteger(v) && v >= 0;
const text = v => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(v);
const unit = (value, name) => { if (!number(value)) throw error('INFO_SCHEMA'); return { value, unit: name }; };

/** The sole device-facing method. Session ownership remains LuCI's. */
export const METHODS = Object.freeze([
  Object.freeze({ object: 'lecco.readonly', method: 'overview' })
]);

const exactKeys = (value, keys) => plain(value) && Object.keys(value).sort().join('\u0000') === [...keys].sort().join('\u0000');
const allowedKeys = (value, keys, required = []) => plain(value) && Object.keys(value).every(k => keys.includes(k)) && required.every(k => Object.prototype.hasOwnProperty.call(value, k));
const BRIDGE_CODES = Object.freeze(['AUTH', 'PERMISSION', 'BRIDGE_UNAVAILABLE', 'CLEANUP_FAILED', 'SCHEMA', 'TIMEOUT', 'BUSY', 'DISABLED']);

function validateBridgeResponse(response, expectedCalls) {
  if (plain(response) && response.schema === 'LECCO-READONLY-BRIDGE-1' && Object.keys(response).sort().join('\u0000') === 'error\u0000schema') {
    if (!exactKeys(response.error, ['code']) || !BRIDGE_CODES.includes(response.error.code)) throw error('BRIDGE_UNAVAILABLE');
    throw error(response.error.code);
  }
  if (!plain(response) || response.schema !== 'LECCO-READONLY-BRIDGE-1' || Object.prototype.hasOwnProperty.call(response, 'error')) throw error('SCHEMA');
  if (!(exactKeys(response, ['schema', 'subject', 'data', 'cleanup', 'calls']) || exactKeys(response, ['schema', 'subject', 'data', 'cleanup', 'calls', 'uplink'])) || response.subject !== 'lecco-readonly' || response.cleanup !== 'DESTROYED' || response.calls !== expectedCalls) throw error('SCHEMA');
  const data = response.data;
  if (!exactKeys(data, ['board', 'info', 'wan'])) throw error('SCHEMA');
  const board = data.board;
  if (!exactKeys(board, ['system', 'kernel', 'model', 'release']) || !allowedKeys(board.release, ['version','target','arch'], ['version']) || !Object.values(board.release).every(text) || !text(board.system) || !text(board.kernel) || !text(board.model)) throw error('SCHEMA');
  const info = data.info;
  if (!allowedKeys(info, ['uptime', 'memory', 'load'], ['uptime', 'memory']) || !allowedKeys(info.memory, ['total', 'free', 'available'], ['total', 'free']) || (info.load !== undefined && (!Array.isArray(info.load) || info.load.length !== 3))) throw error('SCHEMA');
  const wan = data.wan;
  if (!allowedKeys(wan, ['up', 'available', 'pending', 'proto', 'device', 'l3_device'])) throw error('SCHEMA');
  const uplink=response.uplink===undefined?null:validateUplink(response.uplink);if(response.uplink!==undefined&&!uplink)throw error('SCHEMA');
  return { board, info, wan, uplink };
}

export function projectBoard(raw) {
  if (!plain(raw) || ![raw.system, raw.kernel, raw.model, raw.release?.version].every(text)) throw error('BOARD_SCHEMA');
  return { system: raw.system, kernel: raw.kernel, model: raw.model, releaseVersion: raw.release.version,
    target:text(raw.release.target)?raw.release.target:null, architecture:text(raw.release.arch)?raw.release.arch:null, productionSupport: 'UNKNOWN' };
}

export function projectInfo(raw, capturedAtUTC) {
  if (!plain(raw) || !plain(raw.memory)) throw error('INFO_SCHEMA');
  const memory = { total: unit(raw.memory.total, 'B'), free: unit(raw.memory.free, 'B'), available: raw.memory.available === undefined ? { value: null, unit: null } : unit(raw.memory.available, 'B') };
  if (memory.free.value > memory.total.value || (memory.available.value !== null && memory.available.value > memory.total.value)) throw error('INFO_SCHEMA');
  const load = raw.load;
  if (load !== undefined && (!Array.isArray(load) || load.length !== 3 || load.some(v => !number(v) || v > 4294967295))) throw error('INFO_SCHEMA');
  return { uptime: unit(raw.uptime, 's'), memory, overlayAvailable: { value: null, unit: null }, sampledAt: capturedAtUTC,
    unitEvidence: 'OpenWrt-23.05-system.info: memory bytes; load fixed-point / 65536',
    ...(load === undefined ? {} : { load: { raw: [...load], averages: load.map(v => v / 65536), unit: 'load-average', windowsMinutes: [1, 5, 15] } }) };
}

export function projectOverview(board, info, wan, capturedAtUTC = new Date().toISOString()) {
  return { schema: 'g4-data-v1', mode: 'live', source: 'live', evidenceKind: 'live', live: true, fresh: true,
    capturedAtUTC, status: 'available', results: { board: projectBoard(board), info: projectInfo(info, capturedAtUTC),
      wan: projectG4LogicalWanPacket(projectLiveWan(wan)), receivedAtUTC: capturedAtUTC, sampledAt: capturedAtUTC } };
}

/** One bridge call per round; no retries, session creation/destruction, or fallback RPCs. */
export function createBridgeReader(bridge, { clock = () => performance.now(), now = () => new Date().toISOString(), budgetMs = 22000, expectedCalls = 10 } = {}) {
  if (![9,10].includes(expectedCalls)) throw error('RPC_BINDING');
  if (typeof bridge !== 'function') throw error('RPC_BINDING');
  let pending = false;
  return async function read({ signal } = {}) {
    if (pending) throw error('BUSY');
    pending = true;
    const deadline = clock() + budgetMs;
    try {
      if (signal?.aborted) throw error('CANCELLED');
      if (clock() >= deadline) throw error('TIMEOUT');
      let timeout=null,cancel=null;
      const controller=new AbortController();
      const abort=()=>{controller.abort();cancel?.(error('CANCELLED'));};
      let response;
      try {
        const interrupted=new Promise((_,reject)=>{cancel=reject;timeout=setTimeout(()=>{controller.abort();reject(error('TIMEOUT'));},budgetMs);});
        signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
        response=await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw error('CANCELLED');return bridge({signal:controller.signal});}),interrupted]);
      } finally { if(timeout!==null)clearTimeout(timeout);signal?.removeEventListener('abort',abort);cancel=null; }
      if (signal?.aborted) throw error('CANCELLED');
      if (clock() >= deadline) throw error('TIMEOUT');
      const values = validateBridgeResponse(response, expectedCalls);
      const projected=projectOverview(values.board, values.info, values.wan, now());projected.results.uplink=values.uplink;projected.uplinkFreshness=values.uplink?.freshness??'UNKNOWN';return projected;
    } finally { pending = false; }
  };
}

export const createReader = createBridgeReader;

export function errorPacket(cause) {
  // Only display fixed categories, never raw RPC messages or response contents.
  const raw = String(cause?.code ?? cause?.message ?? cause ?? '');
  let code = ['PERMISSION', 'AUTH', 'BRIDGE_UNAVAILABLE', 'CLEANUP_FAILED', 'DISABLED'].includes(raw) ? raw : null;
  if (!code && (cause?.code === 6 || cause?.code === -32002 || /(?:denied|permission|ubus code 6|^reject$)/i.test(raw))) code = 'PERMISSION';
  if (!code && /auth/i.test(raw)) code = 'AUTH';
  if (!code && /cleanup/i.test(raw)) code = 'CLEANUP_FAILED';
  if (!code && ['SCHEMA', 'TIMEOUT', 'BUSY', 'DISABLED'].includes(cause?.code)) code = cause.code;
  if (!code) code = 'BRIDGE_UNAVAILABLE';
  return { schema: 'g4-data-v1', mode: 'live', source: 'live', evidenceKind: 'live', live: false, fresh: false,
    capturedAtUTC: null, results: null, status: code === 'PERMISSION' ? 'denied' : 'error', code };
}
