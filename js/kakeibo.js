/*
 * 家計簿。保存キーとデータの形は、最初の版から変えていない（入力済みの金額をそのまま使うため）。
 */
import { app, uid, dayKey, writeStore, showBar, closeOnBackdrop, yen, icon } from './util.js';
import { isBankDay } from './holidays.js';

export const STORE_KEY = 'kakeibo.v1';
const SCHEMA = 1;

// 置き場所の色。データにはこの値で入っているので変えず、画面には同じ順番の PLACE_SHOWN で出す
const PLACE_COLORS = ['#3a9d5d', '#e8892b', '#8e5cc7', '#555555', '#2f6fde', '#c94f7c', '#1f9aa8', '#b08d1a'];
// 画面ごとの色（紫・青・緑・オレンジ）と紛れない色にする
const PLACE_SHOWN = ['#58c4d0', '#e8cf6a', '#ef8fb5', '#a9abb8', '#b6d56f', '#ff9a8d', '#9d9bf5', '#c8a98a'];
const shownColor = color => PLACE_SHOWN[PLACE_COLORS.indexOf(color)] || color;

const CYCLE_TYPES = [
  { id: 'monthly', label: '毎月' },
  { id: 'odd', label: '奇数月' },
  { id: 'even', label: '偶数月' },
  { id: 'yearly', label: '年1回' },
  { id: 'biennial', label: '2年に1回' },
];

/* ---------- helpers ---------- */

const toInt = s => {
  const v = parseInt(String(s).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(v) ? v : 0;
};
const pageKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const parseKey = k => { const [y, m] = k.split('-').map(Number); return { y, m }; };
const pageLabel = k => { const { y, m } = parseKey(k); return `${y}年${m}月`; };

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v; // CSPに合わせCSSOMで設定
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/* ---------- state ---------- */

function defaultState() {
  const places = [
    { id: 'ufj', name: 'UFJに残す', note: '引き落とし', color: PLACE_COLORS[0] },
    { id: 'food', name: '食費財布', note: '', color: PLACE_COLORS[1] },
    { id: 'save', name: '貯金財布', note: '', color: PLACE_COLORS[2] },
    { id: 'wallet', name: '財布', note: 'お小遣い・現金払い', color: PLACE_COLORS[3] },
  ];
  const groups = [
    { id: 'rent', name: '家賃' },
    { id: 'util', name: '光熱費' },
    { id: 'comm', name: '通信費' },
    { id: 'hobby', name: '趣味サブスク' },
    { id: 'biz', name: '事業' },
    { id: 'life', name: '生活費' },
    { id: 'saving', name: '貯金' },
  ];
  const t = (name, groupId, placeId, cycle = { type: 'monthly' }) =>
    ({ id: uid(), kind: 'expense', name, amount: 0, groupId, placeId, cycle });
  const templates = [
    { id: uid(), kind: 'income', name: '給与', amount: 0, groupId: null, placeId: null, cycle: { type: 'monthly' } },
    t('家賃', 'rent', 'ufj'),
    t('電気', 'util', 'ufj'),
    t('水道', 'util', 'ufj', { type: 'odd' }),
    t('ガス', 'util', 'ufj'),
    t('ウォーターサーバー', 'util', 'ufj'),
    t('ケータイ', 'comm', 'ufj'),
    t('アマプラ', 'hobby', 'ufj'),
    t('YP', 'hobby', 'ufj'),
    t('ジム会費', 'hobby', 'ufj'),
    t('Claude', 'biz', 'ufj'),
    t('VPSサーバー', 'biz', 'ufj'),
    t('食費', 'life', 'food'),
    t('日用品', 'life', 'ufj'),
    t('交通費', 'life', 'ufj'),
    t('美容院', 'life', 'wallet', { type: 'even' }),
    t('更新料貯え', 'saving', 'save'),
    t('貯金', 'saving', 'save'),
  ];
  return {
    schema: SCHEMA,
    settings: { payday: 25, remainderPlaceId: 'wallet' },
    places, groups, templates,
    pages: {},
    ui: { current: null, tab: 'month', closed: {} },
  };
}

let S = load();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    if (!s || s.schema !== SCHEMA) return defaultState();
    s.ui = Object.assign({ current: null, tab: 'month', closed: {} }, s.ui || {});
    return s;
  } catch (e) {
    console.error(e);
    return defaultState();
  }
}
function save() { return writeStore(STORE_KEY, S); }
export function reload() { S = load(); }
export const snapshot = () => S;
export const isBackup = s => !!s && s.schema === SCHEMA && !!s.settings && !!s.pages && typeof s.pages === 'object'
  && [s.places, s.groups, s.templates].every(Array.isArray);

/* ---------- カレンダーに出すもの ---------- */

export const payday = () => Number(S.settings.payday) || 25;

const templateOf = item => S.templates.find(t => t.id === item.templateId);
// 引き落とし日（1〜31、なければ null）。固定の項目は毎月の設定を見るので、作成済みのページにも効く
const debitDay = item => (templateOf(item) || item).day || null;
const EXACT = [['', '次の平日'], ['1', '日付どおり']]; // 土日祝に重なったとき。exact が無い項目は「次の平日」
// 今月だけの項目は、口座からの引き落としより買い物が多いので「決済」と呼ぶ
const isOnce = item => !item.templateId;
const dayLabel = day => (day >= 31 ? '月末' : `${day}日`);
// ページの期間（給料日〜翌月の給料日の前日）の中で、その日にあたる日付。ない日は月末に寄せる
function debitDate(key, { day, exact }) {
  const { y, m } = parseKey(key);
  const month = day >= payday() ? m : m + 1;
  const last = new Date(y, month, 0).getDate();
  const date = new Date(y, month - 1, Math.min(day, last));
  while (!exact && !isBankDay(dayKey(date))) date.setDate(date.getDate() + 1);
  return dayKey(date);
}

// 日付の決まっている支払い。引き落とし日があればその日、なければ支払い済みにした日に置く。
// これからの月でページがまだないときは、固定の項目から見込みを出す（upcoming に見たいページの月を渡す）
export function payments(upcoming) {
  const list = Object.entries(S.pages).flatMap(([page, p]) => p.items.filter(i => i.kind === 'expense').map(i => {
    const day = debitDay(i);
    const date = day ? debitDate(page, templateOf(i) || i) : i.done && i.doneAt ? dayKey(new Date(i.doneAt)) : null;
    return { name: i.name, amount: i.amount, done: !!i.done, kind: !day ? 'paid' : isOnce(i) ? 'once' : 'debit', date, page };
  }));
  const thisMonth = dayKey(new Date()).slice(0, 7);
  for (const page of upcoming) {
    if (S.pages[page] || page < thisMonth) continue;
    const { y, m } = parseKey(page);
    for (const t of S.templates) {
      if (t.kind !== 'expense' || !t.day || !appearsIn(t, y, m)) continue;
      list.push({ name: t.name, amount: t.amount, done: false, kind: 'debit', date: debitDate(page, t), page });
    }
  }
  return list.filter(i => i.date);
}
// その月の引き出し額。ページがなければ null
export const withdrawalOf = key => (S.pages[key] ? withdrawal(totals(S.pages[key])).v : null);
export function openPage(key) {
  if (S.pages[key]) { S.ui.current = key; S.ui.tab = 'month'; } else S.ui.tab = 'pages';
  save();
}

const place = id => S.places.find(p => p.id === id);
const group = id => S.groups.find(g => g.id === id);

function cycleMatches(cycle, y, m) {
  switch (cycle && cycle.type) {
    case 'odd': return m % 2 === 1;
    case 'even': return m % 2 === 0;
    case 'yearly': return m === Number(cycle.month);
    case 'biennial': return m === Number(cycle.month) && Math.abs(y - Number(cycle.year)) % 2 === 0;
    default: return true;
  }
}
// 固定の項目が、その月（ページの月）に出るか。from と to は 'YYYY-MM' で、無ければ区切らない
const appearsIn = (t, y, m) => cycleMatches(t.cycle, y, m)
  && (!t.from || pageKey(y, m) >= t.from) && (!t.to || pageKey(y, m) <= t.to);
function spanLabel({ from, to }) {
  if (!from && !to) return null;
  if (from === to) return `${pageLabel(from)}だけ`;
  return `${from ? pageLabel(from) : ''}〜${to ? pageLabel(to) : ''}`;
}
function cycleLabel(c) {
  if (!c) return '毎月';
  switch (c.type) {
    case 'odd': return '奇数月';
    case 'even': return '偶数月';
    case 'yearly': return `年1回・${c.month}月`;
    case 'biennial': return `2年に1回・${c.month}月（次は${c.year}年〜）`;
    default: return '毎月';
  }
}

function periodText(key) {
  const { y, m } = parseKey(key);
  const pd = payday();
  const end = new Date(y, m, pd - 1); // 翌月 (pd-1) 日。pd=1 のときは当月末
  return `${m}/${pd} 〜 ${end.getMonth() + 1}/${end.getDate()}`;
}

/* ---------- page ops ---------- */

function createPage(y, m, carryAmounts) {
  const key = pageKey(y, m);
  if (S.pages[key]) return key;
  const prevKey = Object.keys(S.pages).filter(k => k < key).sort().pop();
  const prev = prevKey ? S.pages[prevKey] : null;
  const items = S.templates
    .filter(t => appearsIn(t, y, m))
    .map(t => {
      let amount = t.amount;
      if (carryAmounts && prev) {
        const p = prev.items.find(i => i.templateId === t.id);
        if (p) amount = p.amount;
      }
      return {
        id: uid(), templateId: t.id, kind: t.kind, name: t.name, amount,
        groupId: t.groupId, placeId: t.placeId, cycleLabel: cycleLabel(t.cycle),
        done: false, doneAt: null,
      };
    });
  S.pages[key] = { key, createdAt: new Date().toISOString(), items };
  return key;
}

function totals(page) {
  const income = page.items.filter(i => i.kind === 'income').reduce((a, i) => a + i.amount, 0);
  const exps = page.items.filter(i => i.kind === 'expense');
  const expense = exps.reduce((a, i) => a + i.amount, 0);
  const unpaid = exps.filter(i => !i.done).reduce((a, i) => a + i.amount, 0);
  const unpaidCount = exps.filter(i => !i.done).length;
  const byPlace = {};
  for (const i of exps) byPlace[i.placeId || ''] = (byPlace[i.placeId || ''] || 0) + i.amount;
  return { income, expense, rest: income - expense, unpaid, unpaidCount, byPlace };
}

function currentPage() {
  const k = S.ui.current;
  return k && S.pages[k] ? S.pages[k] : null;
}

function ensureCurrent() {
  if (currentPage()) return;
  const keys = Object.keys(S.pages).sort();
  S.ui.current = keys.length ? keys[keys.length - 1] : null;
}

/* ---------- rendering ---------- */

let $view = document.getElementById('kk-view'); // いま描く先
const $top = document.getElementById('kk-top');
const $dlg = document.getElementById('kk-dlg');
const $edit = document.getElementById('kk-edit');
let editing = false; // 「編集」を押してから「完了」まで。項目を押すと編集の画面が開く

export function render() {
  ensureCurrent();
  document.querySelectorAll('#kk-tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === S.ui.tab)));
  renderTop();
  // 「振り分け」で見出しを止める位置。中身を消してから測るとスクロールの位置が戻ってしまうので、描く前に測る
  $view.style.setProperty('--headtop', `${$top.closest('.top').offsetHeight}px`);
  drawTab();
}

const TABS = { month: renderMonth, split: renderSplit, wallet: renderWallet, pages: renderPages, settings: renderSettings };
function drawTab() {
  $view.replaceChildren();
  $view.classList.toggle('single', S.ui.tab !== 'month');
  TABS[S.ui.tab]();
}

function selectTab(id) {
  S.ui.tab = id;
  editing = false;
  save();
  render();
  window.scrollTo(0, 0);
}

// スワイプで切り替えるため（swipe.js）
export const tabs = {
  neighbor: step => Object.keys(TABS)[Object.keys(TABS).indexOf(S.ui.tab) + step],
  preview(id, box) {
    const keep = [$view, S.ui.tab, editing];
    [$view, S.ui.tab, editing] = [box, id, false];
    drawTab();
    [$view, S.ui.tab, editing] = keep;
  },
  select: selectTab,
};

function renderTop() {
  const keys = Object.keys(S.pages).sort().reverse();
  const titles = { month: null, split: null, wallet: null, pages: 'ページ', settings: '設定' };
  $top.replaceChildren();
  $edit.hidden = !['month', 'split', 'wallet'].includes(S.ui.tab) || !currentPage();
  $edit.textContent = editing ? '完了' : '編集';
  $edit.setAttribute('aria-pressed', String(editing));
  if (titles[S.ui.tab]) {
    $top.append(h('h1', null, titles[S.ui.tab]));
    return;
  }
  if (!keys.length) {
    $top.append(h('h1', null, '家計簿'));
    return;
  }
  const sel = h('select', {
    class: 'pagesel', 'aria-label': 'ページを選ぶ',
    onchange: e => { S.ui.current = e.target.value; save(); render(); },
  }, keys.map(k => h('option', { value: k, selected: k === S.ui.current }, pageLabel(k) + 'の支払い')));
  $top.append(h('h1', null, sel), h('div', { class: 'period' }, '期間 ' + periodText(S.ui.current)));
}

function noPage() {
  $view.classList.add('single');
  $view.append(h('div', { class: 'empty' },
    h('p', null, 'まだページがありません。'),
    h('button', { class: 'btn primary', type: 'button', onclick: openNewPage }, '＋ 新しいページを作る')));
}

function renderMonth() {
  const page = currentPage();
  if (!page) return noPage();
  const t = totals(page);

  const left = h('div', { class: 'main' });
  const right = h('div', { class: 'side' });

  // summary
  right.append(h('div', { class: 'card summary' },
    h('div', null, h('div', { class: 'lbl' }, '今月の余り'), h('div', { class: 'big' + (t.rest < 0 ? ' neg' : '') }, yen(t.rest))),
    h('div', null, h('div', { class: 'lbl' }, `未払い（${t.unpaidCount}件）`), h('div', { class: 'big' }, yen(t.unpaid))),
    h('div', null, h('div', { class: 'lbl' }, '収入'), h('div', null, yen(t.income))),
    h('div', null, h('div', { class: 'lbl' }, '支出'), h('div', null, yen(t.expense))),
  ));
  right.append(withdrawCard(t));
  right.append(splitCard(page, t));

  // income
  const incomes = page.items.filter(i => i.kind === 'income');
  left.append(h('div', { class: 'sectiontitle' }, '収入'));
  left.append(h('div', { class: 'card group' }, h('div', { class: 'rows' }, incomes.map(i => itemRow(page, i, true)))));

  // expense groups
  left.append(h('div', { class: 'sectiontitle' }, '支出'));
  const exps = page.items.filter(i => i.kind === 'expense');
  for (const g of S.groups) {
    const its = exps.filter(i => i.groupId === g.id);
    if (its.length) left.append(groupCard(page, g.id, its));
  }
  // グループなし・削除済みグループの項目は「その他」1枚にまとめる
  const others = exps.filter(i => !group(i.groupId));
  if (others.length) left.append(groupCard(page, null, others));

  left.append(h('div', { class: 'btnrow' },
    h('button', { class: 'btn', type: 'button', onclick: () => openItemDialog(page, null, 'expense') }, '＋ 今月だけの支出'),
    h('button', { class: 'btn', type: 'button', onclick: () => openItemDialog(page, null, 'income') }, '＋ 今月だけの収入'),
  ));

  $view.append(left, right);
}

function groupCard(page, gid, its) {
  const g = group(gid);
  const name = g ? g.name : 'その他';
  const key = page.key + ':' + (gid || '_');
  const closed = !!S.ui.closed[gid || '_'];
  const sum = its.reduce((a, i) => a + i.amount, 0);
  const doneCount = its.filter(i => i.done).length;
  const card = h('div', { class: 'card group' + (closed ? ' closed' : ''), 'data-key': key });
  card.append(h('button', {
    class: 'grouphead', type: 'button', 'aria-expanded': String(!closed),
    onclick: () => { S.ui.closed[gid || '_'] = !closed; save(); render(); },
  },
    h('span', null, h('span', { class: 'caret' }, '▾'), ' ', name, h('span', { class: 'gcount' }, `${doneCount}/${its.length} 済`)),
    h('span', { class: 'gsum' }, yen(sum))));
  card.append(h('div', { class: 'rows' }, its.map(i => itemRow(page, i, false))));
  return card;
}

// 行の左端。ふだんは消し込みの丸、「編集」の間は鉛筆
const leadButton = (item, open) => (editing
  ? h('button', { class: 'check pen', type: 'button', 'aria-label': item.name + 'を編集', onclick: open }, icon('pencil'))
  : checkButton(item));

function checkButton(item) {
  return h('button', {
    class: 'check', type: 'button', 'aria-label': item.done ? '消し込みを戻す' : '消し込み',
    onclick: () => { item.done = !item.done; item.doneAt = item.done ? new Date().toISOString() : null; save(); render(); },
  }, item.done ? '✓' : '');
}

function itemRow(page, item, isIncome, planned = false) {
  const p = place(item.placeId);
  const amt = h('input', {
    class: 'amt', inputmode: 'numeric', type: 'text', value: item.amount ? item.amount.toLocaleString('ja-JP') : '',
    placeholder: '¥0', 'aria-label': item.name + 'の金額',
    onfocus: e => { e.target.value = item.amount ? String(item.amount) : ''; e.target.select(); },
    onblur: e => { item.amount = toInt(e.target.value); save(); render(); },
    onkeydown: e => { if (e.key === 'Enter') e.target.blur(); },
  });
  const tags = [];
  if (debitDay(item)) tags.push(dayLabel(debitDay(item)) + (isOnce(item) ? '決済' : '引落'));
  if (p) tags.push(p.name);
  // 1段に収めるため、「2年に1回・3月（次は…）」は「2年に1回」だけにする
  if (item.cycleLabel && item.cycleLabel !== '毎月') tags.push(item.cycleLabel.split('・')[0]);
  if (!item.templateId && !planned) tags.push('今月だけ');
  const open = () => (planned ? openPlanDialog(page, item) : openItemDialog(page, item));
  return h('div', { class: 'row' + (item.done ? ' done' : '') },
    isIncome && !editing ? null : leadButton(item, open),
    p ? h('span', { class: 'dot', style: `background:${shownColor(p.color)}` }) : null,
    h('div', { class: 'body' },
      h('div', { class: 'what', onclick: editing ? open : null },
        h('span', { class: 'name' }, item.name),
        tags.length ? h('span', { class: 'tag' }, tags.join('・')) : null),
      amt),
  );
}

// 給料日に口座から引き出す額
function withdrawal(t) {
  const bank = S.places[0];
  const keep = bank ? (t.byPlace[bank.id] || 0) : 0;
  const exact = t.income - keep;
  // 小銭は引き出せないので1000円単位に切り捨て（端数は口座に残る）
  const v = exact > 0 ? Math.floor(exact / 1000) * 1000 : exact;
  return { bank, keep, exact, v, frac: exact - v };
}

function withdrawCard(t) {
  const { bank, keep, exact, v, frac } = withdrawal(t);
  return h('div', { class: 'card withdraw' },
    h('div', { class: 'lbl' }, '今月の引き出し額（1000円単位）'),
    h('div', { class: 'big' + (v < 0 ? ' neg' : '') }, yen(v)),
    h('div', { class: 'muted' }, `収入 ${yen(t.income)} − ${bank ? bank.name : '口座'} ${yen(keep)} = ${yen(exact)}`),
    frac ? h('div', { class: 'muted' }, `端数 ${yen(frac)} は${bank ? bank.name.replace(/に残す$/, '') : '口座'}に残ります`) : null);
}

// 口座に残した額のうち、まだ消し込んでいない分
const unpaidInBank = page => page.items.filter(i => i.kind === 'expense' && i.placeId === S.places[0].id && !i.done).reduce((a, i) => a + i.amount, 0);

function splitCard(page, t) {
  const card = h('div', { class: 'card' });
  card.append(h('div', { class: 'muted', style: 'margin-bottom:4px' }, '給料日の振り分け'));
  const remId = S.settings.remainderPlaceId;
  for (const p of S.places) {
    let v = t.byPlace[p.id] || 0;
    const extra = p.id === remId ? t.rest : 0;
    if (!v && !extra) continue;
    card.append(h('div', { class: 'splitrow' },
      h('span', { class: 'dot', style: `background:${shownColor(p.color)}` }),
      h('div', { class: 'name' }, p.name,
        p.id === remId && extra ? h('small', null, `支出 ${yen(v)} ＋ 余り ${yen(extra)}`) : (p.note ? h('small', null, p.note) : null)),
      h('div', { class: 'val' + (v + extra < 0 ? ' neg' : '') }, yen(v + extra),
        p === S.places[0] ? h('div', { class: 'unpaid' }, `未払い ${yen(unpaidInBank(page))}`) : null)));
  }
  if (t.byPlace['']) {
    card.append(h('div', { class: 'splitrow' }, h('div', { class: 'name' }, '置き場所なし'), h('div', { class: 'val' }, yen(t.byPlace['']))));
  }
  return card;
}

// 名前・補足・金額だけの行。金額はその場では書き換えない
function plainRow(item, tag, open) {
  return h('div', { class: 'row' + (item.done ? ' done' : '') }, leadButton(item, open),
    h('div', { class: 'name', onclick: editing ? open : null }, item.name, h('span', { class: 'tag' }, tag)),
    h('div', { class: 'amt' }, yen(item.amount)));
}

/* ---------- 引き出したあと ---------- */

/*
 * - page.withdrawn = { amount, at }: 実際に引き出した額。あとで項目を直しても、この額は変えない
 * - page.refills = [{ id, name, amount, from, done, doneAt }]: デビットで買ったものなど、財布（from）から口座に入金して戻す分。
 *   買ったものは財布のお金の使い道なので、家計簿の支出や引き出し額には足さない
 */
function withdrawStep(page, t) {
  const { v } = withdrawal(t);
  const w = page.withdrawn;
  const button = h('button', {
    class: 'btn step', type: 'button', 'aria-pressed': String(!!w),
    onclick: () => { page.withdrawn = w ? null : { amount: v, at: new Date().toISOString() }; save(); render(); },
  }, w ? '✓ 引き出し済み' : '引き出した');
  if (!w) {
    const card = withdrawCard(t);
    if (v > 0) card.append(button);
    return card;
  }
  const at = new Date(w.at);
  const diff = w.amount - v;
  return h('div', { class: 'card withdraw' },
    h('div', { class: 'lbl' }, `引き出した額（${at.getMonth() + 1}/${at.getDate()}）`),
    h('div', { class: 'big' }, yen(w.amount)),
    diff ? h('div', { class: 'muted' }, `そのあとの変更で、引き出し額の計算は ${yen(v)} になっています（${yen(Math.abs(diff))} ${diff > 0 ? '多く' : '少なく'}引き出しています）`) : null,
    button);
}

const walletSelect = from => h('select', { 'aria-label': 'どこから入金する' },
  S.places.slice(1).map(p => h('option', { value: p.id, selected: p.id === (from || S.settings.remainderPlaceId) }, p.name + 'から')));

function refillRows(page, list) {
  return h('div', { class: 'card group' }, h('div', { class: 'rows' },
    list.map(r => plainRow(r, `${place(r.from)?.name || '財布'}から`, () => openRefillDialog(page, r)))));
}

function refillSection(page) {
  const list = page.refills || [];
  const due = list.filter(r => !r.done).reduce((a, r) => a + r.amount, 0);
  const name = h('input', { type: 'text', placeholder: '買ったもの', 'aria-label': '買ったもの', maxlength: '100', enterkeyhint: 'next' });
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '¥0', 'aria-label': '入金する金額', class: 'planamt' });
  const from = walletSelect();
  return [
    h('div', { class: 'sectiontitle refill' }, '口座に入金する分', h('span', { class: 'unpaid' }, `あと ${yen(due)}`)),
    list.length ? refillRows(page, list) : null,
    h('form', {
      class: 'planform refillform', autocomplete: 'off',
      onsubmit: e => {
        e.preventDefault();
        if (!toInt(amount.value)) { (name.value.trim() ? amount : name).focus(); return; }
        page.refills = [...list, { id: uid(), name: name.value.trim() || '買い物', amount: toInt(amount.value), from: from.value, done: false, doneAt: null }];
        save(); render();
      },
    }, name, amount, from, h('button', { class: 'btn primary', type: 'submit' }, '追加')),
    h('p', { class: 'note' }, 'デビットで買ったら書いておき、財布から口座に入金したら丸を押します。'),
  ].filter(Boolean);
}

function renderSplit() {
  const page = currentPage();
  if (!page) return noPage();
  const t = totals(page);
  $view.append(withdrawStep(page, t));
  if (page.withdrawn || page.refills?.length) $view.append(...refillSection(page));
  $view.append(splitCard(page, t));
  const ufj = S.places[0];
  if (ufj) {
    $view.append(h('p', { class: 'note' },
      `給料日に「${ufj.name}」の金額を口座に残し、残りを各財布・置き場所へ移します。今月の余りは設定で選んだ「${place(S.settings.remainderPlaceId)?.name || '—'}」に足しています。`));
  }
  // 置き場所ごとの内訳
  for (const p of S.places) {
    const its = page.items.filter(i => i.kind === 'expense' && i.placeId === p.id);
    if (!its.length) continue;
    const isBank = p === ufj;
    $view.append(h('section', null,
      h('div', { class: 'sectiontitle' + (isBank ? ' bank' : '') },
        h('span', { class: 'dot', style: `background:${shownColor(p.color)};margin-right:6px` }), p.name,
        isBank ? h('span', { class: 'unpaid' }, `未払い ${yen(unpaidInBank(page))}`) : null),
      h('div', { class: 'card group' }, h('div', { class: 'rows' },
        its.map(i => plainRow(i, group(i.groupId)?.name || '', () => openItemDialog(page, i)))))));
  }
}

/* ---------- 財布 ---------- */

/*
 * 財布に入る額から、財布で払うものを引いて余裕を出す。
 * - 入る額は「振り分け」の財布と同じ（財布の支出 ＋ 余り）。余りは財布の支出を引いたあとの額なので、足して戻す
 * - 決まった支出は家計簿の項目そのもの。ここで消し込むと「今月」でも済みになる
 * - 口座に入金する分（page.refills）のうち財布から出すものも、財布から出ていくお金として引く
 * - 予定（page.plans）は財布の中だけのメモで、家計簿の合計や引き出し額には入れない
 */
function walletOf(page) {
  const id = S.settings.remainderPlaceId;
  const t = totals(page);
  const fixed = page.items.filter(i => i.kind === 'expense' && i.placeId === id);
  const plans = page.plans || [];
  const refills = (page.refills || []).filter(r => r.from === id);
  const all = [...fixed, ...plans, ...refills];
  const sum = list => list.reduce((a, i) => a + i.amount, 0);
  const income = (t.byPlace[id] || 0) + t.rest;
  const left = income - sum(all.filter(i => i.done));
  const ahead = sum(all.filter(i => !i.done));
  return { fixed, plans, refills, income, left, ahead, spare: left - ahead };
}

function renderWallet() {
  const page = currentPage();
  if (!page) return noPage();
  const w = walletOf(page);
  const line = (label, value) => h('div', null, h('div', { class: 'lbl' }, label), h('div', { class: value < 0 ? 'neg' : '' }, yen(value)));
  $view.append(h('div', { class: 'card withdraw' },
    h('div', { class: 'lbl' }, '残りの余裕'),
    h('div', { class: 'big' + (w.spare < 0 ? ' neg' : '') }, yen(w.spare)),
    h('div', { class: 'sums' }, line('財布に入る額', w.income), line('いまの残り', w.left), line('これから払う', w.ahead))));

  const list = (title, items, planned) => [
    h('div', { class: 'sectiontitle' }, title),
    items.length
      ? h('div', { class: 'card group' }, h('div', { class: 'rows' }, items.map(i => itemRow(page, i, false, planned))))
      : null,
  ];
  $view.append(...list('決まった支出', w.fixed, false).filter(Boolean));
  if (!w.fixed.length) $view.append(h('p', { class: 'note' }, `置き場所が「${place(S.settings.remainderPlaceId)?.name || '財布'}」の支出が、ここに出ます。`));
  if (w.refills.length) $view.append(h('div', { class: 'sectiontitle' }, '口座に入金する分'), refillRows(page, w.refills));
  $view.append(...list('予定の支出', w.plans, true).filter(Boolean));

  const name = h('input', { type: 'text', placeholder: '例: 飲み会', 'aria-label': '予定の名前', maxlength: '100', enterkeyhint: 'next' });
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '¥0', 'aria-label': '予定の金額', class: 'planamt' });
  $view.append(h('form', {
    class: 'planform', autocomplete: 'off',
    onsubmit: e => {
      e.preventDefault();
      if (!name.value.trim() && !toInt(amount.value)) { name.focus(); return; }
      page.plans = [...w.plans, { id: uid(), name: name.value.trim() || '予定', amount: toInt(amount.value), done: false, doneAt: null }];
      save(); render();
      $view.querySelector('.planform input').focus(); // 続けて書けるように、キーボードを閉じない
    },
  }, name, amount, h('button', { class: 'btn primary', type: 'submit' }, '追加')));
  $view.append(h('p', { class: 'note' }, '予定の支出は、この画面だけのメモです。「今月」の合計や引き出し額には入りません。'));
}

// 家計簿の項目ではないもの（財布の予定、口座に入金する分）の編集
const openPlanDialog = (page, plan) => openMemoDialog(page, 'plans', plan, '予定の支出');
const openRefillDialog = (page, refill) => openMemoDialog(page, 'refills', refill, '口座に入金する分');
function openMemoDialog(page, key, memo, title) {
  const name = h('input', { type: 'text', value: memo.name });
  const amount = h('input', { type: 'text', inputmode: 'numeric', value: memo.amount || '', placeholder: '0' });
  const from = key === 'refills' ? walletSelect(memo.from) : null;
  openDialog([
    h('h2', null, title),
    h('label', { class: 'field' }, h('span', null, '名前'), name),
    h('label', { class: 'field' }, h('span', null, '金額（円）'), amount),
    from ? h('label', { class: 'field' }, h('span', null, 'どこから入金する'), from) : null,
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!name.value.trim()) { name.focus(); return; }
        memo.name = name.value.trim(); memo.amount = toInt(amount.value);
        if (from) memo.from = from.value;
        save(); closeDialog(); render();
      } }, '保存'),
      h('button', { class: 'btn danger', type: 'button', onclick: () => {
        page[key] = page[key].filter(x => x.id !== memo.id);
        save(); closeDialog(); render();
        showBar(`「${memo.name}」を消しました`, '元に戻す', () => { page[key].push(memo); const ok = save(); app.refresh(); return ok; });
      } }, '削除'),
      h('button', { class: 'btn', type: 'button', onclick: closeDialog }, 'キャンセル')),
  ]);
}

function renderPages() {
  $view.append(h('button', { class: 'btn primary block', type: 'button', onclick: openNewPage }, '＋ 新しいページを作る'));
  const keys = Object.keys(S.pages).sort().reverse();
  if (!keys.length) {
    $view.append(h('div', { class: 'empty' }, 'まだページがありません。'));
    return;
  }
  const card = h('div', { class: 'card', style: 'margin-top:12px' });
  for (const k of keys) {
    const t = totals(S.pages[k]);
    card.append(h('div', { class: 'listrow' + (k === S.ui.current ? ' current' : '') },
      h('div', { class: 'name' }, pageLabel(k), h('small', null, `余り ${yen(t.rest)}・未払い ${t.unpaidCount}件`)),
      h('button', { class: 'btn', type: 'button', onclick: () => { S.ui.current = k; S.ui.tab = 'month'; save(); render(); } }, '開く'),
      h('button', { class: 'btn danger', type: 'button', onclick: () => deletePage(k) }, '削除')));
  }
  $view.append(card);
}

function deletePage(k) {
  if (!confirm(`${pageLabel(k)}のページを削除します。元に戻せません。よろしいですか？`)) return;
  delete S.pages[k];
  if (S.ui.current === k) S.ui.current = null;
  save(); render();
}

/* ---------- settings ---------- */

function renderSettings() {
  // payday
  const pd = h('input', { type: 'number', min: '1', max: '28', value: S.settings.payday, inputmode: 'numeric' });
  pd.addEventListener('change', () => {
    S.settings.payday = Math.min(28, Math.max(1, toInt(pd.value) || 25));
    save(); render();
  });
  const rem = h('select', null, S.places.map(p => h('option', { value: p.id, selected: p.id === S.settings.remainderPlaceId }, p.name)));
  rem.addEventListener('change', () => { S.settings.remainderPlaceId = rem.value; save(); });
  $view.append(h('div', { class: 'card' },
    h('label', { class: 'field' }, h('span', null, '給料日（毎月◯日）'), pd),
    h('label', { class: 'field' }, h('span', null, '今月の余りを置く場所'), rem)));

  // templates
  $view.append(h('div', { class: 'sectiontitle' }, '固定の収入・支出（新しいページを作るときのひな形）'));
  const tcard = h('div', { class: 'card' });
  const sorted = [...S.templates].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'income' ? -1 : 1));
  for (const t of sorted) {
    const p = place(t.placeId);
    tcard.append(h('div', { class: 'listrow' },
      p ? h('span', { class: 'dot', style: `background:${shownColor(p.color)}` }) : h('span', { class: 'dot' }),
      h('div', { class: 'name' }, t.name,
        h('small', null, [t.kind === 'income' ? '収入' : (group(t.groupId)?.name || 'グループなし'), cycleLabel(t.cycle), spanLabel(t), t.day ? `${dayLabel(t.day)}引落` : null, yen(t.amount)].filter(Boolean).join('・'))),
      h('button', { class: 'btn', type: 'button', onclick: () => openTemplateDialog(t) }, '編集')));
  }
  $view.append(tcard, h('div', { class: 'btnrow' },
    h('button', { class: 'btn', type: 'button', onclick: () => openTemplateDialog(null, 'expense') }, '＋ 支出を追加'),
    h('button', { class: 'btn', type: 'button', onclick: () => openTemplateDialog(null, 'income') }, '＋ 収入を追加')));
  $view.append(h('p', { class: 'note' }, 'ひな形を変えても、引き落とし日のほかは、作成済みのページは変わりません。今のページにも反映したいときは、ページを削除して作り直すか、ページ上で金額を直してください。'));

  // groups
  $view.append(h('div', { class: 'sectiontitle' }, 'グループ'));
  const gcard = h('div', { class: 'card' });
  S.groups.forEach((g, idx) => gcard.append(nameRow(g, idx, S.groups, 'グループ', id => S.templates.some(t => t.groupId === id))));
  $view.append(gcard, h('div', { class: 'btnrow' },
    h('button', { class: 'btn', type: 'button', onclick: () => { const n = prompt('グループ名'); if (n && n.trim()) { S.groups.push({ id: uid(), name: n.trim() }); save(); render(); } } }, '＋ グループを追加')));

  // places
  $view.append(h('div', { class: 'sectiontitle' }, '置き場所（口座・財布・タンス預金など）'));
  const pcard = h('div', { class: 'card' });
  S.places.forEach((p, idx) => pcard.append(nameRow(p, idx, S.places, '置き場所', id => S.templates.some(t => t.placeId === id) || S.settings.remainderPlaceId === id)));
  $view.append(pcard, h('div', { class: 'btnrow' },
    h('button', { class: 'btn', type: 'button', onclick: () => {
      const n = prompt('置き場所の名前（例: タンス預金、楽天銀行）');
      if (n && n.trim()) { S.places.push({ id: uid(), name: n.trim(), note: '', color: PLACE_COLORS[S.places.length % PLACE_COLORS.length] }); save(); render(); }
    } }, '＋ 置き場所を追加')));
  $view.append(h('p', { class: 'note' }, 'いちばん上の置き場所が「給料日に口座に残す額」として振り分け画面の説明に使われます。'));

  // backup
  $view.append(h('div', { class: 'sectiontitle' }, 'バックアップ'));
  $view.append(h('div', { class: 'card' },
    h('p', { class: 'note', style: 'margin-top:0' }, '家計簿・カレンダー・TODO・買い物を、1つのファイルにまとめて書き出します。データはこの端末の中にだけあります。Safariの履歴・Webサイトデータを消すと消えるので、月に1回くらい書き出して「ファイル」アプリのiCloud Driveに保存してください。'),
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => app.exportAll() }, '書き出す'),
      h('button', { class: 'btn', type: 'button', onclick: () => app.pickImport() }, '読み込む')),
    h('p', { class: 'note' }, '単体のTODO・買い物メモから書き出したファイルも、ここで読み込めます。今あるものに足されます。')));
  $view.append(h('p', { class: 'note' }, 'このアプリは外部と通信しません。'));
}

function nameRow(obj, idx, arr, label, inUse) {
  const move = d => { const j = idx + d; if (j < 0 || j >= arr.length) return; [arr[idx], arr[j]] = [arr[j], arr[idx]]; save(); render(); };
  return h('div', { class: 'listrow' },
    obj.color ? h('span', { class: 'dot', style: `background:${shownColor(obj.color)}` }) : null,
    h('div', { class: 'name' }, obj.name, obj.note ? h('small', null, obj.note) : null),
    h('button', { class: 'iconbtn', type: 'button', 'aria-label': '上へ', onclick: () => move(-1) }, '↑'),
    h('button', { class: 'iconbtn', type: 'button', 'aria-label': '下へ', onclick: () => move(1) }, '↓'),
    h('button', { class: 'iconbtn', type: 'button', 'aria-label': '名前を変える', onclick: () => {
      const n = prompt(`${label}の名前`, obj.name); if (n && n.trim()) { obj.name = n.trim(); save(); render(); }
    } }, '✎'),
    h('button', { class: 'iconbtn', type: 'button', 'aria-label': '削除', onclick: () => {
      if (inUse(obj.id)) { alert(`この${label}を使っている項目があるため削除できません。先に項目の${label}を変えてください。`); return; }
      if (confirm(`「${obj.name}」を削除しますか？`)) { arr.splice(idx, 1); save(); render(); }
    } }, '✕'));
}

/* ---------- dialogs ---------- */

function openDialog(content) {
  $dlg.replaceChildren(h('div', { class: 'dlgbody' }, content));
  $dlg.showModal();
}
function closeDialog() { $dlg.close(); }
closeOnBackdrop($dlg);

function openNewPage() {
  const now = new Date();
  // 既存ページの次の月、なければ今月
  const keys = Object.keys(S.pages).sort();
  let y = now.getFullYear(), m = now.getMonth() + 1;
  if (keys.length) {
    const last = parseKey(keys[keys.length - 1]);
    y = last.m === 12 ? last.y + 1 : last.y; m = last.m === 12 ? 1 : last.m + 1;
  }
  const ys = h('select', null, Array.from({ length: 7 }, (_, i) => now.getFullYear() - 2 + i).map(v => h('option', { value: v, selected: v === y }, v + '年')));
  const ms = h('select', null, Array.from({ length: 12 }, (_, i) => i + 1).map(v => h('option', { value: v, selected: v === m }, v + '月')));
  const carry = h('input', { type: 'checkbox', checked: keys.length > 0 });
  const preview = h('div', { class: 'note' });
  const upd = () => {
    const yy = Number(ys.value), mm = Number(ms.value);
    const its = S.templates.filter(t => appearsIn(t, yy, mm) && (t.cycle?.type !== 'monthly' || t.from || t.to));
    const exists = S.pages[pageKey(yy, mm)];
    preview.textContent = exists ? 'このページはもうあります。作成すると開きます。'
      : its.length ? `この月だけ出る項目: ${its.map(t => t.name).join('、')}` : 'この月だけ出る項目はありません。';
  };
  ys.addEventListener('change', upd); ms.addEventListener('change', upd); upd();
  openDialog([
    h('h2', null, '新しいページ'),
    h('div', { class: 'inline' }, h('label', { class: 'field' }, h('span', null, '年'), ys), h('label', { class: 'field' }, h('span', null, '月'), ms)),
    h('label', { class: 'field', style: 'display:flex;gap:8px;align-items:center' }, carry, h('span', { style: 'margin:0;font-size:14px;color:inherit' }, '前のページの金額を引き継ぐ')),
    preview,
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const k = createPage(Number(ys.value), Number(ms.value), carry.checked);
        S.ui.current = k; S.ui.tab = 'month'; save(); closeDialog(); render();
      } }, '作成'),
      h('button', { class: 'btn', type: 'button', onclick: closeDialog }, 'キャンセル')),
  ]);
}

function selectFrom(list, value, emptyLabel) {
  return h('select', null,
    emptyLabel ? h('option', { value: '' }, emptyLabel) : null,
    list.map(x => h('option', { value: x.id, selected: x.id === value }, x.name)));
}

// 引き落とし日（今月だけの項目なら決済日）の入力欄
function debitFields(target, once) {
  // 決済日は、はじめは「日付どおり」にしておく。日付を入れてある項目は、選んだとおりに出す
  const isExact = once && !target.day ? true : !!target.exact;
  const day = h('select', null,
    h('option', { value: '' }, 'なし'),
    Array.from({ length: 31 }, (_, i) => i + 1).map(v => h('option', { value: v, selected: v === target.day }, dayLabel(v))));
  const exact = h('select', null, EXACT.map(([v, name]) => h('option', { value: v, selected: !!v === isExact }, name)));
  const exactField = h('label', { class: 'field' }, h('span', null, '土日祝なら'), exact);
  const upd = () => { exactField.style.display = day.value ? '' : 'none'; };
  day.addEventListener('change', upd); upd();
  return {
    node: h('div', { class: 'inline' }, h('label', { class: 'field' }, h('span', null, once ? '決済日' : '引き落とし日'), day), exactField),
    apply() { target.day = Number(day.value) || null; target.exact = !!exact.value; },
  };
}

// ページ上の1項目（今月だけの項目の追加も）
function openItemDialog(page, item, kind) {
  const isNew = !item;
  const it = item || { id: uid(), templateId: null, kind, name: '', amount: 0, groupId: null, placeId: kind === 'expense' ? (S.places[0]?.id || null) : null, cycleLabel: null, done: false, doneAt: null };
  const name = h('input', { type: 'text', value: it.name, placeholder: '例: 冠婚葬祭' });
  const amt = h('input', { type: 'text', inputmode: 'numeric', value: it.amount || '', placeholder: '0' });
  const gs = selectFrom(S.groups, it.groupId, 'グループなし');
  const ps = selectFrom(S.places, it.placeId, '置き場所なし');
  const isExp = it.kind === 'expense';
  const tpl = templateOf(it);
  const debit = debitFields(tpl || it, isOnce(it));
  openDialog([
    h('h2', null, isNew ? (isExp ? '今月だけの支出' : '今月だけの収入') : `${pageLabel(page.key)}の項目`),
    h('label', { class: 'field' }, h('span', null, '名前'), name),
    h('label', { class: 'field' }, h('span', null, '金額（円）'), amt),
    isExp ? h('label', { class: 'field' }, h('span', null, 'グループ'), gs) : null,
    isExp ? h('label', { class: 'field' }, h('span', null, '置き場所'), ps) : null,
    isExp ? debit.node : null,
    !isNew && it.templateId ? h('p', { class: 'note' }, isExp && tpl ? '引き落とし日は毎月の設定も変わります。ほかの変更はこのページだけです。' : 'ここでの変更はこのページだけに反映されます。毎月の設定は「設定」から変えられます。') : null,
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!name.value.trim()) { name.focus(); return; }
        it.name = name.value.trim(); it.amount = toInt(amt.value);
        if (isExp) { it.groupId = gs.value || null; it.placeId = ps.value || null; debit.apply(); }
        if (isNew) page.items.push(it);
        save(); closeDialog(); render();
      } }, '保存'),
      !isNew ? h('button', { class: 'btn danger', type: 'button', onclick: () => {
        if (!confirm(`「${it.name}」をこのページから削除しますか？`)) return;
        page.items = page.items.filter(x => x.id !== it.id); save(); closeDialog(); render();
      } }, 'このページから削除') : null,
      h('button', { class: 'btn', type: 'button', onclick: closeDialog }, 'キャンセル')),
  ]);
}

// ひな形（固定の収入・支出）
function openTemplateDialog(t, kind) {
  const isNew = !t;
  const now = new Date();
  const tp = t ? JSON.parse(JSON.stringify(t)) : { id: uid(), kind, name: '', amount: 0, groupId: S.groups[0]?.id || null, placeId: kind === 'expense' ? (S.places[0]?.id || null) : null, cycle: { type: 'monthly' } };
  const isExp = tp.kind === 'expense';
  const name = h('input', { type: 'text', value: tp.name, placeholder: isExp ? '例: ドメイン料' : '例: 副業' });
  const amt = h('input', { type: 'text', inputmode: 'numeric', value: tp.amount || '', placeholder: '0' });
  const gs = selectFrom(S.groups, tp.groupId, 'グループなし');
  const ps = selectFrom(S.places, tp.placeId, '置き場所なし');
  const debit = debitFields(tp, false);
  const monthSel = h('select', null, Array.from({ length: 12 }, (_, i) => i + 1).map(v => h('option', { value: v, selected: v === Number(tp.cycle.month || now.getMonth() + 1) }, v + '月')));
  const yearSel = h('select', null, Array.from({ length: 6 }, (_, i) => now.getFullYear() + i - 1).map(v => h('option', { value: v, selected: v === Number(tp.cycle.year || now.getFullYear()) }, v + '年')));
  const monthField = h('label', { class: 'field' }, h('span', null, '何月'), monthSel);
  const yearField = h('label', { class: 'field' }, h('span', null, '次に払う年'), yearSel);
  const spanSelect = (value, label) => {
    const months = Array.from({ length: 63 }, (_, i) => dayKey(new Date(now.getFullYear(), now.getMonth() - 3 + i, 1)).slice(0, 7));
    if (value && !months.includes(value)) months.push(value);
    return h('select', { 'aria-label': label }, h('option', { value: '' }, '指定なし'),
      months.sort().map(k => h('option', { value: k, selected: k === value }, pageLabel(k))));
  };
  const from = spanSelect(tp.from, '何月から');
  const to = spanSelect(tp.to, '何月まで');
  const seg = h('div', { class: 'seg' });
  const drawSeg = () => {
    seg.replaceChildren(...CYCLE_TYPES.map(c => h('button', {
      type: 'button', class: tp.cycle.type === c.id ? 'on' : '',
      onclick: () => { tp.cycle.type = c.id; drawSeg(); },
    }, c.label)));
    monthField.style.display = ['yearly', 'biennial'].includes(tp.cycle.type) ? '' : 'none';
    yearField.style.display = tp.cycle.type === 'biennial' ? '' : 'none';
  };
  drawSeg();
  openDialog([
    h('h2', null, isNew ? (isExp ? '固定の支出を追加' : '固定の収入を追加') : '固定項目を編集'),
    h('label', { class: 'field' }, h('span', null, '名前'), name),
    h('label', { class: 'field' }, h('span', null, 'いつもの金額（円）'), amt),
    isExp ? h('label', { class: 'field' }, h('span', null, 'グループ'), gs) : null,
    isExp ? h('label', { class: 'field' }, h('span', null, '置き場所'), ps) : null,
    isExp ? debit.node : null,
    h('div', { class: 'field' }, h('span', null, '出る月'), seg),
    h('div', { class: 'inline' }, monthField, yearField),
    h('div', { class: 'inline' },
      h('label', { class: 'field' }, h('span', null, '何月から'), from),
      h('label', { class: 'field' }, h('span', null, '何月まで'), to)),
    h('p', { class: 'note' }, `月は給料の月（ページの月）で数えます。12月なら ${periodText(pageKey(now.getFullYear(), 12))} の分です。これから作るページに入り、作成済みのページは変わりません。`),
    h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!name.value.trim()) { name.focus(); return; }
        if (from.value && to.value && from.value > to.value) { alert('「何月まで」が「何月から」より前になっています。'); return; }
        tp.name = name.value.trim(); tp.amount = toInt(amt.value);
        tp.from = from.value || null; tp.to = to.value || null;
        if (isExp) { tp.groupId = gs.value || null; tp.placeId = ps.value || null; debit.apply(); }
        const c = { type: tp.cycle.type };
        if (['yearly', 'biennial'].includes(c.type)) c.month = Number(monthSel.value);
        if (c.type === 'biennial') c.year = Number(yearSel.value);
        tp.cycle = c;
        if (isNew) S.templates.push(tp);
        else Object.assign(t, tp);
        save(); closeDialog(); render();
      } }, '保存'),
      !isNew ? h('button', { class: 'btn danger', type: 'button', onclick: () => {
        if (!confirm(`「${t.name}」を固定項目から削除しますか？（作成済みのページには残ります）`)) return;
        S.templates = S.templates.filter(x => x.id !== t.id); save(); closeDialog(); render();
      } }, '削除') : null,
      h('button', { class: 'btn', type: 'button', onclick: closeDialog }, 'キャンセル')),
  ]);
}

$edit.addEventListener('click', () => { editing = !editing; render(); });
document.querySelectorAll('#kk-tabs button').forEach(b => b.addEventListener('click', () => selectTab(b.dataset.tab)));
