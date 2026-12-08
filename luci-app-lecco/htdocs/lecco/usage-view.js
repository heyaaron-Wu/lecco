import {weeklyUsage,usageExport,usageCsv} from './traffic-analysis.js';
import {downloadReport} from './report-download.js';
import {installDisclosureMenu} from './components.js';

const URL = '/cgi-bin/lecco-usage';
const pair = value => Array.isArray(value) && value.length===2 && value.every(v=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v));
const asDate = day => new Date(day*86400000).toISOString().slice(0,10);
const sum = v => BigInt(v[0])+BigInt(v[1]);
const conditions = {
  OK:'正在统计', BASELINE:'建立上行基线', NO_UPLINK:'上行不可判定或已断开', CLOCK_OR_DELAY:'时间异常或采样间隔过长',
  CALENDAR_BEHIND:'已恢复采集，当前日期早于历史记录',
  COUNTER_RESET_OR_WRAP:'计数器归零或回绕', DAY_BOUNDARY:'跨日流量尚未归入单日', LEDGER_LIMIT:'账本已达容量上限',
  STORAGE_RECOVERY_REQUIRED:'历史需要恢复', STOPPED:'统计已停止'
};
const storageStates = {
  OK:'正常', STORAGE_UNAVAILABLE:'持久化目录不可用', CORRUPT_RECOVERED:'已读取上一份有效记录，等待恢复',
  CORRUPT:'账本损坏，等待恢复', PERSISTENCE_FAILED:'持久化失败，近期数据可能丢失', LEDGER_LIMIT:'已达容量上限'
};
const units=['B','KiB','MiB','GiB','TiB','PiB','EiB','ZiB','YiB'];
function bytes(value) {
  const n=BigInt(value);
  let base=1n,i=0;
  while(i+1<units.length&&n>=base*1024n){base*=1024n;i++;}
  if(!i)return n.toString()+' B';
  const scaled=(n*100n+base/2n)/base;
  return (scaled/100n)+'.'+String(scaled%100n).padStart(2,'0')+' '+units[i];
}
function valid(packet) {
  if(packet?.schema!=='LECCO-USAGE-1'||packet.source!=='KERNEL_MAIN_IPV4_DEVICE'||
     packet.timezone!=='UTC+08:00'||!Object.hasOwn(conditions,packet.condition)||
     !Object.hasOwn(storageStates,packet.persistence)||!Number.isSafeInteger(packet.ageSeconds)||packet.ageSeconds<0)
    return false;
  const d=packet.data;
  if(d===null)return true;
  return d&&Number.isInteger(d.day)&&d.day>=19723&&d.day<=47481&&
    /^20\d\d-(0[1-9]|1[0-2])$/.test(d.month)&&pair(d.total)&&pair(d.unassigned)&&pair(d.week)&&
    Number.isInteger(d.weekDays)&&d.weekDays>=0&&d.weekDays<=7&&Number.isInteger(d.gaps)&&d.gaps>=0&&
    Array.isArray(d.days)&&d.days.length<=367&&d.days.every(row=>Array.isArray(row)&&row.length===3&&
      Number.isInteger(row[0])&&row[0]>=d.day-366&&row[0]<=d.day&&pair(row.slice(1)))&&
    d.months&&typeof d.months==='object'&&!Array.isArray(d.months)&&Object.keys(d.months).length<=1210&&
    Object.entries(d.months).every(([m,v])=>/^20\d\d-(0[1-9]|1[0-2])$/.test(m)&&pair(v));
}
const SVG = 'http://www.w3.org/2000/svg';
const dateLabel = date => date.slice(5);
const ratio = (n, denominator) => Number(n * 1000000n / (denominator || 1n)) / 1000000;
const chartRect = (svg, x, y, width, height, cls) => {
  if (height > 0) svg.append(svgNode('rect', {x,y,width,height,class:cls}));
};

function svgNode(name, attributes, text) {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
  if (text != null) el.textContent = text;
  return el;
}

function unitIndex(value) {
  let index = 0;
  while (index < units.length - 1 && value >= 1024n ** BigInt(index + 1)) index++;
  return index;
}
function inUnit(value, index) {
  if (!index) return String(value);
  const base = 1024n ** BigInt(index);
  const scaled = (value * 100n + base / 2n) / base;
  const fraction = String(scaled % 100n).padStart(2, '0').replace(/0+$/, '');
  return String(scaled / 100n) + (fraction ? '.' + fraction : '');
}
function axisFor(max) {
  let step = 1n;
  while (step * 4n < max) step *= 2n;
  const count = Number((max + step - 1n) / step) || 1;
  const top = step * BigInt(count);
  return {step, count, top, unit:unitIndex(top)};
}
function dailySeries(data, length, end = data.day) {
  const entries = new Map(data.days.map(([day, ...values]) => [day, values]));
  return Array.from({length}, (_, index) => {
    const day = end - length + 1 + index;
    return {date:asDate(day), value:entries.get(day)};
  });
}
function monthlySeries(data, year) {
  const length = data.month.startsWith(year + '-') ? Number(data.month.slice(5)) : 12;
  return Array.from({length}, (_, index) => {
    const date = year + '-' + String(index + 1).padStart(2, '0');
    return {date, value:Object.hasOwn(data.months,date) ? data.months[date] : undefined};
  });
}
function peak(series) {
  return series.reduce((max, {value}) => value && sum(value) > max ? sum(value) : max, 0n);
}
function drawBar(svg, value, x, base, width, height, max) {
  if (!value || sum(value) === 0n) {
    svg.append(svgNode('line', {x1:x,y1:base-2,x2:x+width,y2:base-2,class:value?'usage-zero-mark':'usage-missing-mark'}));
    return;
  }
  const down = height * ratio(BigInt(value[0]),max);
  const total = height * ratio(sum(value),max);
  chartRect(svg, x, base-down, width, down, 'usage-download');
  chartRect(svg, x, base-total, width, total-down, 'usage-upload');
}
function localTime(epoch) {
  if (!Number.isSafeInteger(epoch) || epoch < 1704067200 || epoch >= 4102444800) return '—';
  return new Date((epoch + 28800) * 1000).toISOString().slice(0,19).replace('T',' ');
}

const gapReasons = {
  COLLECTOR_RESTART:'采集进程重启', NO_UPLINK:'没有可核实的上行计数', SOURCE_CHANGED:'上行采样身份变化',
  COUNTER_RESET_OR_WRAP:'计数器重置或回绕', CLOCK_UNVERIFIED:'设备时钟待确认',
  SAMPLE_DELAY:'采样间隔过长', CLOCK_OR_INTERVAL:'时间与采样边界不一致',
  LEDGER_LIMIT:'账本达到限制', STORAGE_RECOVERY_REQUIRED:'账本需要恢复',
  DAY_BOUNDARY:'同月跨日', MONTH_BOUNDARY:'跨月边界', CALENDAR_BEHIND:'校时后日期早于已有日记录'
};
const gapEffects = {
  UNOBSERVED:'区间未能可靠计量，日、月和累计均可能少计。缺失字节数未知。',
  INTERVAL_ONLY:'采样端点的计数未改变，区间连续性未验证。',
  DAY_UNASSIGNED:'对应日无法分配，月和累计已计入。',
  MONTH_UNASSIGNED:'对应日和月无法分配，累计已计入。'
};
const knownImpact = ({effect,bytes:amount}) => effect.endsWith('_UNASSIGNED')
  ? `已计入累计：下载 ${bytes(amount[0])}，上传 ${bytes(amount[1])}。` : '';
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
const validEvent = row => row && nonnegative(row.number) && Object.hasOwn(gapEffects,row.effect) &&
  Array.isArray(row.reasons) && row.reasons.length>0 && row.reasons.length<=Object.keys(gapReasons).length &&
  row.reasons.every(reason=>Object.hasOwn(gapReasons,reason)) && pair(row.bytes) &&
  (row.at===null||localTime(row.at)!=='—') && (row.endedAt===null||localTime(row.endedAt)!=='—') &&
  typeof row.active==='boolean';

export function describeUsageContinuity(data) {
  if (!data) return null;
  const c=data.continuity;
  const tracked=c?.version===1 && [c.tracked,c.undated,c.unclassified,c.monthCount].every(nonnegative) &&
    c.tracked+c.unclassified===data.gaps && c.monthCount+c.undated<=c.tracked &&
    Array.isArray(c.recent) && c.recent.length<=24 && c.recent.length<=c.tracked &&
    c.recent.every(validEvent);
  const recent=tracked?c.recent:[];
  const latest=recent.at(-1);
  const undated=tracked?c.undated+c.unclassified:data.gaps;
  return {
    summary:data.gaps?`累计 ${data.gaps} 次连续性事件`:'暂无已知连续性事件',
    needsAttention:latest?.active===true && latest.effect==='UNOBSERVED',
    month:tracked?`${data.month} · ${c.monthCount} 次有日期的新增事件`:'旧版本未记录事件月份',
    latest:latest ? latest.at===null?'时间未确认':localTime(latest.at) : data.gaps?'旧版本未记录':'—',
    undated:undated?`${undated} 次未录入可信日期，不分配到月份。`:'—',
    events:recent.slice().reverse().map(row=>({number:row.number,
      start:row.at===null?'时间未确认':localTime(row.at),
      end:row.active?'持续中':row.endedAt===null?'结束时间未确认':localTime(row.endedAt),
      cause:row.reasons.map(reason=>gapReasons[reason]).join('、'),
      impact:gapEffects[row.effect]+knownImpact(row)}))
  };
}

export function attachUsage(home, detail, {onPacket=()=>{}}={}) {
  const doc = home.ownerDocument;
  const win = doc.defaultView;
  const by = id => doc.getElementById(id);
  const make = (tag, text, cls) => {
    const el = doc.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const rangeButtons = [...detail.querySelectorAll('[data-usage-range]')];
  const plot = by('usage-plot'), point = by('usage-point'), year = by('usage-year');
  const prev = by('usage-prev'), next = by('usage-next');
  const missingControl=by('usage-show-missing');
  let timer = null, expiry = null, expiresAt = 0, request = null, packet = null, failure = null;
  let expired = false;
  const current = () => !!packet && !failure && win.performance.now() < expiresAt;
  let activeView = null, range = '7', chosenYear = '', selected = '', series = [], geometry = null, showAllRecords = false,custom=null;
  let showMissing=false,plotKey='';
  const dates=make('form',null,'usage-custom-dates');
  dates.hidden=true;
  dates.setAttribute('aria-label','自定义日期范围');
  const dateInput=label=>{
    const field=make('label',label),input=make('input');
    input.type='date';input.required=true;field.append(input);dates.append(field);return input;
  };
  const from=dateInput('开始'),to=dateInput('结束'),apply=make('button','查看'),dateError=make('span');
  dateError.setAttribute('role','alert');dates.append(apply,dateError);
  by('usage-period').parentElement.parentElement.after(dates);
  const exportMenu=make('details',null,'usage-export-menu');
  const exportTitle=make('summary','导出','ui-control-outline');
  const exports=make('div',null,'usage-exports');
  for(const format of ['CSV','JSON']){
    const button=make('button','导出 '+format);button.type='button';
    button.addEventListener('click',()=>{
      if(!packet?.data||!series.length||!current())return;
      const period=range==='month'?'month':range==='week'?'week':'day',data=usageExport(packet,series,period);
      downloadReport(doc,'lecco-traffic.'+format.toLowerCase(),format==='CSV'?usageCsv(data):JSON.stringify(data,null,2),
        format==='CSV'?'text/csv':'application/json');
      closeExport(true);
    });
    exports.append(button);
  }
  exportMenu.append(exportTitle,exports);
  by('usage-chart-actions').append(exportMenu);
  const closeExport=installDisclosureMenu(exportMenu);
  const showExport=visible=>{if(!visible)closeExport();exportMenu.hidden=!visible;};
  dates.addEventListener('submit',event=>{
    event.preventDefault();
    const start=Math.floor(Date.parse(from.value)/86400000),end=Math.floor(Date.parse(to.value)/86400000),day=packet?.data?.day;
    if(!Number.isSafeInteger(day)||!Number.isInteger(start)||!Number.isInteger(end)||start>end||end-start>=62||start<day-366||end>day){
      dateError.textContent='请选择已有历史范围内最多 62 天，且开始日期不晚于结束日期。';return;
    }
    dateError.textContent='';custom=[start,end];selected='';showAllRecords=false;renderDetail();
  });

  function field(label, value, cls) {
    const item = make('div',null,cls);
    item.append(make('dt',label), make('dd',value));
    return item;
  }
  function metric(label, value, caption = '') {
    const m = field(label, value ? null : '—');
    if (value) {
      const [amount,unit] = bytes(sum(value)).split(' ');
      m.lastElementChild.append(make('span',amount,'usage-number'),' ',make('span',unit,'usage-unit'));
    }
    if (caption || !value) m.append(make('small',caption || '无记录'));
    return m;
  }
  function statusAndWarning(view) {
    const d = packet?.data;
    const coverage = describeUsageContinuity(d);
    const status = failure ? failure + (d ? ' · 显示上次读取' : '') : !packet ? '等待读取' :
      current() ? conditions[packet.condition] : '数据过期 · 显示上次读取';
    if(view==='detail')showExport(current()&&!!d&&!!series.length);
    const notes = [];
    if (view === 'home' && coverage?.needsAttention && current()) notes.push('近期用量可能不完整');
    if (view === 'detail' && d && sum(d.unassigned) > 0n) notes.push('部分用量未归入每日。跨日但仍在同月的用量计入当月，其余仅计入累计');
    if (view === 'home' && packet && packet.persistence !== 'OK') notes.push('存储：'+storageStates[packet.persistence]);
    by('usage-'+view+'-status').textContent = status;
    if (view === 'detail') {
      const storage = by('usage-detail-storage'), continuity = by('usage-detail-continuity');
      storage.textContent = packet ? storageStates[packet.persistence] : '—';
      storage.dataset.warning = String(!!packet && packet.persistence !== 'OK');
      continuity.textContent = coverage?.summary ?? '—';
      continuity.dataset.warning = String(!!coverage?.needsAttention);
      by('usage-continuity-history').hidden = !d?.gaps;
      if (d?.gaps) {
        by('usage-continuity-fields').replaceChildren(field('最近记录',coverage.latest),field('本自然月',coverage.month),
          field('日期未知',coverage.undated),field('保留范围','最近 24 条详情，较早记录计入累计，有日期的记录保留月计数。'));
        by('usage-continuity-events').replaceChildren(...coverage.events.map(event=>{
          const item=make('li');
          item.append(make('strong',`#${event.number} · ${event.cause}`),make('div',`${event.start} · ${event.end}`),make('p',event.impact));
          return item;
        }));
      }
    }
    const warning = by('usage-'+view+'-warning');
    warning.textContent = notes.length ? view==='home' ? notes.join(' · ') : notes.join('。') + '。' : '';
    warning.hidden = !notes.length;
  }
  function renderHome() {
    statusAndWarning('home');
    const data = packet?.data, entries = data ? dailySeries(data,7) : [];
    const today = entries.at(-1)?.value;
    by('usage-home-figures').replaceChildren(metric('今日用量',today),metric('本月用量',data?.months[data.month]));
    const share = by('usage-ratio');
    const labels = make('div',null,'usage-ratio-labels');
    labels.append(make('span','下载 '+(today ? bytes(today[0]) : '—'),'usage-rx'),
      make('span','上传 '+(today ? bytes(today[1]) : '—'),'usage-tx'));
    const track = svgNode('svg',{class:'usage-ratio-track',viewBox:'0 0 1000 6',preserveAspectRatio:'none',role:'img',
      'aria-label':today ? sum(today) > 0n ? '今日用量构成' : '今日用量为零' : '今日无记录'});
    track.append(svgNode('rect',{x:0,y:0,width:1000,height:6,class:'usage-track-fill'}));
    if (today && sum(today) > 0n) {
      const down = ratio(BigInt(today[0]),sum(today))*1000;
      chartRect(track,0,0,down,6,'usage-download');
      chartRect(track,down,0,1000-down,6,'usage-upload');
    }
    share.replaceChildren(track,labels);
    const spark = by('usage-spark'), sparkLabels = by('usage-spark-labels'), max = peak(entries);
    spark.replaceChildren(svgNode('line',{x1:0,y1:69,x2:360,y2:69,class:'usage-grid-line'}));
    sparkLabels.replaceChildren();
    if (entries.length) {
      const slot = 360 / entries.length;
      entries.forEach(({value}, index) => drawBar(spark,value,index*slot+slot*.27,69,slot*.46,62,max));
      sparkLabels.append(make('span',dateLabel(entries[0].date)),make('span','今天'));
    } else {
      sparkLabels.append(make('span','暂无记录'));
    }
    const count = entries.filter(e => e.value).length;
    spark.setAttribute('aria-label',count?'近 7 天上传和下载用量，'+count+' 天有记录':'近 7 天暂无记录');
  }
  function renderPlot() {
    if (activeView !== 'detail' || doc.hidden) return;
    const empty = !series.some(e => e.value);
    plot.toggleAttribute('hidden',empty);
    if (empty) { plot.replaceChildren(); geometry = null; plotKey='';return; }
    const measured = Math.floor(plot.clientWidth);
    if (!measured) return;
    const width = measured, height = width < 420 ? 188 : width < 760 ? 226 : 250;
    const axis = axisFor(peak(series));
    const left = 38, right = 9, top = 23, base = height - 29;
    const slot = (width-left-right)/series.length;
    geometry = {width,left,slot};
    const key=JSON.stringify([width,series.map(({date,value})=>[date,value]),selected]);
    if(key===plotKey)return;
    plotKey=key;
    plot.setAttribute('viewBox','0 0 '+width+' '+height);
    plot.setAttribute('aria-label','上传与下载堆叠柱状图，刻度单位 '+units[axis.unit]+'。可用图表下方控件选择日期。');
    plot.replaceChildren(svgNode('text',{x:0,y:13,class:'usage-axis-unit'},units[axis.unit]));
    for (let i=0;i<=axis.count;i++) {
      const y = base - (base-top)*i/axis.count;
      plot.append(svgNode('line',{x1:left,y1:y,x2:width-right,y2:y,class:'usage-grid-line'}),
        svgNode('text',{x:left-6,y:y+4,'text-anchor':'end',class:'usage-axis-label'},inUnit(BigInt(i)*axis.step,axis.unit)));
    }
    const interval = Math.max(1,Math.ceil(36/slot));
    const barWidth = Math.max(1,Math.min(slot*.56,42));
    series.forEach(({date,value},i) => {
      const x = left + i*slot;
      const center = x + slot/2;
      if (date === selected) plot.append(svgNode('rect',{x:x+1,y:top,width:Math.max(1,slot-2),height:base-top,
        rx:4,class:'usage-selected-bar'}));
      const g = svgNode('g',{'data-usage-date':date,'data-value-state':!value?'missing':sum(value)===0n?'zero':'recorded'});
      drawBar(g,value,center-barWidth/2,base,barWidth,base-top,axis.top);
      plot.append(g);
      const last = i === series.length-1;
      if (last || (i%interval === 0 && series.length-1-i >= interval)) {
        const label = dateLabel(date);
        plot.append(svgNode('text',{x:Math.min(width-15,Math.max(left+8,center)),y:height-7,
          'text-anchor':'middle',class:'usage-axis-label'},label));
      }
    });
  }
  function technical(entry) {
    const data = packet?.data;
    const values = [
      ['统计接口',packet?.device || '—'],['来源','IPv4 主路由表选中的物理接口 · 内核字节计数'],
      ['最后有效统计',localTime(packet?.lastSample)],['最近落盘',localTime(data?.savedAt)],['时区',packet?.timezone || 'UTC+08:00'],
      ['存储状态',packet ? storageStates[packet.persistence] : '—'],
      ['连续性',describeUsageContinuity(data)?.summary ?? '—'],
      ['所选记录原始字节',entry?.value ? '下载 '+entry.value[0]+' B · 上传 '+entry.value[1]+' B · 合计 '+sum(entry.value)+' B' : '—'],
      ['累计原始字节',data?.since != null ? '下载 '+data.total[0]+' B · 上传 '+data.total[1]+' B · 合计 '+sum(data.total)+' B' : '—']
    ];
    if (data && sum(data.unassigned) > 0n) {
      const rawPair = ([rx,tx]) => '下载 '+rx+' B · 上传 '+tx+' B';
      const monthly = Object.values(data.months).reduce(([rx,tx], row)=>[rx+BigInt(row[0]),tx+BigInt(row[1])],[0n,0n]);
      const remainder = data.total.map((n,i)=>BigInt(n)-monthly[i]);
      values.push(['未归入每日',rawPair(data.unassigned)]);
      if (remainder.every((n,i)=>n>=0n && n<=BigInt(data.unassigned[i])))
        values.push(['累计中未归入月汇总',rawPair(remainder)]);
    }
    by('usage-technical-fields').replaceChildren(...values.map(([name,value])=>field(name,value)));
  }
  function select(index) {
    if (index < 0 || index >= series.length) return;
    const entry = series[index];
    selected = entry.date;
    point.value = selected;
    prev.disabled = index === 0;
    next.disabled = index === series.length-1;
    const values = entry.value;
    by('usage-point-values').replaceChildren(field('下载',values ? bytes(values[0]) : '—','usage-rx'),
      field('上传',values ? bytes(values[1]) : '—','usage-tx'),
      field('总量',values ? bytes(sum(values)) : '无记录'));
    technical(entry);
    drawDetailPlot();
  }
  function drawDetailPlot() {
    const empty = !series.some(e=>e.value);
    by('usage-empty').hidden = !empty;
    plot.toggleAttribute('hidden',empty);
    renderPlot();
  }
  function replaceOptions(selectEl, items, value) {
    if (selectEl.options.length !== items.length ||
        items.some(([id,label],i)=>selectEl.options[i]?.value !== id || selectEl.options[i]?.textContent !== label)) {
      selectEl.replaceChildren(...items.map(([id,label])=>Object.assign(make('option',label),{value:id})));
    }
    selectEl.value = value;
  }
  function renderRecords(entries) {
    const newest = entries.slice().reverse();
    const shown = showAllRecords ? newest : newest.slice(0,7);
    by('usage-history-table').hidden = !shown.length;
    by('usage-records-empty').hidden = !!shown.length;
    by('usage-record-actions').hidden = newest.length <= 7;
    by('usage-record-count').textContent = '显示 '+shown.length+' / '+newest.length+' 条';
    const button = by('usage-more-records');
    button.textContent = showAllRecords ? '收起明细' : '展开全部';
    button.setAttribute('aria-expanded',String(showAllRecords && newest.length > 7));
    const body=by('usage-records');
    const key=JSON.stringify(shown);
    if(body.dataset.records===key)return;
    body.dataset.records=key;
    body.replaceChildren(...shown.map(({date,end,value})=>{
      const row = make('tr'), label = make('th',date);
      label.scope = 'row';
      if(end&&end!==date)label.title=date+' 至 '+end;
      if(value)row.append(label,...[bytes(value[0]),bytes(value[1]),bytes(sum(value))].map(v=>make('td',v)));
      else{
        const empty=make('td','无记录','usage-record-missing');
        empty.colSpan=3;
        row.append(label,empty);
      }
      return row;
    }));
  }
  function renderDetail() {
    statusAndWarning('detail');
    const data = packet?.data, monthly = range === 'month';
    const avg = data?.weekDays ? data.week.map(n => BigInt(n)/BigInt(data.weekDays)) : null;
    const [yesterday,today] = data ? dailySeries(data,2).map(row=>row.value) : [];
    by('usage-detail-primary').replaceChildren(metric('今日用量',today),metric('本月用量',data?.months[data.month]));
    by('usage-detail-figures').replaceChildren(metric('昨日用量',yesterday),
      metric('近 7 天日均',avg,avg ? data.weekDays+' 天有记录' : '无记录'),metric('累计用量',data?.since != null ? data.total : null));
    const yearValues = data && monthly ? [...new Set([data.month.slice(0,4),...Object.keys(data.months).map(m=>m.slice(0,4))])].sort().reverse() : [];
    by('usage-year-wrap').hidden = !monthly || !yearValues.length;
    if (!yearValues.includes(chosenYear) && yearValues.length) chosenYear = yearValues[0];
    replaceOptions(year,yearValues.map(y=>[y,y+' 年']),chosenYear);
    series = !data ? [] : monthly ? monthlySeries(data,chosenYear) : range==='week' ? weeklyUsage(data) :
      range==='custom' ? custom ? dailySeries(data,custom[1]-custom[0]+1,custom[1]) : [] : dailySeries(data,Number(range));
    showExport(current()&&!!data&&!!series.length);
    dates.hidden=range!=='custom';
    if(data){
      from.min=to.min=asDate(data.day-366);
      from.max=to.max=asDate(data.day);
      if(!from.value)from.value=asDate(data.day-6);
      if(!to.value)to.value=asDate(data.day);
    }
    const entries = series.filter(e=>e.value);
    by('usage-period').textContent = series.length ? series[0].date+' – '+(series.at(-1).end??series.at(-1).date)+' · '+entries.length+' '+(monthly?'个月':range==='week'?'周':'天')+'有记录'+
      (range==='week'?' · 周一开始，仅合计有记录日期':'') : '';
    by('usage-date-column').textContent = monthly?'月份':range==='week'?'周起始日':'日期';
    missingControl.parentElement.hidden=!series.length||entries.length===series.length;
    renderRecords(showMissing?series:entries);
    by('usage-inspector').hidden = !entries.length;
    if (!entries.length) {
      technical(null);
      drawDetailPlot();
      return;
    }
    let index = series.findIndex(e=>e.date===selected);
    if (index < 0) index = series.lastIndexOf(entries.at(-1));
    replaceOptions(point,series.map(({date,value})=>[date,date+(!value?' · 无记录':sum(value)===0n?' · 零用量':'')]),series[index].date);
    select(index);
  }

  plot.addEventListener('click',event=>{
    if (!geometry) return;
    const rect = plot.getBoundingClientRect();
    const x = (event.clientX - rect.left)*geometry.width/rect.width;
    select(Math.floor((x-geometry.left)/geometry.slot));
  });
  point.addEventListener('change',()=>select(point.selectedIndex));
  prev.addEventListener('click',()=>select(point.selectedIndex-1));
  next.addEventListener('click',()=>select(point.selectedIndex+1));
  year.addEventListener('change',()=>{chosenYear=year.value;selected='';showAllRecords=false;renderDetail();});
  by('usage-more-records').addEventListener('click',()=>{
    showAllRecords=!showAllRecords;
    renderRecords(showMissing?series:series.filter(row=>row.value));
  });
  missingControl.addEventListener('change',()=>{
    showMissing=missingControl.checked;
    showAllRecords=false;
    renderRecords(showMissing?series:series.filter(row=>row.value));
  });
  for (const button of rangeButtons) button.addEventListener('click',()=>{
    if (range === button.dataset.usageRange) return;
    range=button.dataset.usageRange;
    selected='';
    showAllRecords=false;
    for (const item of rangeButtons) item.setAttribute('aria-pressed',String(item===button));
    renderDetail();
  });
  const observer = new ResizeObserver(renderPlot);
  observer.observe(plot);

  const visible = ()=>!doc.hidden && activeView != null;
  function stop() { clearTimeout(timer);timer=null;clearTimeout(expiry);expiry=null;request?.abort('hidden'); }
  function updateExpiry() {
    clearTimeout(expiry);expiry=null;
    if (!packet || failure || !visible()) return;
    if (current()) {
      expiry=setTimeout(updateExpiry,Math.max(1,Math.ceil(expiresAt-win.performance.now())));
      return;
    }
    if(activeView==='home'||activeView==='detail')statusAndWarning(activeView);
    if(!expired){expired=true;onPacket(null);}
  }
  function schedule() { if (visible() && timer==null && !request) timer=setTimeout(read,60000); }
  function render() {
    if (activeView === 'home') renderHome();
    if (activeView === 'detail') renderDetail();
  }
  async function read() {
    clearTimeout(timer);timer=null;
    if (!visible() || request) return;
    const ac = new AbortController();request=ac;
    const watchdog = setTimeout(()=>ac.abort('timeout'),4000);
    try {
      const response = await fetch(URL,{credentials:'omit',cache:'no-store',redirect:'error',signal:ac.signal});
      if (!response.ok) throw Error(response.status===403?'权限不足':'统计服务暂不可用');
      const raw = await response.text();
      if (raw.length>196608) throw Error('统计响应超出限制');
      const result = JSON.parse(raw);
      if (!valid(result)) throw Error('统计数据无法核验');
      if(ac.signal.aborted)return;
      packet=result;
      expiresAt=win.performance.now()+Math.max(0,76-result.ageSeconds)*1000;
      expired=false;
      failure=null;
      if(current())onPacket(packet);
      render();
      updateExpiry();
    }catch(e){
      if (ac.signal.reason!=='hidden') {
        failure=ac.signal.reason==='timeout'?'请求超时':e instanceof SyntaxError?'统计数据无法核验':
          e instanceof TypeError?'统计请求失败':e.message;
        if (activeView==='home'||activeView==='detail')statusAndWarning(activeView);
        updateExpiry();
        onPacket(null);
      }
    }finally{
      clearTimeout(watchdog);request=null;schedule();
    }
  }
  function sync() {
    const now = !home.hidden ? 'home' : !detail.hidden ? 'detail' :
      doc.documentElement.dataset.view==='usage-plan'?'plan':null;
    if (now !== activeView) { closeExport();activeView=now;render(); }
    if (!visible()) stop();
    else {
      updateExpiry();
      if (!request && timer==null) void read();
    }
  }
  doc.addEventListener('visibilitychange',sync);
  win.addEventListener('pagehide',stop);
  win.addEventListener('pageshow',sync);
  sync.capture=()=>({range,chosenYear,selected,showAllRecords,showMissing,custom});
  sync.restore=state=>{
    range=['7','30','week','month','custom'].includes(state?.range)?state.range:'7';
    chosenYear=typeof state?.chosenYear==='string'&&/^\d{4}$/.test(state.chosenYear)?state.chosenYear:'';
    selected=typeof state?.selected==='string'?state.selected.slice(0,32):'';
    showAllRecords=state?.showAllRecords===true;
    showMissing=missingControl.checked=state?.showMissing===true;
    custom=Array.isArray(state?.custom)&&state.custom.length===2&&state.custom.every(Number.isSafeInteger)&&
      state.custom[0]<=state.custom[1]&&state.custom[1]-state.custom[0]<62?state.custom:null;
    for(const button of rangeButtons)button.setAttribute('aria-pressed',String(button.dataset.usageRange===range));
    renderDetail();
  };
  return sync;
}
