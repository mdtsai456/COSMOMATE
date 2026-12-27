# CosmoMate 共育星球

專家與家長一起陪學生完成每天的任務：專家與家長指派任務、留言，學生完成任務、寫下心情，專家從紀錄中看出哪些學生需要關心。

[開啟 CosmoMate 共育星球](https://cosmomate-production.up.railway.app/)

| 角色 | 登入後先看到 | 還可以 |
|------|--------------|--------|
| 學生 | 今天的任務與心情 | 完成任務、補寫這七天的心情、看每天的紀錄、收集夥伴 |
| 家長 | 孩子今天的任務與心情 | 指派任務或每週計畫、留言、看每天的紀錄 |
| 專家 | 所有 Case，需要留意的排在前面 | 新增 Case、指派、留言、看紀錄與狀態、清空任務 |
| 管理者 | 帳號與 Case 清單 | 新增帳號、改姓名、重設密碼、停用，以及替 Case 換專家 |

## Railway 部署

- 使用專案根目錄 `Dockerfile`（監聽 `$PORT`，預設 8080）
- 正式服務從 GitHub 的 `main` 分支自動部署。
- 登入憑證以環境變數 `JWT_SECRET` 簽署。未設定時每次啟動會隨機產生，重新啟動後使用者需重新登入。登入存在瀏覽器的 cookie（`HttpOnly`、`SameSite=Strict`），頁面的程式讀不到，維持 30 天。更換密碼或停用帳號會立即使先前的登入失效；停用的帳號恢復後，先前的登入會再次有效，所以裝置遺失時請重設密碼。
- SQLite 使用 `DATABASE_PATH=/data/app.db`，持久化磁碟掛載於 `/data`。資料庫採用 WAL 模式，運作時旁邊會多出 `app.db-wal` 與 `app.db-shm`，三個檔案是一體的：不要單獨刪除或複製其中一個。

正式服務每日台灣時間 03:00 以 SQLite 線上備份功能建立一致性副本，存放在獨立的私有 Bucket `cosmomate-sqlite-backups`。物件路徑為 `sqlite/YYYY-MM-DD.db`。服務啟動時會檢查最近一次應執行的備份，失敗時每五分鐘重試。排程需保持服務運行。

每次備份均從 Bucket 下載到暫存目錄還原，核對 SHA-256、SQLite 完整性與外鍵。可在 Railway 服務日誌搜尋 `SQLite backup restored and verified` 查看日期與驗證結果。每日副本持續保留。若需自行檢查歷史備份，可下載對應日期的物件，以 SQLite 唯讀開啟該副本。

要用備份還原正式資料時：

1. 停止服務。
2. 把 `/data` 裡的 `app.db`、`app.db-wal`、`app.db-shm` 一起移到別處保留。
3. 把下載的副本放到 `/data/app.db`，確認執行服務的使用者可以讀寫它。
4. 啟動服務。

舊的 `-wal` 若留在原處，SQLite 會把它當成新資料庫的一部分，可能損壞資料，所以第 2 步不可省略。

資料庫結構改版時，服務會在升級前把原本的資料庫存成同一個目錄下的 `app.before-<版本>.db`。舊版程式無法使用升級後的資料庫，遇到時會拒絕啟動。需要退回舊版時，先停止服務，依上面的還原步驟以這份副本取代 `app.db`，升級後新增的資料會遺失。確認新版穩定後即可刪除副本。

## Apple Watch 提醒

共用的 Apple Watch 以 `GET /watch/students/{三位數學生代碼}/reminders` 取得該學生的提醒，例如 `student001` 的代碼是 `001`。請求需帶 `X-Watch-Key` 標頭。

- 服務需設定環境變數 `WATCH_DEVICE_KEY`，未設定時端點回 503。請使用 32 字元以上的隨機字串，例如 `python -c "import secrets; print(secrets.token_urlsafe(32))"` 的輸出。
- 所有手錶共用同一把金鑰，持有金鑰即可讀取每位學生的任務名稱與時間。手錶遺失時請更換 `WATCH_DEVICE_KEY` 並更新其餘手錶。
- 金鑰錯誤的請求會在服務日誌留下 `Watch credential rejected` 與來源位址（Railway 提供的 `X-Real-IP`，以及實際連線的位址）。
- 回傳未完成且尚未截止的任務，`notify_at` 為截止前 5 分鐘（UTC）；已進入最後 5 分鐘的任務以當下時間回傳。
- 學生沒有提醒時回 200 與空陣列；學生不存在或已停用時回 404。

## 帳號

管理者登入網頁後，可以新增學生、家長與專家的帳號，也可以改姓名、重設密碼、停用與恢復。每個人登入後可在右上角自己更改密碼。專家離開時，先在 Case 清單點選該 Case，把它交給另一位專家，再停用帳號。密碼至少 8 個字元。

管理者帳號只能在伺服器上以命令列建立與修改，第一個管理者也是這樣建立。密碼在提示後輸入，不會留在指令紀錄裡：

```powershell
uv run python -m app.accounts add admin010 Admin "管理者 J"
uv run python -m app.accounts password admin010
uv run python -m app.accounts disable admin010
uv run python -m app.accounts enable admin010
```

正式服務的容器沒有 `uv`，請以 `railway ssh` 進入後直接執行 `python -m app.accounts …`。

示範帳號的密碼公開在這份文件裡，所以只有設定環境變數 `DEMO_DATA=1` 時才會建立。先前已經建立過的示範帳號不會自動消失，正式使用前請逐一更換密碼或停用。

同一個帳號五分鐘內最多嘗試登入十次，超過時回 429；登入成功後重新計算。次數以帳號計算，不分來源，所以知道帳號的人可以連續輸錯密碼，讓該帳號暫時無法登入。

## 提醒

在右上角的帳號視窗開啟「這台裝置的提醒」後，有新任務、新留言，或任務在 30 分鐘內到期而還沒完成時，關著網頁也會收到通知。iPhone 與 iPad 需先把 CosmoMate 加入主畫面，再從主畫面打開並開啟提醒。

- 不需要另外設定金鑰：第一次使用時自動產生，存在資料庫裡。
- 推播本身不含任何內容，只告訴裝置有新消息；裝置再以自己的登入向我們的伺服器取得內容，所以 Google、Apple 等推播服務讀不到任務與姓名。
- 登出時，該裝置的提醒會一併關閉。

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

開啟前端：http://127.0.0.1:8000/

本機預設使用 `backend/data/app.db`。啟動時會套用 `backend/app/schema.sql`，既有的資料庫先依 `backend/app/migrations.py` 逐步更新；設定了 `DEMO_DATA=1` 時再補上缺少的示範帳號與 Case。可用環境變數 `DATABASE_PATH` 指定資料庫路徑。

## 後端

單一程序、單一執行緒、一條 SQLite 連線，只有核對密碼與呼叫推播服務會交給其他執行緒。同一個人再問一次同樣的問題時，若資料庫與時間（分鐘）都沒有變，伺服器不重新計算就回 304。依賴只有 `httptools`（HTTP 解析）、`uvloop`（事件迴圈，Windows 上不安裝）、`bcrypt`、`cryptography` 與 `boto3`；`cryptography` 只在送出推播時載入，`boto3` 只由備份的子程序載入。

- `app/server.py`：HTTP/1.1 連線，包含大小上限、逾時與關閉流程
- `app/web.py`、`app/fields.py`、`app/schemas.py`：路由、請求與回應、欄位檢查
- `app/routers/`：各端點。清單直接由 SQLite 的 `json_object` 產生 JSON
- `app/site.py`：提供 `frontend/dist` 內建置好的頁面
- `app/push.py`：推播的金鑰、訂閱與發送
- `app/openapi.json`：API 的完整說明，可用任何 OpenAPI 工具開啟，伺服器不對外提供。新增或移除端點時要同步修改，後端測試會檢查
- `app/backup_schedule.py`、`app/sqlite_backup.py`：每日備份的排程，以及實際執行備份的子程序

伺服器不逐一記錄請求，只記錄啟動、停止、錯誤、備份與被拒絕的手錶金鑰；請求紀錄請看 Railway 的 HTTP Logs。

## 前端

畫面以 [Preact](https://preactjs.com/) 繪製。`npm run build`（`tools/build.mjs`，使用 esbuild）把樣式與程式合成一個 `frontend/dist/index.html`，並預先以 Brotli 與 gzip 壓縮，所以第一個畫面只需要一次請求；圖片放進以內容雜湊命名的資料夾，可以長期快取。

- `app.jsx`：進入點，決定顯示開場、登入或登入後的頁面，並讓資料保持最新
- `js/store.js`：畫面的全部狀態，以及改變它的唯一方法。頁面只問伺服器一個問題 `/session`，每 8 秒、回到分頁時、以及每次變更之後各問一次；沒有變化時伺服器只回 304。瀏覽器歷史也由它管理，所以返回鍵會先關閉視窗，再回到上一個檢視
- `ui/`：各個畫面的元件。`App.jsx` 是外框，`Today`、`Records`、`Status`、`Achievements`、`Cases`、`Admin` 是六個檢視，其餘是視窗與共用的小元件
- `js/dates.js`、`js/progress.js`、`js/records.js`、`js/report.js`、`js/moods.js`、`js/news.js`：不碰畫面的計算與文字
- `js/stage.js`、`js/login.js`、`js/login-motion.js`：開場與登入。開場在建置時就寫進頁面，不必等程式執行
- `early.js`：已登入的人一開啟頁面就先發出 `/session`
- `js/kept.js`：瀏覽器記得的項目與 `/session` 的網址，由 `early.js` 與主程式共用，兩邊問的才會是同一個 Case
- `sw.js`：Service Worker。保存 `index.html`，再次開啟時不必等網路；發現新版就讓頁面自動換過去（正在輸入時不打斷，下次開啟才換）。關著網頁時的提醒也由它顯示。日後若要停用，請發布一個呼叫 `registration.unregister()` 的 `sw.js`，不要只刪除檔案
- `styles.css`：全部樣式，顏色等共用數值定義在檔案開頭的 `:root`，深色模式隨裝置設定，只換掉其中的顏色。字型使用系統內建的中文字型
- `img/`：所有圖片（WebP，已裁成畫面上實際使用的大小；應用程式圖示為 PNG）

日期一律以台灣時間計算，與裝置的時區無關。`localStorage` 只記得這台裝置登入過，以及上次看的 Case，不存放任何個人資料。

頁面不載入任何外部網站的資源，回應帶有對應的 Content-Security-Policy，只允許建置時寫入的程式執行。API 的回應不會被瀏覽器或代理伺服器保存，會改變資料的請求只接受來自同一個網站的頁面。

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
| POST | `/auth/login` | 登入，成功時設定 `session` cookie |
| POST | `/auth/logout` | 登出，清除 cookie |
| POST | `/me/password` | 更改自己的密碼（`current`、`new`） |
| POST | `/admin/users` | **Admin** 新增 Student／Parent／Expert |
| PATCH | `/admin/users/{id}` | **Admin** 改姓名、重設密碼、停用或恢復；不能修改 Admin |
| PATCH | `/admin/cases/{id}` | **Admin** 把 Case 交給另一位專家（`expert_id`）；任務與留言都保留，原本的專家不再看得到 |
| GET | `/session` | 頁面所需的全部資料：使用者、cases 與各自的近況、通知，以及一個 Case（可選 `?case=`，預設最新）的任務、留言與心情。帶 `If-None-Match` 時，沒有變化就回 304 |
| POST | `/cases` | **Expert** 新增 case（綁定 `student_id` + `parent_id`） |
| GET | `/users?role=Student\|Parent` | **Expert／Admin** 列出可綁定的使用者 |
| PUT | `/cases/{id}/moods` | **僅本案 Student** 寫入／更新心情與短話；`entry_date` 必填，可以是今天或過去一年內的日子 |
| POST | `/cases/{id}/assignments` | Parent／Expert 派發一次性任務或每週計畫（`recurring`：星期幾、幾週、每次多久）；會通知 Student 與對方成人，一次派發只通知一則 |
| DELETE | `/cases/{id}/assignments/{assignment_id}` | **僅指派人**刪除這次派發中未完成的任務；已完成的保留 |
| DELETE | `/cases/{id}/tasks` | **Expert** 清空 Case 的任務紀錄；學生的等級保留 |
| PATCH | `/tasks/{id}` | **僅指派人**更新未完成任務 |
| DELETE | `/tasks/{id}` | **僅指派人**刪除任務 |
| POST | `/tasks/{id}/complete` | Student 標記完成；會通知 Expert 與 Parent |
| DELETE | `/tasks/{id}/complete` | Student 復原完成；該次完成的通知一併收回 |
| POST | `/tasks/{id}/comments` | Parent／Expert 留言或回覆主留言；會通知本案其他人，同一個任務只保留最新一則 |
| POST | `/tasks/{id}/comments/read` | 把任務的留言與它們的通知標為已讀 |
| GET | `/notifications` | 目前使用者通知（可 `?unread_only=true`） |
| POST | `/notifications/read` | 標記已讀（`{ "ids": [...] }` 或 `{}` 全部） |
| GET | `/push/key` | 這個服務的推播公鑰 |
| PUT／DELETE | `/push/subscription` | 開啟或關閉這台裝置的提醒（`endpoint`） |
| GET | `/watch/students/{code}/reminders` | Apple Watch 取得學生提醒（`X-Watch-Key`，不使用 cookie） |

「指派人」是當初指派任務的家長或專家。Case 換了專家之後，先前專家指派的任務由現任專家管理。

`deadline` 接受 ISO 8601 的日期或日期時間：沒有時區時視為台灣時間，只有日期時視為當天 18:00，其他文字回 422。伺服器一律以台灣時間的 `YYYY-MM-DD HH:MM` 儲存與回傳。

除登入與手錶外，每個請求都需要登入時得到的 cookie。完整的欄位說明在 `backend/app/openapi.json`。

## 測試

```powershell
npm install
npm test
```

```powershell
cd backend
uv run pytest
```

`npm test` 先測試不碰畫面的計算，再以電腦上的 Google Chrome 操作真正的頁面與伺服器（Playwright），資料庫是每次新建的暫存檔。所以需要 Node.js 22 以上、uv 與 Chrome。只想執行瀏覽器測試時用 `npx playwright test`，加上 `--ui` 可以逐步觀看。

後端測試會用到建置好的頁面，請先執行過 `npm run build` 或 `npm test`。

每個 PR 與 `main` 的每次更新都會在 GitHub Actions 執行這兩組測試，並建置 Docker 映像檔，啟動後檢查 `/health` 與首頁，再印出 Linux 上的待機記憶體。
