// 縦にスクロールして選ぶ、小さなダイヤル
import { el } from './util.js';

const ROW = 32; // 1行の高さ（px）。calendar.css の .wheel と合わせる

/*
 * 返すのは { node, value, set(value, options), sync(), onpick }。
 * onpick は、指を離して止まったときに呼ぶ。隠れている間は位置を持てないので、見せた直後に sync() を呼ぶ。
 */
export function makeWheel(label) {
  const node = el('div', { className: 'wheel', tabIndex: 0 });
  node.setAttribute('role', 'spinbutton');
  node.setAttribute('aria-label', label);
  let options = [];
  let timer = 0;
  const wheel = {
    node,
    value: '',
    onpick() {},
    set(value, list = options) {
      options = list;
      node.replaceChildren(...options.map((o, i) =>
        el('div', { className: 'opt', onclick: () => node.scrollTo({ top: i * ROW, behavior: 'smooth' }) }, o)));
      mark(value);
      wheel.sync();
    },
    sync() { node.scrollTop = options.indexOf(wheel.value) * ROW; },
  };
  const mark = value => {
    wheel.value = value;
    node.setAttribute('aria-valuetext', value);
    [...node.children].forEach((c, i) => c.classList.toggle('on', options[i] === value));
  };
  node.addEventListener('scroll', () => {
    if (!node.clientHeight) return;
    const value = options[Math.max(0, Math.min(options.length - 1, Math.round(node.scrollTop / ROW)))];
    if (value === wheel.value) return;
    mark(value);
    clearTimeout(timer);
    timer = setTimeout(() => wheel.onpick(), 150);
  }, { passive: true });
  node.addEventListener('keydown', e => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    node.scrollTop += by * ROW;
  });
  return wheel;
}
