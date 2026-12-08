import { MODES, MOCK_SCENARIOS, createMockPacket, fetchG4Overview, projectG4Packet } from './g4-data.js';

const CARD_FIELDS = Object.freeze({
  system: [['system', '系统'], ['kernel', '内核'], ['releaseVersion', '版本'], ['model', '型号'], ['productionSupport', '生产支持']],
  device: [['model', '型号'], ['system', '系统'], ['kernel', '内核'], ['releaseVersion', '版本'], ['target', '固件目标'], ['architecture', '架构'], ['productionSupport', '生产支持']],
  resources: [['uptime', '运行时间'], ['memoryTotalMiB', '内存总量'], ['memoryFreeMiB', '内存空闲'], ['memoryAvailableMiB', '内存可用'], ['overlayAvailable', 'Overlay'], ['cpu', 'CPU / 系统负载']],
  wan: [['label', '状态'], ['logical', '逻辑接口'], ['device', '运行设备'], ['proto', '协议'], ['l3State', 'L3 状态'], ['internetReachability', '互联网可达性']]
});

const safeText = value => value === null || value === undefined ? 'UNKNOWN' : String(value);
const sourceLabel = card => card.source === 'archived-real' ? '已验收实机记录 · 非实时' : card.source === 'live' ? card.live ? card.fresh ? '实机会话采集 · 非持续监测' : '实机会话缓存 · 已过期' : '实时设备 · 尚未接通' : 'Mock · 合成';
const stateLabel = state => ({ loading: '加载中', available: '可用', WAN_DOWN: 'WAN_DOWN · 未连接 · 读取成功', WAN_UP: 'WAN_UP · 已连接（仅状态读取）', permission: '权限不足', 'read-failed': '读取失败', unknown: 'UNKNOWN' }[state] ?? 'UNKNOWN');

export { CARD_FIELDS };

export function createG4ViewModel(packet, options = {}) {
  return projectG4Packet(packet, options);
}

function appendText(documentRef, tag, value, className) {
  const node = documentRef.createElement(tag);
  if (className) node.className = className;
  node.textContent = safeText(value);
  return node;
}

function renderCard(documentRef, card) {
  const article = documentRef.createElement('article');
  article.className = 'g4-card';
  article.dataset.g4Card = card.id;
  article.dataset.state = card.state;
  article.dataset.source = card.source;
  const heading = documentRef.createElement('div'); heading.className = 'g4-card-heading';
  const title = appendText(documentRef, 'h3', card.title); title.className = 'g4-card-title';
  const state = appendText(documentRef, 'span', stateLabel(card.state), 'g4-card-state'); state.dataset.state = card.state;
  heading.append(title, state); article.append(heading);
  const provenance = appendText(documentRef, 'p', sourceLabel(card), 'g4-card-source'); article.append(provenance);
  const dl = documentRef.createElement('dl'); dl.className = 'g4-card-fields';
  for (const [key, label] of CARD_FIELDS[card.id] ?? []) { const dt = appendText(documentRef, 'dt', label); const dd = appendText(documentRef, 'dd', card.values?.[key]); dl.append(dt, dd); }
  const captured = appendText(documentRef, 'p', card.capturedAtUTC ? `采集时间 · ${new Date(card.capturedAtUTC).toLocaleString('zh-CN', {hour12:false})}` : '采集时间 · 未提供', 'g4-card-captured');
  article.append(dl, captured);
  return article;
}

export function renderG4Overview(container, viewModel) {
  if (!container || typeof container.replaceChildren !== 'function') throw new TypeError('G4_OVERVIEW_CONTAINER');
  const documentRef = container.ownerDocument ?? globalThis.document;
  const cards = viewModel?.cards ?? [];
  const fragment = documentRef.createDocumentFragment();
  for (const card of cards) fragment.append(renderCard(documentRef, card));
  container.replaceChildren(fragment);
  container.dataset.g4Mode = viewModel?.mode ?? '';
  container.dataset.g4Status = viewModel?.status ?? 'unknown';
  return container;
}

function dispatchMode(mode, documentRef) {
  if (!documentRef?.dispatchEvent) return;
  const event = typeof documentRef.defaultView?.CustomEvent === 'function' ? new documentRef.defaultView.CustomEvent('lecco-data-mode', { detail: { mode } }) : new CustomEvent('lecco-data-mode', { detail: { mode } });
  documentRef.dispatchEvent(event);
}

function unavailablePacket(mode, error) {
  const code = String(error?.code ?? error?.message ?? 'READ_FAILED');
  const permission = /permission|auth|acl|denied/i.test(code);
  return { schema: 'g4-data-v1', mode, source: mode === 'live' ? 'live' : 'archived-real', evidenceKind: mode === 'live' ? 'live' : 'archived-real', live: false, fresh: false, capturedAtUTC: null, results: null, status: code === 'LOADING' ? 'loading' : permission ? 'denied' : 'error', reason: permission ? 'PERMISSION' : 'READ_FAILED', code };
}

export function createG4Controller({ root, modeSelect, refreshButton, sourceMessage, scenarioSelect, documentRef = globalThis.document, fetchImpl = globalThis.fetch, autoStart = true } = {}) {
  const resolve = value => typeof value === 'string' ? documentRef?.querySelector(value) : value;
  const overview = resolve(root) ?? documentRef?.querySelector?.('#g4-overview');
  const select = resolve(modeSelect) ?? documentRef?.querySelector?.('#data-mode');
  const refresh = resolve(refreshButton) ?? documentRef?.querySelector?.('#g4-refresh');
  const message = resolve(sourceMessage) ?? documentRef?.querySelector?.('#g4-source-message');
  const scenario = resolve(scenarioSelect) ?? documentRef?.querySelector?.('#g4-mock-scenario');
  if (!overview) throw new TypeError('G4_OVERVIEW_CONTAINER');
  let mode = ['record', 'mock', 'live'].includes(select?.value) ? select.value : 'record';
  let scenarioName = MOCK_SCENARIOS.includes(scenario?.value) ? scenario.value : 'WAN_DOWN';
  let epoch = 0; let requestController = null; let stopped = false; let destroyed = false;
  const setMessage = value => { if (message) message.textContent = value; };
  const cancel = () => { epoch += 1; requestController?.abort(); requestController = null; };
  const renderPacket = packet => renderG4Overview(overview, createG4ViewModel(packet, { mode }));
  const load = async (requestedMode = mode,{quiet=false}={}) => {
    if (destroyed || stopped || documentRef.hidden) return { accepted: false, reason: 'STOPPED' };
    mode = requestedMode; const current = ++epoch; requestController?.abort(); requestController = null;
    if (mode === 'mock') {
      const packet = createMockPacket(scenarioName); if (current !== epoch) return { accepted: false, reason: 'STALE' }; renderPacket(packet); setMessage(`Mock 情景 · ${scenarioName}`); return { accepted: true, packet };
    }
    if(!quiet)renderPacket(unavailablePacket(mode,{code:'LOADING'}));
    const controller = new AbortController(); requestController = controller; setMessage(mode === 'record' ? '正在读取历史归档…' : '实时会话未授权时保持空态，不回退历史数据…');
    try {
      const packet = await fetchG4Overview(mode, { fetchImpl, signal: controller.signal });
      if (current !== epoch || controller.signal.aborted || destroyed || stopped) return { accepted: false, reason: 'STALE' };
      renderPacket(packet); setMessage(mode === 'record' ? '历史归档已读取 · 非实时' : packet.status === 'available' ? (documentRef.documentElement?.dataset?.localReplay==='true'?'本地真实快照回放已读取 · 不连接设备':'实时只读结果已读取') : `实时数据不可用 · ${safeText(packet.reason)}`); return { accepted: true, packet };
    } catch (error) {
      if (current !== epoch || controller.signal.aborted || destroyed || stopped) return { accepted: false, reason: 'STALE' };
      console.error('[Lecco G4 local read] '+JSON.stringify({name:String(error?.name??'Error'),code:String(error?.code??''),message:String(error?.message??'').slice(0,240)}));
      const packet = unavailablePacket(mode, error); renderPacket(packet); setMessage(mode === 'live' ? `实时数据不可用 · ${packet.reason}` : `历史数据读取失败 · ${packet.reason}`); return { accepted: true, packet, error };
    } finally { if (requestController === controller) requestController = null; }
  };
  const onMode = () => { const next = ['record', 'mock', 'live'].includes(select?.value) ? select.value : 'record'; cancel();mode=next;if(!documentRef.hidden)stopped=false; if (documentRef.documentElement) documentRef.documentElement.dataset.dataMode = next; dispatchMode(next, documentRef); void load(next); };
  const onRefresh = () => { if (documentRef.hidden) { stopped = true; setMessage('页面隐藏 · 请在页面恢复后显式刷新'); return; } stopped = false; void load(mode); };
  const onScenario = () => { scenarioName = MOCK_SCENARIOS.includes(scenario?.value) ? scenario.value : 'WAN_DOWN'; if (mode === 'mock'&&!documentRef.hidden){stopped=false;void load('mock');} };
  const onVisibility = () => { if (documentRef.hidden) { stopped = true; cancel(); setMessage('页面隐藏 · G4 数据读取已停止；请显式刷新恢复'); } };
  const onPageHide = () => { stopped = true; cancel(); };
  const onPageShow = event => { if(event.persisted){stopped=true;cancel();setMessage('页面已恢复 · 请显式刷新 G4 数据');} };
  select?.addEventListener?.('change', onMode); refresh?.addEventListener?.('click', onRefresh); scenario?.addEventListener?.('change', onScenario); documentRef.addEventListener?.('visibilitychange', onVisibility); documentRef.defaultView?.addEventListener?.('pagehide', onPageHide); documentRef.defaultView?.addEventListener?.('pageshow', onPageShow);
  const destroy = () => { if (destroyed) return; destroyed = true; cancel(); select?.removeEventListener?.('change', onMode); refresh?.removeEventListener?.('click', onRefresh); scenario?.removeEventListener?.('change', onScenario); documentRef.removeEventListener?.('visibilitychange', onVisibility); documentRef.defaultView?.removeEventListener?.('pagehide', onPageHide); documentRef.defaultView?.removeEventListener?.('pageshow', onPageShow); };
  const start = () => { if (documentRef.hidden) { stopped = true; setMessage('页面隐藏 · 请在页面恢复后显式刷新'); return Promise.resolve({ accepted: false, reason: 'STOPPED' }); } stopped = false; return load(mode); };
  if (autoStart) void load(mode);
  return Object.freeze({ load, start, cancel, destroy, get busy() { return requestController !== null; }, get mode() { return mode; }, get stopped() { return stopped; }, get epoch() { return epoch; } });
}
