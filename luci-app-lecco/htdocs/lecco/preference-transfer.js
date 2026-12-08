const FORMAT = 'LECCO-DISPLAY-PREFERENCES-1';
const THEMES = ['system','light','dark'];
const FIELDS = ['band','rsrp','rsrq','sinr','arfcn','pci'];

function exact(value,keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key=>Object.hasOwn(value,key));
}

export function parsePreferenceTransfer(text) {
  if (typeof text !== 'string' || text.length > 2048) throw Error('TRANSFER_SIZE');
  const packet = JSON.parse(text);
  if (!exact(packet,['format','theme','homeCards','cellularDisplay','wanTechnical']) || packet.format !== FORMAT ||
      !THEMES.includes(packet.theme) || !exact(packet.homeCards,['first','clash','cellular']) ||
      !['clash','cellular'].includes(packet.homeCards.first) ||
      typeof packet.homeCards.clash !== 'boolean' || typeof packet.homeCards.cellular !== 'boolean' ||
      !exact(packet.cellularDisplay,['important','showRadioDetails']) ||
      typeof packet.cellularDisplay.showRadioDetails !== 'boolean' || typeof packet.wanTechnical !== 'boolean')
    throw Error('TRANSFER_SCHEMA');
  const {important} = packet.cellularDisplay;
  if (!Array.isArray(important) || important.length > FIELDS.length ||
      new Set(important).size !== important.length || !important.every(field=>FIELDS.includes(field)))
    throw Error('TRANSFER_FIELDS');
  return packet;
}

export function buildPreferenceTransfer(preferences) {
  const {theme,homeCards,cellularDisplay,wan} = preferences;
  const text = JSON.stringify({format:FORMAT,theme,homeCards,cellularDisplay,wanTechnical:wan.showTechnical},null,2);
  parsePreferenceTransfer(text);
  return text;
}

export function attachPreferenceTools(host,store) {
  const status = host.querySelector('#preference-storage-status');
  const transfer = host.querySelector('#preference-transfer-text');
  const message = host.querySelector('#preference-transfer-status');
  const migrate = host.querySelector('#preference-migrate');
  const reset = host.querySelector('#preference-reset');
  const restore = host.querySelector('#preference-restore');
  const backups = host.querySelector('#preference-backups');
  const storageWarning = {
    LEGACY:'检测到旧格式。原始偏好已保留，确认转换前更改仅在当前页面有效。',
    INVALID:'偏好无法读取。当前展示默认设置，原始偏好已保留。',
    UNSUPPORTED:'当前版本无法读取该偏好格式。原始偏好已保留。',
    UNAVAILABLE:'浏览器存储不可用。当前更改仅在此页面有效。',
    CONFLICT:'另一页面已修改偏好，请刷新后重新操作。'
  };
  const settings = host.ownerDocument.querySelector('#settings-card');
  function render() {
    const kind = store.status;
    status.textContent = storageWarning[kind] ?? '';
    status.hidden = kind === 'READY';
    settings.dataset.preferenceStorageState = kind;
    migrate.hidden = kind !== 'LEGACY';
    reset.hidden = !['INVALID','UNSUPPORTED'].includes(kind);
    const count = store.backupCount();
    restore.hidden = !count;
    backups.parentElement.hidden = !count;
    if(count!==backups.options.length) {
      backups.replaceChildren();
      for(let index=0;index<count;index++) {
        const option=host.ownerDocument.createElement('option');
        option.value=String(index);
        option.textContent='备份 '+(index+1);
        backups.append(option);
      }
    }
  }
  function apply(action,description) {
    if (!globalThis.confirm(description)) return;
    if (action()) globalThis.location.reload();
    else { render(); message.textContent = '操作未完成。请检查浏览器存储或刷新后重试。'; }
  }
  migrate.onclick = () => apply(store.migrate,'在当前浏览器保留原始副本，并转换旧偏好？');
  reset.onclick = () => apply(store.reset,'在当前浏览器保留原始副本，并以默认设置开始？');
  restore.onclick = () => apply(()=>store.restore(Number(backups.value)),
    '保留当前副本，并恢复所选的本机偏好备份？');
  host.querySelector('#preference-export').onclick = () => {
    transfer.value = buildPreferenceTransfer(store.preferences);
    transfer.select();
    message.textContent = '显示偏好已生成，可手动复制到目标入口。';
  };
  host.querySelector('#preference-import').onclick = () => {
    let packet;
    try { packet = parsePreferenceTransfer(transfer.value); }
    catch { message.textContent = '无法导入。请粘贴 Lecco 生成的显示偏好。'; return; }
    apply(()=>{
      const prefs = store.preferences;
      return store.importDisplay({...prefs,theme:packet.theme,homeCards:packet.homeCards,
        cellularDisplay:packet.cellularDisplay,wan:{...prefs.wan,showTechnical:packet.wanTechnical}});
    },'用导入的主题、首页卡片、5G 和 WAN 显示选项替换本浏览器的对应项？');
  };
  render();
  return render;
}
