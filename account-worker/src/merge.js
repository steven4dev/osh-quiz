// 勞安題庫・帳號同步的合併規則：題庫頁（例如 roof/study.js）和帳號伺服器共用同一種格式
// 每一份題庫一個鍵，名稱是 osh-<題庫代號>（例如屋頂作業主管＝osh-roof），之後其他題庫照同一個格式加進來就好，伺服器不用改
// 格式：{v:2, r: {題號: [改動時間(秒), 選的答案 0=沒作答/1~4, 在錯題本 1/0]}, last: [時間(秒), 上次做到的題號]}
// 合併：每題取改動時間較新的那筆；上次位置取較新的。格式看不懂的那一份丟掉，不會把好的紀錄蓋壞。

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const int = (x) => (Number.isInteger(x) ? x : null);
export const KEY_RE = /^osh-[a-z0-9]{1,20}$/;
const MAX_BANKS = 30, MAX_Q = 3000;

export function mergeBank(a, b) {
  const r = {}; let last = null;
  for (const src of [a, b]) {
    if (!isObj(src) || src.v !== 2) continue;
    if (isObj(src.r)) for (const [k, v] of Object.entries(src.r)) {
      if (!/^\d{1,4}$/.test(k) || !Array.isArray(v) || v.length !== 3) continue;
      const [t, c, w] = v.map(int);
      if (t == null || t < 0 || c == null || c < 0 || c > 4 || (w !== 0 && w !== 1)) continue;
      if (r[k] && r[k][0] >= t) continue;
      if (!r[k] && Object.keys(r).length >= MAX_Q) continue;
      r[k] = [t, c, w];
    }
    const L = src.last;
    if (Array.isArray(L) && L.length === 2 && int(L[0]) != null && int(L[1]) != null && L[1] > 0 && (!last || L[0] > last[0])) last = [L[0], L[1]];
  }
  const o = { v: 2, r }; if (last) o.last = last; return o;
}
const okBank = (o) => isObj(o) && o.v === 2 && isObj(o.r);

// 整份快照：{osh-roof: {...}, osh-kyso: {...}, ...}
export function mergeSnap(a, b) {
  const out = {};
  for (const src of [a, b]) if (isObj(src)) for (const [k, v] of Object.entries(src)) {
    if (!KEY_RE.test(k) || !okBank(v)) continue;
    if (!(k in out) && Object.keys(out).length >= MAX_BANKS) continue;
    out[k] = k in out ? mergeBank(out[k], v) : mergeBank(v, null);
  }
  return out;
}
// 比較用：鍵排序後的 JSON
export function canon(v) { return JSON.stringify(v, (k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x)); }
