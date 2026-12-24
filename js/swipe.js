// 左右のスワイプ。横に動いたと分かった時点から、指の動きを渡し続ける

const START_PX = 10; // ここまで動いたら、横か縦かを決める
const FLICK = 0.35; // これより速く払ったら（px/ミリ秒）、短くても進む

/*
 * area の上のスワイプを見張る。
 * accept(target, x): ここから始めてよいか  begin(): 横に動き始めた
 * move(dx): 指に合わせて動かす  end(step): 1 = 次へ、-1 = 前へ、0 = 戻す
 */
export function onSwipe(area, { accept = () => true, begin = () => {}, move, end }) {
  let g = null;

  area.addEventListener('touchstart', e => {
    if (e.touches.length > 1) { finish(true); return; } // 2本目の指が付いたらやめる
    const t = e.touches[0];
    if (!accept(e.target, t.clientX)) return;
    g = { x: t.clientX, y: t.clientY, dx: 0, active: false, last: [t.clientX, e.timeStamp], speed: 0 };
    // 途中で描き直されて元の要素が消えても、指を離したことが分かるように、触れた要素で直接受け取る
    e.target.addEventListener('touchend', () => finish(false), { once: true });
    e.target.addEventListener('touchcancel', () => finish(true), { once: true });
  }, { passive: true });

  area.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < START_PX) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) { g = null; return; } // 縦のスクロール
      g.active = true;
      g.x += Math.sign(dx) * START_PX; // 動き始めに飛ばないように
      begin();
    }
    e.preventDefault(); // 指を離したときに、下のボタンが押されないように
    const [x, time] = g.last;
    if (e.timeStamp > time) g.speed = (t.clientX - x) / (e.timeStamp - time);
    g.last = [t.clientX, e.timeStamp];
    g.dx = t.clientX - g.x;
    move(g.dx);
  }, { passive: false });

  function finish(cancelled) {
    const done = g;
    g = null;
    if (!done || !done.active) return;
    const { dx, speed } = done;
    const far = Math.abs(dx) > area.clientWidth * 0.35;
    const flick = Math.abs(speed) > FLICK && Math.sign(speed) === Math.sign(dx);
    const back = Math.abs(speed) > FLICK && Math.sign(speed) !== Math.sign(dx);
    end(!cancelled && (flick || (far && !back)) ? -Math.sign(dx) : 0);
  }
}

// from から to（[横, 縦] px）まで滑らせる。動きを減らす設定なら、すぐに終える
export function slide(node, from, to = [0, 0]) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const at = ([x, y]) => ({ transform: `translate(${x}px, ${y}px)` });
  return node.animate([at(from), at(to)],
    { duration: still ? 0 : 240, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'forwards' });
}

const EDGE_PX = 20; // 画面の端は、iPhone の「戻る」に譲る

/*
 * section の上のタブを、左右のスワイプで切り替える。動くのは view（タブの下の中身）だけ。
 * tabs は { ids(), current(), preview(id, box), select(id) }。preview は、そのタブの中身を box に描くだけで切り替えない。
 */
export function swipeTabs(section, view, tabs) {
  let drag = null; // { next: となりのタブ, box: その中身, dx }
  let settle = () => {}; // 滑っている途中なら、すぐに終わらせる

  const neighbor = step => tabs.ids()[tabs.ids().indexOf(tabs.current()) + step];
  // view に重ねる箱。ページのスクロールとは別に、画面の中の決まった高さに置く
  const makeBox = top => {
    const box = document.createElement('div');
    box.className = view.className + ' slidebox';
    box.style.top = top + 'px';
    section.append(box);
    return box;
  };
  const peek = id => {
    if (drag.box && drag.next === id) return;
    if (drag.box) drag.box.remove();
    drag.next = id;
    drag.box = null;
    if (id === undefined) return;
    drag.top = section.querySelector('.top').getBoundingClientRect().bottom;
    drag.box = makeBox(drag.top);
    tabs.preview(id, drag.box);
  };
  const run = (moves, boxes) => {
    settle = () => {
      settle = () => {};
      for (const m of moves) m.cancel();
      for (const b of boxes) b.remove();
    };
    moves[0].onfinish = settle;
  };

  onSwipe(section, {
    accept(target, x) {
      settle();
      // 文字を書いている間と、中に横の動きがある所では切り替えない
      return x > EDGE_PX && x < innerWidth - EDGE_PX
        && !document.activeElement.matches('input, select')
        && !target.closest('#buy-chips');
    },
    begin() { drag = { next: undefined, box: null, dx: 0 }; },
    move(dx) {
      peek(neighbor(dx < 0 ? 1 : -1));
      drag.dx = drag.box ? dx : dx / 4; // その先にタブがなければ、重くして端だと伝える
      view.style.transform = `translateX(${drag.dx}px)`;
      if (drag.box) drag.box.style.transform = `translateX(${dx - Math.sign(dx) * innerWidth}px)`;
    },
    end(step) {
      const { next, box, dx, top } = drag;
      const side = Math.sign(dx) * innerWidth;
      view.style.transform = '';
      if (!step || !box || next !== neighbor(step)) {
        run([slide(view, [dx, 0]), ...(box ? [slide(box, [dx - side, 0], [-side, 0])] : [])], box ? [box] : []);
        return;
      }
      // 今の中身を箱に移して送り出し、view には切り替えたあとの本物を入れて迎える
      box.remove();
      const out = makeBox(view.getBoundingClientRect().top);
      out.append(...view.childNodes);
      tabs.select(next);
      const shift = top - view.getBoundingClientRect().top; // タブによって上の高さが違うぶん
      run([slide(view, [dx - side, shift]), slide(out, [dx, 0], [side, 0])], [out]);
    },
  });
}
