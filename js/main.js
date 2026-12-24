/*
 * 家計簿・カレンダー・TODO・買い物を、下のボタンで切り替える。
 * データはこの端末の localStorage にだけ保存し、外部への通信は一切行わない
 * （CSP で connect-src 'none'）。
 */
import { app, readStore, dayKey } from './util.js';
import * as calendar from './calendar.js';
import * as todo from './todo.js';
import * as kaimono from './kaimono.js';
import * as kakeibo from './kakeibo.js';
import { exportAll, pickImport } from './backup.js';

const SCREEN_KEY = 'kakeibo.screen';
const screens = { calendar, todo, kaimono, kakeibo };
const scrollOf = {};
let current = null;
let shownDay = dayKey(new Date());

app.refresh = () => screens[current].render();
app.go = id => {
  if (current) scrollOf[current] = window.scrollY;
  const same = current === id;
  current = id;
  for (const name of Object.keys(screens)) document.getElementById('screen-' + name).hidden = name !== id;
  for (const b of document.querySelectorAll('#nav button')) {
    if (b.dataset.screen === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  try { localStorage.setItem(SCREEN_KEY, JSON.stringify({ id })); } catch (e) { console.error(e); }
  app.refresh();
  window.scrollTo(0, same ? 0 : scrollOf[id] || 0); // 開いている画面のボタンをもう一度押すと、上に戻る
};
app.exportAll = exportAll;
app.pickImport = pickImport;

for (const b of document.querySelectorAll('#nav button')) {
  b.addEventListener('click', () => app.go(b.dataset.screen));
}

// ブラウザの別のタブで変えた内容を上書きしないように取り込む
window.addEventListener('storage', () => {
  for (const s of [calendar, todo, kaimono]) s.reload();
  if (current !== 'kakeibo') app.refresh();
});

// 日付が変わってから開き直したときに、「今日」を新しくする。家計簿は金額の入力中かもしれないので描き直さない
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const today = dayKey(new Date());
  if (today !== shownDay) calendar.showToday();
  shownDay = today;
  if (current !== 'kakeibo') app.refresh();
});

const last = readStore(SCREEN_KEY).id;
app.go(Object.hasOwn(screens, last) ? last : 'kakeibo');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
