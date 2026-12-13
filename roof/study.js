// 屋頂作業主管題庫・學習功能（測試中）
// - 全題進度：做過幾題（重試不會扣掉），一鍵接著做沒做過的題
// - 錯題間隔複習：答錯的題隔 1、3、7 天再出現，連續答對 3 次才算熟；首頁顯示「今日待複習 N 題」
// - 依考點刷題：罰則、人員職責、設施標準、檢查通報、機械設備、災害處置（關鍵字自動分類），以及 116 年起會變的題目
// - LINE 登入同步：沿用全真群島的帳號伺服器（同一個 LINE 帳號、同一組配對碼），不登入照樣能練
// 開關：網址加 ?beta=1 打開（這支手機記住），?beta=0 關掉；正式開放時把 LIVE 改成 true。
// 這支檔案在主程式之後載入，靠覆寫主程式的 filteredQuestions／filteredBase／updateProgress 接上去，不改主程式。
(function () {
  'use strict';
  const LIVE = false;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const sp = new URLSearchParams(location.search);
  if (sp.get('beta') === '1') ls.set('roof_beta', '1');
  if (sp.get('beta') === '0') ls.del('roof_beta');
  if (!LIVE && ls.get('roof_beta') !== '1') return;

  // ── 間隔複習紀錄 ─────────────────────────────────────────────────────────────
  // localStorage 'osh-roof' = {v:1, z: 重置時間(分鐘), r: {題號: [最後作答(分鐘), 這次對錯 1/0, 連對次數, 下次複習日(0=不用複習), 累計答錯次數]}}
  // 同一個鍵也是雲端同步的鍵（全真群島 islands/account-merge.js 的 'osh-roof' 規則，兩邊格式要一致）
  const SKEY = 'osh-roof', SEEDED = 'roof_srs_seeded', GAPS = [1, 3, 7], MASTER = 3;
  const today = () => Math.floor((Date.now() + 8 * 3600e3) / 864e5);   // 台灣時間的日子編號
  const nowMin = () => Math.floor(Date.now() / 60e3);
  const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  // 與 islands/account-merge.js 的 cleanRoof 相同：每題取最後作答時間較新的那筆，比重置時間舊的丟掉
  function mergeRoof(a, b) {
    const z = Math.max(num(a && a.z) || 0, num(b && b.z) || 0), r = {};
    for (const src of [a && a.r, b && b.r]) if (isObj(src)) for (const [k, v] of Object.entries(src)) {
      if (!/^\d{1,4}$/.test(k) || !Array.isArray(v) || v.length !== 5 || !v.every((n) => num(n) != null)) continue;
      if (v[0] <= z || (r[k] && r[k][0] >= v[0])) continue;
      if (!r[k] && Object.keys(r).length >= 2000) continue;
      r[k] = v.map((n) => Math.round(n));
    }
    return { v: 1, z, r };
  }
  const canon = (o) => JSON.stringify(Object.keys(o.r).sort((x, y) => x - y).map((k) => [k, o.r[k]])) + '|' + o.z;
  let S = (() => { try { return mergeRoof(JSON.parse(ls.get(SKEY) || 'null'), null); } catch (e) { return { v: 1, z: 0, r: {} }; } })();
  const saveS = () => ls.set(SKEY, JSON.stringify(S));
  const rec = (id) => S.r[id];
  const isDue = (v, d = today()) => !!v && v[4] > 0 && v[3] > 0 && v[3] <= d;
  const inReview = (v) => !!v && v[4] > 0 && v[3] > 0;
  const mastered = (v) => !!v && v[4] > 0 && v[3] === 0;

  // 第一次打開：把原本的作答紀錄、錯題本轉成複習紀錄（時間記成最舊，雲端有紀錄時以雲端為準）
  if (ls.get(SEEDED) !== '1') {
    answered.forEach((a, id) => { if (!S.r[id]) S.r[id] = [1, a.chosen === (QUESTIONS.find((q) => q.id === id) || {}).answer ? 1 : 0, 0, 0, 0]; });
    wrongSet.forEach((id) => { const v = S.r[id]; S.r[id] = [1, 0, 0, today(), Math.max(1, v ? v[4] : 0)]; });
    saveS(); ls.set(SEEDED, '1');
  }

  function record(id, ok) {
    const d = today(), v = S.r[id] ? S.r[id].slice() : [0, 0, 0, 0, 0];
    v[0] = Math.max(nowMin(), v[0] + 1); v[1] = ok ? 1 : 0;
    if (!ok) { v[2] = 0; v[3] = d + GAPS[0]; v[4] += 1; }
    else if (inReview(v) && v[3] <= d) { v[2] += 1; v[3] = v[2] >= MASTER ? 0 : d + GAPS[v[2]]; }
    S.r[id] = v; saveS();
    return v;
  }
  // 錯題本＝還在複習中的錯題（答對一次不會馬上離開，要連對 3 次）
  function syncWrongSet() {
    const want = new Set(Object.keys(S.r).filter((k) => inReview(S.r[k])).map(Number));
    if (want.size === wrongSet.size && [...want].every((id) => wrongSet.has(id))) return;
    wrongSet.clear(); want.forEach((id) => wrongSet.add(id)); saveWrong();
  }
  // 到期的題目把上次的作答畫面清掉，打開就能重新作答
  function freshenDue() {
    let n = 0; for (const k of Object.keys(S.r)) if (isDue(S.r[k]) && answered.has(+k)) { answered.delete(+k); n++; }
    if (n) saveAnswered();
  }
  const doneCount = () => QUESTIONS.reduce((n, q) => n + (S.r[q.id] ? 1 : 0), 0);
  const dueList = () => QUESTIONS.filter((q) => isDue(S.r[q.id]));

  // ── 考點分類（依題目文字自動分類，一題可屬多個考點）──────────────────────────
  const TOPICS = [
    ['數字門檻', '🔢', (q) => q.isNumeric],
    ['罰則', '⚖️', (q) => /罰鍰|罰金|有期徒刑|拘役|處罰|罰則|刑責/.test(q.text + q.options.join(' '))],
    ['人員職責與資格', '👷', (q) => /雇主應|應由|指派|擔任|職責|責任|資格|主管|負責人|管理員|管理師|醫護|急救人員|操作人員|作業人員|勞工代表|指揮|監督|承攬/.test(q.text)],
    ['設施與防護標準', '🧱', (q) => /護欄|護蓋|安全網|安全帶|母索|施工架|踏板|工作臺|工作台|通道|梯|開口|防墜|防護具|安全帽|格柵|欄杆|女兒牆|支撐|錨/.test(q.text)],
    ['檢查、通報與紀錄', '🔍', (q) => /檢查|檢點|通報|報告|報備|備查|紀錄|記錄|保存/.test(q.text)],
    ['機械設備', '🏗️', (q) => /起重|吊|堆高機|高空工作車|高空作業車|捲揚|機械|機具|提升機/.test(q.text)],
    ['災害處置與危害辨識', '🚨', (q) => /職業災害|職災|災害|事故|立即發生危險|不安全|危害|墜落|感電|倒塌|崩塌/.test(q.text)],
  ];
  const topicOf = new Map(TOPICS.map(([name, , f]) => [name, new Set(QUESTIONS.filter(f).map((q) => q.id))]));
  // 116 年起施行的新規定會改變說法的題目（2026-12-13 法規檢查，見 Notion 屋頂作業主管頁「題庫修改紀錄」）
  const SOON = {
    13: '設施規則§116第10款（116-01-01 施行）：堆高機不得使人搭乘貨叉、棧板（原廠設計可搭乘者除外），「萬不得已」的但書刪除。高空工作車也不得當上下設備。考試以題庫答案為準。',
    366: '設施規則§116第10款（116-01-01 施行）起堆高機不得載人；高空工作車不得當上下設備。本題「全部皆是」和新規定有落差，考試以題庫答案為準。',
    444: '設施規則§116第10款（116-01-01 施行）：刪除「萬不得已」可用堆高機載人的但書，不得使人搭乘貨叉、棧板（原廠設計可搭乘者除外）。',
    610: '勞工健康保護規則§17（117-01-01 施行）：改為 40 歲以下每 3 年、40～60 歲每 2 年、60 歲以上每年；本題答案 (4) 仍正確。',
  };
  topicOf.set('116年起會變', new Set(Object.keys(SOON).map(Number)));

  // ── 篩選：在主程式的選單加上「今日待複習」「沒做過」「依考點」──────────────────
  const sel = document.getElementById('ch-select');
  const optDue = new Option('', '今日複習'), optNew = new Option('', '沒做過');
  sel.insertBefore(optNew, document.getElementById('opt-wrong'));
  sel.insertBefore(optDue, optNew);
  const grp = document.createElement('optgroup'); grp.label = '── 依考點 ──';
  for (const [name, icon] of TOPICS.slice(1)) grp.appendChild(new Option(`${icon} ${name}（${topicOf.get(name).size} 題）`, '考點:' + name));
  grp.appendChild(new Option(`⏳ 116年起會變（${topicOf.get('116年起會變').size} 題）`, '考點:116年起會變'));
  sel.insertBefore(grp, sel.querySelector('optgroup'));

  const baseFQ = filteredQuestions, baseFB = filteredBase, baseUP = updateProgress;
  function customList() {
    if (currentFilter === '今日複習') return dueList();
    if (currentFilter === '沒做過') return QUESTIONS.filter((q) => !S.r[q.id]);
    if (currentFilter.startsWith('考點:')) { const s = topicOf.get(currentFilter.slice(3)); return s ? QUESTIONS.filter((q) => s.has(q.id)) : null; }
    return null;
  }
  filteredQuestions = function () {
    const list = customList(); if (!list) return baseFQ();
    if (!currentSearch) return list;
    const kw = currentSearch.trim().toLowerCase();
    return list.filter((q) => q.text.toLowerCase().includes(kw) || q.options.some((o) => o.toLowerCase().includes(kw)));
  };
  filteredBase = function () { const list = customList(); return list ? list.length : baseFB(); };
  updateProgress = function () { baseUP(); refresh(); };

  // ── 作答：主程式處理完之後，記下對錯、排下次複習 ────────────────────────────
  const grid = document.getElementById('main-grid');
  let pending = null;
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.opt-btn, .tf-btn, .multi-submit');
    pending = b && !b.disabled ? { id: +b.dataset.id, was: answered.has(+b.dataset.id) } : null;
  }, true);
  grid.addEventListener('click', () => {
    const p = pending; pending = null;
    if (!p || p.was || !answered.has(p.id)) return;
    const q = QUESTIONS.find((x) => x.id === p.id); if (!q) return;
    const c = answered.get(p.id).chosen, ok = Array.isArray(q.answer) ? arraysEqual(c, q.answer) : c === q.answer;
    const v = record(p.id, ok);
    syncWrongSet(); refresh(); markDirty();
    const card = document.getElementById('card-' + p.id);
    if (card) {
      const hint = document.createElement('div'); hint.className = 'srs-hint';
      hint.textContent = !ok ? '🔁 明天再複習這題（連續答對 3 次才算熟）'
        : mastered(v) && v[2] >= MASTER ? '🎉 連續答對 3 次，這題已經熟了'
        : inReview(v) ? `🔁 答對 ${v[2]}/3 次，${v[3] - today()} 天後再複習` : '';
      if (hint.textContent) card.appendChild(hint);
    }
  });
  const ren = () => { syncWrongSet(); updateWrongLabel(); updateProgress(); render(); };
  sel.addEventListener('change', () => { if (sel.value === '今日複習') { freshenDue(); ren(); } }, true);
  // 主程式的「清除錯題本」「重置進度」「匯入」也要同步到複習紀錄（先記下使用者在確認視窗按了什麼）
  let confirmed = false;
  const watchConfirm = () => { const oc = window.confirm; confirmed = false; window.confirm = (m) => { window.confirm = oc; return (confirmed = oc.call(window, m)); }; setTimeout(() => { if (window.confirm !== oc) window.confirm = oc; }, 0); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#clear-wrong-btn')) return; watchConfirm(); setTimeout(() => {
    if (!confirmed) return;
    const t = nowMin(); for (const k of Object.keys(S.r)) if (inReview(S.r[k])) { const v = S.r[k]; v[0] = Math.max(t, v[0] + 1); v[3] = 0; }
    saveS(); markDirty(); ren();
  }); }, true);
  document.addEventListener('click', (e) => { if (!e.target.closest('#reset-progress-btn')) return; watchConfirm(); setTimeout(() => {
    if (!confirmed) return;
    S = { v: 1, z: nowMin(), r: {} }; saveS(); markDirty(); ren();
  }); }, true);
  let importing = false;
  document.getElementById('import-file').addEventListener('change', () => { importing = true; setTimeout(() => { importing = false; }, 60e3); }, true);
  const baseSA = saveAnswered;
  saveAnswered = function () {
    baseSA();
    if (!importing) return;
    importing = false;
    answered.forEach((a, id) => { if (!S.r[id]) S.r[id] = [nowMin(), a.chosen === (QUESTIONS.find((q) => q.id === id) || {}).answer ? 1 : 0, 0, 0, 0]; });
    wrongSet.forEach((id) => { if (!inReview(S.r[id])) S.r[id] = [nowMin(), 0, 0, today(), ((S.r[id] || [])[4] || 0) + 1]; });
    saveS(); markDirty(); setTimeout(ren, 0);
  };

  // ── 學習面板 ─────────────────────────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = `
#study{grid-column:1/-1;background:var(--surface);border:1.5px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow);padding:12px 14px;display:flex;flex-direction:column;gap:10px}
#study .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#study .big{font-size:1rem;font-weight:700}
#study .muted{font-size:.82rem;color:var(--text2)}
#study .bar{height:8px;border-radius:99px;background:var(--progress-track);overflow:hidden;flex:1 1 100%}
#study .bar i{display:block;height:100%;background:var(--progress-done);width:0;transition:width .4s}
#study button{font-size:.88rem;padding:8px 12px;min-height:40px;border-radius:8px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);cursor:pointer}
#study button.pri{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}
#study button.line{background:#06c755;border-color:#06c755;color:#fff;font-weight:600}
#study button:disabled{opacity:.5;cursor:default}
#study .due{font-size:1rem;font-weight:700;color:var(--wrong)}
#study .due.zero{color:var(--correct)}
#study .acct{border-top:1px solid var(--border);padding-top:10px}
#study input{font-size:16px;padding:7px 10px;border-radius:8px;border:1.5px solid var(--border);background:var(--surface2);color:var(--text);width:9.5em;letter-spacing:.1em}
#study .code{font-size:1.4rem;font-weight:800;letter-spacing:.15em;color:var(--primary)}
.srs-hint{font-size:.82rem;font-weight:600;color:var(--text2);background:var(--surface2);border-radius:8px;padding:6px 10px}
.rev-tag.soon{color:#b54708;background:#fffaeb}
[data-theme="dark"] .rev-tag.soon{color:#fec84b;background:#3a2a0a}
.rev-note.soon{border-left-color:#f79009}`;
  document.head.appendChild(css);
  const panel = document.createElement('section'); panel.id = 'study'; panel.setAttribute('aria-label', '學習進度');
  grid.insertBefore(panel, grid.firstChild);

  function refresh() {
    const done = doneCount(), due = dueList().length, keys = Object.values(S.r);
    const rev = keys.filter(inReview).length, mas = keys.filter(mastered).length, nw = TOTAL - done;
    optDue.textContent = `🔁 今日待複習（${due} 題）`;
    optNew.textContent = `🆕 沒做過（${nw} 題）`;
    const lbl = document.getElementById('progress-label'); if (lbl) lbl.textContent = `做過 ${done} / ${TOTAL} 題`;
    const acc = document.getElementById('accuracy-label');
    if (acc) acc.textContent = done ? `✓ 正確率 ${(keys.filter((v) => v[1] === 1).length / done * 100).toFixed(2)}%` : '';
    if (!panel.isConnected) grid.insertBefore(panel, grid.firstChild);
    panel.querySelector('[data-k=done]') || build();
    panel.querySelector('[data-k=done]').textContent = `做過 ${done} / ${TOTAL} 題（${Math.floor(done / TOTAL * 100)}%）`;
    panel.querySelector('.bar i').style.width = (done / TOTAL * 100) + '%';
    panel.querySelector('[data-k=sub]').textContent = `錯題複習中 ${rev} 題・已熟練 ${mas} 題`;
    const dEl = panel.querySelector('[data-k=due]');
    dEl.textContent = due ? `🔁 今日待複習 ${due} 題` : '✅ 今天沒有要複習的題目'; dEl.classList.toggle('zero', !due);
    panel.querySelector('[data-a=review]').disabled = !due;
    const goNew = panel.querySelector('[data-a=new]'); goNew.disabled = !nw; goNew.textContent = nw ? `▶ 接著做沒做過的題（${nw}）` : '🎉 759 題都做過了';
  }
  function build() {
    panel.innerHTML = `
<div class="row"><span class="big" data-k="done"></span><span class="muted" data-k="sub"></span><div class="bar"><i></i></div></div>
<div class="row"><span class="due" data-k="due"></span><button class="pri" data-a="review" type="button">開始複習</button><button data-a="new" type="button"></button></div>
<div class="acct" data-k="acct"></div>`;
  }
  function pick(v) {
    sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const top = document.querySelector('.sticky-top'); window.scrollTo({ top: Math.max(0, panel.offsetTop - (top ? top.offsetHeight : 0) - 8), behavior: 'smooth' });
  }
  panel.addEventListener('click', (e) => {
    const a = e.target.closest('button[data-a]'); if (!a) return;
    ({ review: () => pick('今日複習'), new: () => pick('沒做過'), login: loginLine, sync: () => syncNow(true), pair: makePair,
      redeem: redeemPair, logout, showRedeem: () => { acctUi.redeem = !acctUi.redeem; drawAcct(); } })[a.dataset.a]?.();
  });

  // 116 年起會變的題目：卡片上加提醒（主程式的 revTag／revNote 後面接上）
  const baseTag = revTag, baseNote = revNote;
  revTag = (q) => baseTag(q) + (SOON[q.id] ? ' <span class="rev-tag soon">⏳ 116年起會變</span>' : '');
  // 主程式已經在答案後面用括弧補上新法（NEWLAW）的題目，只加標籤、不再重複說明
  revNote = (q) => baseNote(q) + (SOON[q.id] && !(typeof NEWLAW === 'object' && NEWLAW[q.id]) ? `<div class="rev-note soon">${SOON[q.id]}</div>` : '');

  // ── LINE 登入同步（全真群島帳號伺服器）────────────────────────────────────────
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const API = sp.get('acctapi') || (LOCAL ? 'http://localhost:8788' : 'https://islands-account.yiguandao2027.workers.dev');
  const AKEY = 'islands-account';   // 和全真群島共用同一個登入（同一個網站 steven4dev.github.io）
  const readAcct = () => { try { const o = JSON.parse(ls.get(AKEY) || 'null'); return o && o.t ? o : null; } catch (e) { return null; } };
  const writeAcct = (o) => (o ? ls.set(AKEY, JSON.stringify(o)) : ls.del(AKEY));
  const acctUi = { msg: '', busy: false, code: '', exp: 0, redeem: false, cloudOk: null };
  let lastSent = '', dirty = true;
  function markDirty() { dirty = true; }

  function loginLine() { location.href = API + '/auth/line/start?return=' + encodeURIComponent(location.href.split('#')[0]); }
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
      acctUi.cloudOk = !!remote;
      if (remote) {
        const m = mergeRoof(S, remote);
        if (canon(m) !== canon(S)) { S = m; saveS(); freshenDue(); ren(); }
      }
      writeAcct({ ...a, at: Date.now() });
      acctUi.msg = remote ? (loud ? '✅ 已同步' : '') : '⚠️ 已登入，但雲端還沒開通題庫同步（帳號伺服器要更新），進度先存在這支手機';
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
  const hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function drawAcct() {
    const box = panel.querySelector('[data-k=acct]'); if (!box) return;
    const a = readAcct(), esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    let h;
    if (a) {
      h = `<div class="row"><span class="muted">☁️ 已用 LINE 登入${a.nm ? '：' + esc(a.nm) : ''}${a.at ? '・上次同步 ' + hm(a.at) : ''}</span></div>
<div class="row"><button data-a="sync" type="button">立即同步</button><button data-a="pair" type="button">📲 取得配對碼</button><button data-a="logout" type="button">登出</button></div>`;
      if (acctUi.code && acctUi.exp > Date.now()) h += `<div class="row"><span class="code">${esc(acctUi.code)}</span><span class="muted">到另一支手機或桌面圖示的「輸入配對碼」輸入，${hm(acctUi.exp)} 前有效、只能用一次</span></div>`;
    } else {
      h = `<div class="row"><span class="muted">☁️ 用 LINE 登入，換手機也接得回進度（和全真群島同一個登入；只存 LINE 匿名代號，不存名字、email）</span></div>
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
  freshenDue(); syncWrongSet(); updateWrongLabel(); updateProgress(); render(); drawAcct();
  if (readAcct()) setTimeout(() => syncNow(false), 300);
  setInterval(() => { if (readAcct() && !document.hidden && dirty && canon(mergeRoof(S, null)) !== lastSent) syncNow(false); }, 45e3);
  const flush = () => { const a = readAcct(); if (!a || !dirty) return; const up = mergeRoof(S, null), c = canon(up); if (c === lastSent) return; lastSent = c; dirty = false; post('/api/sync', { t: a.t, data: { [SKEY]: up } }, true).catch(() => {}); };
  addEventListener('visibilitychange', () => { if (document.hidden) flush(); else if (readAcct()) syncNow(false); });
  addEventListener('pagehide', flush);
  // 過了午夜：今日待複習要更新
  let day = today(); setInterval(() => { if (today() !== day) { day = today(); freshenDue(); ren(); } }, 60e3);
})();
