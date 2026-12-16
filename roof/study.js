// 屋頂作業主管題庫・用 LINE 登入記錄做題進度（12-16 正式開放）
// - 記下每題作答（選了哪個答案）、錯題本、上次做到哪一題
// - 用 LINE 登入（勞安題庫自己的帳號伺服器，程式在 account-worker/），換手機也接得回進度；不登入照樣能練，進度存在這支手機
// - 面板：上次做到第幾題［上次位置］、［沒做過的題］（就是原本的「未完成」）
// 開關：網址加 ?beta=1 打開（這支手機記住），?beta=0 關掉；正式開放時把 LIVE 改成 true。
// 這支檔案在主程式之後載入，只在主程式的 saveAnswered／saveWrong 後面接上記錄，不改主程式的作答方式。
(function () {
  'use strict';
  const LIVE = true;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const sp = new URLSearchParams(location.search);
  if (sp.get('beta') === '1') ls.set('roof_beta', '1');
  if (sp.get('beta') === '0') ls.del('roof_beta');
  if (!LIVE && ls.get('roof_beta') !== '1') return;
  ls.del('roof_srs_seeded');   // 上一版（間隔複習）留下的旗標，用不到了

  // ── 進度紀錄 ─────────────────────────────────────────────────────────────────
  // localStorage 'osh-roof' = {v:2, r: {題號: [改動時間(秒), 選的答案 0=沒作答/1~4, 在錯題本 1/0]}, last: [時間(秒), 題號]}
  // 同一個鍵也是雲端同步的鍵（帳號伺服器 account-worker/src/merge.js 的 mergeBank，兩邊格式要一致）
  const SKEY = 'osh-roof';
  const nowSec = () => Math.floor(Date.now() / 1e3);
  const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  const int = (x) => (Number.isInteger(x) ? x : null);
  // 與 account-worker/src/merge.js 的 mergeBank 相同：每題取改動時間較新的那筆；上次位置取較新的
  function mergeRoof(a, b) {
    const r = {}; let last = null;
    for (const src of [a, b]) {
      if (!isObj(src) || src.v !== 2) continue;
      if (isObj(src.r)) for (const [k, v] of Object.entries(src.r)) {
        if (!/^\d{1,4}$/.test(k) || !Array.isArray(v) || v.length !== 3) continue;
        const [t, c, w] = v.map(int);
        if (t == null || t < 0 || c == null || c < 0 || c > 4 || (w !== 0 && w !== 1)) continue;
        if (r[k] && r[k][0] >= t) continue;
        if (!r[k] && Object.keys(r).length >= 2000) continue;
        r[k] = [t, c, w];
      }
      const L = src.last;
      if (Array.isArray(L) && L.length === 2 && int(L[0]) != null && int(L[1]) != null && L[1] > 0 && (!last || L[0] > last[0])) last = [L[0], L[1]];
    }
    const o = { v: 2, r }; if (last) o.last = last; return o;
  }
  const canon = (o) => JSON.stringify(Object.keys(o.r).sort((x, y) => x - y).map((k) => [k, o.r[k]])) + '|' + JSON.stringify(o.last || null);
  let S = (() => { try { return mergeRoof(JSON.parse(ls.get(SKEY) || 'null'), null); } catch (e) { return mergeRoof(null, null); } })();
  const saveS = () => ls.set(SKEY, JSON.stringify(S));
  const chosenOf = (id) => { const a = answered.get(id); return a && Number.isInteger(+a.chosen) ? +a.chosen : 0; };

  // 把這支手機目前的作答、錯題本和紀錄比對，有變的題目蓋上時間
  // firstTime：還沒有紀錄的題目時間記成最舊（1），雲端有紀錄時以雲端為準
  function stamp(firstTime) {
    const t = nowSec(), ids = new Set([...answered.keys(), ...wrongSet, ...Object.keys(S.r).map(Number)]);
    let changed = false; const newly = [];
    for (const id of ids) {
      const c = chosenOf(id), w = wrongSet.has(id) ? 1 : 0, v = S.r[id];
      if (v && v[1] === c && v[2] === w) continue;
      if (!v && !c && !w) continue;
      S.r[id] = [!v && firstTime ? 1 : Math.max(t, v ? v[0] + 1 : 0), c, w];
      if (c && (!v || v[1] !== c)) newly.push(id);
      changed = true;
    }
    if (!firstTime && newly.length === 1) S.last = [Math.max(t, S.last ? S.last[0] + 1 : 0), newly[0]];
    if (changed) { saveS(); markDirty(); refresh(); }
  }
  // 雲端合併回來後，把作答和錯題本換成合併後的內容（直接呼叫主程式原本的存檔，不會再蓋時間）
  function applyS() {
    for (const [k, v] of Object.entries(S.r)) {
      const id = +k;
      if (v[1]) answered.set(id, { chosen: v[1] }); else answered.delete(id);
      if (v[2]) wrongSet.add(id); else wrongSet.delete(id);
    }
    baseSA(); baseSW(); updateProgress(); render(); refresh();
  }

  const baseSA = saveAnswered, baseSW = saveWrong;
  saveAnswered = function () { baseSA(); stamp(false); };
  saveWrong = function () { baseSW(); stamp(false); };

  // ── 面板 ─────────────────────────────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = `
#study{grid-column:1/-1;background:var(--surface);border:1.5px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow);padding:12px 14px;display:flex;flex-direction:column;gap:10px}
#study .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#study .big{font-size:1rem;font-weight:700}
#study .muted{font-size:.82rem;color:var(--text2)}
#study button{white-space:nowrap;font-size:.88rem;padding:8px 12px;min-height:40px;border-radius:8px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);cursor:pointer}
#study button.pri{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}
#study button.line{background:#06c755;border-color:#06c755;color:#fff;font-weight:600}
#study button:disabled{opacity:.5;cursor:default}
#study .acct{border-top:1px solid var(--border);padding-top:10px}
#study input{font-size:16px;padding:7px 10px;border-radius:8px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);width:9.5em;letter-spacing:.1em}
#study .code{font-size:1.4rem;font-weight:800;letter-spacing:.15em;color:var(--primary)}`;
  document.head.appendChild(css);
  const grid = document.getElementById('main-grid'), sel = document.getElementById('ch-select');
  const panel = document.createElement('section'); panel.id = 'study'; panel.setAttribute('aria-label', '做題進度');
  panel.innerHTML = `
<div class="row"><span class="big" data-k="last"></span></div>
<div class="row"><button class="pri" data-a="last" type="button">📍 上次位置</button><button data-a="new" type="button"></button></div>
<div class="acct" data-k="acct"></div>`;
  grid.insertBefore(panel, grid.firstChild);

  const hm = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function refresh() {
    if (!panel.isConnected) grid.insertBefore(panel, grid.firstChild);
    const L = S.last && QUESTIONS.some((q) => q.id === S.last[1]) ? S.last : null;
    panel.querySelector('[data-k=last]').textContent = L ? `📍 上次做到第 ${L[1]} 題（${hm(L[0] * 1e3)}）` : `已作答 ${answered.size} / ${TOTAL} 題`;
    panel.querySelector('[data-a=last]').style.display = L ? '' : 'none';
    const left = QUESTIONS.filter((q) => !answered.has(q.id)).length, btn = panel.querySelector('[data-a=new]');
    btn.disabled = !left; btn.textContent = left ? `▶ 沒做過的題（${left}）` : `🎉 ${TOTAL} 題都做過了`;
  }
  const topOff = () => { const top = document.querySelector('.sticky-top'); return top ? top.offsetHeight : 0; };
  function pick(v) {
    const s = document.getElementById('search-input');
    if (s && s.value) { s.value = ''; currentSearch = ''; }
    sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function goLast() {
    if (!S.last) return;
    pick('全部');
    const card = document.getElementById('card-' + S.last[1]); if (!card) return;
    window.scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + window.scrollY - topOff() - 8), behavior: 'smooth' });
  }
  function goNew() {
    pick('未完成');
    window.scrollTo({ top: Math.max(0, panel.getBoundingClientRect().top + window.scrollY - topOff() - 8), behavior: 'smooth' });
  }
  panel.addEventListener('click', (e) => {
    const a = e.target.closest('button[data-a]'); if (!a) return;
    ({ last: goLast, new: goNew, login: loginLine, sync: () => syncNow(true), pair: makePair,
      redeem: redeemPair, logout, showRedeem: () => { acctUi.redeem = !acctUi.redeem; drawAcct(); } })[a.dataset.a]?.();
  });

  // ── LINE 登入同步（勞安題庫帳號伺服器）────────────────────────────────────────
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const API = sp.get('acctapi') || (LOCAL ? 'http://localhost:8788' : 'https://osh-account.yiguandao2027.workers.dev');
  const AKEY = 'osh-account';   // 勞安題庫自己的登入（其他題庫頁之後也用同一個）
  const readAcct = () => { try { const o = JSON.parse(ls.get(AKEY) || 'null'); return o && o.t ? o : null; } catch (e) { return null; } };
  const writeAcct = (o) => (o ? ls.set(AKEY, JSON.stringify(o)) : ls.del(AKEY));
  const acctUi = { msg: '', busy: false, code: '', exp: 0, redeem: false };
  let lastSent = '', dirty = true;
  function markDirty() { dirty = true; }

  // 先確認帳號伺服器已經開好（LINE 頻道設定完成），再轉去 LINE 登入
  async function loginLine() {
    let ok = false;
    try { const r = await fetch(API + '/health', { credentials: 'omit' }); const j = await r.json(); ok = r.ok && j.line && j.keys; } catch (e) {}
    if (!ok) { acctUi.msg = '⚠️ 雲端帳號伺服器還沒開通，暫時不能用 LINE 登入，進度先存在這支手機。'; drawAcct(); return; }
    location.href = API + '/auth/line/start?return=' + encodeURIComponent(location.href.split('#')[0]);
  }
  function logout() { writeAcct(null); acctUi.code = ''; acctUi.msg = '已登出。進度仍留在這支手機上。'; drawAcct(); }
  async function post(path, body, keepalive = false) {
    const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(body), keepalive, credentials: 'omit' });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (r.status === 401) { writeAcct(null); acctUi.msg = '登入已過期，請重新用 LINE 登入。'; drawAcct(); throw new Error('auth'); }
    if (r.status === 429) throw new Error('rate');
    if (!r.ok) throw new Error(j.error || 'http' + r.status);
    return j;
  }
  async function syncNow(loud = false) {
    const a = readAcct(); if (!a || acctUi.busy) return;
    acctUi.busy = true; if (loud) { acctUi.msg = '同步中…'; drawAcct(); }
    try {
      const up = mergeRoof(S, null), sent = canon(up);
      const j = await post('/api/sync', { t: a.t, data: { [SKEY]: up } });
      lastSent = sent; dirty = false;
      const remote = j.data && j.data[SKEY];
      if (remote) {
        const m = mergeRoof(S, remote);
        if (canon(m) !== canon(S)) { S = m; saveS(); applyS(); }
      }
      writeAcct({ ...a, at: Date.now() });
      acctUi.msg = remote ? (loud ? '✅ 已同步' : '') : '⚠️ 已登入，但雲端沒有回傳題庫進度，進度先存在這支手機';
    } catch (e) {
      if (e.message !== 'auth') acctUi.msg = `⚠️ 同步失敗（${/fetch|Load failed/i.test(e.message) ? '網路不穩' : e.message}），稍後會自動再試`;
    }
    acctUi.busy = false; drawAcct();
  }
  async function makePair() {
    const a = readAcct(); if (!a) return;
    try { const j = await post('/api/pair/create', { t: a.t, nm: a.nm || '' }); acctUi.code = j.code; acctUi.exp = j.exp; acctUi.msg = ''; }
    catch (e) { acctUi.msg = e.message === 'rate' ? '產生太多次了，請 10 分鐘後再試。' : '⚠️ 取得配對碼失敗，請稍後再試。'; }
    drawAcct();
  }
  async function redeemPair() {
    const inp = panel.querySelector('[data-k=code]'), code = (inp ? inp.value : '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(code)) { acctUi.msg = '配對碼是 8 位數字。'; drawAcct(); return; }
    try {
      const r = await fetch(API + '/api/pair/redeem', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ code }), credentials: 'omit' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 429 ? 'rate' : 'bad_code');
      writeAcct({ t: j.t, nm: String(j.nm || '').slice(0, 40), at: 0 }); acctUi.redeem = false; acctUi.msg = '✅ 已用配對碼登入';
      drawAcct(); syncNow(true);
    } catch (e) { acctUi.msg = e.message === 'rate' ? '輸入太多次了，請 10 分鐘後再試。' : '配對碼不對、過期或已經用過了。'; drawAcct(); }
  }
  const clock = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function drawAcct() {
    const box = panel.querySelector('[data-k=acct]'); if (!box) return;
    const a = readAcct(), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    let h;
    if (a) {
      h = `<div class="row"><span class="muted">☁️ 已用 LINE 登入${a.nm ? '：' + esc(a.nm) : ''}${a.at ? '・上次同步 ' + clock(a.at) : ''}</span></div>
<div class="row"><button data-a="sync" type="button">立即同步</button><button data-a="pair" type="button">📲 取得配對碼</button><button data-a="logout" type="button">登出</button></div>`;
      if (acctUi.code && acctUi.exp > Date.now()) h += `<div class="row"><span class="code">${esc(acctUi.code)}</span><span class="muted">到另一支手機的「輸入配對碼」輸入，${clock(acctUi.exp)} 前有效、只能用一次</span></div>`;
    } else {
      h = `<div class="row"><span class="muted">☁️ 用 LINE 登入，換手機也接得回做到哪裡（只存 LINE 匿名代號，不存名字、email）</span></div>
<div class="row"><button class="line" data-a="login" type="button">用 LINE 登入・保存進度</button><button data-a="showRedeem" type="button">輸入配對碼</button></div>`;
      if (acctUi.redeem) h += `<div class="row"><input data-k="code" inputmode="numeric" maxlength="9" placeholder="8 位數" aria-label="配對碼"><button class="pri" data-a="redeem" type="button">登入</button></div>`;
    }
    if (acctUi.msg) h += `<div class="row"><span class="muted" role="status">${esc(acctUi.msg)}</span></div>`;
    box.innerHTML = h;
  }

  // 從 LINE 登入回來：網址 # 後面帶著登入憑證，存起來後把網址清乾淨
  (function takeHash() {
    if (!/(^#|&)(acct|acct_err)=/.test(location.hash)) return;
    const h = new URLSearchParams(location.hash.slice(1)), t = h.get('acct'), err = h.get('acct_err');
    history.replaceState(null, '', location.href.split('#')[0]);
    if (t) { writeAcct({ t, nm: (h.get('nm') || '').slice(0, 40), at: 0 }); acctUi.msg = '✅ 已用 LINE 登入'; }
    else acctUi.msg = { cancel: '已取消 LINE 登入。', expired: '登入花太久了，請再按一次「用 LINE 登入」。' }[err] || 'LINE 登入沒有成功，請稍後再試。';
  })();

  // ── 開始 ─────────────────────────────────────────────────────────────────────
  stamp(true); refresh(); drawAcct();
  if (readAcct()) setTimeout(() => syncNow(false), 300);
  setInterval(() => { if (readAcct() && !document.hidden && dirty && canon(mergeRoof(S, null)) !== lastSent) syncNow(false); }, 45e3);
  const flush = () => { const a = readAcct(); if (!a || !dirty) return; const up = mergeRoof(S, null), c = canon(up); if (c === lastSent) return; lastSent = c; dirty = false; post('/api/sync', { t: a.t, data: { [SKEY]: up } }, true).catch(() => {}); };
  addEventListener('visibilitychange', () => { if (document.hidden) flush(); else if (readAcct()) syncNow(false); });
  addEventListener('pagehide', flush);
})();
