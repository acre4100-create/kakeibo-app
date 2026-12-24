/*
 * カレンダー。予定のほかに、TODOの期限、給料日と引き落とし、買ったものを日付ごとに並べる。
 * ここで保存するのは予定だけで、ほかは各画面のデータをそのつど読む。
 */
import { app, uid, el, dayKey, isDayKey, readStore, writeStore, showBar, closeOnBackdrop, yen } from './util.js';
import { makeWheel } from './wheel.js';
import { holidayName } from './holidays.js';
import * as todo from './todo.js';
import * as kaimono from './kaimono.js';
import * as kakeibo from './kakeibo.js';

export const STORE_KEY = 'kakeibo.calendar';
const WEEK = '日月火水木金土';
const MAX_CHIPS = 3; // 1日のマスに出す予定の行数

const $ = id => document.getElementById('cal-' + id);
const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

// { id, name, date, end, time, endTime } の配列
// date・end: 始まりと終わりの日 'YYYY-MM-DD'。end は1日だけなら null
// time・endTime: 'HH:MM'。time が null なら終日。endTime は決めていなければ null
let events;
// 休みの日。{ 'YYYY-MM-DD': LEAVE の種類 }
let leave;
reload();
let selected = dayKey(new Date());
let month = selected.slice(0, 7); // 開いている月 'YYYY-MM'
let picking = null; // 休みの種類を選んでいる日
let editingId = null; // null は新しく書いているとき
let kind = 'event';
let todoCat = null;

// 休みの種類。公休のほかは有給。mark は月の表に出す印
const LEAVE = {
  off: { name: '公休', mark: '公' }, full: { name: '全休', mark: '休' },
  am: { name: 'AM休', mark: 'AM' }, pm: { name: 'PM休', mark: 'PM' },
};
function isTime(s) { return /^\d{2}:\d{2}$/.test(s); } // 起動時の読み込みで使うので、先に使える function にする
export function clean(data) {
  const list = Array.isArray(data && data.items) ? data.items : [];
  return {
    schema: 1,
    items: list.filter(e => e && typeof e.id === 'string' && typeof e.name === 'string' && isDayKey(e.date))
      .map(e => {
        const time = isTime(e.time) ? e.time : null;
        return {
          id: e.id, name: e.name, date: e.date, end: isDayKey(e.end) && e.end > e.date ? e.end : null,
          time, endTime: time && isTime(e.endTime) ? e.endTime : null,
        };
      }),
    leave: Object.fromEntries(Object.entries((data && data.leave) || {}).filter(([key, kind]) => isDayKey(key) && ['off', 'full', 'am', 'pm'].includes(kind))),
  };
}
export function reload() { ({ items: events, leave } = clean(readStore(STORE_KEY))); }
export const snapshot = () => ({ schema: 1, items: events, leave });

function commit(next, nextLeave = leave) {
  if (!writeStore(STORE_KEY, { schema: 1, items: next, leave: nextLeave })) return false;
  events = next;
  leave = nextLeave;
  app.refresh();
  return true;
}

export function showToday() { select(dayKey(new Date())); }
function select(key) {
  picking = null;
  selected = key;
  month = key.slice(0, 7);
}
// 表に出ている日なら（前後の月の日でも）月は動かさず、その日を選ぶだけにする
function pick(key) {
  if (daysOf(month).includes(key)) selected = key; else select(key);
}
// その月の表に出す日。日曜から土曜まで、前後の月の日も含む
function daysOf(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: Math.ceil((first + count) / 7) * 7 }, (_, i) => dayKey(new Date(y, m - 1, 1 - first + i)));
}
function monthBy(step) {
  const [y, m] = month.split('-').map(Number);
  return dayKey(new Date(y, m - 1 + step, 1)).slice(0, 7);
}
// 月を開いたときに選んでおく日。今月なら今日、ほかの月は1日
function firstPick(ym) {
  const today = dayKey(new Date());
  return today.startsWith(ym) ? today : ym + '-01';
}
function openMonth(ym) {
  select(firstPick(ym));
  render();
}

// スワイプで月を変えるため（swipe.js）
export const tabs = {
  neighbor: monthBy,
  preview(ym, box) { draw(box, ym, firstPick(ym)); },
  select(ym) { openMonth(ym); window.scrollTo(0, 0); },
};

// 日付ごとに、その日に出すものを集める
function collect(ym) {
  const days = new Map();
  const at = key => {
    if (!days.has(key)) days.set(key, { events: [], todos: [], paid: [], bought: [] });
    return days.get(key);
  };
  for (const key of daysOf(ym)) for (const e of events) if (e.date <= key && key <= (e.end || e.date)) at(key).events.push(e);
  for (const t of todo.withDue()) at(t.due).todos.push(t);
  // 給料日の前の日までは前の月のページに入るので、表に出ている前後の月の日も含めて、これだけ見れば足りる
  const [y, m] = ym.split('-').map(Number);
  const pages = [-3, -2, -1, 0].map(by => dayKey(new Date(y, m + by, 1)).slice(0, 7));
  for (const p of kakeibo.payments(pages)) at(p.date).paid.push(p);
  for (const b of kaimono.boughtItems()) at(dayKey(new Date(b.doneAt))).bought.push(b);
  for (const d of days.values()) {
    d.events.sort((a, b) => (a.time || '').localeCompare(b.time || '')); // 時間なしは先頭
    d.todos.sort((a, b) => !!a.doneAt - !!b.doneAt);
  }
  return key => days.get(key) || { events: [], todos: [], paid: [], bought: [] };
}

const isPayday = key => Number(key.slice(8)) === kakeibo.payday();
const isLate = t => !t.doneAt && t.due < dayKey(new Date());

export function render() {
  const [y, m] = month.split('-').map(Number);
  $('title').textContent = `${y}年${m}月`;
  draw($('view'), month, selected);
}

// 月の表と、選んだ日 picked の中身を view に描く
function draw(view, ym, picked) {
  const dayOf = collect(ym);
  const days = daysOf(ym);
  const cells = [];
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7);
    const lanes = lanesOf(week, dayOf);
    cells.push(...week.map((key, x) => cell(key, ym, dayOf(key), picked, week, lanes[x])));
  }
  view.replaceChildren(el('div', { className: 'grid' }, ...cells), ...dayParts(picked, dayOf(picked)));
}

// 何日も続く予定を、その週の間は同じ段に置く。返すのは、日ごとの [段] = 予定
function lanesOf(week, dayOf) {
  const lanes = week.map(() => []);
  const spans = new Set(week.flatMap(key => dayOf(key).events.filter(e => e.end)));
  const long = e => dateOf(e.end) - dateOf(e.date);
  for (const e of [...spans].sort((a, b) => a.date.localeCompare(b.date) || long(b) - long(a))) {
    const on = week.map((key, x) => x).filter(x => e.date <= week[x] && week[x] <= e.end);
    let lane = 0;
    while (on.some(x => lanes[x][lane])) lane++;
    for (const x of on) lanes[x][lane] = e;
  }
  return lanes;
}

// 続く予定の帯。その週の最初の日のマスから、日数分の幅で伸ばす。2日目からは場所だけ空ける
function spanChip(e, key, week) {
  if (key !== week[0] && key !== e.date) return el('span', { className: 'chip' }, '\u00a0');
  const days = week.filter(k => key <= k && k <= e.end).length;
  const chip = el('span', { className: 'chip event span' }, e.name);
  chip.style.setProperty('--days', days);
  if (key !== e.date) chip.classList.add('from');
  if (e.end > week[6]) chip.classList.add('on');
  return chip;
}

function cell(key, ym, d, picked, week, lane) {
  const date = dateOf(key);
  const holiday = holidayName(key);
  const chips = [
    ...(isPayday(key) ? [el('span', { className: 'chip payday' }, '給料日')] : []),
    ...d.events.filter(e => !e.end).map(e => el('span', { className: 'chip event' }, e.name)),
    ...d.todos.map(t => el('span', { className: 'chip task' + todo.catClass(t.cat) + (t.doneAt ? ' done' : '') + (isLate(t) ? ' late' : '') }, t.name)),
  ];
  // 続く予定の段を先に決め、空いた段をほかの予定で埋める
  const total = chips.length + lane.filter(Boolean).length;
  const slots = [];
  let shown = 0;
  for (let i = 0; i < MAX_CHIPS; i++) {
    if (!lane[i] && !chips.length && !lane.slice(i, MAX_CHIPS).some(Boolean)) break;
    if (lane[i] || chips.length) shown++;
    slots.push(lane[i] ? spanChip(lane[i], key, week) : chips.shift() || el('span', { className: 'chip' }, '\u00a0'));
  }
  const marks = el('span', { className: 'marks' });
  if (leave[key]) marks.append(el('span', { className: 'leave ' + leave[key] }, LEAVE[leave[key]].mark));
  // 引き落としと支払いはアイコンだけ。これから落ちるものは白、済んだものは暗い灰色
  const due = d.paid.some(p => !p.done);
  if (d.paid.length) marks.append(icon('yen', due ? 'due' : ''));
  // 休みの印と¥が並ぶ日は入りきらないので、残りの印は出さない（下の欄には出る）
  const full = leave[key] && d.paid.length > 0;
  if (d.bought.length && !full) marks.append(icon('bag'));
  if (total > shown && !full) marks.append(el('span', { className: 'rest' }, `+${total - shown}`));

  const b = el('button', {
    type: 'button', className: 'day',
    onclick: () => { picking = null; selected = key; render(); },
  }, el('span', { className: 'dayline' }, el('span', { className: 'num' }, String(date.getDate())), marks), ...slots);
  if (!key.startsWith(ym)) b.classList.add('out');
  if (leave[key]) b.classList.add(leave[key] === 'off' ? 'dayoff' : 'paidoff');
  else if (holiday || date.getDay() === 0) b.classList.add('sun');
  else if (date.getDay() === 6) b.classList.add('sat');
  if (key === dayKey(new Date())) b.setAttribute('aria-current', 'date');
  b.setAttribute('aria-pressed', String(key === picked));
  const says = [`${date.getMonth() + 1}月${date.getDate()}日`, holiday, leave[key] && LEAVE[leave[key]].name, isPayday(key) && '給料日',
    d.events.length && `予定${d.events.length}件`, d.todos.length && `TODO${d.todos.length}件`,
    d.paid.length && `支払い${d.paid.length}件${due ? '（これから）' : ''}`, d.bought.length && `買い物${d.bought.length}件`];
  b.setAttribute('aria-label', says.filter(Boolean).join('、'));
  return b;
}

function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('class', ('icon ' + cls).trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

/* ---------- 選んだ日の中身 ---------- */

// 休みの種類を選ぶところ。選んだら閉じる
function leaveKinds(key) {
  const kinds = Object.entries(LEAVE).map(([id, { name }]) => [id, name]);
  if (leave[key]) kinds.unshift([null, 'なし']);
  const box = el('div', { className: 'seg leavekinds' }, ...kinds.map(([id, name]) => {
    const b = el('button', { type: 'button', onclick: () => {
      const { [key]: was, ...rest } = leave;
      picking = null;
      if (!commit(events, id ? { ...rest, [key]: id } : rest)) render();
    } }, name);
    b.setAttribute('aria-pressed', String(leave[key] === id));
    return b;
  }));
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', '休みの種類');
  return box;
}

function dayParts(key, d) {
  const date = dateOf(key);
  const off = el('button', { type: 'button', className: 'btn leavebtn ' + (leave[key] || ''),
    onclick: () => { picking = picking === key ? null : key; render(); } }, leave[key] ? LEAVE[leave[key]].name : '休み');
  off.setAttribute('aria-expanded', String(picking === key));
  const head = el('div', { className: 'dayhead' },
    el('h2', {}, `${date.getMonth() + 1}月${date.getDate()}日(${WEEK[date.getDay()]}) `,
      el('span', { className: 'holiday' }, holidayName(key))),
    off,
    el('button', { type: 'button', className: 'btn primary', onclick: () => openEdit(null) }, '＋ 追加'));

  const rows = [
    ...d.events.map(e => eventRow(e, key)),
    ...d.todos.map(todoRow),
  ];
  if (isPayday(key)) rows.push(paydayRow(key.slice(0, 7)));
  for (const [title, kind] of [['引き落とし', 'debit'], ['決済', 'once'], ['支払い済みにしたもの', 'paid']]) {
    const list = d.paid.filter(p => p.kind === kind);
    if (!list.length) continue;
    const names = list.map(p => p.name + (p.kind !== 'paid' && p.done ? '（済）' : '')).join('、');
    rows.push(linkRow('yen', `${title} ${list.length}件`, names, '', // 金額は家計簿で見る。ここに出すのは給料日の引き出し額だけ
      () => { kakeibo.openPage(list[0].page); app.go('kakeibo'); }));
  }
  if (d.bought.length) {
    rows.push(linkRow('bag', `買ったもの ${d.bought.length}件`, d.bought.map(b => b.name).join('、'), '', () => app.go('kaimono')));
  }
  return [head, ...(picking === key ? [leaveKinds(key)] : []), el('div', { className: 'daybody' }, rows.length
    ? el('div', { className: 'card' }, ...rows)
    : el('div', { className: 'empty' }, 'この日はまだ何もありません'))];
}

const clock = time => time.replace(/^0/, '');
const shortDay = key => { const d = dateOf(key); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`; };
// その日の欄に出す時間。続く予定は、始まりの日と終わりの日だけ時間を出す
function timeText(e, key) {
  if (!e.time) return ['終日'];
  if (!e.end) return e.endTime ? [clock(e.time), clock(e.endTime)] : [clock(e.time)];
  if (key === e.date) return [clock(e.time) + '〜'];
  if (key === e.end) return e.endTime ? ['〜' + clock(e.endTime)] : ['終日'];
  return ['終日'];
}

function eventRow(e, key) {
  const label = el('span', { className: 'label' }, e.name);
  if (e.end) label.append(el('span', { className: 'note' }, `${shortDay(e.date)}〜${shortDay(e.end)}`));
  return el('div', { className: 'row root' },
    el('button', { type: 'button', className: 'toggle', onclick: () => openEdit(e) },
      el('span', { className: 'time' }, ...timeText(e, key).map(t => el('span', {}, t))),
      label));
}

function todoRow(t) {
  const row = todo.plainRow(t);
  if (isLate(t)) row.classList.add('late');
  return row;
}

function paydayRow(page) {
  const amount = kakeibo.withdrawalOf(page);
  return linkRow('yen', '給料日', amount === null ? 'この月のページはまだありません' : '引き出し額', amount === null ? '' : yen(amount),
    () => { kakeibo.openPage(page); app.go('kakeibo'); });
}

function linkRow(iconName, title, note, value, onclick) {
  return el('div', { className: 'row root' },
    el('button', { type: 'button', className: 'toggle', onclick },
      el('span', { className: 'lead ' + iconName }, icon(iconName)),
      el('span', { className: 'label grow' }, title, el('span', { className: 'note' }, note)),
      el('span', { className: 'value' }, value),
      el('span', { className: 'go', ariaHidden: 'true' }, '›')));
}

/* ---------- 予定を書く・直す ---------- */

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const wheels = {
  startHour: makeWheel('開始の時'), startMin: makeWheel('開始の分'),
  endHour: makeWheel('終了の時'), endMin: makeWheel('終了の分'),
};
for (const [box, hour, min] of [['starttime', 'startHour', 'startMin'], ['endtime', 'endHour', 'endMin']]) {
  $(box).append(wheels[hour].node, el('span', { ariaHidden: 'true' }, ':'), wheels[min].node);
}
let length = 0; // 始まりから終わりまで（ミリ秒）。始まりを動かしたら、終わりも同じだけ動かす

const isAllDay = () => $('allday').checked;
function at(which) { // which は 'start' か 'end'
  const d = dateOf($(which === 'start' ? 'date' : 'end').value);
  if (!isAllDay()) d.setHours(wheels[which + 'Hour'].value, wheels[which + 'Min'].value);
  return d;
}
function setEnd(d) {
  $('end').value = dayKey(d);
  if (isAllDay()) return;
  wheels.endHour.set(HOURS[d.getHours()]);
  wheels.endMin.set(String(d.getMinutes()).padStart(2, '0'));
}
const measure = () => { if ($('date').value && $('end').value) length = Math.max(0, at('end') - at('start')); };
function moveEnd() {
  if (!$('date').value) return;
  $('end').min = $('date').value;
  setEnd(new Date(at('start').getTime() + length));
}
wheels.startHour.onpick = wheels.startMin.onpick = moveEnd;
wheels.endHour.onpick = wheels.endMin.onpick = measure;
$('date').addEventListener('change', moveEnd);
$('end').addEventListener('change', measure);
$('allday').addEventListener('change', () => { drawKind(); measure(); });

function openEdit(event) {
  editingId = event ? event.id : null;
  kind = 'event';
  todoCat = null;
  $('dlgtitle').textContent = event ? '予定を直す' : '追加';
  $('name').value = event ? event.name : '';
  $('date').value = event ? event.date : selected;
  $('end').min = $('date').value;
  $('end').value = (event && event.end) || $('date').value;
  $('allday').checked = !(event && event.time);
  // 時間をまだ決めていないときは、次のちょうどの時刻から1時間にしておく
  const hour = Math.min(new Date().getHours() + 1, 22);
  const start = (event && event.time) || `${HOURS[hour]}:00`;
  const end = event && event.time ? event.endTime || start : `${HOURS[hour + 1]}:00`;
  // 30分刻み。前に入れた半端な時間は、そのまま選べるように足しておく
  const mins = [...new Set(['00', '30', start.slice(3), end.slice(3)])].sort();
  wheels.startHour.set(start.slice(0, 2), HOURS);
  wheels.startMin.set(start.slice(3), mins);
  wheels.endHour.set(end.slice(0, 2), HOURS);
  wheels.endMin.set(end.slice(3), mins);
  $('kind').hidden = !!event;
  $('del').hidden = !event;
  $('dlg').showModal();
  drawKind();
  measure();
}

function drawKind() {
  $('kind').replaceChildren(...[['event', '予定'], ['todo', 'TODO']].map(([id, name]) => {
    const b = el('button', { type: 'button', onclick: () => { kind = id; drawKind(); } }, name);
    b.setAttribute('aria-pressed', String(id === kind));
    return b;
  }));
  const isEvent = kind === 'event';
  $('datelabel').textContent = isEvent ? '開始' : '期限の目安';
  $('alldaybox').hidden = !isEvent;
  $('endbox').hidden = !isEvent;
  $('starttime').hidden = !isEvent || isAllDay();
  $('endtime').hidden = isAllDay();
  for (const w of Object.values(wheels)) w.sync();
  $('catbox').hidden = isEvent;
  drawCat();
}
function drawCat() {
  $('cat').replaceChildren(...todo.catPills(todoCat, id => { todoCat = id; drawCat(); }));
}

// 入力された期間。終わりが始まりより前なら null
function readSpan() {
  const date = $('date').value;
  const last = $('end').value || date;
  const start = at('start');
  const end = $('end').value ? at('end') : start;
  if (end < start) return null;
  const hm = d => `${HOURS[d.getHours()]}:${String(d.getMinutes()).padStart(2, '0')}`;
  const time = isAllDay() ? null : hm(start);
  // 始まりと終わりが同じなら、終わりは決めていないことにする
  return { date, end: last > date ? last : null, time, endTime: time && end > start ? hm(end) : null };
}

$('edit').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('name').value.trim();
  const date = $('date').value;
  if (!name || !isDayKey(date)) return;
  const span = kind === 'event' ? readSpan() : null;
  if (kind === 'event' && !span) { alert('終了が、開始より前になっています。'); return; }
  const before = [selected, month];
  // 書いた日をそのまま見せる。続く予定の途中の日から直したときは、その日のままにする
  if (!span || selected < date || selected > (span.end || date)) pick(date);
  let ok;
  if (kind === 'todo') {
    ok = todo.add({ name, cat: todoCat, due: date });
  } else {
    ok = commit(editingId
      ? events.map(x => (x.id === editingId ? { ...x, name, ...span } : x))
      : [...events, { id: uid(), name, ...span }]);
  }
  if (ok) $('dlg').close(); else [selected, month] = before;
});
$('del').addEventListener('click', () => {
  $('dlg').close();
  const gone = events.find(x => x.id === editingId);
  if (gone && commit(events.filter(x => x !== gone))) {
    showBar(`「${gone.name}」を消しました`, '元に戻す', () => commit([...events, gone]));
  }
});
$('cancel').addEventListener('click', () => $('dlg').close());
closeOnBackdrop($('dlg'));

$('prev').addEventListener('click', () => openMonth(monthBy(-1)));
$('next').addEventListener('click', () => openMonth(monthBy(1)));
$('today').addEventListener('click', () => { showToday(); render(); });
