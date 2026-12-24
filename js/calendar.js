/*
 * カレンダー。予定のほかに、TODOの期限、給料日と引き落とし、買ったものを日付ごとに並べる。
 * ここで保存するのは予定だけで、ほかは各画面のデータをそのつど読む。
 */
import { app, uid, el, dayKey, isDayKey, readStore, writeStore, showBar, closeOnBackdrop } from './util.js';
import { onSwipe, slide } from './swipe.js';
import { holidayName } from './holidays.js';
import * as todo from './todo.js';
import * as kaimono from './kaimono.js';
import * as kakeibo from './kakeibo.js';

export const STORE_KEY = 'kakeibo.calendar';
const WEEK = '日月火水木金土';
const MAX_CHIPS = 2;

const $ = id => document.getElementById('cal-' + id);
const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

// { id, name, date: 'YYYY-MM-DD', time: 'HH:MM' か null } の配列
let events;
reload();
let selected = dayKey(new Date());
let month = selected.slice(0, 7); // 開いている月 'YYYY-MM'
let editingId = null; // null は新しく書いているとき
let kind = 'event';
let todoCat = null;

export function clean(data) {
  const list = Array.isArray(data && data.items) ? data.items : [];
  return {
    schema: 1,
    items: list.filter(e => e && typeof e.id === 'string' && typeof e.name === 'string' && isDayKey(e.date))
      .map(e => ({ id: e.id, name: e.name, date: e.date, time: /^\d{2}:\d{2}$/.test(e.time) ? e.time : null })),
  };
}
export function reload() { events = clean(readStore(STORE_KEY)).items; }
export const snapshot = () => ({ schema: 1, items: events });

function commit(next) {
  if (!writeStore(STORE_KEY, { schema: 1, items: next })) return false;
  events = next;
  app.refresh();
  return true;
}

export function showToday() { select(dayKey(new Date())); }
function select(key) {
  selected = key;
  month = key.slice(0, 7);
}
// 表に出ている日なら（前後の月の日でも）月は動かさず、その日を選ぶだけにする
function pick(key) {
  const [y, m] = month.split('-').map(Number);
  const start = new Date(y, m - 1, 1);
  start.setDate(1 - start.getDay());
  const end = new Date(y, m, 0);
  end.setDate(end.getDate() + 6 - end.getDay());
  if (key >= dayKey(start) && key <= dayKey(end)) selected = key; else select(key);
}
function moveMonth(by) {
  const [y, m] = month.split('-').map(Number);
  const first = dayKey(new Date(y, m - 1 + by, 1));
  const today = dayKey(new Date());
  select(today.startsWith(first.slice(0, 7)) ? today : first);
  render();
}

// 日付ごとに、その日に出すものを集める
function collect() {
  const days = new Map();
  const at = key => {
    if (!days.has(key)) days.set(key, { events: [], todos: [], paid: [], bought: [] });
    return days.get(key);
  };
  for (const e of events) at(e.date).events.push(e);
  for (const t of todo.withDue()) at(t.due).todos.push(t);
  // 給料日の前の日までは前の月のページに入るので、表に出ている前後の月の日も含めて、これだけ見れば足りる
  const [y, m] = month.split('-').map(Number);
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
  const dayOf = collect();

  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first + count) / 7) * 7 }, (_, i) =>
    cell(new Date(y, m - 1, 1 - first + i), m, dayOf));
  $('grid').replaceChildren(...cells);
  renderDay(dayOf(selected));
}

function cell(date, m, dayOf) {
  const key = dayKey(date);
  const d = dayOf(key);
  const holiday = holidayName(key);
  const chips = [
    ...(isPayday(key) ? [el('span', { className: 'chip payday' }, '給料日')] : []),
    ...d.events.map(e => el('span', { className: 'chip event' }, e.name)),
    ...d.todos.map(t => el('span', { className: 'chip task' + todo.catClass(t.cat) + (t.doneAt ? ' done' : '') + (isLate(t) ? ' late' : '') }, t.name)),
  ];
  const marks = el('span', { className: 'marks' });
  // 引き落としと支払いはアイコンだけ。これから落ちるものは色の付いた丸、済んだものは灰色の線
  const due = d.paid.some(p => !p.done);
  if (d.paid.length) marks.append(icon('yen', due ? 'due' : ''));
  if (d.bought.length) marks.append(icon('bag'));
  if (chips.length > MAX_CHIPS) marks.append(el('span', { className: 'rest' }, `+${chips.length - MAX_CHIPS}`));

  const b = el('button', {
    type: 'button', className: 'day',
    onclick: () => { selected = key; render(); },
  }, el('span', { className: 'num' }, String(date.getDate())), ...chips.slice(0, MAX_CHIPS), marks);
  if (date.getMonth() !== m - 1) b.classList.add('out');
  if (holiday || date.getDay() === 0) b.classList.add('sun');
  else if (date.getDay() === 6) b.classList.add('sat');
  if (key === dayKey(new Date())) b.setAttribute('aria-current', 'date');
  b.setAttribute('aria-pressed', String(key === selected));
  const says = [`${date.getMonth() + 1}月${date.getDate()}日`, holiday, isPayday(key) && '給料日',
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

function renderDay(d) {
  const date = dateOf(selected);
  $('daytitle').textContent = `${date.getMonth() + 1}月${date.getDate()}日(${WEEK[date.getDay()]})`;
  $('holiday').textContent = holidayName(selected);

  const rows = [
    ...d.events.map(eventRow),
    ...d.todos.map(todoRow),
  ];
  if (isPayday(selected)) rows.push(paydayRow());
  for (const [title, kind] of [['引き落とし', 'debit'], ['決済', 'once'], ['支払い済みにしたもの', 'paid']]) {
    const list = d.paid.filter(p => p.kind === kind);
    if (!list.length) continue;
    const names = list.map(p => p.name + (p.kind !== 'paid' && p.done ? '（済）' : '')).join('、');
    rows.push(linkRow('yen', `${title} ${list.length}件`, names, yen(list.reduce((a, p) => a + p.amount, 0)),
      () => { kakeibo.openPage(list[0].page); app.go('kakeibo'); }));
  }
  if (d.bought.length) {
    rows.push(linkRow('bag', `買ったもの ${d.bought.length}件`, d.bought.map(b => b.name).join('、'), '', () => app.go('kaimono')));
  }
  $('day').replaceChildren(rows.length
    ? el('div', { className: 'card' }, ...rows)
    : el('div', { className: 'empty' }, 'この日はまだ何もありません'));
}

function eventRow(e) {
  return el('div', { className: 'row root' },
    el('button', { type: 'button', className: 'toggle', onclick: () => openEdit(e) },
      el('span', { className: 'time' }, e.time ? e.time.replace(/^0/, '') : '予定'),
      el('span', { className: 'label' }, e.name)));
}

function todoRow(t) {
  const row = todo.plainRow(t);
  if (isLate(t)) row.classList.add('late');
  return row;
}

function paydayRow() {
  const page = selected.slice(0, 7);
  const amount = kakeibo.withdrawalOf(page);
  return linkRow('yen', '給料日', amount === null ? 'この月のページはまだありません' : '引き出し額', amount === null ? '' : yen(amount),
    () => { kakeibo.openPage(page); app.go('kakeibo'); });
}

function linkRow(iconName, title, note, value, onclick) {
  return el('div', { className: 'row root' },
    el('button', { type: 'button', className: 'toggle', onclick },
      el('span', { className: 'lead' }, icon(iconName)),
      el('span', { className: 'label grow' }, title, el('span', { className: 'note' }, note)),
      el('span', { className: 'value' }, value),
      el('span', { className: 'go', ariaHidden: 'true' }, '›')));
}

/* ---------- 予定を書く・直す ---------- */

function openEdit(event) {
  editingId = event ? event.id : null;
  kind = 'event';
  todoCat = null;
  $('dlgtitle').textContent = event ? '予定を直す' : '書き足す';
  $('name').value = event ? event.name : '';
  $('date').value = event ? event.date : selected;
  $('time').value = (event && event.time) || '';
  $('kind').hidden = !!event;
  $('del').hidden = !event;
  drawKind();
  $('dlg').showModal();
}

function drawKind() {
  $('kind').replaceChildren(...[['event', '予定'], ['todo', 'TODO']].map(([id, name]) => {
    const b = el('button', { type: 'button', onclick: () => { kind = id; drawKind(); } }, name);
    b.setAttribute('aria-pressed', String(id === kind));
    return b;
  }));
  const isEvent = kind === 'event';
  $('datelabel').textContent = isEvent ? '日付' : '期限の目安';
  $('timebox').hidden = !isEvent;
  $('catbox').hidden = isEvent;
  drawCat();
}
function drawCat() {
  $('cat').replaceChildren(...todo.catPills(todoCat, id => { todoCat = id; drawCat(); }));
}

$('edit').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('name').value.trim();
  const date = $('date').value;
  if (!name || !isDayKey(date)) return;
  const before = [selected, month];
  pick(date); // 書いた日をそのまま見せる
  let ok;
  if (kind === 'todo') {
    ok = todo.add({ name, cat: todoCat, due: date });
  } else {
    const change = { name, date, time: $('time').value.slice(0, 5) || null };
    ok = commit(editingId
      ? events.map(x => (x.id === editingId ? { ...x, ...change } : x))
      : [...events, { id: uid(), ...change }]);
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
$('timeclear').addEventListener('click', () => { $('time').value = ''; });
$('cancel').addEventListener('click', () => $('dlg').close());
closeOnBackdrop($('dlg'));

$('add').addEventListener('click', () => openEdit(null));
$('prev').addEventListener('click', () => moveMonth(-1));
$('next').addEventListener('click', () => moveMonth(1));
$('today').addEventListener('click', () => { showToday(); render(); });

// 日付の表は、左右に払うと月が変わる
const grid = $('grid');
let pulled = 0;
let sliding = null;
onSwipe(grid, {
  begin() { if (sliding) sliding.cancel(); },
  move(dx) { pulled = dx; grid.style.transform = `translateX(${dx}px)`; },
  end(step) {
    const from = pulled;
    grid.style.transform = '';
    if (!step) { sliding = settleGrid(slide(grid, [from, 0])); return; }
    const width = grid.clientWidth;
    moveMonth(step);
    // 指を離した位置から続けて、次の月が入ってくるように見せる
    sliding = settleGrid(slide(grid, [from + step * width, 0]));
  },
});
function settleGrid(move) {
  move.onfinish = () => move.cancel(); // 終わったら動きの指定を残さない
  return move;
}
