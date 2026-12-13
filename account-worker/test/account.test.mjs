// 帳號伺服器測試：node test/account.test.mjs（不用 wrangler：在 node 裡用記憶體版 Durable Object 跑 src/index.js）
import worker, { Vault, Pair } from '../src/index.js';
function ns(Cls) {
  const objs = new Map();
  return { idFromName: (n) => n, get(id) { if (!objs.has(id)) { const m = new Map(); let alarm = 0;
    const storage = { async get(k) { return m.get(k); }, async put(k, v) { m.set(k, structuredClone(v)); }, async deleteAll() { m.clear(); }, async setAlarm(t) { alarm = t; } };
    objs.set(id, new Cls({ storage })); }
    const o = objs.get(id); return { fetch: (u, init) => o.fetch(new Request(u, init)) }; } };
}
const env = { SESSION_KEY: 'test-session-key-local', UID_KEY: 'u', LINE_CHANNEL_SECRET: 'x', LINE_CHANNEL_ID: '1234567890', ALLOWED_ORIGINS: 'https://steven4dev.github.io', VAULT: ns(Vault), PAIR: ns(Pair) };
const call = (url, init) => worker.fetch(new Request(url, init), env);
const enc = new TextEncoder(), b64u = (b) => Buffer.from(b).toString('base64url');
async function sign(obj) { const body = b64u(enc.encode(JSON.stringify(obj))); const k = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return body + '.' + b64u(await crypto.subtle.sign('HMAC', k, enc.encode(body))); }
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '✅ ' : '❌ ') + m); };
const B = 'https://osh-account.yiguandao2027.workers.dev', O = 'https://steven4dev.github.io';
const post = async (p, b, o = O) => { const r = await call(B + p, { method: 'POST', headers: { Origin: o, 'Content-Type': 'text/plain' }, body: typeof b === 'string' ? b : JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, h: r.headers }; };
let r = await call(B + '/health'); let j = await r.json(); ok(j.ok && j.line && j.keys, '/health 回報 LINE 與金鑰都設好');
r = await call(B + '/auth/line/start?return=' + encodeURIComponent(O + '/osh-quiz/roof/?beta=1'));
const loc = new URL(r.headers.get('location'));
ok(r.status === 302 && loc.origin === 'https://access.line.me' && loc.searchParams.get('client_id') === '1234567890' && loc.searchParams.get('redirect_uri') === B + '/auth/line/callback', 'LINE 登入：轉到 LINE，callback 是這台伺服器自己的網址');
const st = JSON.parse(Buffer.from(loc.searchParams.get('state').split('.')[0], 'base64url')); ok(st.r === O + '/osh-quiz/roof/?beta=1', '登入完回到屋頂題庫頁');
r = await call(B + '/auth/line/start?return=' + encodeURIComponent('https://evil.example/x'));
ok(JSON.parse(Buffer.from(new URL(r.headers.get('location')).searchParams.get('state').split('.')[0], 'base64url')).r === O + '/osh-quiz/', '不在白名單的網址：改回題庫首頁');
ok((await post('/api/sync', { t: 'bad.tok', data: {} })).s === 401, '假憑證 → 401');
const tA = await sign({ u: 'A', e: Date.now() + 3600e3 });
ok((await post('/api/sync', { t: tA, data: {} }, 'https://evil.example')).s === 403, '其他網站 → 403');
r = await post('/api/sync', { t: tA, data: { 'osh-roof': { v: 2, r: { 5: [100, 2, 1], x: [1, 1, 1], 6: [1, 9, 0] }, last: [100, 5] }, 'osh-kyso': { v: 2, r: { 1: [50, 3, 0] } }, 'islands-badges': { v: 1 }, 'osh-BAD': { v: 2, r: {} } } });
ok(r.s === 200 && r.j.data['osh-roof'].r[5][1] === 2 && !r.j.data['osh-roof'].r.x && !r.j.data['osh-roof'].r[6] && r.j.data['osh-kyso'].r[1][1] === 3 && !r.j.data['islands-badges'] && !r.j.data['osh-BAD'], '同步：屋頂、缺氧兩份題庫都收；格式不對、別的鍵都丟掉');
r = await post('/api/sync', { t: tA, data: { 'osh-roof': { v: 2, r: { 5: [90, 4, 0], 7: [120, 1, 0] }, last: [120, 7] } } });
ok(r.j.data['osh-roof'].r[5][1] === 2 && r.j.data['osh-roof'].r[7][1] === 1 && r.j.data['osh-roof'].last[1] === 7 && r.j.data['osh-kyso'], '合併：每題取較新的，上次位置取較新的，其他題庫不受影響');
const tB = await sign({ u: 'B', e: Date.now() + 3600e3 });
ok(!(await post('/api/sync', { t: tB, data: {} })).j.data['osh-roof'], '帳號之間互相看不到');
r = await post('/api/pair/create', { t: tA, nm: '測試' }); ok(/^\d{8}$/.test(r.j.code), '產生配對碼');
const rd = await post('/api/pair/redeem', { code: r.j.code }); ok(rd.s === 200 && rd.j.nm === '測試', '配對碼登入');
ok((await post('/api/sync', { t: rd.j.t, data: {} })).j.data['osh-roof'].r[7], '配對碼登入後拿到同一份進度');
ok((await post('/api/pair/redeem', { code: r.j.code })).s === 404, '配對碼只能用一次');
ok((await post('/api/delete', { t: tA })).j.deleted && !(await post('/api/sync', { t: tA, data: {} })).j.data['osh-roof'], '刪除雲端紀錄');
console.log(`\n${pass} 通過，${fail} 失敗`); process.exit(fail ? 1 : 0);
