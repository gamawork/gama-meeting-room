# 測試指南 — Playwright（假 Supabase）

> 網頁的測試都在 `tests/unit/`，全部走假 Supabase（`tests/unit/support/mock-supabase.mjs`），
> 資料庫的 SQL 與備份腳本在 `tests/sql/`（`npm run test:sql`，見下方「SQL 測試」），
> 沒有任何測試會連正式 Supabase，隨時可以安全地跑。2026-10-17 起，原本會寫入正式資料庫的
> `tests/i18n.spec.mjs`（12 條中英文切換測試）已搬進 `tests/unit/i18n.spec.mjs`，舊的正式站測試工具
> （`tests/helpers/`、`tests/scripts/cleanup-orphans.mjs`、`npm run test:cleanup`、`playwright.config.js`）
> 已刪除，不再需要任何清理流程。

## 一次安裝

```bash
npm install
npx playwright install chromium
```

## 跑測試

```bash
# headless（預設）。npm test 與 npm run test:unit 完全同義，都走 playwright.unit.config.js
npm test

# 資料庫的 SQL、權限、備份還原腳本（本機的真 Postgres，不開瀏覽器，約半分鐘）
npm run test:sql

# 看畫面
npm run test:headed

# UI mode（互動式）
npm run test:ui

# 單獨跑某一個測試
npx playwright test --config=playwright.unit.config.js -g "預設英文"

# 手動試玩：開一個看得到的瀏覽器接假後端，自己點，不會寫到任何真的地方（關掉視窗就結束）
npm run try
```

**想自己點點看，用 `npm run try`，不要用 `npm run serve` 開網頁送出預約**：repo 的 `index.html` 寫的是雲端
Supabase（現在的備援庫）網址，本機直接開網頁（`npm run serve`、`preview_start`）按下預約會真的寫進備援庫。
直接開的網頁只看、不送出。

Playwright 會自動：
1. 啟動 `http-server` 在 `http://localhost:4321`
2. 跑 chromium browser
3. 失敗時保留 trace / screenshot / video（在 `test-results/`）
4. 產生 HTML 報告（`playwright-report-unit/`）

## 測試失敗排查

1. **`tests/unit 安全網守門檢查失敗`**
   - 新 spec 沒有從 `./support/mock-supabase.mjs` import `test`，或直接 import 了 `@playwright/test`，見下方「防線 1」
2. **`Supabase mock 攔到未預期請求`**
   - 頁面打了假 Supabase 沒處理的路徑／方法（例如沒呼叫 `mock.allowInserts()` 就 POST），照訊息補 mock 或測試，不要放寬 fail-closed
3. **Loading overlay 永遠卡住**
   - 先確認 `index.html` 抽出的 `SUPABASE_URL`、supabase-js 版本跟 `package.json` 釘住的版本一致（不一致 mock 會 abort 並記違規）

## SQL 測試（`tests/sql/`）

```bash
npm run test:sql                                      # 全部
node --test tests/sql/booking-changes.test.mjs        # 只跑一個檔
```

用 PGlite（跑在 Node 裡的真 Postgres）載入 `docs/ideas/vm-migration/scripts/` 的正式 SQL 檔，每個測試一份獨立的
記憶體資料庫，不連 VM、不連任何真的資料庫。改這個資料夾的 SQL、`backup-db.sh`、`restore-drill.sh`，或 `CLAUDE.md`
的還原步驟時要跑；`npm test` 不包含這套。

| 檔 | 驗什麼 |
|---|---|
| `bookings.test.mjs` | 防撞約束（23P01、頭尾相接可以）；建新表前後，網頁角色都能新增、修改、刪除預約 |
| `booking-changes.test.mjs` | `docs/預約異動紀錄.md` 6 條規則、檔頭的查詢與救回範例、重複執行與中途失敗都不留半套 |
| `member-directory.test.mjs` | 名單三張表的權限與格式、檔頭的加人／停用／換組範例、初始名單還原後跟舊版 `index.html`（git 歷史 `b15069b`）逐項相同、產生器沒給舊版會報錯 |
| `check-tables.test.mjs` | 建表前後的核對查詢；故意弄壞權限時真的會說「不對」 |
| `backup-scripts.test.mjs` | 備份、還原演練、`CLAUDE.md` 的正式還原步驟，含「還沒建新表」與舊格式備份 |

- PGlite 釘在 `0.4.6`：它是 Postgres 17，跟 VM 同一個主版本；新版 PGlite 已是 18、19，升上去可能放過 VM 不支援的語法。
- PGlite 沒有的 Supabase 角色、publication、「新表預設全開給網頁金鑰」，由 `support/db.mjs` 先建替身。
- `support/psql-lite.mjs` 照 psql 的方式一句一句送。不要改成整份一次送：那樣資料庫會自動當成一個交易，SQL 檔少了 `begin` 也測不出來。
- 備份腳本用假的 `docker` 指令實跑（`support/fake-docker.mjs`）。SQL 是真的在跑，`pg_dump`／`pg_restore` 是仿的，
  所以換腳本後要在 VM 上手動跑一次 `backup-db.sh` 與 `restore-drill.sh` 才算驗過。
- 需要 Git Bash；裝在別的位置用環境變數 `GIT_BASH` 指定，找不到就跳過備份腳本那幾條。電腦連不到公司網域時，
  Git Bash 偶爾有一次啟動會卡 20 幾秒，整套會從約 25 秒變成約 45 秒，不是測試壞掉。
- 這裡測不到：兩條連線同時寫入（PGlite 只有一條連線）、API（PostgREST）與 nginx。
- 「逐項相同」那條與網頁測試的預設名單都從 git 歷史的 `b15069b` 讀舊版 `index.html`，所以要有完整的 git 歷史（shallow clone 會失敗）。

已驗證的變異（2026-12-23，在暫存複本上改壞，各至少一條變紅）：拿掉異動紀錄表／流水號／函式／名單的 `revoke`、拿掉吞錯誤、
拿掉「內容沒變不記」、拿掉 `security definer`、trigger 不管刪除、關掉 RLS、`members` 整張開放讀、姓名不擋頓號、顏色不檢查結尾、
拿掉 `begin`、拿掉防撞約束、備份不存 `functions.sql`、備份漏一張表、演練不先建函式、還原步驟把 `truncate` 換成 `delete`。

## 單元測試（`tests/unit/`）

所有 spec 都在這裡，設定檔是 `playwright.unit.config.js`（`testDir: './tests/unit'`）。

```bash
npm test          # 同 npm run test:unit
```

### 防線與已知缺口（不會碰正式資料庫、不連真實網路、任何時區任何機器結果都一樣）

`tests/unit/` 用 `tests/unit/support/mock-supabase.mjs` 提供的假 Supabase，`page.goto` 之前就把路由攔好。
2026-09-27 對抗式審查（`review-unit-tests.md`）後做了一輪修正，同一天又有第二輪再審
（`review-unit-tests-r2.md`，對第一輪的修正結果挑錯）。下面照實列出現在有哪幾道防線、各自防什麼、
還留了哪些缺口——**不是「繞不過去」**，第二輪審查就是專門在挑第一輪自稱「繞不過去」的地方，
並且真的找到了四種繞法（見下方「防線 1」），所以這裡改成誠實描述範圍，不誇大。

- **單一設定檔**：不再有會寫入正式 Supabase 的第二份設定。所有防線（`globalSetup`、`use.proxy`、
  `use.timezoneId`）都掛在 `playwright.unit.config.js`，`npm test`、`test:headed`、`test:ui` 都指到它，
  不會有「某條路徑跑測試卻沒套到防線」的情況。

#### 防線 1：靜態掃描 import 來源（`global-setup.mjs`），防「新 spec 忘記接線」

`playwright.unit.config.js` 的 `globalSetup`（`tests/unit/support/global-setup.mjs`）在整個
測試流程開跑前，遞迴掃描 `tests/unit` 底下所有看起來像測試檔的檔案（`.spec.`／`.test.` 開頭、
常見 JS/TS 副檔名結尾，跟 `support/` 目錄本身排除在外），去掉註解後比對：
- 禁止任何一種 `import ... from '@playwright/test'`（named／default／namespace 都算）。
- 要求要有 `import { test... } from '<相對路徑>/support/mock-supabase.mjs'`（依巢狀深度算
  相對路徑）。
不符合就整批測試直接失敗、印出違規檔名。

**這道防線第一版就被再審（R2-1）找到能繞過的四種寫法**，都已經修：放在子目錄（原本
`readdirSync` 不遞迴）、換副檔名成 `.test.mjs`（原本只認 `.spec.mjs`，這裡跟 unit config 的
`testMatch: '**/*.spec.mjs'` 一起收緊）、把假 import 寫在註解裡（現在會先去掉註解）、把 mock
的 import 路徑寫進字串常數當誘餌（現在的比對式要求 `import` 在行首，賦值給變數的字串常數不會
被誤認成真的 import）。四種寫法都已經在 scratchpad 用臨時 spec 驗證過會被擋下（見下方變異表）。

**已知還沒補的洞（誠實列出，不是這道防線的目標範圍）**：
- 直接 `import { chromium } from 'playwright'`（不是 `'@playwright/test'`）自己開一個瀏覽器，
  這道掃描只認 `'@playwright/test'` 這個字面字串，換成別的套件名字就跳過。
- 動態 `import()`（`await import('@playwright/test')`）不含 `from` 關鍵字，目前的比對式抓不到。
這兩者都需要真的走到「自己開瀏覽器」這種比較刻意的寫法，不是隨手就會踩到的坑，但確實還沒堵。

#### 防線 2：`use.proxy` 死代理，防「有請求沒被 page-level route 接住」

`playwright.unit.config.js` 的 `use.proxy` 指向 `http://127.0.0.1:9`（discard port，沒有
東西在聽），只有 `localhost`／`127.0.0.1` 走 `bypass` 不經過代理。這是**跟防線 1 完全獨立、
不靠掃描 import 的第二層**：

- `mock-supabase.mjs` 的 `page.route('**/*', ...)`／`page.routeWebSocket(() => true, ...)`
  是掛在**被覆寫過的 page fixture** 上的，只保護那一個 page。`context.newPage()` 開的新分頁、
  `page.on('popup')` 開出來的分頁，都不會自動套用同一組 route——這是 R2-1 實測出的真實缺口
  （對外部網址做 `ERR_NAME_NOT_RESOLVED`，代表真的做了 DNS）。加上 `use.proxy` 之後，這些
  沒被 route 接住的請求全部改連死代理，實測變成 `ERR_PROXY_CONNECTION_FAILED`，連不出去
  （驗證方式見下方變異表）。
- 被 `page.route`／`page.routeWebSocket` `fulfill`／`abort` 掉的請求**不會**受代理設定影響，
  因為 Playwright 在瀏覽器實際發送請求之前就攔截、直接回應或中止了；已經實測過現有 57 條
  在套用這個代理設定後照樣全綠，代理只影響「沒被攔截接住」的請求。
- `request` fixture（`APIRequestContext`）也會吃這個代理設定（已實測：對外部網址得到
  `ECONNREFUSED 127.0.0.1:9`，代表確實走了代理而不是真的連出去），所以不需要另外覆寫
  `request` fixture。

**已知還沒補的洞**：自己 `chromium.launch()` 開的瀏覽器不會套用這份 `use` 設定（除非手動傳
`proxy` 選項），這條防線只保護 Playwright test runner 自己管理的 context／page／request。

#### 防線 3：`globalThis.fetch` 包一層（Node 端），防「測試檔自己的 Node 程式碼直接打外部」

前兩道防線都是瀏覽器層或 Playwright test-runner 層，管不到「測試檔的 async function 裡自己
呼叫 `fetch(...)`」這種 Node process 內的網路請求。`mock-supabase.mjs` 的 `nodeFetchGuard`
是一個 `auto: true` fixture，每個測試都自動套用：包一層 `globalThis.fetch`，非
`localhost`／`127.0.0.1`／`::1` 的請求直接 throw，不會真的發出去。

**這是故意做成「防呆」而不是「封死」的**，缺口刻意不補：
- 只包了 `fetch`。改用 Node 內建的 `http`／`https` 模組，或 `axios`／`undici` 這類不是透過
  `fetch` 實作的 HTTP client，不會被這層攔到。
- 只在測試執行期間生效（`use()` 呼叫之間），`globalSetup`／模組 import 階段的頂層程式碼不
  受影響。
- 只包 Node process 的全域 `fetch`，跟瀏覽器裡 `page.evaluate(() => fetch(...))` 完全是
  兩個不同的 `fetch`，瀏覽器那個由防線 1／2 保護。

#### 防線 4：REST／Realtime 的 fail-closed 路由分派（原本的核心防線，仍然有效）

`mock-supabase.mjs` 的 `page.route('**/*', ...)` 與 `page.routeWebSocket(() => true, ...)`
各自只有一個 handler，用 `URL.hostname` 嚴格比對（不是 `includes`，`evil-supabase.co`、
`x.supabase.co.attacker`、userinfo 把戲都會被正確判斷成別的 hostname 而擋下）：

- `localhost`／`127.0.0.1`（本機 http-server）：`route.continue()` 放行。
- Supabase host（從 `index.html` 原始碼抽出來的 `SUPABASE_URL` 取 hostname 比對，不比對
  完整 URL 字串前綴——`SUPABASE_URL` 帶不帶結尾 `/`、換 custom domain 都不影響判斷）：只有
  `GET /rest/v1/bookings`（走記憶體裡的假資料表）跟測試明確呼叫過 `mock.allowInserts(...)`
  之後的 `POST /rest/v1/bookings` 會被放行；名單三張表 `members`、`member_teams`、`rooms` 只放行
  `GET`（`mock-directory.mjs`，讀到網頁不能讀的欄位或 `select *` 也算違規）。其餘路徑／方法一律
  `route.abort()` 並記錄違規；Supabase host 上其他子網域（functions、storage）與其他路徑一律
  abort。WebSocket 只接進一個最小的假 Phoenix channel 伺服器（`phx_join` → `phx_reply: ok`，
  接住之後連線維持開著，測試需要時呼叫 `mock.realtime.sendChange({ type, record, old_record })`
  模擬一筆 INSERT/UPDATE/DELETE 廣播——這個協定格式是實際跑一次 index.html、攔截 client
  送出的 frame 逐步比對出來的，不是憑印象猜的，細節看 `createRealtimeServer()` 上面的註解）。
- unpkg（supabase-js SDK）：直接用 `node_modules/@supabase/supabase-js/dist/umd/supabase.js`
  （`package.json` 釘死 exact 版本 `2.39.0`，跟 `index.html` 的 `<script src>` 版本字串
  比對，兩邊不一致直接 fail-closed，不會假裝載入成功）回應，不必真的連 unpkg。
- jsdelivr（假日 JSON）：回一個空陣列 fixture（格式照 `loadHolidayCalendar()` 的讀取程式，
  已實測載入後 `holidayData` 是空物件——真實 TaiwanCalendar 一年有 300+ 筆，證明真的是走
  fixture、不是連上真網路）。目前沒有任何斷言依賴實際節日內容；要測特定節日再擴充這個
  fixture。
- 其餘任何 host：`route.abort()` 並記違規、WebSocket 直接關閉。
- 測試結束時只要有一筆未預期的請求／連線，那個測試就判定失敗（看 `page` fixture 的實作）。
  PATCH、DELETE 要測試明確呼叫 `mock.allowUpdates()`／`mock.allowDeletes()` 才放行（而且一定要帶 id 篩選）。
- `tests/unit/support/app.mjs` 的 `gotoApp()` 有一條守門斷言：`supabaseClient` 必須不是
  `null`，SDK 沒真的載入時會在這一步直接爆出來，不會讓後面的斷言在「SDK 沒載入」的狀態下
  空轉變綠。
- `tests/unit/network-independence.spec.mjs` 驗證的範圍只有 REST：頁面正常載入完成之後才
  `context.setOffline(true)` 掐斷真實網路，再打一次會呼叫 Supabase REST 的函式，確認照樣
  正常。**這條證明不了 SDK／假日資料沒連外網**（它們是載入過程中、離線切換之前就已經透過
  mock 拿到的，見 R2-6）——那兩者的證據是上面 unpkg 版本比對／jsdelivr fixture 那兩點。

#### 假後端會判斷撞期，也能演失敗（2026-12-22）

新增與修改都照正式約束 `bookings_no_overlap` 判斷：同會議室、同日期、時間重疊（頭尾相接不算）就回
409／`23P01`，不寫入。規則寫在假後端自己這裡（來源是 `rebuild-schema.sql`），不呼叫 `index.html` 的
`timeOverlap()`。它本身的測試是 `tests/unit/mock-guard.spec.mjs`；把 `hasOverlap()` 改成一律回 `false`，
範例表第 1、4 列與修改那條會紅（2026-12-22 實跑）。

| 要演什麼 | 怎麼寫 |
|---|---|
| 某一筆寫入被擋／伺服器錯誤／斷線／不回應 | `mock.allowInserts(([row]) => ({ conflict: '23P01' }))`、`{ serverError: true }`、`{ offline: true }`、`{ hang: true }`；等 15 秒逾時的測試用 booking-flow.spec.mjs 的 `shortenRequestTimeout()` 縮短，不真的等 |
| 寫進去了，但回應在路上斷掉 | `mock.allowInserts(() => ({ lost: true }))`：資料真的寫進假表，前端看到的跟斷線一樣；`allowUpdates()`、`allowDeletes()` 也能用 |
| 整串修改、刪除裡只有某一場失敗 | `mock.allowUpdates(ids => ids[0] === '501' ? { offline: true } : undefined)`：`ids` 是這次請求的編號（字串陣列），`allowDeletes()` 同樣拿得到 |
| 要改的那場剛被別人刪掉 | 在 `allowUpdates()` 的函式裡先從 `mock.table.rows` 拿掉那筆，再照常回應（改到 0 列，回 200 與空清單） |
| 某一種讀取失敗或一直不回應 | `mock.failReads(kind => kind === 'load' && { offline: true })`；`kind` 有 `check`（送出前查空檔）、`verify`（送出後斷線，查有沒有寫進去）、`load`（`loadBookings()`）、`byId`（用編號查，修改、刪除斷線後的查詢也是）、`other`；不回應用 `{ hang: true }`、空清單用 `{ empty: true }` |
| 請求先扣住、之後才回應（讀取給的是送出當下的資料） | `{ wait: promise }`，讀取、新增、`allowUpdates()`、`allowDeletes()` 都能用 |
| 第二位同事 | 測試參數多拿一個 `peerPage`，跟 `page` 共用同一份假資料與同一套攔截 |
| 兩邊都查到空檔才同時送出 | `mock.holdInsertsUntilChecked(2)` |
| 特定節日 | 在測試裡用 `page.route` 蓋掉該年度的 JSON，例：`mycal-holiday.spec.mjs` |

#### 時區：任何機器都一樣（用瀏覽器自己回報的時區驗證，不是 `TZ` 環境變數）

`page.clock.setFixedTime(...)` 把時鐘固定在 2026-09-27 10:00 Asia/Taipei。時區設在
`playwright.unit.config.js` 的 `use.timezoneId`，對 `testDir` 底下每一個 spec 檔都生效——
舊版放在 `mock-supabase.mjs` 裡的 `test.use({ timezoneId })` 只有第一個 import 到該模組的
spec 檔會套到（ESM 模組只執行一次 top-level code），其餘 7 個檔其實吃的是機器時區，這台機器
剛好是 Asia/Taipei 才沒出事。

**R2-3 發現原本的驗證方式無效**：修正報告當時寫「用 `TZ=UTC` 跑全套 56 passed，證明時區設定
生效」，但 Windows 上的 `TZ` 環境變數改變不了 Chromium 的實際時區——實測 `TZ=UTC`、
`TZ=America/Los_Angeles` 兩種情況下，瀏覽器 `Intl.DateTimeFormat().resolvedOptions().timeZone`
回報的都還是 `Asia/Taipei`，改變的只有 Node 那一端。所以「全套在 `TZ=UTC` 下通過」證明不了
`use.timezoneId` 有沒有生效，就算以後有人把它拿掉，這台機器上照樣會通過（因為機器本身就是
Asia/Taipei），變成誤以為防護還在。

已改成兩個正確的驗證方式：
1. **`tests/unit/timezone-guard.spec.mjs`**：直接斷言瀏覽器的
   `Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Taipei'`，不透過任何會被
   系統環境變數影響的間接訊號。已實測：正常設定下綠；把 config 的 `timezoneId` 改成
   `'UTC'`（config 變體，不是 `TZ` 環境變數）之後這條會紅——這才是真的會生效的驗證方法，
   哪天有人動了 `timezoneId` 這條會立刻抓到。
2. 要驗證某條測試是否真的依賴時區（例如 F-6 的 M2 變異），做一份 `timezoneId: 'UTC'` 的
   config 變體重跑，預期綠（證明這條測試在 UTC 下不會抓到那個變異，因為 bug 本身只在
   UTC+8 這種正時差的時區才會讓 `toISOString()` 把日期往前推一天）；用正式的
   `playwright.unit.config.js`（Asia/Taipei）跑，預期紅。細節見下方變異表的 M2 那一列。

所以整套 `tests/unit/` 不管跑幾次、什麼時候跑、在哪台機器（哪個時區）跑，結果都一樣；不連
真實網路的部分照上面「防線 1–4」列出的範圍，不誇大成「完全不可能」。

### 涵蓋範圍

- 核心邏輯（表格測試，基準取現行輸出）：`checkRecurringConflicts`、`generateRecurringDates`、
  `mycalIsMine`（`tests/unit/logic.spec.mjs`）。
- 可瀏覽範圍邊界（−4／+20 週，側欄 `changeWeek()` 跟我的行事曆 `‹ ›` 一致）：
  `tests/unit/browse-range.spec.mjs`。
- 網格定位（桌面／手機 rowPx）：`tests/unit/grid-layout.spec.mjs`。
- 只看我的／全部切換：`tests/unit/mine-filter.spec.mjs`。
- 共用送出路徑接線（日曆彈窗＋側欄都走 `checkAndSaveBookings()`／`saveBooking()`）、
  週期預約部分失敗、409/23P01、雙擊重入鎖：`tests/unit/booking-flow.spec.mjs`。
- 送出後的結果訊息（被別人訂走、斷線、兩種都有、重抓週表失敗）：同一檔的「MTG-13」區塊，
  範例表在 `docs/預約規則.md`，編號相同。
- 名單與會議室從資料庫讀（27 條）：`tests/unit/directory.spec.mjs`，編號對應 `docs/名單與會議室.md` 範例 1～11。
  用 `mock.directory` 改名單內容（`rows`）、讓讀取失敗（`fail()`）或晚到（`hold()`）；
  `gotoApp()` 預設會等名單讀完，要測「還沒到」時給 `{ waitDirectory: false }`。
- 假後端自己的撞期判斷：`tests/unit/mock-guard.spec.mjs`。
- Realtime 背景更新（新增彈窗開著時／詳情彈窗那筆被刪）：`tests/unit/realtime.spec.mjs`。
- 週表自動更新（每 60 秒重抓、切回分頁重抓、異動通知）：`tests/unit/auto-refresh.spec.mjs`，範例表在 `docs/週表更新規則.md`，編號相同；時間用 `page.clock.runFor()` 推進。
  伺服器單次筆數上限用 `mock.limitRows(10)` 演（請求要了總筆數就附在 `Content-Range`；`{ omitTotal: true }` 演不給總筆數），
  用編號查的那次在 `mock.failReads()` 裡是 `'byId'`。推時鐘跨過重抓時間後不能再推超過 15 秒，不然那次重抓會變成逾時。
- `loadBookings()` 查詢日期上下界（時區邊界）：`tests/unit/data-range.spec.mjs`。
- 月檢視 locked 格子不可點開詳情：`tests/unit/locked-cell.spec.mjs`。
- 共用送出路徑的第 1 層防撞閘門（`checkAndSaveBookings()` 裡的 `checkRecurringConflicts`
  真的會擋住寫入，不只是「有發出檢查請求」）：`tests/unit/booking-flow.spec.mjs` 的
  `(F-1)` 區塊。
- Supabase REST 呼叫不依賴真實網路（頁面載入完成後才離線，範圍見上面防線 4）：
  `tests/unit/network-independence.spec.mjs`。
- 瀏覽器時區真的是 Asia/Taipei（不靠 `TZ` 環境變數這種間接訊號）：
  `tests/unit/timezone-guard.spec.mjs`。
- 中英文切換（i18n，12 條）：`tests/unit/i18n.spec.mjs`。這是 E2E 層，資料用 `mock.seed()` 灌一筆固定時鐘當天（2026-09-27）的預約，
  所以「本週有預約／有空白日」是保證的，不靠 `test.skip` 跳過；「預約成功 modal」那條寫入的是假表，對 `mock.insertCalls`／`mock.table.rows` 斷言，不需要清理。

### 新增測試時的規矩

1. 不准把函式從 `index.html` 抽出來變成獨立檔案——用 Playwright 載入整份頁面，在頁面裡呼叫
   真正的函式（`page.evaluate`），CLAUDE.md「修改策略」一節已經講過原因。
2. 任何新的 REST 端點／方法要先在 `mock-supabase.mjs` 的路由分派裡明確處理，不要放寬
   fail-closed 的預設值；不確定 PostgREST 查詢參數怎麼解析，就讓它丟例外變成測試失敗，
   不要猜著忽略。
3. 新增的 spec 檔一定要 `import { test, expect } from './support/mock-supabase.mjs'`
   （依實際巢狀深度調整相對路徑），不能用任何形式（named／default／namespace）直接
   `import ... from '@playwright/test'`——`tests/unit/support/global-setup.mjs` 會在整個
   測試流程開跑前靜態擋下這種寫法（見上面「防線 1」），忘記加會讓 `npm run test:unit`
   直接整批失敗並印出哪個檔案有問題。這道掃描不是唯一防線，`playwright.unit.config.js` 的
   `use.proxy` 是第二層（見「防線 2」），但兩者都不是完全封死，已知缺口見上面說明，寫新
   spec 還是要照這條規矩寫，不要指望防線會自動兜底。
4. 期望「完全不該有任何寫入」的測試（例如撞期應該擋下），**不要呼叫 `mock.allowInserts()`**，
   讓任何一筆 POST 都直接變成 violation、由 `page` fixture 的 teardown 判定失敗，不要用讀取
   `mock.insertCalls`／`mock.requestLog` 的時機來判斷有沒有寫入。送出後如果需要等流程真的
   結束才能斷言後續狀態，等 `page.waitForFunction(() => isSubmitting === false)`
   （`submitBooking()`／`mycalSubmitBooking()` 共用同一顆全域重入鎖，`finally` 才會設回
   `false`），不要只等某個 UI 訊號（例如彈窗可見、提示文字變色）就當作流程結束——那些訊號在
   `checkAndSaveBookings()` 的 for 迴圈跑到一半（例如衝突提示剛顯示，後面還有多筆 POST 要送）
   時就可能已經成立。2026-09-27 對抗式再審（R2-2）就是這樣抓到的：舊版寫法在
   `mock.setLatency(1500)` 撐開送出流程後，M15（顯示衝突訊息但沒有真的擋下寫入）會全綠，
   因為當時等的 UI 訊號比整段流程結束早成立太多。

### 已驗證的變異／繞過方式（2026-09-27 審查修正 + 對抗式再審，之後要重跑同一套就照這張表）

在 scratchpad 的 repo 複本上改壞（junction `node_modules`、改 `playwright.unit.config.js`
的 port 避免跟正式 dev server 衝突），**不改 repo 檔案**，逐一確認會紅、還原後全綠。

#### 邏輯變異

| 編號 | 改壞方式 | 位置 | 會紅的測試 | 驗證方式 |
|---|---|---|---|---|
| M4 | `isSlotConflictError` 的 `'23P01'` 打錯字成 `'23P02'` | index.html `isSlotConflictError()` | booking-flow.spec.mjs `(c) 日曆彈窗：假回應 409/23P01` | 直接跑，紅（訊息變成「檢查網路」的 allFailed，而不是「被別人訂走」的 slotTakenByOther） |
| M10 | monthly fallback 從 `targetDay - 7` 改成 `lastDayOfMonth` | index.html `calculateRelativeWeeklyDate()` | logic.spec.mjs `monthly 月底邊界：5/30 出發...` | 直接跑，紅（6/27 變成 6/30） |
| M11 | `checkAndSaveBookings` 的 `conflicts.length > 0` 改成 `> 99` | index.html `checkAndSaveBookings()` | booking-flow.spec.mjs F-1 `(b)`、`(c)` | 直接跑，兩條都紅（零延遲與 `mock.setLatency(1500)` 都試過） |
| M12 | 只拿 `datesToBook.slice(0, 1)` 做衝突檢查 | index.html `checkAndSaveBookings()` | booking-flow.spec.mjs F-1 `(b)` | 直接跑，紅；`(c)` 因為只有單一日期不受影響，維持綠（設計如此） |
| M13 | `timeOverlap` 只把左邊改成 `s1 <= e2` | index.html `timeOverlap()` | logic.spec.mjs `背靠背反方向不算衝突...` | 直接跑，紅 |
| M15（R2-2 新增） | 拿掉衝突分支最後的 `return null`（顯示衝突訊息但照樣往下寫入） | index.html `checkAndSaveBookings()` | booking-flow.spec.mjs F-1 `(b)`、`(c)` | 零延遲：兩條都紅（違規訊息是「測試沒呼叫 mock.allowInserts()」）。加 `mock.setLatency(1500)` 後**一樣兩條都紅**——這正是 R2-2 要修正的：舊版寫法（等 UI 訊號 settle 就讀 insertCalls，且會呼叫 `mock.allowInserts()`）在加了延遲後會全綠，改成不呼叫 `allowInserts()` + 等 `isSubmitting===false` 之後才不受延遲影響 |
| M2 | `loadBookings()` 的查詢改回 `formatDateForDB()`（`toISOString()`） | index.html `loadBookings()` | data-range.spec.mjs | 用正式的 `playwright.unit.config.js`（`timezoneId: 'Asia/Taipei'`）跑，紅；換成 `timezoneId: 'UTC'` 的 config 變體重跑，綠（bug 只在 UTC+8 這種正時差的時區才會讓 `toISOString()` 把日期往前推一天，UTC 下沒有這個位移，本來就測不到——這是「這條測試的敏感範圍」，不是防護失效。R2-3：**不要用 `TZ=UTC` 環境變數驗證**，Windows 上它改變不了 Chromium 的時區，探針顯示 `TZ=UTC`／`TZ=America/Los_Angeles` 下瀏覽器回報的都還是 `Asia/Taipei`） |

#### 安全網繞過方式（R2-1）

| # | 繞過寫法 | 修正前 | 修正後 |
|---|---|---|---|
| 1 | spec 放在子目錄 `tests/unit/sub/x.spec.mjs`，直接 `import { test } from '@playwright/test'` | `global-setup.mjs` 的 `readdirSync` 不遞迴，放行，`BYPASS_RAN` 印出來 | 遞迴掃描後擋下（`Error: tests/unit 安全網守門檢查失敗...`），已在 scratchpad 臨時建檔實測，驗完刪除 |
| 2 | 換副檔名 `tests/unit/x.test.mjs` | 只認 `.spec.mjs`，放行 | global-setup 掃描範圍放寬到 `.spec.`／`.test.` 開頭的常見副檔名，且 `playwright.unit.config.js` 的 `testMatch: '**/*.spec.mjs'` 讓 Playwright 本身根本不會執行 `.test.mjs`（`--list` 確認過：新增 `.test.mjs` 後 total 還是不變）——雙重擋下 |
| 3 | `import pwt from '@playwright/test'`（default import），真正的 mock import 寫在註解裡 | 兩條 regex 都不排除註解，放行 | 先去掉註解，比對式改成不管哪種 import 語法只要來源是 `@playwright/test` 就擋 |
| 4 | `import * as pw from '@playwright/test'`（namespace import），mock 的 import 路徑寫進字串常數當誘餌 | 同上，放行 | 比對式要求 `import` 在行首，賦值給變數的字串常數不會被誤認成真的 import 語句 |
| 5（推論後實測） | `context.newPage()` 開的新分頁沒有 page-level route，對外部網址發真實請求 | 得到 `ERR_NAME_NOT_RESOLVED`，真的做了 DNS | 加上 `use.proxy` 後得到 `ERR_PROXY_CONNECTION_FAILED`，連不出去 |
| 6（推論後實測） | `request` fixture（`APIRequestContext`）直接呼叫外部網址 | 未測過是否吃 `use.proxy` | 實測會走 `use.proxy`，得到 `ECONNREFUSED 127.0.0.1:9`，不需要另外覆寫 fixture |
| 7（R2-1(d) 新增防線） | 測試檔的 Node async function 直接 `fetch('http://example.com/')` | 沒有這層防線，會真的發出去 | `nodeFetchGuard` auto fixture 包一層 `globalThis.fetch`，非 localhost 直接 throw，已用臨時 spec 驗證 `rejects.toThrow(/nodeFetchGuard/)` |

上面 1–4、7 都在 scratchpad 用臨時 spec 實測過（`zzz-*.spec.mjs`，驗完即刪除，不留在
`tests/unit/`）；5、6 是 R2-1 報告列出的推論，這次也在 scratchpad 補了實測。

#### 其他

| 項目 | 驗證方式 | 結果 |
|---|---|---|
| jsdelivr 攔截 | 臨時診斷 spec 讀 `Object.keys(holidayData).length` | `0`（真實 TaiwanCalendar 一年有 300+ 筆），確認走 fixture 不是連上真網路 |
| `timezone-guard.spec.mjs` 本身有效 | 正式 config 跑一次（綠），改成 `timezoneId: 'UTC'` 的 config 變體再跑一次（紅） | 兩次結果符合預期，證明這條測試會在 `timezoneId` 被改掉時抓到 |

沒有另外驗證的既有變異（審查報告已確認會紅，本輪沒有再碰的程式碼路徑）：M1a／M1b（`isSubmitting`
重入鎖）、M3（`timeOverlap` 兩邊都改 `<=`）、M5（拿掉 `.eq('room', room)`）、M6（不呼叫
`checkRecurringConflicts`）、M14（拿掉月檢視 locked 防護）——這些都不是本輪要修的 finding，
邏輯沒有變更。

2026-12-22 起，行事曆視窗送出後的「處理中」狀態也會擋掉同一個視窗的第二次送出，所以拿掉
`mycalSubmitBooking()` 的 `isSubmitting` 判斷時，「日曆彈窗：疊呼叫兩次」不再變紅，改由
booking-flow.spec.mjs「第 11 列（跨入口）」抓到（實跑確認會紅）。
