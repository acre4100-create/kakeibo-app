/*
 * バックアップの書き出しと読み込み。
 * 書き出すファイルは、前の家計簿のバックアップに extra（カレンダー・TODO・買い物）を足した形。
 * 読み込めるのは、このファイル、前の家計簿のバックアップ、単体の TODO・買い物メモから書き出したファイル。
 */
import { app, dayKey, el } from './util.js';
import * as calendar from './calendar.js';
import * as todo from './todo.js';
import * as kaimono from './kaimono.js';
import * as kakeibo from './kakeibo.js';

const extras = { calendar, todo, kaimono };

export async function exportAll() {
  const extra = Object.fromEntries(Object.entries(extras).map(([k, m]) => [k, m.snapshot()]));
  const data = JSON.stringify({ ...kakeibo.snapshot(), extra, exportedAt: new Date().toISOString() }, null, 2);
  const name = `kakeibo-${dayKey(new Date()).replaceAll('-', '')}.json`;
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

export function pickImport() {
  const input = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  input.addEventListener('change', async () => {
    input.remove();
    try {
      importData(JSON.parse(await input.files[0].text()));
    } catch (e) {
      console.error(e);
      alert('読み込めませんでした。このアプリか、単体のTODO・買い物メモから書き出したファイルを選んでください。');
    }
  });
  input.addEventListener('cancel', () => input.remove());
  document.body.append(input); // iPhone では、画面に置いていないと選んだあとの知らせが届かないことがある
  input.click();
}

function importData(data) {
  if (data && data.app === 'todo') return merge(todo, 'TODO', data);
  if (data && data.app === 'kaimono') return merge(kaimono, '買い物', data);
  if (!kakeibo.isBackup(data)) throw new Error('形式が違います');

  const { extra, exportedAt, ...book } = data;
  const parts = [[kakeibo, book]];
  for (const [k, m] of Object.entries(extras)) if (extra && extra[k]) parts.push([m, m.clean(extra[k])]);
  const what = parts.length > 1 ? '家計簿・カレンダー・TODO・買い物' : '家計簿';
  const when = exportedAt ? `（${new Date(exportedAt).toLocaleString('ja-JP')} に書き出したもの）` : '';
  if (!confirm(`今の${what}のデータを、このバックアップ${when}で置き換えます。よろしいですか？`)) return;

  // 途中で保存できなくなっても半端に混ざらないように、だめなら全部元に戻す
  const before = parts.map(([m]) => [m.STORE_KEY, localStorage.getItem(m.STORE_KEY)]);
  try {
    for (const [m, d] of parts) localStorage.setItem(m.STORE_KEY, JSON.stringify(d));
  } catch (e) {
    console.error(e);
    for (const [k] of before) localStorage.removeItem(k);
    for (const [k, raw] of before) if (raw !== null) localStorage.setItem(k, raw);
    alert('端末の空き容量が足りず、読み込めませんでした。データは元のままです。');
    return;
  }
  for (const [m] of parts) m.reload();
  app.refresh();
  alert('読み込みました。');
}

// 単体アプリのデータは、今あるものを消さずに足す。同じもの（id）は読み込んだほうにする
function merge(module, name, data) {
  const count = module.merge(data);
  if (count === null) return; // 保存できなかった（理由は表示済み）
  alert(count ? `${name}を${count}件読み込みました。` : `${name}のファイルは空でした。`);
}
