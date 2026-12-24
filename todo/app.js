'use strict';
/*
 * TODO — データはこの端末の localStorage にだけ保存します。
 * 外部への通信は一切行いません（CSP で connect-src 'none'）。
 * 家計簿・買い物メモと同じオリジンで配信されるため、保存キーは
 * それぞれ（kakeibo.v1 / kaimono.v1）と分けています。
 */

const STORE_KEY = 'todo.v1';
const UNDO_MS = 8000;

const $ = id => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// { id, name, doneAt } の配列。新しいものが先頭
let items = load();
let editingId = null;
let undoTimer = 0;

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY));
    return data && Array.isArray(data.items) ? data.items : [];
  } catch (e) {
    console.error(e);
    return [];
  }
}

function commit(next) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ schema: 1, items: next }));
  } catch (e) {
    console.error(e);
    alert('保存できませんでした。端末の空き容量や、プライベートブラウズになっていないかを確認してください。');
    return false;
  }
  items = next;
  render();
  return true;
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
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
  const todo = items.filter(i => !i.doneAt);
  const done = items.filter(i => i.doneAt).sort((a, b) => b.doneAt - a.doneAt);
  const view = $('view');
  view.replaceChildren();
  if (todo.length) {
    view.append(el('div', { className: 'card' }, ...todo.map(row)));
  } else {
    view.append(el('div', { className: 'empty' }, done.length ? '全部終わりました' : 'やることはまだありません'));
  }
  if (done.length) {
    view.append(
      el('div', { className: 'sectionhead' }, el('span', {}, `終わったこと（${done.length}）`),
        el('button', { type: 'button', onclick: () => removeItems(done) }, 'まとめて消す')),
      el('div', { className: 'card' }, ...done.map(row)));
  }
}

function toggleItem(id) {
  commit(items.map(i => (i.id === id ? { ...i, doneAt: i.doneAt ? null : Date.now() } : i)));
}

function removeItems(removed) {
  const before = items;
  const ids = new Set(removed.map(i => i.id));
  if (commit(items.filter(i => !ids.has(i.id)))) {
    showUndo(removed.length === 1 ? `「${removed[0].name}」を消しました` : `${removed.length}件消しました`, before, ids);
  }
}

function showUndo(text, before, ids) {
  clearTimeout(undoTimer);
  const hide = () => { $('undo').hidden = true; };
  const restore = () => {
    // 消したあとの追加やチェックは残したまま、消したものを元の位置に戻す
    const now = new Map(items.map(i => [i.id, i]));
    const known = new Set(before.map(i => i.id));
    const added = items.filter(i => !known.has(i.id));
    const old = before.filter(i => ids.has(i.id) || now.has(i.id)).map(i => now.get(i.id) || i);
    if (commit([...added, ...old])) hide();
  };
  $('undo').replaceChildren(el('span', { className: 'label' }, text),
    el('button', { type: 'button', onclick: restore }, '元に戻す'));
  $('undo').hidden = false;
  undoTimer = setTimeout(hide, UNDO_MS);
}

function openEdit(id) {
  editingId = id;
  $('editname').value = items.find(i => i.id === id).name;
  $('dlg').showModal();
}

$('add').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (name && commit([{ id: uid(), name, doneAt: null }, ...items])) {
    $('name').value = '';
    window.scrollTo(0, 0);
  }
  $('name').focus(); // 続けて書けるように、キーボードを閉じない
});

$('edit').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('editname').value.trim();
  if (name && commit(items.map(i => (i.id === editingId ? { ...i, name } : i)))) $('dlg').close();
});
$('del').addEventListener('click', () => {
  $('dlg').close();
  const removed = items.filter(i => i.id === editingId);
  if (removed.length) removeItems(removed);
});
$('cancel').addEventListener('click', () => $('dlg').close());
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

// 別のタブで変えた内容を上書きしないように取り込む
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY || e.key === null) { items = load(); render(); }
});

render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
