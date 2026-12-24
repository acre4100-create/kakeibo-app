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
import { onSwipe, slide, swipeTabs } from './swipe.js';
import { exportAll, pickImport } from './backup.js';

const SCREEN_KEY = 'kakeibo.screen';
const screens = { calendar, todo, kaimono, kakeibo };
const scrollOf = {};
let current = null;
let shownDay = dayKey(new Date());

app.refresh = () => screens[current].render();
app.go = id => {
  settle();
  const same = id === current;
  show(id);
  app.refresh();
  window.scrollTo(0, same ? 0 : scrollOf[id] || 0); // 開いている画面のボタンをもう一度押すと、上に戻る
};

const sectionOf = id => document.getElementById('screen-' + id);

// 表示だけを切り替える。中身を描くのとスクロールの位置は、呼ぶ側で合わせる
function show(id) {
  if (current) scrollOf[current] = window.scrollY;
  current = id;
  for (const name of Object.keys(screens)) sectionOf(name).hidden = name !== id;
  for (const b of document.querySelectorAll('#nav button')) {
    if (b.dataset.screen === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  try { localStorage.setItem(SCREEN_KEY, JSON.stringify({ id })); } catch (e) { console.error(e); }
}

app.exportAll = exportAll;
app.pickImport = pickImport;

for (const b of document.querySelectorAll('#nav button')) {
  b.addEventListener('click', () => app.go(b.dataset.screen));
}

/* ---------- 下のバーの上をなぞって、となりの画面へ ---------- */

// 画面の中のスワイプは上のタブの切り替えなので、下の4つはバーの上だけで受け取る
let drag = null; // { next: となりの画面の id, dx }
let finishSlide = null; // 滑っている途中なら、すぐに終わらせる関数

function settle() { if (finishSlide) finishSlide(); }

const neighbor = step => Object.keys(screens)[Object.keys(screens).indexOf(current) + step];

// となりの画面を、前に見ていた位置までスクロールした状態で横に並べる
function peek(id) {
  if (drag.next === id) return;
  if (drag.next) unpeek(drag.next);
  drag.next = id;
  if (!id) return;
  screens[id].render();
  const s = sectionOf(id);
  s.classList.add('peek');
  s.hidden = false;
  s.scrollTop = scrollOf[id] || 0;
}
function unpeek(id) {
  const s = sectionOf(id);
  s.classList.remove('peek');
  s.style.transform = '';
  s.hidden = id !== current;
}

onSwipe(document.getElementById('nav'), {
  accept(target) {
    settle();
    if (!target.closest('button')) return false; // ボタンより下は、iPhone のホームバーに譲る
    document.activeElement.blur(); // 書きかけの金額を確定させる
    return true;
  },
  begin() { drag = { next: undefined, dx: 0 }; },
  move(dx) {
    peek(neighbor(dx < 0 ? 1 : -1));
    drag.dx = drag.next ? dx : dx / 4; // その先に画面がなければ、重くして端だと伝える
    sectionOf(current).style.transform = `translateX(${drag.dx}px)`;
    if (drag.next) sectionOf(drag.next).style.transform = `translateX(${drag.dx - Math.sign(dx) * innerWidth}px)`;
  },
  end(step) {
    const { next, dx } = drag;
    const from = current;
    const go = step && next && next === neighbor(step);
    const to = go ? -step * innerWidth : 0;
    const side = Math.sign(dx) * innerWidth;
    const moves = [slide(sectionOf(from), [dx, 0], [to, 0])];
    if (next) moves.push(slide(sectionOf(next), [dx - side, 0], [to - side, 0]));
    finishSlide = () => {
      finishSlide = null;
      if (go) show(next);
      for (const m of moves) m.cancel();
      sectionOf(from).style.transform = '';
      if (next) unpeek(next);
      if (go) window.scrollTo(0, scrollOf[next] || 0);
      drag = null;
    };
    moves[0].onfinish = settle;
  },
});

for (const [name, viewId] of [['calendar', 'cal-view'], ['todo', 'todo-view'], ['kaimono', 'buy-view'], ['kakeibo', 'kk-view']]) {
  swipeTabs(sectionOf(name), document.getElementById(viewId), screens[name].tabs);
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
