'use strict';
/*
 * TODO — データはこの端末の localStorage にだけ保存します。
 * 外部への通信は一切行いません（CSP で connect-src 'none'）。
 * 家計簿・買い物メモと同じオリジンで配信されるため、保存キーは
 * それぞれ（kakeibo.v1 / kaimono.v1）と分けています。
 */

const STORE_KEY = 'todo.v1';
const TAB_KEY = 'todo.tab';
const BAR_MS = 8000;
const INDENT = 28; // ツリー1段の字下げ（px）
const MAX_INDENT = 140; // 深いツリーでも、字下げの合計をここまでに収める

const $ = id => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// { id, name, doneAt, after, cat } の配列。新しいものが先頭
// after: 先に終わらせることの id、cat: 分類の id（どちらも無くてよい）
let items;
// 分類 { id, name } の配列
let cats;
load();
let tab = localStorage.getItem(TAB_KEY) || ''; // 開いている分類の id。'' は「すべて」
let nextOf = null; // 「次にやること」を書いているときの、もとの id
let editingId = null;
let editingCat = null;
let editingCatId = null; // 名前を直している分類の id。null なら新しく作る
let barTimer = 0;

function load() {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(STORE_KEY));
  } catch (e) {
    console.error(e);
  }
  items = data && Array.isArray(data.items) ? data.items : [];
  cats = data && Array.isArray(data.cats) ? data.cats : []; // 分類がなかった頃のデータには無い
}

function commit(nextItems, nextCats = cats) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ schema: 2, items: nextItems, cats: nextCats }));
  } catch (e) {
    console.error(e);
    alert('保存できませんでした。端末の空き容量や、プライベートブラウズになっていないかを確認してください。');
    return false;
  }
  items = nextItems;
  cats = nextCats;
  render();
  return true;
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const itemOf = id => items.find(i => i.id === id);
const catOf = id => cats.find(c => c.id === id);
// 先に終わらせることが残っていれば、それを返す
const blockerOf = item => {
  const before = itemOf(item.after);
  return before && !before.doneAt ? before : null;
};

// list の中でつながりをたどり、{ item, children } の木の配列にする
function forest(list) {
  const nodes = new Map(list.map(item => [item.id, { item, children: [] }]));
  const roots = [];
  for (const node of nodes.values()) {
    const parent = nodes.get(node.item.after);
    if (parent) parent.children.unshift(node); // 次にやることは、書いた順に並べる
    else roots.push(node);
  }
  return roots;
}
const flat = node => [node.item, ...node.children.flatMap(flat)];
const depthOf = node => (node.children.length ? 1 + Math.max(...node.children.map(depthOf)) : 0);

// lines: 上の段ごとに、縦線がこの行より下へ続くかどうか
function rows(node, lines = [], parentCat = null) {
  const last = node.children.length - 1;
  return [row(node, lines, parentCat), ...node.children.flatMap((c, i) => rows(c, [...lines, i < last], node.item.cat))];
}

function row({ item, children }, lines, parentCat) {
  const done = !!item.doneAt;
  const waiting = !done && blockerOf(item);
  const label = el('span', { className: 'label' }, item.name);
  const notes = [];
  // 分類で絞っていて、つながりの相手が見えないときだけ言葉で書く
  if (waiting && !lines.length) notes.push(`「${waiting.name}」のあと`);
  // 分類は、ツリーの上の段と同じなら繰り返さない
  if (!tab && catOf(item.cat) && item.cat !== parentCat) notes.push(catOf(item.cat).name);
  if (notes.length) label.append(el('span', { className: 'note' }, notes.join(' ・ ')));

  const toggle = el('button', { type: 'button', className: 'toggle', onclick: () => toggleItem(item.id) },
    el('span', { className: 'mark', ariaHidden: 'true' }, done ? '✓' : ''), label);
  toggle.setAttribute('role', 'checkbox');
  toggle.setAttribute('aria-checked', String(done));
  if (waiting) toggle.setAttribute('aria-description', `「${waiting.name}」が終わるまで待ち`);
  const more = el('button', { type: 'button', className: 'more', onclick: () => openEdit(item.id) }, '…');
  more.setAttribute('aria-label', item.name + 'を編集');

  const node = el('div', { className: 'row' + (done ? ' done' : '') + (waiting ? ' waiting' : '') + (lines.length ? '' : ' root') });
  node.style.setProperty('--depth', lines.length);
  const guide = (cls, level) => {
    const g = el('span', { className: 'guide ' + cls, ariaHidden: 'true' });
    g.style.setProperty('--level', level);
    node.append(g);
  };
  lines.forEach((goesOn, i) => {
    if (goesOn) guide('through', i);
    if (i === lines.length - 1) guide('elbow', i);
  });
  if (children.length) guide('down', lines.length);
  node.append(toggle, more);
  return node;
}

function card(trees) {
  const node = el('div', { className: 'card' }, ...trees.flatMap(t => rows(t)));
  const depth = Math.max(...trees.map(depthOf));
  node.style.setProperty('--indent', Math.min(INDENT, MAX_INDENT / (depth || 1)) + 'px');
  return node;
}

function pill(text, pressed, onclick) {
  const b = el('button', { type: 'button', onclick }, text);
  if (pressed !== null) b.setAttribute('aria-pressed', String(pressed));
  return b;
}

function renderCats() {
  const box = $('cats');
  const left = box.scrollLeft;
  box.replaceChildren();
  if (cats.length) box.append(pill('すべて', !tab, () => selectTab('')), ...cats.map(c => pill(c.name, c.id === tab, () => selectTab(c.id))));
  if (tab) box.append(pill('名前を直す', null, () => openCat(tab)));
  box.append(pill('＋ 分類', null, () => openCat(null)));
  box.scrollLeft = left;
}

function render() {
  if (!catOf(tab)) tab = '';
  renderCats();

  const before = itemOf(nextOf);
  if (!before) nextOf = null;
  $('next').hidden = !before;
  if (before) $('nexttext').textContent = `「${before.name}」の次にやること`;

  // 木の中が全部終わるまでは、終わったものもツリーに残して見せる
  const trees = forest(tab ? items.filter(i => i.cat === tab) : items);
  const isDone = t => flat(t).every(i => i.doneAt);
  const lastDone = t => Math.max(...flat(t).map(i => i.doneAt));
  const todo = trees.filter(t => !isDone(t));
  const done = trees.filter(isDone).sort((a, b) => lastDone(b) - lastDone(a));
  const doneItems = done.flatMap(flat);

  const view = $('view');
  view.replaceChildren();
  if (todo.length) {
    view.append(card(todo));
  } else {
    view.append(el('div', { className: 'empty' }, done.length ? '全部終わりました' : 'やることはまだありません'));
  }
  if (done.length) {
    view.append(
      el('div', { className: 'sectionhead' }, el('span', {}, `終わったこと（${doneItems.length}）`),
        el('button', { type: 'button', onclick: () => removeItems(doneItems) }, 'まとめて消す')),
      card(done));
  }
}

function selectTab(id) {
  tab = id;
  try { localStorage.setItem(TAB_KEY, id); } catch (e) { console.error(e); }
  render();
  window.scrollTo(0, 0);
}

function toggleItem(id) {
  const item = itemOf(id);
  const flip = () => commit(items.map(i => (i.id === id ? { ...i, doneAt: i.doneAt ? null : Date.now() } : i)));
  const before = !item.doneAt && blockerOf(item);
  if (before) showBar(`先に「${before.name}」があります`, '終わりにする', flip);
  else flip();
}

function removeItems(removed) {
  const before = items;
  const ids = new Set(removed.map(i => i.id));
  // 消したものの次にやることは、さらに前のものへつなぎ直す
  const relink = after => {
    while (ids.has(after)) after = before.find(i => i.id === after).after;
    return after || null;
  };
  const left = items.filter(i => !ids.has(i.id)).map(i => (ids.has(i.after) ? { ...i, after: relink(i.after) } : i));
  if (!commit(left)) return;
  showBar(removed.length === 1 ? `「${removed[0].name}」を消しました` : `${removed.length}件消しました`, '元に戻す', () => {
    // 消したあとの追加やチェックは残したまま、消したものとつながりを元に戻す
    const now = new Map(items.map(i => [i.id, i]));
    const known = new Set(before.map(i => i.id));
    const old = before.filter(i => ids.has(i.id) || now.has(i.id)).map(i => {
      const cur = now.get(i.id);
      if (!cur) return i;
      return ids.has(i.after) && cur.after === relink(i.after) ? { ...cur, after: i.after } : cur;
    });
    return commit([...items.filter(i => !known.has(i.id)), ...old]);
  });
}

function showBar(text, label, action) {
  clearTimeout(barTimer);
  const hide = () => { $('bar').hidden = true; };
  $('bar').replaceChildren(el('span', { className: 'label' }, text),
    el('button', { type: 'button', onclick: () => { if (action()) hide(); } }, label));
  $('bar').hidden = false;
  barTimer = setTimeout(hide, BAR_MS);
}

function openEdit(id) {
  const item = itemOf(id);
  editingId = id;
  editingCat = catOf(item.cat) ? item.cat : null;
  $('editname').value = item.name;
  drawEditCat();
  // 自分と、自分より後のものを選ぶと輪になるので外す
  const own = new Set([id]);
  for (let size = 0; size !== own.size;) {
    size = own.size;
    for (const i of items) if (own.has(i.after)) own.add(i.id);
  }
  const choices = items.filter(i => !own.has(i.id) && (!i.doneAt || i.id === item.after));
  $('editafter').replaceChildren(new Option('なし', ''), ...choices.map(i => new Option(i.name, i.id)));
  $('editafter').value = itemOf(item.after) ? item.after : '';
  $('afterbox').hidden = !choices.length;
  $('dlg').showModal();
}

function drawEditCat() {
  $('catbox').hidden = !cats.length;
  $('editcat').replaceChildren(...[{ id: null, name: 'なし' }, ...cats].map(c =>
    pill(c.name, c.id === editingCat, () => { editingCat = c.id; drawEditCat(); })));
}

function openCat(id) {
  editingCatId = id;
  $('cattitle').textContent = id ? '分類の名前を直す' : '分類を作る';
  $('catname').value = id ? catOf(id).name : '';
  $('catdel').hidden = !id;
  $('catdlg').showModal();
  $('catname').focus();
}

$('add').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (name) {
    const before = itemOf(nextOf);
    const item = { id: uid(), name, doneAt: null, after: before ? before.id : null, cat: (before ? before.cat : tab) || null };
    if (commit([item, ...items])) {
      $('name').value = '';
      if (before) setNext(null); else window.scrollTo(0, 0);
    }
  }
  $('name').focus(); // 続けて書けるように、キーボードを閉じない
});

function setNext(id) {
  nextOf = id;
  render();
}

function saveEdit() {
  const name = $('editname').value.trim();
  if (!name) return false;
  const change = { name, after: $('editafter').value || null, cat: editingCat };
  if (!commit(items.map(i => (i.id === editingId ? { ...i, ...change } : i)))) return false;
  $('dlg').close();
  return true;
}

$('edit').addEventListener('submit', e => {
  e.preventDefault();
  saveEdit();
});
$('addnext').addEventListener('click', () => {
  if (!saveEdit()) return; // 直しかけの内容を捨てない
  setNext(editingId);
  $('name').focus();
});
$('nextcancel').addEventListener('click', () => setNext(null));
$('del').addEventListener('click', () => {
  $('dlg').close();
  const removed = items.filter(i => i.id === editingId);
  if (removed.length) removeItems(removed);
});

$('catform').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('catname').value.trim();
  if (!name) return;
  const same = cats.find(c => c.name === name && c.id !== editingCatId);
  if (same) { // 同じ名前の分類は作らず、あるほうを開く
    $('catdlg').close();
    selectTab(same.id);
    return;
  }
  const id = editingCatId || uid();
  const next = editingCatId ? cats.map(c => (c.id === id ? { ...c, name } : c)) : [...cats, { id, name }];
  if (commit(items, next)) {
    $('catdlg').close();
    selectTab(id);
  }
});
$('catdel').addEventListener('click', () => {
  const id = editingCatId;
  const cat = catOf(id);
  const ids = new Set(items.filter(i => i.cat === id).map(i => i.id));
  $('catdlg').close();
  if (!cat || !commit(items.map(i => (ids.has(i.id) ? { ...i, cat: null } : i)), cats.filter(c => c.id !== id))) return;
  selectTab('');
  showBar(`分類「${cat.name}」を消しました`, '元に戻す', () =>
    commit(items.map(i => (ids.has(i.id) && !i.cat ? { ...i, cat: id } : i)), [...cats, cat]));
});

for (const [dlg, cancel] of [['dlg', 'cancel'], ['catdlg', 'catcancel']]) {
  $(cancel).addEventListener('click', () => $(dlg).close());
  $(dlg).addEventListener('click', e => { if (e.target === $(dlg)) $(dlg).close(); });
}

// 別のタブで変えた内容を上書きしないように取り込む
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY || e.key === null) { load(); render(); }
});

render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
