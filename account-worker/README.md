# 勞安題庫・帳號伺服器（LINE 登入＋做題進度同步）

Cloudflare Worker + Durable Objects，網址預定 `https://osh-account.yiguandao2027.workers.dev`。
一個帳號＝一個 Durable Object，裡面只存一份合併後的做題進度。寫法參考全真群島的帳號伺服器，但完全獨立（自己的 LINE 頻道、伺服器、資料）。

## 存什麼
- 每份題庫一個鍵 `osh-<題庫代號>`（屋頂作業主管＝`osh-roof`）。之後其他題庫照同一格式加進來，伺服器不用改。
- 格式：`{v:2, r:{題號:[改動時間(秒), 選的答案 0~4, 在錯題本 1/0]}, last:[時間, 上次做到的題號]}`；每題取改動時間較新的那筆。規則在 `src/merge.js`，題庫頁（`roof/study.js`）用同一套。
- 不存 LINE 名字、大頭照、email；LINE 代號用 `UID_KEY` 轉成匿名編號。

## API
| 路徑 | 說明 |
|---|---|
| `GET /auth/line/start?return=<題庫網址>` | 轉到 LINE 登入，完成後回 `<題庫網址>#acct=<憑證>&nm=<名字>` |
| `POST /api/sync {t, data}` | 上傳這支手機的進度，回傳合併結果 |
| `POST /api/pair/create {t}`、`/api/pair/redeem {code}` | 8 位數配對碼（5 分鐘、只能用一次） |
| `POST /api/delete {t}` | 刪除這個帳號的雲端紀錄 |
| `GET /health` | `{ok, line, keys}`：LINE 頻道與金鑰有沒有設好 |

## 第一次開通（本人操作）
1. **LINE Developers**（developers.line.biz/console）→ 選 Provider → Create a new channel → **LINE Login**，App types 勾 **Web app**，名稱例如「勞安題庫」。
2. 該頻道 **LINE Login** 分頁 → Callback URL 填 `https://osh-account.yiguandao2027.workers.dev/auth/line/callback`。
3. **Basic settings** 分頁抄下 **Channel ID** 和 **Channel secret**。
4. **Cloudflare** → My Profile → API Tokens → Create Token → 範本「Edit Cloudflare Workers」，抄下 token；首頁右側抄下 **Account ID**。
5. **GitHub** osh-quiz → Settings → Secrets and variables → Actions → New repository secret，加四個：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`。
6. **GitHub** osh-quiz → Actions →「部署勞安帳號伺服器」→ Run workflow。最後一步會印出伺服器網址和 `/health` 結果（`"line":true,"keys":true` 就成功）。網址如果不是上面那個，要改 LINE 的 Callback URL 和 `roof/study.js` 的 `API`。

`SESSION_KEY`、`UID_KEY` 第一次部署時自動產生，之後不會再動（`UID_KEY` 換了，大家的紀錄就對不上）。

對所有人開放時：LINE 頻道從 Developing 改成 **Published**（Developing 狀態只有管理者、測試者登得進去），並把 `roof/study.js` 的 `LIVE` 改成 `true`。

## 測試
`node test/account.test.mjs`（不用 wrangler，在 node 裡用記憶體版 Durable Object 跑 `src/index.js`）。
