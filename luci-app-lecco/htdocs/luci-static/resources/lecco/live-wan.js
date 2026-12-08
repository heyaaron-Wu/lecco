const STATUS_KEYS = Object.freeze(['up', 'pending', 'available', 'uptime', 'proto', 'device', 'l3_device']);

export const LIVE_WAN_SCHEMA = 'LECCO-G4-WAN-LOGICAL-1';

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const boundedName = value => typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[\u0000-\u001f\u007f<>]/u.test(value);
const boundedUptime = value => value === null || Number.isSafeInteger(value) && value >= 0;

function hasControl(value) {
  return typeof value === 'string' && /[\u0000-\u001f\u007f]/u.test(value);
}

function scanControls(value) {
  if (hasControl(value)) throw Object.assign(new Error('WAN_CONTROL_CHAR'), {code: 'WAN_CONTROL_CHAR'});
  if (Array.isArray(value)) for (const item of value) scanControls(item);
  else if (plain(value)) for (const [key, item] of Object.entries(value)) { scanControls(key); scanControls(item); }
}

function safeStatus(raw) {
  const status = {
    up: typeof raw?.up === 'boolean' ? raw.up : null,
    pending: typeof raw?.pending === 'boolean' ? raw.pending : null,
    available: raw?.available === undefined ? null : typeof raw.available === 'boolean' ? raw.available : null,
    uptime: boundedUptime(raw?.uptime) ? (raw.uptime ?? null) : null,
    proto: boundedName(raw?.proto) ? raw.proto : null,
    device: raw?.device === undefined ? null : boundedName(raw.device) ? raw.device : null,
    l3_device: raw?.l3_device === undefined ? null : boundedName(raw.l3_device) ? raw.l3_device : null
  };
  return Object.freeze(status);
}

function validStatus(raw) {
  if (!plain(raw)) return false;
  if (typeof raw.up !== 'boolean' || typeof raw.pending !== 'boolean' || typeof raw.available !== 'boolean') return false;
  if (raw.uptime !== undefined && !boundedUptime(raw.uptime)) return false;
  if (typeof raw.proto !== 'string' || !boundedName(raw.proto)) return false;
  if (raw.device !== undefined && !boundedName(raw.device)) return false;
  if (raw.l3_device !== undefined && (!boundedName(raw.l3_device) || typeof raw.l3_device !== 'string')) return false;
  return true;
}

/**
 * G4-only logical projection. It deliberately does not accept or manufacture
 * carrier/presence evidence. The result is not G3 readonlyAcceptance.
 */
export function projectLiveWan(raw) {
  try { scanControls(raw); } catch { return unknownWan('WAN_CONTROL_CHAR', safeStatus(raw)); }
  if (!validStatus(raw)) return unknownWan('WAN_STATUS_SCHEMA', safeStatus(raw));
  const status = safeStatus(raw);
  const down = status.up === false && status.pending === false;
  const up = status.up === true && status.pending === false && status.available === true;
  return Object.freeze({
    schema: LIVE_WAN_SCHEMA,
    logical: 'wan',
    configuredDevice: null,
    logicalState: down ? 'WAN_DOWN' : up ? 'WAN_UP' : 'UNKNOWN',
    reason: down || up ? null : 'WAN_LOGICAL_STATUS_NOT_QUALIFIED',
    status,
    proof: Object.freeze({carrier: 'NOT_REQUESTED', l3: 'NOT_PROVEN', internet: 'NOT_TESTED'})
  });
}

function unknownWan(reason, status) {
  return Object.freeze({
    schema: LIVE_WAN_SCHEMA,
    logical: 'wan',
    configuredDevice: null,
    logicalState: 'UNKNOWN',
    reason,
    status,
    proof: Object.freeze({carrier: 'NOT_REQUESTED', l3: 'NOT_PROVEN', internet: 'NOT_TESTED'})
  });
}

export function isLiveWan(value) {
  return plain(value) && value.schema === LIVE_WAN_SCHEMA &&
    ['WAN_DOWN', 'WAN_UP', 'UNKNOWN'].includes(value.logicalState) &&
    plain(value.status) && plain(value.proof) && value.proof.carrier === 'NOT_REQUESTED' &&
    value.proof.l3 === 'NOT_PROVEN' && value.proof.internet === 'NOT_TESTED';
}

// Convert the internal logical projection to the G4 data contract. This is
// intentionally not G3 readonlyAcceptance: accepted is always false because
// no physical carrier or L3 proof was requested by the G4 host adapter.
export function projectG4LogicalWanPacket(value) {
  const logicalInput=isLiveWan(value);
  const canonical=plain(value)&&value.policySchema===LIVE_WAN_SCHEMA&&plain(value.status);
  if((!logicalInput&&!canonical)||value.logical!=='wan')throw Object.assign(new Error('WAN_LOGICAL_SCHEMA'),{code:'WAN_LOGICAL_SCHEMA'});
  const raw=Object.fromEntries(Object.entries(value.status).filter(([key,v])=>!(['uptime','available','device','l3_device'].includes(key)&&v===null)));
  const source=projectLiveWan(raw);
  if(source.logicalState!==value.logicalState)throw Object.assign(new Error('WAN_LOGICAL_SCHEMA'),{code:'WAN_LOGICAL_SCHEMA'});
  return Object.freeze({
    logical: source.logical,
    configuredDevice: source.configuredDevice,
    policySchema: LIVE_WAN_SCHEMA,
    logicalState: source.logicalState,
    readonlyAcceptance: Object.freeze({accepted: false, state: 'UNVERIFIED'}),
    connectivity: Object.freeze({l3Established: false, l3State: 'NOT_PROVEN', internetReachability: 'NOT_TESTED'}),
    deviceEvidence: null,
    status: source.status,
    runtimeMapping: Object.freeze({proven: false, state: 'NOT_PROVEN', reason: 'G4_LOGICAL_ONLY_NO_CARRIER_OR_L3_PROOF'})
  });
}

export {STATUS_KEYS};
