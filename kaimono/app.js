'use strict';
/*
 * 買い物メモ — データはこの端末の localStorage にだけ保存します。
 * 外部への通信は一切行いません（CSP で connect-src 'none'）。
 * 家計簿と同じオリジンで配信されるため、保存キーは家計簿（kakeibo.v1）と分けています。
 */

const STORE_KEY = 'kaimono.v1';
const TAB_KEY = 'kaimono.tab';
// remember: 買ったものを記憶して、次からすぐ追加できるようにする分類
const CATS = [
  { id: 'food', name: '食品', remember: true },
  { id: 'daily', name: '日用品', remember: true },
  { id: 'other', name: 'その他', remember: false },
];
const catOf = id => CATS.find(c => c.id === id);
const UNDO_MS = 8000;

const $ = id => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// { id, name, cat, doneAt } の配列。新しいものが先頭
let items;
// 買ったことのあるもの { name, cat, count, lastAt } の配列
let history;
load();
let tab = (catOf(localStorage.getItem(TAB_KEY)) || CATS[0]).id;
let editingId = null;
let editingCat = tab;
let undoTimer = 0;

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY));
    items = data && Array.isArray(data.items) ? data.items : [];
    history = data && Array.isArray(data.history) ? data.history : [];
  } catch (e) {
    console.error(e);
    items = [];
    history = [];
  }
}

function commit(next, nextHistory = history) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ schema: 1, items: next, history: nextHistory }));
  } catch (e) {
    console.error(e);
    alert('保存できませんでした。端末の空き容量や、プライベートブラウズになっていないかを確認してください。');
    return false;
  }
  items = next;
  history = nextHistory;
  render();
  return true;
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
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
  // 買ったものに同じ名前が残っていれば、二重にせずそれを戻す
  const old = items.find(i => i.cat === cat && i.doneAt && i.name === name);
  return commit([{ id: uid(), name, cat, doneAt: null }, ...items.filter(i => i !== old)]);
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

function render() {
  const shown = items.filter(i => i.cat === tab);
  const todo = shown.filter(i => !i.doneAt);
  const done = shown.filter(i => i.doneAt).sort((a, b) => b.doneAt - a.doneAt);
  // 分類ごとの、まだ買っていない数
  const counts = {};
  for (const i of items) if (!i.doneAt) counts[i.cat] = (counts[i.cat] || 0) + 1;
  $('tabs').replaceChildren(...catButtons(tab, selectTab, counts));

  renderChips();

  $('export').hidden = !(items.length || history.length);

  const view = $('view');
  view.replaceChildren();
  if (todo.length) {
    view.append(el('div', { className: 'card' }, ...todo.map(row)));
  } else {
    view.append(el('div', { className: 'empty' }, done.length ? '全部買いました' : '買うものはまだありません'));
  }
  if (done.length) {
    view.append(
      el('div', { className: 'sectionhead' }, el('span', {}, `買ったもの（${done.length}）`),
        el('button', { type: 'button', onclick: clearDone }, 'まとめて消す')),
      el('div', { className: 'card' }, ...done.map(row)));
  }
}

function toggleItem(id) {
  const item = items.find(i => i.id === id);
  const next = { ...item, doneAt: item.doneAt ? null : Date.now() };
  commit(items.map(i => (i === item ? next : i)), countBought(history, item, next.doneAt ? 1 : -1));
}

function clearDone() {
  removeItems(items.filter(i => i.doneAt && i.cat === tab));
}

function removeItems(removed) {
  const ids = new Set(removed.map(i => i.id));
  if (commit(items.filter(i => !ids.has(i.id)))) {
    showUndo(removed.length === 1 ? `「${removed[0].name}」を消しました` : `${removed.length}件消しました`, removed);
  }
}

function showUndo(text, removed) {
  clearTimeout(undoTimer);
  const hide = () => { $('undo').hidden = true; };
  $('undo').replaceChildren(el('span', { className: 'label' }, text),
    el('button', { type: 'button', onclick: () => { if (commit([...removed, ...items])) hide(); } }, '元に戻す'));
  $('undo').hidden = false;
  undoTimer = setTimeout(hide, UNDO_MS);
}

// 家計簿の中の買い物へ移すためのファイルを書き出す
async function exportData() {
  const name = 'kaimono-export.json';
  const data = JSON.stringify({ app: 'kaimono', schema: 1, items, history, exportedAt: new Date().toISOString() }, null, 2);
  const file = new File([data], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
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
  removeItems(items.filter(i => i.id === editingId));
});
$('name').addEventListener('input', renderChips);
$('histclose').addEventListener('click', () => $('hist').close());
$('hist').addEventListener('click', e => { if (e.target === $('hist')) $('hist').close(); });
$('export').addEventListener('click', exportData);
$('cancel').addEventListener('click', () => $('dlg').close());
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

// 別のタブで変えた内容を上書きしないように取り込む
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY || e.key === null) { load(); render(); }
});

render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
