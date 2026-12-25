# Perfect Co-parenting API

Expert／Parent／Student 任務指派後端（MVP）。

[開啟 CosmoMate 共育星球](https://cosmomate-production.up.railway.app/) · [線上 API 文件](https://cosmomate-production.up.railway.app/docs)

## 流程

```
Login (JWT)
  ├─ Expert → Cases → 指派任務
  ├─ Parent → Cases → 指派任務
  └─ Student → Cases → Execute（完成任務）
                         ↓
              Expert／Parent 查看任務進度
```

## Railway 部署

- 使用專案根目錄 `Dockerfile`（監聽 `$PORT`，預設 8080）
- 正式服務從 GitHub 的 `main` 分支自動部署。
- 登入憑證以環境變數 `JWT_SECRET` 簽署。未設定時每次啟動會隨機產生，重新啟動後使用者需重新登入。登入維持 30 天，更換密碼或停用帳號會立即使先前的登入失效。
- SQLite 使用 `DATABASE_PATH=/data/app.db`，持久化磁碟掛載於 `/data`。

正式服務每日台灣時間 03:00 以 SQLite 線上備份功能建立一致性副本，存放在獨立的私有 Bucket `cosmomate-sqlite-backups`。物件路徑為 `sqlite/YYYY-MM-DD.db`。服務啟動時會檢查最近一次應執行的備份，失敗時每五分鐘重試。排程需保持服務運行。

每次備份均從 Bucket 下載到暫存目錄還原，核對 SHA-256、SQLite 完整性與外鍵。可在 Railway 服務日誌搜尋 `SQLite backup restored and verified` 查看日期與驗證結果。每日副本持續保留。若需自行檢查歷史備份，可下載對應日期的物件，以 SQLite 唯讀開啟該副本。

資料庫結構改版時，服務會在升級前把原本的資料庫存成同一個目錄下的 `app.before-<版本>.db`。舊版程式無法使用升級後的資料庫；需要退回舊版時，先停止服務，再以這份副本取代 `app.db`，升級後新增的資料會遺失。確認新版穩定後即可刪除副本。

## Apple Watch 提醒

共用的 Apple Watch 以 `GET /watch/students/{三位數學生代碼}/reminders` 取得該學生的提醒，例如 `student001` 的代碼是 `001`。請求需帶 `X-Watch-Key` 標頭。

- 服務需設定環境變數 `WATCH_DEVICE_KEY`，未設定時端點回 503。請使用 32 字元以上的隨機字串，例如 `python -c "import secrets; print(secrets.token_urlsafe(32))"` 的輸出。
- 所有手錶共用同一把金鑰，持有金鑰即可讀取每位學生的任務名稱與時間。手錶遺失時請更換 `WATCH_DEVICE_KEY` 並更新其餘手錶。
- 金鑰錯誤的請求會在服務日誌留下 `Watch credential rejected` 與來源位址（Railway 提供的 `X-Real-IP`，以及實際連線的位址）。
- 回傳未完成且尚未截止的任務，`notify_at` 為截止前 5 分鐘（UTC）；已進入最後 5 分鐘的任務以當下時間回傳。
- 學生沒有提醒時回 200 與空陣列；學生不存在或已停用時回 404。

## 帳號

帳號由伺服器的命令列管理，沒有對應的網頁。密碼在提示後輸入，不會留在指令紀錄裡：

```powershell
uv run python -m app.accounts add student010 Student "學生 J"
uv run python -m app.accounts password student010
uv run python -m app.accounts disable student010
uv run python -m app.accounts enable student010
```

正式服務的容器沒有 `uv`，請以 `railway ssh` 進入後直接執行 `python -m app.accounts …`。

示範帳號的密碼公開在這份文件裡，所以只有設定環境變數 `DEMO_DATA=1` 時才會建立。先前已經建立過的示範帳號不會自動消失，正式使用前請逐一更換密碼或停用。

同一個帳號五分鐘內最多嘗試登入十次，超過時回 429；登入成功後重新計算。次數以帳號計算，不分來源，所以知道帳號的人可以連續輸錯密碼，讓該帳號暫時無法登入。

## 本機啟動

需先安裝 [uv](https://docs.astral.sh/uv/) 與 Node.js 22 以上。先在專案根目錄建置頁面，再啟動伺服器：

```powershell
npm install
npm run build
cd backend
$env:DEMO_DATA = "1"   # macOS／Linux：export DEMO_DATA=1
uv run python -m app
```

修改前端時，另開一個終端機執行 `npm run dev`，存檔後會自動重新建置，重新整理頁面即可看到。修改後端後要重新啟動伺服器。監聽的位址由環境變數 `HOST` 與 `PORT` 決定，預設為 `127.0.0.1:8000`。

開啟前端：http://127.0.0.1:8000/（同一網址：CosmoMate 開場 → 登入 → 儀表板）  
API 文件：http://127.0.0.1:8000/docs

本機預設使用 `backend/data/app.db`。啟動時會套用 `backend/app/schema.sql`，既有的資料庫先依 `backend/app/migrations.py` 逐步更新；設定了 `DEMO_DATA=1` 時再補上缺少的示範帳號與 Case。可用環境變數 `DATABASE_PATH` 指定資料庫路徑。

## 後端

單一程序、單一執行緒、一條 SQLite 連線，只有核對密碼會交給另一個執行緒。依賴只有 `httptools`（HTTP 解析）、`uvloop`（事件迴圈，Windows 上不安裝）、`bcrypt` 與 `boto3`；`boto3` 只由備份的子程序載入。

- `app/server.py`：HTTP/1.1 連線，包含大小上限、逾時與關閉流程
- `app/web.py`、`app/fields.py`、`app/schemas.py`：路由、請求與回應、欄位檢查
- `app/routers/`：各端點。清單直接由 SQLite 的 `json_object` 產生 JSON
- `app/site.py`：提供 `frontend/dist` 內建置好的頁面
- `app/openapi.json`：`/docs` 顯示的 API 文件。新增或移除端點時要同步修改，後端測試會檢查
- `app/backup_schedule.py`、`app/sqlite_backup.py`：每日備份的排程，以及實際執行備份的子程序

伺服器不逐一記錄請求，只記錄啟動、停止、錯誤、備份與被拒絕的手錶金鑰；請求紀錄請看 Railway 的 HTTP Logs。

## 前端

`frontend/` 為純 HTML／CSS／JS，沒有框架。`npm run build`（`tools/build.mjs`，使用 esbuild）把樣式與程式合成一個 `frontend/dist/index.html`，並預先以 Brotli 與 gzip 壓縮，所以第一個畫面只需要一次請求；圖片放進以內容雜湊命名的資料夾，可以長期快取。

- `index.html`：頁面樣板與商標；開場畫面在建置時寫入，不必等程式執行
- `early.js`：已登入的人一開啟頁面就先發出 `/session`，一次取得使用者、Case、任務、心情與未讀數
- `sw.js`：Service Worker，只保存 `index.html`，再次開啟時不必等網路。背景會取得最新版，發現不同就讓頁面自動換成新版（正在輸入時不打斷，下次開啟才換）。日後若要停用，請發布一個呼叫 `registration.unregister()` 的 `sw.js`，不要只刪除檔案
- `app.js`：進入點，決定顯示開場、登入或儀表板
- `js/stage.js`、`js/login.js`、`js/login-motion.js`：開場與登入，同一個月夜場景
- `js/state.js`、`js/api.js`、`js/data.js`：畫面狀態、API 呼叫、資料載入。完成、編輯、指派之後，畫面直接採用伺服器回傳的任務。每個 Case 有一個 `revision`，任務、留言或心情每變更一次就加一；畫面每 8 秒比對一次，有變才重新載入。最後看到的資料會與登入憑證一起存在 `localStorage`，再次開啟時先顯示它，再以伺服器的回應更新；登出或登入失效時一併刪除
- `js/page.js`：換掉整頁內容，並在重畫之後把鍵盤焦點和表單裡還沒送出的文字還給使用者
- `js/place.js`：把目前的檢視與 Case 記在瀏覽器歷史中，讓返回鍵回到上一個畫面，並記住上次看的 Case
- `js/undo.js`：學生按下「完成」後，在畫面下方顯示幾秒可「復原」的提示
- `js/dashboard.js`：儀表板外框，組合 `task-board`、`comments`、`calendar`、`mood-card`、`moon`、`status`、`achievements`、`modals`
- `js/report.js`、`js/dates.js`、`js/progress.js`：不碰畫面的計算
- `styles.css`：全部樣式，顏色等共用數值定義在檔案開頭的 `:root`。字型使用系統內建的中文字型
- `img/`：所有圖片（WebP，已裁成畫面上實際使用的大小）

登入後為儀表板：上方切換檢視（任務清單；Expert 與 Parent 另有歷史紀錄，Expert 還有狀態追蹤，Student 則有達成成就）、總覽（月亮亮起的比例就是任務完成度）、任務列表、月曆與心情札記、通知鈴鐺紅點；點通知會切到該 Case 並捲到那一筆任務，留言的通知還會打開留言。寬度在 960px 以下時，切換檢視的按鈕移到畫面底部。Expert 可用 Case 選單旁的「＋」新增 Case（綁定 Student + Parent）；Expert／Parent 可指派任務。任務清單依時間分成今天、逾期、沒有期限、之後與已完成，逾期超過三筆時先收合；手機上任務清單排在月曆之前，學生則先看到心情札記。日期一律以台灣時間計算，與裝置的時區無關。完成度只計算到今天為止的任務。點月曆上有任務的日期，清單只顯示那一天的任務。

頁面不載入任何外部網站的資源，回應帶有對應的 Content-Security-Policy，只允許建置時寫入的程式執行。`index.html` 每次都向伺服器確認是否更新；1 KB 以上的 API 回應以 gzip 壓縮。

## Seed 帳號

設定 `DEMO_DATA=1` 時建立，僅供示範與開發。

| username | role | password |
|----------|------|----------|
| admin001 | Admin | password123 |
| expert001 | Expert | password123（2 cases：Case-S001、Case-S002） |
| expert002 | Expert | password123（1 case：Case-S003） |
| parent001 / parent002 / parent003 | Parent | password123 |
| student001 / student002 / student003 | Student | password123 |

## 主要 API

| Method | Path | 說明 |
|--------|------|------|
| POST | `/auth/login` | 登入取得 JWT |
| GET | `/me` | 目前使用者 |
| GET | `/admin/users` | **Admin** 列出全部使用者（可選 `?role=`） |
| GET | `/admin/cases` | **Admin** 列出全部 cases（expert → student + parent） |
| GET | `/session` | 開啟頁面所需的全部資料：使用者、cases、未讀數，以及一個 Case（可選 `?case=`，預設最新）的任務與心情 |
| GET | `/cases` | 自己的 cases |
| POST | `/cases` | **Expert** 新增 case（綁定 `student_id` + `parent_id`） |
| GET | `/users?role=Student\|Parent` | **Expert／Admin** 列出可綁定的使用者 |
| GET | `/cases/{id}/moods` | Case 心情札記列表（Student／Parent／Expert） |
| PUT | `/cases/{id}/moods` | **僅本案 Student** 寫入／更新當天心情（emoji + 短話） |
| POST | `/cases/{id}/assignments` | Parent／Expert 派發；會通知 Student 與對方成人，一次派發只通知一則 |
| DELETE | `/cases/{id}/assignments/{assignment_id}` | **僅當初指派人**刪除這次派發中未完成的任務；已完成的保留 |
| DELETE | `/cases/{id}/tasks` | **Expert** 清空 Case 的任務紀錄；學生的等級保留 |
| PATCH | `/tasks/{id}` | **僅當初指派人**更新未完成任務 |
| DELETE | `/tasks/{id}` | **僅當初指派人**刪除任務 |
| POST | `/tasks/{id}/complete` | Student 標記完成；會通知 Expert 與 Parent |
| DELETE | `/tasks/{id}/complete` | Student 復原完成；該次完成的通知一併收回 |
| GET | `/tasks/{id}/comments` | 任務留言；讀取後留言與它的通知都視為已讀 |
| POST | `/tasks/{id}/comments` | Parent／Expert 留言或回覆主留言；會通知本案其他人，同一個任務只保留最新一則 |
| GET | `/notifications` | 目前使用者通知（可 `?unread_only=true`） |
| GET | `/notifications/unread-count` | 未讀數量（紅點） |
| POST | `/notifications/read` | 標記已讀（`{ "ids": [...] }` 或 `{}` 全部） |
| GET | `/watch/students/{code}/reminders` | Apple Watch 取得學生提醒（`X-Watch-Key`，不使用 JWT） |

`deadline` 接受 ISO 8601 的日期或日期時間：沒有時區時視為台灣時間，只有日期時視為當天 18:00，其他文字回 422。伺服器一律以台灣時間的 `YYYY-MM-DD HH:MM` 儲存與回傳。

其餘請求需帶：`Authorization: Bearer <token>`

## 測試

```powershell
npm install
npm test
```

```powershell
cd backend
uv run pytest
```

後端測試會用到建置好的頁面，請先執行過 `npm run build` 或 `npm test`。

後端測試需要 uv，前端測試需要 Node.js 22 以上。每個 PR 與 `main` 的每次更新都會在 GitHub Actions 執行這兩組測試，並建置 Docker 映像檔，啟動後檢查 `/health` 與首頁，再印出 Linux 上的待機記憶體。
