// 4つの画面で共通に使うもの

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n || 0)).toLocaleString('ja-JP');
export const isDayKey = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// 画面どうしが呼び合うための窓口。中身は main.js で入れる
export const app = {
  refresh() {}, // 開いている画面を描き直す
  go(screen) {}, // 画面を切り替える
  exportAll() {},
  pickImport() {},
};

export function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// index.html の先頭に置いた線画の絵
export function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('class', ('icon ' + cls).trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

export function readStore(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch (e) {
    console.error(e);
    return {};
  }
}

export function writeStore(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch (e) {
    console.error(e);
    alert('保存できませんでした。端末の空き容量や、プライベートブラウズになっていないかを確認してください。');
    return false;
  }
}

// 画面の下に、取り消しなどのボタンを付けて短く知らせる
const BAR_MS = 8000;
let barTimer = 0;
export function showBar(text, label, action) {
  const bar = document.getElementById('bar');
  clearTimeout(barTimer);
  const hide = () => { bar.hidden = true; };
  bar.replaceChildren(el('span', { className: 'label' }, text),
    el('button', { type: 'button', onclick: () => { if (action()) hide(); } }, label));
  bar.hidden = false;
  barTimer = setTimeout(hide, BAR_MS);
}

export function closeOnBackdrop(dlg) {
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
}
