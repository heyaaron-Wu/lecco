import{displayPreferences}from'./preferences.js';
import{validateReachabilityTargets,REACHABILITY_TARGETS}from'./reachability.js';
const reachPrefs=v=>{const r=validateReachabilityTargets(v);return r.ok?r.targets:REACHABILITY_TARGETS.map(x=>({...x}));};
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export function validatePlugin(input) {
  if (!input || typeof input !== 'object') throw new Error('入口必须是有效对象。');
  const name = clean(input.name, 32), group = clean(input.group, 24), icon = clean(input.icon, 2);
  if (!name || !group || !icon) throw new Error('请填写名称、图标和分组。');
  let url; try { url = new URL(input.url); } catch { throw new Error('请输入完整的 http:// 或 https:// 地址。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || /[\u0000-\u0020]/.test(input.url)) throw new Error('仅允许 HTTP/HTTPS；禁止凭据、空白字符和查询参数。');
  if (url.hash && /(?:token|secret|password|cookie|subscription|auth)[=:]/i.test(url.hash)) throw new Error('片段中不能包含敏感参数。');
  return { name, group, icon, url: url.href, hidden: !!input.hidden, mode: 'external' };
}
export function movePlugin(items, index, delta) {
  const next = items.slice(), target = index + delta;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]]; return next;
}
export function editPlugin(items, index, input) {
  if (!Array.isArray(items) || !items[index]) throw new Error('入口不存在。');
  const current = items[index];
  const nextValue = validatePlugin({...input, hidden: current.hidden});
  const next = items.slice();
  next[index] = {...nextValue, mode: current.mode || nextValue.mode};
  return next;
}
export function editPluginByRef(items, target, input) {
  const index = Array.isArray(items) ? items.indexOf(target) : -1;
  if (index < 0) throw new Error('该入口已被移除，请重新打开编辑。');
  return editPlugin(items, index, input);
}
export function normalizePreferences(raw = {}) {
  return {
    ...displayPreferences(raw),
    reachabilityTargets: reachPrefs(raw.reachabilityTargets),
    summarySelector: typeof raw.summarySelector === 'string' && raw.summarySelector.length <= 128 &&
      !/[\x00-\x1f\x7f]/.test(raw.summarySelector) ? raw.summarySelector : '',
    ...(typeof raw.summarySelectorIdentity === 'string' && raw.summarySelectorIdentity.length <= 65536
      ? {summarySelectorIdentity:raw.summarySelectorIdentity} : {}),
    group: typeof raw.group === 'string' && raw.group.length < 64 ? raw.group : 'selector',
    plugins: Array.isArray(raw.plugins) ? raw.plugins.slice(0,12).flatMap(item => {
      try { return [validatePlugin(item)]; } catch { return []; }
    }) : []
  };
}
