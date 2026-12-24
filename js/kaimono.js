/*
 * 買い物メモ — 単体の買い物メモ（kaimono/）と同じ中身。保存キーは分けている。
 * 違いは、買ったものを片づけても、カレンダー用に記録（cleared）を残すこと。
 */
import { app, uid, el, readStore, writeStore, showBar, closeOnBackdrop } from './util.js';

export const STORE_KEY = 'kakeibo.kaimono';
const TAB_KEY = 'kakeibo.kaimono.tab';
// remember: 買ったものを記憶して、次からすぐ追加できるようにする分類
const CATS = [
  { id: 'food', name: '食品', remember: true },
  { id: 'daily', name: '日用品', remember: true },
  { id: 'other', name: 'その他', remember: false },
];
const catOf = id => CATS.find(c => c.id === id);

const $ = id => document.getElementById('buy-' + id);

// { id, name, cat, doneAt } の配列。新しいものが先頭
// cleared: 買い物の画面からは消したが、カレンダーには残すもの
let items;
// 買ったことのあるもの { name, cat, count, lastAt } の配列
let history;
reload();
let tab = (catOf(localStorage.getItem(TAB_KEY)) || CATS[0]).id;
let editingId = null;
let editingCat = tab;

export function clean(data) {
  const list = Array.isArray(data && data.items) ? data.items : [];
  const hist = Array.isArray(data && data.history) ? data.history : [];
  return {
    schema: 1,
    items: list.filter(i => i && typeof i.id === 'string' && typeof i.name === 'string' && catOf(i.cat))
      .map(i => ({ ...i, doneAt: Number.isFinite(i.doneAt) ? i.doneAt : null })),
    history: hist.filter(h => h && typeof h.name === 'string' && catOf(h.cat) && h.count > 0),
  };
}
export function reload() { ({ items, history } = clean(readStore(STORE_KEY))); }
export const snapshot = () => ({ schema: 1, items, history });
export function merge(data) {
  const added = clean(data);
  const ids = new Set(added.items.map(i => i.id));
  // 買った回数は足さずに多いほうにする（同じファイルを2回読み込んでも増えないように）
  const hist = [...history];
  for (const h of added.history) {
    const at = hist.findIndex(x => x.cat === h.cat && x.name === h.name);
    if (at < 0) hist.push(h);
    else hist[at] = { ...h, count: Math.max(h.count, hist[at].count), lastAt: Math.max(h.lastAt, hist[at].lastAt) };
  }
  if (!commit([...items.filter(i => !ids.has(i.id)), ...added.items], hist)) return null;
  return added.items.length + added.history.length;
}

export const boughtItems = () => items.filter(i => i.doneAt);

function commit(next, nextHistory = history) {
  if (!writeStore(STORE_KEY, { schema: 1, items: next, history: nextHistory })) return false;
  items = next;
  history = nextHistory;
  app.refresh();
  return true;
}

// 買った回数を1つ増やす（by = 1）、取り消す（by = -1）。0回になったら忘れる
function countBought(list, item, by) {
  if (!catOf(item.cat).remember) return list;
  const old = list.find(h => h.cat === item.cat && h.name === item.name) || { count: 0, lastAt: 0 };
  const rest = list.filter(h => h !== old);
  const count = old.count + by;
  return count > 0 ? [...rest, { name: item.name, cat: item.cat, count, lastAt: by > 0 ? Date.now() : old.lastAt }] : rest;
}

// 開いている分類の、よく買う順。同じ回数なら最近買った順
const sortedHistory = () => history.filter(h => h.cat === tab).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
const isListed = name => items.some(i => i.cat === tab && !i.doneAt && i.name === name);

// 全角・半角、ひらがな・カタカナの違いを無視して探す
const searchKey = s => s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

function addItem(name, cat) {
  // 買ったものに同じ名前が残っていれば、画面で二重にならないように片づける
  const old = items.find(i => i.cat === cat && i.doneAt && !i.cleared && i.name === name);
  return commit([{ id: uid(), name, cat, doneAt: null }, ...items.map(i => (i === old ? { ...i, cleared: true } : i))]);
}

function renderChips() {
  const box = $('chips');
  const q = searchKey($('name').value.trim());
  const known = sortedHistory();
  const hits = known.filter(h => !isListed(h.name) && searchKey(h.name).includes(q));
  const left = box.scrollLeft;
  box.replaceChildren(...hits.slice(0, 20).map(h => {
    const b = el('button', { type: 'button', onclick: () => {
      if (addItem(h.name, h.cat)) { $('name').value = ''; renderChips(); }
    } }, '＋ ' + h.name);
    b.setAttribute('aria-label', h.name + 'を追加');
    return b;
  }));
  if (known.length && !q) {
    box.prepend(el('button', { type: 'button', className: 'all', onclick: openHistory }, '一覧'));
  }
  box.hidden = !box.childElementCount;
  box.scrollLeft = left;
}

function openHistory() {
  $('histtitle').textContent = `前に買った${catOf(tab).name}`;
  renderHistory();
  $('hist').showModal();
}

function renderHistory() {
  $('histlist').replaceChildren(...sortedHistory().map(h => {
    const listed = isListed(h.name);
    const add = el('button', { type: 'button', className: 'toggle', disabled: listed,
      onclick: () => { if (addItem(h.name, h.cat)) renderHistory(); } },
      el('span', { className: 'plus', ariaHidden: 'true' }, listed ? '✓' : '＋'),
      el('span', { className: 'label' }, h.name));
    add.setAttribute('aria-label', h.name + (listed ? 'は追加済み' : 'を追加'));
    const forget = el('button', { type: 'button', className: 'more', onclick: () => {
      if (!commit(items, history.filter(x => x !== h))) return;
      if (sortedHistory().length) renderHistory(); else $('hist').close();
    } }, '✕');
    forget.setAttribute('aria-label', h.name + 'を一覧から消す');
    return el('div', { className: 'row' }, add, forget);
  }));
}

// 選んだ分類が押された状態になる切り替えボタン
function catButtons(selected, onpick, counts) {
  return CATS.map(c => {
    const b = el('button', { type: 'button', onclick: () => onpick(c.id) }, c.name);
    if (counts && counts[c.id]) b.append(el('span', { className: 'n' }, String(counts[c.id])));
    b.setAttribute('aria-pressed', String(c.id === selected));
    return b;
  });
}

function selectTab(id) {
  tab = id;
  try { localStorage.setItem(TAB_KEY, id); } catch (e) { console.error(e); }
  render();
  window.scrollTo(0, 0);
}

function drawEditCat() {
  $('editcat').replaceChildren(...catButtons(editingCat, id => { editingCat = id; drawEditCat(); }));
}

function row(item) {
  const done = !!item.doneAt;
  const toggle = el('button', { type: 'button', className: 'toggle', onclick: () => toggleItem(item.id) },
    el('span', { className: 'mark', ariaHidden: 'true' }, done ? '✓' : ''),
    el('span', { className: 'label' }, item.name));
  toggle.setAttribute('role', 'checkbox');
  toggle.setAttribute('aria-checked', String(done));
  const more = el('button', { type: 'button', className: 'more', onclick: () => openEdit(item.id) }, '…');
  more.setAttribute('aria-label', item.name + 'を編集');
  return el('div', { className: 'row' + (done ? ' done' : '') }, toggle, more);
}

export function render() {
  // 分類ごとの、まだ買っていない数
  const counts = {};
  for (const i of items) if (!i.doneAt) counts[i.cat] = (counts[i.cat] || 0) + 1;
  $('tabs').replaceChildren(...catButtons(tab, selectTab, counts));

  renderChips();
  drawList($('view'));
}

// スワイプで切り替えるため（swipe.js）
export const tabs = {
  neighbor: step => CATS[CATS.findIndex(c => c.id === tab) + step]?.id,
  preview(id, box) {
    const keep = tab;
    tab = id;
    drawList(box);
    tab = keep;
  },
  select: selectTab,
};

function drawList(view) {
  const shown = items.filter(i => i.cat === tab && !i.cleared);
  const todo = shown.filter(i => !i.doneAt);
  const done = shown.filter(i => i.doneAt).sort((a, b) => b.doneAt - a.doneAt);
  view.replaceChildren();
  if (todo.length) {
    view.append(el('div', { className: 'card' }, ...todo.map(row)));
  } else {
    view.append(el('div', { className: 'empty' }, done.length ? '全部買いました' : '買うものはまだありません'));
    if (!items.length && !history.length) {
      view.append(el('button', { type: 'button', className: 'btn import', onclick: () => app.pickImport() }, '前の買い物メモの内容を読み込む'));
    }
  }
  if (done.length) {
    view.append(
      el('div', { className: 'sectionhead' }, el('span', {}, `買ったもの（${done.length}）`),
        el('button', { type: 'button', onclick: clearDone }, 'まとめて片づける')),
      el('div', { className: 'card' }, ...done.map(row)));
  }
}

function toggleItem(id) {
  const item = items.find(i => i.id === id);
  const next = { ...item, doneAt: item.doneAt ? null : Date.now() };
  commit(items.map(i => (i === item ? next : i)), countBought(history, item, next.doneAt ? 1 : -1));
}

// 買い物の画面から片づける。買った日の記録はカレンダーに残す
function clearDone() {
  const ids = new Set(items.filter(i => i.doneAt && !i.cleared && i.cat === tab).map(i => i.id));
  const mark = cleared => commit(items.map(i => (ids.has(i.id) ? { ...i, cleared } : i)));
  if (mark(true)) showBar(`${ids.size}件片づけました`, '元に戻す', () => mark(false));
}

// 間違えて書いたものを、記録ごと消す
function removeItem(item) {
  if (commit(items.filter(i => i !== item))) {
    showBar(`「${item.name}」を消しました`, '元に戻す', () => commit([item, ...items]));
  }
}

function openEdit(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  editingId = id;
  $('editname').value = item.name;
  editingCat = item.cat;
  drawEditCat();
  $('dlg').showModal();
}

$('add').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (name && addItem(name, tab)) {
    $('name').value = '';
    renderChips();
    window.scrollTo(0, 0);
  }
  $('name').focus(); // 続けて書けるように、キーボードを閉じない
});

$('edit').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('editname').value.trim();
  const item = items.find(i => i.id === editingId);
  if (!name || !item) return;
  const next = { ...item, name, cat: editingCat };
  // 買ったあとに直したときは、記憶している名前も直す
  const hist = item.doneAt ? countBought(countBought(history, item, -1), next, 1) : history;
  if (commit(items.map(i => (i === item ? next : i)), hist)) $('dlg').close();
});
$('del').addEventListener('click', () => {
  $('dlg').close();
  const item = items.find(i => i.id === editingId);
  if (item) removeItem(item);
});
$('name').addEventListener('input', renderChips);
$('histclose').addEventListener('click', () => $('hist').close());
closeOnBackdrop($('hist'));
$('cancel').addEventListener('click', () => $('dlg').close());
closeOnBackdrop($('dlg'));
