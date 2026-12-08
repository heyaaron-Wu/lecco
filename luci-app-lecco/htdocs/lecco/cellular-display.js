// Human-readable, evidence-preserving cellular summary. This module is pure:
// it does not fetch, score, infer registration, or add fields to the packet.
const missing = value => value === null || value === undefined || value === '' ? '未提供' : String(value);

const NETWORK_TYPES = new Map([
  ['nr', ['NR', '5G NR', 'NR']], ['5gnr', ['NR', '5G NR', 'NR']], ['5g', ['NR', '5G', 'NR']],
  ['lte', ['LTE', '4G LTE', 'LTE']], ['4glte', ['LTE', '4G LTE', 'LTE']], ['4g', ['LTE', '4G', 'LTE']],
  ['ltea', ['LTE-A', '4G LTE-A', 'LTE']], ['lte-a', ['LTE-A', '4G LTE-A', 'LTE']],
  ['4glte-a', ['LTE-A', '4G LTE-A', 'LTE']], ['wcdma', ['WCDMA', '3G WCDMA', null]],
  ['umts', ['WCDMA', '3G UMTS', null]], ['gsm', ['GSM', '2G GSM', null]],
]);

export function radioTechnology(raw) {
  if (typeof raw !== 'string') return null;
  const parts = raw.split('/').map(value=>NETWORK_TYPES.get(value.trim().toLowerCase().replace(/[ \t]+/g,'')));
  const first = parts[0];
  if (!first || parts.some(entry=>entry?.[0]!==first[0])) return null;
  return {identity:first[0], label:first[1], thresholdFamily:first[2]};
}

export function networkLabel(raw) { return radioTechnology(raw)?.label ?? '制式未知'; }

function sourceLabel(source) {
  if (!source) return '未提供';
  if (source.state === 'stale') return `上次有效 · 已过期${source.code ? ` · ${source.code}` : ''}`;
  if (source.state === 'error') return `读取失败${source.code ? ` · ${source.code}` : ''}`;
  return source.state === 'current' || source.state === 'available' ? '当前可读取' : '未提供';
}

function unwrap(input) {
  // Accept cellularViewState(result), its source result, or a packet-like value.
  if (input?.sources || input?.condition || input?.network || input?.shell) return input;
  const packet = input?.data?.data ? input.data : input;
  const network = packet?.data?.network;
  const shell = packet?.data?.shell;
  return {
    condition: 'unknown', status: '未提供', freshAt: input?.at ?? 0,
    sources: {
      network: network ? { state: network.state === 'available' ? 'current' : 'error', code: network.code, value: network } : null,
      shell: shell ? { state: shell.state === 'available' ? 'current' : 'error', code: shell.code, value: shell } : null,
    }, network: network?.state === 'available' ? network : null,
    shell: shell?.state === 'available' ? shell : null,
    registration: 'UNKNOWN', rawPacket: packet,
  };
}

export function projectCellularHome(viewResult, displayPrefs = {}) {
  const view = unwrap(viewResult);
  const network = view.network;
  const recordData=view.selected?view.selected.records.value:network?.records;
  const records = Array.isArray(recordData) ? recordData : [];
  const technology = view.selected ? networkLabel(view.selected.technology.value) : networkLabel(network?.technologyRaw);
  const bands = [...new Set(records.map(record => record.bandRaw).filter(value => value !== null && value !== undefined && value !== ''))];
  const fresh = view.freshAt ? new Date(view.freshAt).toISOString() : '未提供';
  const allSignalFields = [
    ['band', '频段原值', record => record.bandRaw],
    ['rsrp', 'RSRP', record => record.rsrpRaw],
    ['rsrq', 'RSRQ', record => record.rsrqRaw],
    ['sinr', 'SINR', record => record.sinrRaw],
    ['arfcn', 'ARFCN', record => record.arfcnRaw],
    ['pci', 'PCI', record => record.pciRaw],
  ];
  const important = Array.isArray(displayPrefs.important) ? displayPrefs.important : allSignalFields.map(([key]) => key);
  const signalFields = allSignalFields.filter(([key]) => important.includes(key)).map(([, label, read]) => ({
    label, value: records.length ? records.map(read).map(missing).join(' / ') : '未提供',
  }));
  const fields = [
    { label: '网络状态', value: view.status || (view.condition === 'connected' ? '可读取' : '未提供') },
    { label: '设备报告制式', value: technology },
    { label: '信号记录', value: Array.isArray(recordData) ? `${records.length} 条` : '未提供' },
    { label: '网络附着', value: ({REGISTERED:'已注册',DISCONNECTED:'已断开'})[view.registration] ?? '未知 · 当前来源未提供' },
    { label: '更新时间', value: fresh },
    ...signalFields,
  ];
  const detail = [];
  if (records.length) {
    const first = records[0];
    detail.push(`信号：RSRP ${missing(first.rsrpRaw)}、RSRQ ${missing(first.rsrqRaw)}、SINR ${missing(first.sinrRaw)}（均为设备原值，未换算；单位未核验）`);
  } else detail.push('信号：未提供可核验记录');
  detail.push(`来源：网络 ${sourceLabel(view.sources?.network)}；通信壳 ${sourceLabel(view.sources?.shell)}`);
  detail.push('ARFCN 为无线频点编号，PCI 为物理小区标识；逐条 RAT、服务小区归属及 SA/NSA 未由现有来源证明');
  // bandRaw is an unverified device-reported value, not a validated band identifier.
  // Keep every distinct raw value (including numeric 0) without implying validity.
  const bandSummary = bands.length ? bands.map(missing).join(' / ') : '未提供';
  const recordSummary = Array.isArray(recordData) ? `共 ${records.length} 条信号记录` : '信号记录数未提供';
  const result = {
    headline: technology,
    detail: `设备报告制式为${technology}；频段原值（设备上报）${bandSummary}（有效性未核实）；${recordSummary}。`, fields,
    sections: {
      network: fields.slice(0, 4), signal: signalFields,
      radio: records.map(record => ({ index: record.index, bandRaw: record.bandRaw, arfcnRaw: record.arfcnRaw ?? null, pciRaw: record.pciRaw ?? null })),
      source: { network: sourceLabel(view.sources?.network), shell: sourceLabel(view.sources?.shell), receivedAt: fresh },
      advanced: { rawRecords: records, registration: view.registration ?? 'UNKNOWN', rawPacket: view.rawPacket ?? viewResult },
    },
    terms: { RSRP: '参考信号接收功率；设备原值，未换算；单位未核验', RSRQ: '参考信号接收质量；设备原值，未换算；单位未核验', SINR: '信号与干扰加噪声比；设备原值，未换算；单位未核验', ARFCN: '无线频点编号；设备原值，未换算', PCI: '物理小区标识；设备原值，未换算' },
  };
  return result;
}

