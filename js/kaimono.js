/*
 * 買い物メモ — 単体の買い物メモ（kaimono/）と同じ中身。保存キーは分けている。
 * 違いは、買ったものを片づけてもカレンダー用に記録（cleared）を残すことと、「その他」にメモと候補を付けられること。
 */
import { app, uid, el, readStore, writeStore, showBar, closeOnBackdrop, yen, icon } from './util.js';

export const STORE_KEY = 'kakeibo.kaimono';
const TAB_KEY = 'kakeibo.kaimono.tab';
// remember: 買ったものを記憶して、次からすぐ追加できるようにする分類
// detail: メモと候補を付けられる分類
const CATS = [
  { id: 'food', name: '食品', remember: true },
  { id: 'daily', name: '日用品', remember: true },
  { id: 'other', name: 'その他', remember: false, detail: true },
];
const catOf = id => CATS.find(c => c.id === id);

const $ = id => document.getElementById('buy-' + id);

// { id, name, cat, doneAt } の配列。新しいものが先頭
// cleared: 買い物の画面からは消したが、カレンダーには残すもの
// memo: 文字列。options: 買う候補 { name, price（円か null）, url } の配列。どちらも、無ければ項目ごと持たない
let items;
// 買ったことのあるもの { name, cat, count, lastAt } の配列
let history;
reload();
let tab = (catOf(localStorage.getItem(TAB_KEY)) || CATS[0]).id;
let editing = false; // 右上の「編集」を押してから「完了」まで。項目を押すと編集の画面が開く
let openId = null; // メモと候補を開いている項目
let editingId = null;
let editingCat = tab;

// 書かれた文字からURLを取り出す。無ければ ''、http(s) のURLとして読めなければ null
function readUrl(text) {
  const s = text.trim();
  if (!s) return '';
  // 共有でコピーすると、商品名とURLが一緒に入ることがある
  const found = s.match(/https?:\/\/\S+/i);
  if (!found && /^[a-z][a-z\d+.-]*:(?!\d)/i.test(s)) return null;
  try {
    const url = new URL(found ? found[0] : 'https://' + s);
    return url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}
// 書かれた文字から金額を読む。空なら null、数字として読めなければ NaN
function readPrice(text) {
  const s = text.normalize('NFKC').replace(/[¥,円\s]/g, '');
  if (!s) return null;
  return /^\d{1,9}$/.test(s) ? Number(s) : NaN;
}

function cleanItem({ memo, options, ...item }) {
  const opts = (Array.isArray(options) ? options : []).filter(o => o && typeof o === 'object').map(o => ({
    name: typeof o.name === 'string' ? o.name : '',
    price: Number.isFinite(o.price) ? o.price : null,
    url: (typeof o.url === 'string' && readUrl(o.url)) || '',
  })).filter(o => o.name || o.price !== null || o.url);
  return {
    ...item,
    doneAt: Number.isFinite(item.doneAt) ? item.doneAt : null,
    ...(typeof memo === 'string' && memo && { memo }),
    ...(opts.length && { options: opts }),
  };
}

export function clean(data) {
  const list = Array.isArray(data && data.items) ? data.items : [];
  const hist = Array.isArray(data && data.history) ? data.history : [];
  return {
    schema: 1,
    items: list.filter(i => i && typeof i.id === 'string' && typeof i.name === 'string' && catOf(i.cat))
      .map(cleanItem),
    history: hist.filter(h => h && typeof h.name === 'string' && catOf(h.cat) && h.count > 0),
  };
}
export function reload() { ({ items, history } = clean(readStore(STORE_KEY))); }
export const snapshot = () => ({ schema: 1, items, history });
export function merge(data) {
  const added = clean(data);
  const ids = new Set(added.items.map(i => i.id));
  // 単体の買い物メモのファイルにはメモと候補が無いので、こちらで付けたものを残す
  const mine = new Map(items.map(i => [i.id, i]));
  // 買った回数は足さずに多いほうにする（同じファイルを2回読み込んでも増えないように）
  const hist = [...history];
  for (const h of added.history) {
    const at = hist.findIndex(x => x.cat === h.cat && x.name === h.name);
    if (at < 0) hist.push(h);
    else hist[at] = { ...h, count: Math.max(h.count, hist[at].count), lastAt: Math.max(h.lastAt, hist[at].lastAt) };
  }
  if (!commit([...items.filter(i => !ids.has(i.id)), ...added.items.map(i => ({ ...mine.get(i.id), ...i }))], hist)) return null;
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
  editing = false;
  openId = null;
  try { localStorage.setItem(TAB_KEY, id); } catch (e) { console.error(e); }
  render();
  window.scrollTo(0, 0);
}

function drawEditCat() {
  $('editcat').replaceChildren(...catButtons(editingCat, id => { editingCat = id; drawEditCat(); }));
  // 別の分類に移しても、書いてあるメモと候補は見えるようにしておく
  const item = items.find(i => i.id === editingId);
  $('detail').hidden = !(catOf(editingCat).detail || item.memo || item.options);
}

// 候補の入力欄を1つ足す
function addOption({ name = '', price = null, url = '' } = {}) {
  const input = (label, props) => {
    const node = el('input', { type: 'text', placeholder: label, autocomplete: 'off', ...props });
    node.setAttribute('aria-label', '候補の' + label);
    return node;
  };
  const fields = {
    name: input('名前', { value: name, maxLength: 100 }),
    price: input('金額', { value: price === null ? '' : price, inputMode: 'numeric' }),
    url: input('URL', { value: url, inputMode: 'url', autocapitalize: 'off', spellcheck: false }),
  };
  const del = el('button', { type: 'button', className: 'more', onclick: () => {
    box.remove();
    if (!$('options').childElementCount) addOption();
  } }, '✕');
  del.setAttribute('aria-label', 'この候補を消す');
  const box = el('div', { className: 'optedit' },
    el('div', {}, fields.name, fields.price), el('div', {}, fields.url, del));
  box.fields = fields;
  $('options').append(box);
  return fields;
}

// 入力された候補。読めないところがあれば、そこを知らせて null を返す
function readOptions() {
  const list = [];
  for (const { fields } of $('options').children) {
    const o = { name: fields.name.value.trim(), price: readPrice(fields.price.value), url: readUrl(fields.url.value) };
    const bad = Number.isNaN(o.price) ? 'price' : o.url === null ? 'url' : null;
    if (bad) {
      alert(bad === 'price' ? '金額は数字だけで入れてください。' : 'URLが正しくないようです。コピーしたものをそのまま貼ってください。');
      fields[bad].focus();
      return null;
    }
    if (o.name || o.price !== null || o.url) list.push(o);
  }
  return list;
}

// 候補の1行。URLがあれば、行のどこを押しても開く
function optionRow(o) {
  const site = o.url && new URL(o.url).hostname.replace(/^www\./, '');
  const parts = [
    el('span', { className: 'label' }, o.name || site || '金額'),
    el('span', { className: 'price' }, o.price === null ? '' : yen(o.price)),
  ];
  if (!o.url) return el('div', { className: 'cand' }, ...parts);
  return el('a', { className: 'cand', href: o.url, target: '_blank', rel: 'noopener noreferrer' }, ...parts, icon('open'));
}

function row(item) {
  const done = !!item.doneAt;
  const line = el('div', { className: 'row' + (done ? ' done' : '') });
  const label = el('span', { className: 'label' }, item.name);
  if (editing) {
    const edit = el('button', { type: 'button', className: 'toggle', onclick: () => openEdit(item.id) },
      el('span', { className: 'mark pen' }, icon('pencil')), label);
    edit.setAttribute('aria-label', item.name + 'を編集');
    line.append(edit);
    return line;
  }
  const check = el('button', { type: 'button', className: 'toggle', onclick: () => toggleItem(item.id) },
    el('span', { className: 'mark', ariaHidden: 'true' }, done ? '✓' : ''));
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-checked', String(done));
  line.append(check);
  if (!item.memo && !item.options) {
    check.append(label);
    return line;
  }
  // メモや候補があるものは、丸で買った印を付け、名前で中身を開く
  const open = item.id === openId;
  check.classList.add('only');
  check.setAttribute('aria-label', item.name);
  const name = el('button', { type: 'button', className: 'open', onclick: () => { openId = open ? null : item.id; render(); } },
    label, el('span', { className: 'arrow', ariaHidden: 'true' }, '›'));
  name.setAttribute('aria-expanded', String(open));
  line.append(name);
  if (!open) return line;
  return el('div', {}, line, el('div', { className: 'cands' },
    item.memo ? el('div', { className: 'memo' }, item.memo) : '', ...(item.options || []).map(optionRow)));
}

export function render() {
  // 分類ごとの、まだ買っていない数
  const counts = {};
  for (const i of items) if (!i.doneAt) counts[i.cat] = (counts[i.cat] || 0) + 1;
  $('tabs').replaceChildren(...catButtons(tab, selectTab, counts));

  const empty = !items.some(i => i.cat === tab && !i.cleared);
  if (empty) editing = false;
  $('editmode').hidden = empty;
  $('editmode').textContent = editing ? '完了' : '編集';
  $('editmode').setAttribute('aria-pressed', String(editing));

  renderChips();
  drawList($('view'));
}

// スワイプで切り替えるため（swipe.js）
export const tabs = {
  neighbor: step => CATS[CATS.findIndex(c => c.id === tab) + step]?.id,
  preview(id, box) {
    const keep = [tab, editing];
    [tab, editing] = [id, false];
    drawList(box);
    [tab, editing] = keep;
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
  $('memo').value = item.memo || '';
  $('options').replaceChildren();
  for (const o of item.options || [{}]) addOption(o);
  drawEditCat();
  $('dlg').showModal();
}

$('editmode').addEventListener('click', () => { editing = !editing; render(); });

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
  const options = readOptions();
  if (!options) return;
  const next = cleanItem({ ...item, name, cat: editingCat, memo: $('memo').value.trim(), options });
  // 買ったあとに直したときは、記憶している名前も直す
  const hist = item.doneAt ? countBought(countBought(history, item, -1), next, 1) : history;
  if (commit(items.map(i => (i === item ? next : i)), hist)) $('dlg').close();
});
$('del').addEventListener('click', () => {
  $('dlg').close();
  const item = items.find(i => i.id === editingId);
  if (item) removeItem(item);
});
$('addoption').addEventListener('click', () => addOption().name.focus());
$('name').addEventListener('input', renderChips);
$('histclose').addEventListener('click', () => $('hist').close());
closeOnBackdrop($('hist'));
$('cancel').addEventListener('click', () => $('dlg').close());
closeOnBackdrop($('dlg'));
