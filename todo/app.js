'use strict';
/*
 * TODO — データはこの端末の localStorage にだけ保存します。
 * 外部への通信は一切行いません（CSP で connect-src 'none'）。
 * 家計簿・買い物メモと同じオリジンで配信されるため、保存キーは
 * それぞれ（kakeibo.v1 / kaimono.v1）と分けています。
 */

const STORE_KEY = 'todo.v1';
const TAB_KEY = 'todo.tab';
// 分類。名前を変えるときは name だけ直す（id は保存データに入るので変えない）。
// 色は style.css の .cat-<id> で決める
const CATS = [
  { id: 'own', name: '自社' }, // 自社ワーク
  { id: 'solo', name: '個人' }, // 個人ワーク
  { id: 'personal', name: '生活' }, // パーソナルなこと
  { id: 'client', name: 'PJ' }, // クライアントワーク
];
const BAR_MS = 8000;
const INDENT = 28; // ツリー1段の字下げ（px）
const MAX_INDENT = 140; // 深いツリーでも、字下げの合計をここまでに収める

const $ = id => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// { id, name, doneAt, after, cat, due } の配列。新しいものが先頭
// after: 先に終わらせることの id、cat: 分類の id、due: 期限の目安 'YYYY-MM-DD'（どれも無くてよい）
let items = load();
let tab = localStorage.getItem(TAB_KEY) || ''; // 開いている分類の id。'' は「全体」
let nextOf = null; // 「次にやること」を書いているときの、もとの id
let editingId = null;
let editingCat = null;
let barTimer = 0;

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
    localStorage.setItem(STORE_KEY, JSON.stringify({ schema: 2, items: next }));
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

const itemOf = id => items.find(i => i.id === id);
const catOf = id => CATS.find(c => c.id === id);
const catClass = id => (catOf(id) ? ' cat-' + id : '');
// 先に終わらせることが残っていれば、それを返す
const blockerOf = item => {
  const before = itemOf(item.after);
  return before && !before.doneAt ? before : null;
};

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 期限の目安の見せ方。「今日まで」「明日まで」「12/25(金)まで」
function dueText(due) {
  const now = new Date();
  if (due === dayKey(now)) return '今日まで';
  if (due === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return '明日まで';
  const [y, m, d] = due.split('-').map(Number);
  const week = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${y === now.getFullYear() ? '' : y + '/'}${m}/${d}(${week})まで`;
}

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
  const label = el('span', { className: 'label' }, el('span', { className: 'name' }, item.name));
  const notes = [];
  // 分類で絞っていて、つながりの相手が見えないときだけ言葉で書く
  if (waiting && !lines.length) notes.push(`「${waiting.name}」のあと`);
  // 分類は、ツリーの上の段と同じなら繰り返さない
  if (!tab && catOf(item.cat) && item.cat !== parentCat) notes.push(catOf(item.cat).name);
  if (notes.length || item.due) {
    const note = el('span', { className: 'note' }, notes.join(' ・ '));
    if (item.due) {
      if (notes.length) note.append(' ・ ');
      const late = !done && item.due < dayKey(new Date());
      note.append(el('span', { className: 'due' + (late ? ' late' : '') }, dueText(item.due)));
    }
    label.append(note);
  }

  const toggle = el('button', { type: 'button', className: 'toggle', onclick: () => toggleItem(item.id) },
    el('span', { className: 'mark', ariaHidden: 'true' }, done ? '✓' : ''), label);
  toggle.setAttribute('role', 'checkbox');
  toggle.setAttribute('aria-checked', String(done));
  if (waiting) toggle.setAttribute('aria-description', `「${waiting.name}」が終わるまで待ち`);
  const more = el('button', { type: 'button', className: 'more', onclick: () => openEdit(item.id) }, '…');
  more.setAttribute('aria-label', item.name + 'を編集');

  const node = el('div', { className: 'row' + (done ? ' done' : '') + (waiting ? ' waiting' : '') + (lines.length ? '' : ' root') + catClass(item.cat) });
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

function catButton(cat, text, selected, onclick) {
  const b = el('button', { type: 'button', className: catClass(cat).trim(), onclick }, text);
  b.setAttribute('aria-pressed', String(selected));
  return b;
}

function render() {
  if (!catOf(tab)) tab = '';
  $('tabs').replaceChildren(catButton('', '全体', !tab, () => selectTab('')),
    ...CATS.map(c => catButton(c.id, c.name, c.id === tab, () => selectTab(c.id))));
  $('name').placeholder = tab ? `「${catOf(tab).name}」のやることを書く` : 'やることを書く';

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

  $('export').hidden = !(items.length);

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

// 家計簿の中のTODOへ移すためのファイルを書き出す
async function exportData() {
  const name = 'todo-export.json';
  const data = JSON.stringify({ app: 'todo', schema: 2, items, exportedAt: new Date().toISOString() }, null, 2);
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
  const item = itemOf(id);
  editingId = id;
  editingCat = catOf(item.cat) ? item.cat : null;
  $('editname').value = item.name;
  drawEditCat();
  $('editdue').value = item.due || '';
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
  $('editcat').replaceChildren(...[...CATS, { id: null, name: 'なし' }].map(c =>
    catButton(c.id, c.name, c.id === editingCat, () => { editingCat = c.id; drawEditCat(); })));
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
  const change = { name, after: $('editafter').value || null, cat: editingCat, due: $('editdue').value || null };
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
$('dueclear').addEventListener('click', () => { $('editdue').value = ''; });
$('nextcancel').addEventListener('click', () => setNext(null));
$('del').addEventListener('click', () => {
  $('dlg').close();
  const removed = items.filter(i => i.id === editingId);
  if (removed.length) removeItems(removed);
});

$('export').addEventListener('click', exportData);
$('cancel').addEventListener('click', () => $('dlg').close());
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

// 別のタブで変えた内容を上書きしないように取り込む
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY || e.key === null) { items = load(); render(); }
});

// 日付が変わってから開き直したときに、「今日まで」などを新しくする
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
