// 日本の祝日。通信せずに出せるよう、今の祝日法の決まりから計算する（2022年以降）。
// 法律が変わったときは、ここを直す。

const pad = n => String(n).padStart(2, '0');
const cache = new Map();

function build(y) {
  const days = new Map();
  if (y < 2022) return days;
  const set = (m, d, name) => days.set(`${pad(m)}-${pad(d)}`, name);
  const monday = (m, nth) => 1 + (8 - new Date(y, m - 1, 1).getDay()) % 7 + (nth - 1) * 7;
  const equinox = base => Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  set(1, 1, '元日');
  set(1, monday(1, 2), '成人の日');
  set(2, 11, '建国記念の日');
  set(2, 23, '天皇誕生日');
  set(3, equinox(20.8431), '春分の日');
  set(4, 29, '昭和の日');
  set(5, 3, '憲法記念日');
  set(5, 4, 'みどりの日');
  set(5, 5, 'こどもの日');
  set(7, monday(7, 3), '海の日');
  set(8, 11, '山の日');
  set(9, monday(9, 3), '敬老の日');
  set(9, equinox(23.2488), '秋分の日');
  set(10, monday(10, 2), 'スポーツの日');
  set(11, 3, '文化の日');
  set(11, 23, '勤労感謝の日');

  const named = [...days.keys()];
  const at = (key, add) => {
    const [m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d + add);
  };
  const keyOf = d => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  for (const key of named) {
    // 日曜と重なったら、そのあとの最初の平日が休みになる
    if (at(key, 0).getDay() === 0) {
      let add = 1;
      while (named.includes(keyOf(at(key, add)))) add++;
      days.set(keyOf(at(key, add)), '振替休日');
    }
  }
  for (const key of named) {
    // 祝日にはさまれた日も休みになる
    const mid = keyOf(at(key, 1));
    if (!days.has(mid) && named.includes(keyOf(at(key, 2)))) days.set(mid, '国民の休日');
  }
  return days;
}

// 銀行が開いている日か。土日祝のほかに、年末年始（12/31〜1/3）も休み
export function isBankDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  const week = new Date(y, m - 1, d).getDay();
  return week !== 0 && week !== 6 && !holidayName(key) && !['12-31', '01-02', '01-03'].includes(key.slice(5));
}

export function holidayName(key) {
  const y = Number(key.slice(0, 4));
  if (!cache.has(y)) cache.set(y, build(y));
  return cache.get(y).get(key.slice(5)) || '';
}
