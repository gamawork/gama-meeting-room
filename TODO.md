# TODO — Gama Meeting Room

## 下一步入口：舊未修清單（分支 main｜2026-12-25）
**狀態**：待使用者決定：剩下 24 條做哪些（建議先看 B6、B7：畫面說的跟實際不一致）
**目標**：同事訂會議室時，畫面說的跟實際一致
**已完成**：清單重核；選出的 5 條（A2、A7、B2、B3、E1）做完，另修審查抓到的「存檔途中改去編輯另一筆，會蓋掉另一筆」
**審查輪數**：已跑 3 輪，最後一輪 H0；未修 M／L 見重核總表
**下一步**：W-1225-fix5 驗收第 8 條（push 與部署使用者 2026-12-25 核准）；真手機按一次返回鍵
**裁定**：無新增；規則 22～24 與範例 42～55 是 AI 定
**關鍵位置**：`index.html` 的 `checkAndSaveBookings()`、`updateBooking()`、`bookingFormState()`、`showModal()`
**已排除**：手機月檢視改成只留圖示（使用者確認過要顯示節日名）

## 下一步入口：會議室掃描批次（分支 main｜2026-12-24）
**狀態**：待使用者決定：真手機試一次（其餘已上線）
**目標**：做完使用者選「做」的 MTG-03、04、06、10、13、18（MTG-11 延後，等 IT 回寄信方式）
**已完成**：2026-12-24 六項全部上線：備份腳本、四張新表與名單、正式站、公司電腦的備份排程；W-1223 四個工作項已封存
**審查輪數**：都已審完；未修清單在封存的各工作項
**下一步**：W-1222-slot-taken 第 10 條；使用者回報沒問題就封存
**裁定**：決策紀錄 D-5～D-9
**關鍵位置**：名單怎麼改、預約怎麼救回，寫在 `docs/ideas/vm-migration/scripts/member-directory.sql` 與 `booking-changes.sql` 檔頭；本機備份 `~/Backups/gama-meeting-room`，紀錄 `~/.gama-meeting-backup/pull.log`
**已排除**：無

## 下一步入口：我的行事曆收尾（分支 main｜2026-10-11）

**狀態**：進行中（功能已實作並 push，剩階段 2 第 3、4 步與延後的 M／L；2026-10-11 發現的「加入行事曆」選單裁切與月檢視排序，使用者 2026-10-19 確認不修，已封存）
**目標**：「我的行事曆」頁籤收尾：依使用者排序處理延後的 M／L
**已完成**：4774435 頁籤＋月／週／日檢視＋單元測試框架 `npm run test:unit`；26a71a5 桌面通知；ee3ae22 日檢視切換時工具列不移位；3d669e0 我的行事曆顯示節日（遠端 10-07，W-1007-mycal-holiday 已封存；2026-10-11 本機分支 rebase 到其上）；2026-10-11 併入遠端節日功能（3d669e0）後重跑 `npm run test:unit` 79 passed（併入前 74；`mycal-holiday.spec.mjs` 加 5 條）
**審查輪數**：已跑 3 輪（R1、R2、R2 修正的風險類再審）；單元測試第二輪修正的最後一輪再審使用者 2026-09-27 裁定跳過；未修 M／L 見「未修的 M／L 清單」
**下一步**：階段 2 第 3、4 步等「待決」（W-0928-month-mine-first、W-1011-calmenu-clip 已於 2026-10-19 裁定不做、封存於 archive/TODO-封存.md）
**裁定**：使用者 2026-09-27 的裁定寫在 W-0927-my-calendar 與「未修的 M／L 清單」末段；2026-10-19 的「meeting-room UI 不做」＝決策紀錄.md D-1（歸檔 W-0927-my-calendar 時把 09-27 裁定也搬進去）
**關鍵位置**：`index.html:8530`（`mycalMonthDayItems`）、`index.html:8550`（`slice(0, 4)`）、`index.html:8768`（`mycalBindDetailActions`，選單在 `#mycalDetailCalMenu`）；行號 2026-10-11 併入遠端節日功能（3d669e0）後依函式名重新定位
**已排除**：單元測試框架不用再建（W-0925-unit-test-framework 已完成、封存於 `archive/TODO-封存.md`）

## 下一步入口：搬內部 VM＋自架 Supabase（分支 main｜2026-11-18）
**狀態**：2026-11-18 已正式切換（第 9 條完成），`https://meeting.gamasys.com.tw/` 為正式站；剩收尾與待決（WebSocket 不通已接受、ssh 被拒、雲端密碼、備份異地複製）
**目標**：系統與資料庫搬到內部 VM，並行試跑後切換，不掉資料、不重複預約
**已完成**：VM 唯讀盤點；實測公開金鑰可讀、寫、改、刪 `bookings`；裁定 D-4；Docker＋精簡版自架 Supabase 跑起來（驗收 1、2）；雲端結構匯出並在地端重建、逐項比對一致（驗收 3）；試搬資料 1761 筆、核對值一致（驗收 4）；測試站 `http://10.10.2.96/` 上線、瀏覽器驗收通過（驗收 6）；11-18 IT 的 nginx 提供 HTTPS；11-18 正式切換（驗收 9）：雲端最後匯出 1774 筆匯入地端、核對「一致」，`--prod` 部署 fdd0742，舊 GitHub Pages 轉到新網址，n8n 兩支 workflow 已停用
**審查輪數**：不適用（切換未改程式碼邏輯）
**下一步**：第 11 條的「地端庫由 Claude 下 DDL」已定（D-6）；第 7 條剩桌面通知（HTTPS 已到位，可驗）與真手機；n8n 提醒不再恢復（Zeabur 2026-12-09 關閉；會前提醒由本機排程 `GamaMeetingReminderTG` 跑 `meeting-reminder-tg.py` 接手，使用者 2026-12-09 裁定維持本機）。改 `index.html` 後：push → `bash docs/ideas/vm-migration/scripts/deploy-site.sh --prod`。接手先看 VM `~/backups/backup.log` 排程有沒有「成功」。雲端 Supabase 保留當備援、暫不停用（何時停用待使用者決定）
**裁定**：D-3、D-4；記憶體不足先照用、精簡服務（使用者 2026-11-06，寫在 README「VM 現況」）
**關鍵位置**：`docs/ideas/vm-migration/README.md`「VM 現況」（含連 VM 會被擋的注意事項）「資料庫存取現況」；`docs/ideas/vm-migration/scripts/`；`index.html:3528-3529`（Supabase 網址與金鑰）
**已排除**：先做方案 1（只搬網站）：一樣要先解決 HTTPS，省不到工（D-4）

## 待決

- W-1222-slot-taken｜使用者用真手機訂一次，送出處理中按一次返回鍵｜無
- W-1106-vm-migration｜HTTPS 11-18 已由 IT 的 nginx 提供（`https://meeting.gamasys.com.tw/`），但 WebSocket 經 IT 回 400、即時同步不通，使用者 11-18 先接受、要恢復時請 IT 加 Upgrade 標頭（見第 5 條）；（已定：使用者 2026-11-09 只開內網、API 可寫入，不另加存取控制；IT 會掛 CDN，用哪家未問）；VM ssh 被拒要請 IT 查：11-06 三次、11-09 10:04 第四次（距上次 ssh 約 25 分鐘，網站 80 回 200、API 8000 回 401 都正常，只有 22 回 Connection refused；約 1 分鐘後恢復）；雲端資料庫密碼要不要換（11-09 匯出時曾被打在 PowerShell 提示字元、留在歷史檔），使用者自己在 Supabase 後台改；跟 IT 要一個公司內的存放位置（另一台機器或 NAS），每日備份再複製一份過去（目前 VM 與公司電腦各有一份，D-8；IT 給位置後再換）；n8n（雲端 Zeabur `ryanchen.zeabur.app`）有 2 支 active workflow 直接讀雲端 `bookings`（`zJ1bKTt83XOfo8ZR` 會前 Telegram 提醒、`97VhYXZVdVaZvNgv` 平日 08:30 日待辦），Zeabur 連不到內網 `10.10.2.96`——已實測同一段讀取程式從內網打 VM 結果與雲端一致（2026-11-09）；使用者 2026-11-09：n8n 不動、不自架。使用者 2026-11-18 決定切換後停用，這兩支已用 API 停用（未刪）；~~要恢復需改成 VM 主動推給 n8n webhook（待決）~~ 已結案：Zeabur（n8n）2026-12-09 關閉，會前提醒由本機排程 `GamaMeetingReminderTG` 接手（commit 2852c11），使用者 2026-12-09 裁定維持本機、不改放 VM。2026-11-18 實測：從 n8n 打 `https://meeting.gamasys.com.tw/rest/v1/bookings` 回 `getaddrinfo ENOTFOUND`（公開 DNS 查不到這個網域，只有公司內網解析得到），n8n 不能直接讀新網址；反方向 VM 打 n8n `/healthz` 回 200，VM 主動推是可行的。使用者：切換等 n8n 這件確定再做，11-18 已確定並切換（測試用 workflow `b83QiZykTo3aXW3B` 使用者同意後已刪除）。同日實測 Claude 桌面版排程任務（本機跑）讀新網址 200、Windows 通知有跳，測試任務也已刪｜2026-11-09
- W-0927-my-calendar｜階段 2 第 3 步「眼睛看過」要使用者確認；第 4 步的排序改由下一行 W-1225 決定｜
- W-1225-fix5｜使用者用真手機在結果視窗按一次返回鍵｜
- W-1225-recheck｜剩下 24 條要做哪幾條（或全部不做），見「未修的 M／L 清單」重核總表｜

## 進行中工作項

### W-1225-fix5：舊未修清單選出的 5 條（2026-12-25 開；推薦 L2→核准 L2；分支 main；起點 b74ecd9；規則 `docs/預約規則.md` 22～24、AI 定）

**目標**：同事訂會議室時，畫面說的跟實際有沒有訂到一致；手機按返回不會離開系統；手機看月曆，節日名留在自己的格子裡。

**驗收條件**：
- [x] 1 B3：送出後斷線，實際有寫進去的算訂成、被別人訂走的說被訂走、查不到的說不確定（範例 42～47、14）——`tests/unit/lost-response.spec.mjs` 第 42～47 列、`booking-flow.spec.mjs` 第 14 列；驗收 PASS
- [x] 2 B2：修改成功後重抓失敗，仍停在成功視窗，不跳「載入失敗」（範例 48～50）——`lost-response.spec.mjs` 第 48～50 列；驗收 PASS
- [x] 3 A7：側欄結果視窗用 Esc、返回鍵都關得掉，返回鍵不離開系統；跟行事曆的視窗混用時順序不亂（範例 51～53）——`tests/unit/result-modal.spec.mjs` 第 51～53 列；驗收 PASS（返回鍵是模擬，真手機沒驗）
- [x] 4 E1：中英文節日名在 320～1280 寬都不跑出格子；`npm run check:holiday-layout` 拿掉「已知未修」後 24 組全過——`check:holiday-layout` 24 組全過；驗收另量 18 種寬度出格 0
- [x] 5 A2：手機 375 寬的「聖誕節」名稱排成 1 行（圖示另佔 1 行）；名稱仍顯示在日期格（`docs/使用情境.md` 已確認的條目不變）——`tests/scripts/holiday-layout.check.mjs` 有斷言；代價是手機字級 13.2px → 9.9px，320、340 寬仍是 2 行
- [x] 6 先紅後綠、變異驗證；整套 `npm test` 全過——六種變異都紅；2026-12-25 整套 368 過、1 略過（`try.spec.mjs`），`test:sql` 49、`check:holiday-layout` 24
- [x] 7 驗收、修正、再審完成；截圖答得出目標的問題——第 1 輪 acceptance-tester（opus）H0／M1／L1／既有 1，第 2 輪 code-reviewer（opus）H1／M1／L1，必修的都修了、截圖看過；第 2 批修正（存檔途中改去編輯另一筆，範例 54、55）由使用者核准加開第 3 輪 code-reviewer（opus）：H0，前一輪三條都確認修好；另報兩條既有的，記為 B7、A14
- 量測：推薦 L2→核准 L2｜實作 49 分｜驗證約 40 分｜finding 總數 8／改變行為 4｜抓到來源：審查 5／瀏覽器 0／測試 0／驗證腳本 0／使用者 0／不明 0；驗收讀 diff 3
- [ ] 8 push、部署到 VM（先問）

### W-0927-my-calendar：功能：「我的行事曆」頁籤（2026-09-27 規劃，新功能）

UI 參考 [docs/ideas/scale-zoom-views/](docs/ideas/scale-zoom-views/README.md) 的短片畫面。
規格見 [docs/ideas/my-calendar/README.md](docs/ideas/my-calendar/README.md)（SPEC.md 索引列出）。

已拍板（使用者 2026-09-27）：
- 「我的會議」＝ `organizer` 是我，或 `attendees` 含我；比對吃 `MEMBER_ALIASES` 別名。
- 日檢視＝會議室 × 半小時網格（照圖 03），我的會議亮色、別人的淡顯，空檔可點來新增。
- 先做可點樣稿（獨立 HTML＋假資料，不動 `index.html`），確認後再實作。

驗收條件（2026-10-11 對齊：功能 2026-09-27 已隨 4774435 上線，下列勾選依 2026-10-11 實跑；
「臨時實跑」＝在 `tests/unit` 的假 Supabase 環境寫一次性腳本實操頁面，跑完已刪除、不進版控，輸出摘要記在各條）：
- [x] 新頁籤可切換「週表（現行）／我的行事曆」，現行週表行為不變
      — 證據：臨時實跑：點頁籤後 `#tabMycal` 顯示、`#tabTable` 隱藏，切回後週表恢復；`index.html:8080`（`mycalBindTabs`）
- [x] 名字可從 `attendeeGroups` 名單下拉選（可搜尋），選定後存 localStorage，重開頁面自動帶入、可更換
      — 證據：臨時實跑：第一次切頁籤自動跳選名字、搜尋 Ray 出現選項、選定後 `mycalLoadName()`＝Ray、reload 後直接帶入不再跳窗、點名字膠囊可再開選人窗；`index.html:7983-7991`
- [x] 月檢視（圖 01/02）：每格列「時間＋主題」、超過收成 `+N more`、依會議室上色，只顯示我的會議
      — 證據：臨時實跑：同一天我的 5 場，格內 4 個 `.mycal-ev`＋`+1 more`，色彩來自 `--mycal-bar/soft/text` 變數；`tests/unit/mine-filter.spec.mjs:12`（只顯示我的）
- [x] 週檢視：7 天 × 半小時網格，只顯示我的會議
      — 證據：臨時實跑：7 個欄頭、每欄 18 格（09:00–18:00）；`tests/unit/mine-filter.spec.mjs:52`
- [x] 日檢視（圖 03）：6 間會議室 × 09:00–17:30 半小時，我的亮、別人淡；空檔可點
      — 證據：臨時實跑：6 欄（302、301、茶水間、囧尼辦公室、街口辦公室、會客區）、18 格（最後一格 17:30 開始）、別人的方塊帶 `mycal-other`、點空檔開表單
- [x] 點空檔跳出預填表單（圖 04）：日期／時間／會議室帶入、主辦人帶入我的名字；送出走既有 `submitBooking()`，時段防撞三層全在（不另開寫入路徑）
      — 證據：臨時實跑：日期、會議室、主辦人帶入，右上提示「… is free · 30 min」，撞到別人時「301 is already booked for this time」且送出鈕 disabled；
      `tests/unit/booking-flow.spec.mjs:11`（POST body）、`:111`／`:124`（雙擊只送一次）、`:211`／`:239`／`:274`（第 1 層擋下不送 POST）通過；
      注意：日曆彈窗走的是與 `submitBooking()` 共用的 `checkAndSaveBookings()`（`index.html:6903`、`:8970`），不是直接呼叫 `submitBooking()`，意旨（不另開寫入路徑）成立，字面與條文不同
- [x] 送出後新預約出現在當前檢視（圖 05 強調色落格）
      — 證據：`tests/unit/booking-flow.spec.mjs:176`（成功的在下個月也看得到）斷言 `.mycal-new` 落在該格（`:201`）；只驗 class，色彩未目視
- [x] 可瀏覽範圍照週表 `changeWeek` 上限（今天所在週 −4／+20 週），邊界停用 ‹ ›；範圍在已載入區間內，不另補抓（README 第 12 條）
      — 證據：`tests/unit/browse-range.spec.mjs:19-113`（10 條，含 `changeWeek` 與月／週／日邊界）通過
- [x] 週／日檢視點膠囊可跳轉：週→週清單、日→小月曆（使用者回饋 2026-09-27，README 第 11 條）
      — 證據：臨時實跑：週檢視膠囊開出 25 週清單、目前這週反白 1 個；日檢視膠囊開出 35 格小月曆；Esc、點外面、返回鍵都能關且不離開頁面
- [x] 日曆彈窗支援週期性預約，與側欄共用選項、日期產生與防撞（使用者要求 2026-09-27，README 第 13 條）
      — 證據：`tests/unit/booking-flow.spec.mjs:40`（筆數與日期＝`generateRecurringDates()`）、`:144`（部分失敗）、`:239`（只有第 2 次撞到整批不寫）通過
- [x] 月／週檢視「只看我的／全部」切換（使用者要求 2026-09-27，README 第 15 條）
      — 證據：`tests/unit/mine-filter.spec.mjs:12`／`:32`／`:52`／`:68` 通過（月、週各驗 mine／all 與計數文字）
- [ ] 詳情彈窗帶入週表四個操作：加入行事曆、複製、編輯（切回週表）、刪除（使用者要求 2026-09-27，README 第 16 條）
      — 2026-10-11 臨時實跑：編輯（切回週表、`isEditMode`＝true、標題帶入）、刪除（原確認視窗 `#bookingModal` 出現）、複製（標題與會議室帶入、日期不帶）都通過；
      **加入行事曆不通過**：選單 `#mycalDetailCalMenu` 計算位置 left:-145px，被彈窗卡片裁掉左半（1280×720 時選項中心點命中的是遮罩 `#mycalDetailModal`，Playwright 點不到；
      375 寬時選項 x＝-110，落在畫面外）。截圖 `C:\Users\n9191\.claude\scratchpad\p2-gmr-detail-calmenu.png`。修好前不打勾（使用者 2026-10-11 裁定列 W-1011-calmenu-clip，這輪不修；2026-10-19 使用者確認不修、W-1011-calmenu-clip 已封存，決策紀錄 D-1，本條因此維持未勾）
- [x] F3 可瀏覽範圍邊界的月份計數與格子要跟 DB 一致（載入範圍涵蓋邊界月份整月）
      — 證據：`tests/unit/data-range.spec.mjs:14` 通過（GET 帶 `gte.2026-08-01`／`lte.2027-02-28`）；`index.html:4770-4778`
- [x] F4 日曆彈窗日期限制在可瀏覽範圍（min／max＋送出前檢查）
      — 證據：`index.html:8799-8800`（min／max）、`:8845`（提示）、`:8951`（送出前檢查）；臨時實跑：min／max＝2026-08-24..2027-02-14，輸入範圍外日期出現「Please choose a date within the visible range」且送出鈕 disabled
- [x] F5 Realtime 事件（別人新增／刪改）也重繪「我的行事曆」，彈窗開著時重算空檔提示
      — 證據：`tests/unit/realtime.spec.mjs:7`（新增彈窗開著收到 INSERT）、`:36`（詳情開著被 DELETE）通過；`index.html:4720-4738`、`:9023`（`mycalOnDataChanged`）
- [x] F9 測試：`tests/unit/` 用 Playwright 載入 index.html、攔截全部 Supabase 請求（不碰正式資料庫），
      表格測試 `checkRecurringConflicts`（基準＝現行輸出）、週期日期產生、我的會議篩選、可瀏覽範圍邊界、網格定位；
      接線測試：日曆彈窗送出經共用函式送出的 insert 內容；拔接線要會紅（變異驗證）
      — 證據：`npm run test:unit` 79 passed（2026-10-11 併入節日功能後重跑；併入前為 74，差的 5 條是 `mycal-holiday.spec.mjs`）：`logic.spec.mjs:47`（防撞）、`:81`／`:91`／`:99`（週期日期）、`:113-149`（我的會議）、`browse-range.spec.mjs`、`grid-layout.spec.mjs:24`／`:42`、`booking-flow.spec.mjs`；
      變異驗證（2026-10-11）：暫時把 `checkRecurringConflicts` 改成 `return [];` 並關掉 `mycalSubmitBooking` 的 `isSubmitting` 重入鎖，`logic`＋`booking-flow` 36 條中 11 條轉紅，用 `git checkout index.html` 還原（與備份 `cmp` 相同）
- [x] 中英 i18n、手機版（日網格 6 欄的排法）、關閉路徑（Esc／點外面／返回鍵）
      — 證據：臨時實跑：`setLang('zh')` 後月檢視標題 `10/2026`→`2026 年 10 月`、`+1 more`→`+1 場`；375 寬月檢視會議鈕隱藏、改顯示小點（`.mycal-dots` flex），日檢視 `scrollWidth` 904 > `clientWidth` 313 可左右滑；
      關閉路徑驗過：選人窗 Esc、膠囊面板 Esc／點外面／返回鍵、詳情與新增彈窗的 Esc／返回鍵（新增彈窗未驗點外面、返回鍵，共用 `mycalOpenModal`／`mycalBindOverlayClose`，`index.html:8042`、`:8071`）

階段 2 退出條件：
- [x] 0 方向：僅 §6「方向未定」時做可點樣稿並附「做完長這樣才算對」描述（§6）、使用者明確確認；有設計稿／既有畫面／規格範例就 N/A 附來源
  — 樣稿 `docs/ideas/my-calendar/mockup.html`，「做完長這樣才算對」10 條見同目錄 README.md，併入本功能驗收條件；
  使用者確認 2026-09-27：「很完美，基本上要一模一樣」→ 正式版畫面與互動照樣稿一比一。
- [x] 0b 規格：大改版照 §6 先派 opus 審規格（不論第 0 步是否 N/A）；非大改版標 N/A — N/A：新增頁籤，非大改版
- [x] 1 範例表：有核心邏輯（R8）才做；使用者給「輸入 → 預期數字」，覆蓋要求與定稿前的 opus 審表照 R8，寫成先紅的測試 — N/A：無新核心邏輯，防撞沿用既有三層
- [x] 2 走通：一條畫面 → 邏輯 → 存檔的最簡路徑用真實操作走過一次，畫面上的數字來自核心邏輯（PWA：pwa-starter Phase 0 過了才做）
  — 證據：`tests/unit/booking-flow.spec.mjs:11`（空檔點開 → 填主題 → 送出 → POST 內容正確）2026-10-11 通過；功能 2026-09-27 已 push（4774435）
- [ ] 3 逐條：核心邏輯先紅後綠，其他層照 R8 時機；眼睛看過、commit；每個功能項完成即照 §6 審查與「分風險收工」收工輪；PWA 每個階段收尾跑 pwa-starter §3-5
  — 2026-10-11 對齊：審查 3 輪已跑（見「未修的 M／L 清單」），commit 已有；缺「使用者眼睛看過」確認（見「待決」）；驗收第 12 條未過
- [ ] 4 交付：延後的 M 列給使用者排序

備註：0b 預計 N/A（新增頁籤，非大改版）；1 預計 N/A（無新核心邏輯，防撞沿用既有三層），「是不是我的會議」比對函式歸 R8 多分支純函式層、跟實作一起寫表格測試；第 4 步「從空檔新增」會寫入預約，屬風險類。

### W-1106-vm-migration：系統搬到內部 VM＋自架 Supabase（2026-11-06 開工，L2）

規劃與現況：[docs/ideas/vm-migration/README.md](docs/ideas/vm-migration/README.md)；裁定：決策紀錄 D-3、D-4。等級：推薦 L2→核准 L2（使用者 2026-11-06）。
做法：VM（`10.10.2.96`）上架自架 Supabase＋網站，用測試網址並行試跑，舊站照常服務；通過後才停寫、搬最後一份資料、切換。

- [x] 1 VM 裝好 Docker，`gama` 可不經 sudo 執行 `docker`（要 sudo 的步驟由使用者執行）——2026-11-06 使用者安裝；實跑 `id -nG` 含 docker、`docker run hello-world` 成功、Docker 29.9.3／Compose v5.7.0、`systemctl is-enabled docker`＝enabled
- [x] 2 自架 Supabase 跑起來（精簡服務，保留 db／auth／rest／realtime／kong／studio／meta），重開機後自動起來；閒置記憶體用量記下來——2026-11-06 主對話 SSH 核對：`docker compose ps` 7 個服務 healthy（閘道是新版預設 Envoy 不是 Kong，功能相同）、7 個容器 restart policy 皆 `unless-stopped`、`.env` 權限 600；本機打 `:8000/` 無帳密 401、`/auth/v1/health` 無金鑰 401。`down`→`up` 模擬重啟後仍 healthy（subagent 實跑）；真的重開 VM 要 sudo，未測（使用者 2026-11-09：先不測，接受風險；真的發生再處理）。記憶體：容器合計約 630 MiB，整機已用 1.3 GiB、可用 2.5 GiB；Postgres 17.6
- [x] 3 資料庫結構從雲端匯出重建：`bookings`（含 `attendees`）、GRANT、RLS 政策、`btree_gist`＋`bookings_no_overlap`、`supabase_realtime` publication；與雲端逐項比對一致——2026-11-06：VM 上用 db 容器的 `pg_dump`／`psql` 連雲端 Session pooler 唯讀匯出（`docs/ideas/vm-migration/scripts/export-cloud-schema.sh`，密碼由使用者在終端機輸入），照 dump 改寫 `scripts/rebuild-schema.sql` 在地端單一 transaction 套用成功；兩邊跑同一份 `scripts/inventory.sql` 後 diff，`bookings` 的欄位、約束、索引、觸發器、複寫識別、權限、RLS 與 4 條政策、`btree_gist`（在 public）、publication 成員全部相同，public 預設權限另查也相同。diff 只剩三處無關差異：版本 17.4／17.6、地端多 `pg_net`（自架預設）、雲端多 `supabase_realtime_messages_publication`（Realtime Broadcast 內部用；前端只用 `postgres_changes`，`index.html:4705`）。地端防撞實測（transaction 內、已 rollback、剩 0 筆）：重疊時段回 `23P01 bookings_no_overlap`，背靠背與不同會議室同時段可寫入。證據：`docs/ideas/vm-migration/evidence/2026-11-06-schema/`（雲端 dump、雲端與地端盤點）
- [x] 4 試搬資料：雲端匯出→地端匯入，總筆數一致，頭、尾、隨機各抽 1 筆內容一致——2026-11-09：先用 `scripts/dryrun-import.sh` 在地端假資料乾跑（3 筆含中文、逗號、引號、空與會者；匯入後「一致」；表非空再匯入、匯出前後核對值不同兩種情況都被拒；清回 0 筆）。再由使用者在終端機輸入密碼跑 `export-cloud-data.sh`（只讀雲端），匯出前後核對值相同；VM 上 `import-local-data.sh ~/migration/cloud-data-20261109-0859` 印「一致」。`verify-before／after／local.txt` 三檔 md5 皆 `8e5cb32a…`：總筆數 1761、日期範圍 2025-08-20 ~ 2028-08-17、全表雜湊 `e97dacae71f022385d97c8b9f166302b`，頭、尾、隨機 3 列全文相同。匯出檔含預約內容，只留在 VM（權限 700／600），不進 repo
- [ ] 5 內部網域與 HTTPS 憑證到位（IT），公司電腦與手機都信任
  - 2026-11-18 IT 改用公司的 nginx，裝在同一台 VM 上，負責網域與 HTTPS、整站轉給我們。原本我們的 `gama-site` 占 80 port，IT 的 nginx 起不來（當天 VM 實查：主機沒裝 nginx、80 被 `gama-site` 占用、443 空著）。使用者選「我們改 8080」，不砍容器：`deploy-site.sh` 改 `-p 8080:80`。IT 設好後要驗：https 網址無警告、雙分頁即時同步（WebSocket）、桌面通知、說明彈窗 curl 範例（Git Bash 的 curl 認不認公司 CA）、手機
  - 2026-11-18 IT 設好 `https://meeting.gamasys.com.tw/`，curl 實查：DNS 指向 IT 的 nginx `10.10.2.23`（nginx 1.24，不在我們的 VM 上），轉給 VM 8080。憑證是 Let's Encrypt 萬用憑證 `*.gamasys.com.tw`，公開 CA，Git Bash curl 不加 `-k` 也驗得過，到期日 2026-12-19（IT 續約）。頁面 200、版本 `4650f82`、REST 200。**沒過 2 項**：(1) WebSocket 經 IT 回 400（直連 `10.10.2.96:8080` 回 101，回應帶 `x-envoy` 表示請求到了 Supabase 但沒帶 Upgrade 標頭），即時同步與變動通知不會動；(2) `http://meeting.gamasys.com.tw/` 回 200，顯示的是另一個站「GAMA Technology」，沒轉 https——使用者 2026-11-18：只管新網址（https），http 不處理。(1) 使用者 2026-11-18：先這樣，接受新網址沒有即時同步（週表要重新整理才更新、變動通知不跳；防撞不受影響），暫不追 IT
  - 2026-11-09 網域到位：`http://meeting.gamasys.com.tw/` 公司 DNS 解析到 10.10.2.96，回應直接來自 VM 的 nginx（沒有 CDN）；HTTPS 443 還連不上。
    網頁與 API 改同網址（`scripts/nginx-site.conf`，commit「VM 網站與 API 走同一個網址」），Playwright 經網域實測：讀取成功、寫入一筆 `[CLAUDE-TEST]` 測試預約、即時同步收到該筆、刪除後剩 0 筆，所有請求只到 `meeting.gamasys.com.tw` 與 `cdn.jsdelivr.net`。剩 HTTPS。
- [x] 6 網站放 VM、指向地端 Supabase，測試網址可用；`npm test` 全過（mock 從 `index.html` 抽網址）——2026-11-09：測試網址 `http://10.10.2.96/`（VM 上 nginx 容器 `gama-site`，port 80，`unless-stopped`）。repo 的 `index.html` 不改、仍指雲端；`scripts/deploy-site.sh` 部署 HEAD 時才把 `SUPABASE_URL`／`SUPABASE_ANON_KEY` 換成地端（金鑰從 VM `.env` 讀），分頁標題與頁首加「【VM 測試站】」，任一替換沒剛好命中就停。opus 驗收 agent 用 Playwright 實測（DOM＋DB 級）：console 0 error；Supabase 請求 14 個全打 `10.10.2.96:8000`、supabase.co 0 個；Realtime 收到 INSERT／UPDATE／DELETE；週表 11/09–11/15 共 9 列＝DB 9 筆；UI 新增、改標題、刪除後 DB 一致；UI 重疊預約被擋；繞過前端 POST 重疊回 HTTP 400／23P01、背靠背 201；收尾 DB 1761 筆、全表雜湊與第 4 條相同、測試資料殘留 0。標題第一次驗沒過（`index.html:3457` 載入後用 i18n 蓋掉 `<title>`），改 deploy 腳本一併替換 `index.html:2806,3114` 的 `app.title` 後重驗，中英的分頁標題與 h1 都含字樣。`npm test` 91 passed。發現一個既有 M（23P01 提示被蓋掉），列進「未修的 M／L 清單」。未驗（屬第 5、7 條）：桌面通知（http 非安全連線，預期不能用）、雙分頁同時送出、Supabase 停掉時的錯誤、手機寬度
- [ ] 7 測試網址上跑完 README「切換後驗收清單」全部條目（含雙分頁防撞、Realtime、桌面通知、Supabase 停掉時顯示錯誤）——2026-11-09 進度：不需 HTTPS 的 8 項由 opus 驗收 agent（Playwright）實測全 PASS：雙分頁同時送出 ×3 每次 DB 只 1 筆（2 次由資料庫 23P01 擋、1 次前端擋）；Realtime 跨分頁新增／修改／刪除自動更新；斷線（`page.route` 擋 `:8000`，載入時與載入後）與真的 `docker stop supabase-rest`（503）都顯示錯誤、沒寫入、沒假裝成功，`start` 後 healthy、資料正常；一鍵複製（http 走 `execCommand` 備援）內容正確；節日月檢視正常、擋 jsdelivr 後會議仍可見可點開；中英切換後可新增；375×812 無整頁溢出、可新增刪除；示範影片 2 支與介紹頁都 200、影片實際播放。收尾 DB 1761 筆、雜湊不變、殘留 0。**剩**：桌面通知（等第 5 條 HTTPS；使用者 2026-11-09：IT 目前開不了 HTTPS，接受 http 期間桌面通知失效，不擋正式切換，也不請 IT 加瀏覽器政策）、真手機連公司 Wi-Fi（要使用者用手機開 `http://10.10.2.96/`）。另未測週期預約、從我的行事曆彈窗新增。新發現 2 條列進「未修的 M／L 清單」。同日改由 VM 提供 supabase-js（使用者裁定，見 README 測試站段）後重驗：unpkg 請求 0、擋掉 unpkg 仍可新增刪除、Realtime 收到事件、REST 計數 1761、殘留 0
- [x] 8 VM 部署方式落地（取代 push main 自動部署），實跑一次部署——2026-11-09：使用者選「push 後手動部署」：commit → push main → 本機跑 `bash docs/ideas/vm-migration/scripts/deploy-site.sh`（正式切換後加 `--prod`，不顯示測試站字樣）。腳本在 HEAD 不等於 origin/main 時停下、不連 VM（實跑：未 push 時印「先 push 再部署」、exit 1）；未知參數印用法。push 後實跑一次：VM `version.txt` 為 `b53eb6a`／`test`，與 origin/main 相同；supabase-js 由 VM 回 200、API 讀取 200、CORS 放行。退回上一版的做法寫在 `docs/ideas/vm-migration/README.md`「部署方式」。`--prod` 模式只核對過程式碼，正式切換（第 9 條）時才實跑
- [x] 9 正式切換：舊站停寫→最後一次匯出匯入→筆數核對→開新站→舊網址轉址；雲端保留當備援——2026-11-18（主對話實跑）：11:17 切換前 VM 備份 `~/backups/20261118-111714`（1761 筆，舊試跑資料）。舊站轉址：commit fdd0742，`index.html` head 加 github.io → `https://meeting.gamasys.com.tw/` 的轉址，GitHub Pages 約 60 秒後生效，curl 確認。切換期間先 `docker stop gama-site` 停新站（新網址回 502），避免匯入前有人寫入 VM。雲端最後一次匯出：使用者輸入密碼跑 `export-cloud-data.sh`，輸出 VM `~/migration/cloud-data-20261118-1118`，匯出前後核對值相同；總筆數 1774、日期 2025-08-20 ~ 2028-08-17、全表雜湊 `d88f76393e3bd5dc8bd94c2ccc6f9beb`。地端清空（DELETE 1761）→ `import-local-data.sh` → 「一致」。`deploy-site.sh --prod`：版本 fdd0742／prod；標題 `Gama Meeting Room Booking System`、無「VM 測試站」字樣；REST 200；新網址筆數 1774。匯出後再查雲端：仍 1774 筆、最新建立時間 2026-11-18 01:58 UTC（匯出前），沒有漏網的新增（修改／刪除無法從筆數判斷）。n8n 兩支 workflow（`zJ1bKTt83XOfo8ZR`、`97VhYXZVdVaZvNgv`）已用 API 停用（未刪），使用者 2026-11-18 決定「切換後停用」；之後要恢復需改成 VM 主動推給 n8n webhook（VM→n8n 已實測可通）。即時同步（WebSocket）經 IT nginx 回 400，使用者已接受（第 5 條）。雲端 Supabase 保留當備援，暫不停用
- [x] 10 備份：每天自動匯出＋實際還原演練一次——2026-11-09：VM `gama` 的 crontab 每天 02:30 跑 `~/ops/backup-db.sh`（repo `scripts/backup-db.sh`），備份到 VM `~/backups/YYYYMMDD-HHMMSS/`（pg_dump 自訂格式含結構、權限、RLS 與資料，約 80 KB），紀錄寫 `~/backups/backup.log`。只留最新 7 份（使用者 2026-11-09），新備份成功並核對過才刪最舊的。實測：連跑 9 次剩 7 份、刪掉最舊 2 份；故意讓備份失敗（容器名錯）時 7 份一份都沒少、沒殘留暫存資料夾；用排程同樣的精簡環境（`env -i`，PATH 只有 `/usr/bin:/bin`）跑一次成功。還原演練 `scripts/restore-drill.sh`：還原到暫存資料庫 `restore_drill`，與備份當下核對值「資料一致」（1761 筆、全表雜湊 `e97dacae…` 同第 4 條），`bookings_no_overlap` 約束 1、RLS 啟用、政策 4 條、anon 權限都在，演練完暫存庫已刪。備份只在 VM 本機：VM 整台壞掉會一起沒有，之後 IT 給公司內存放位置再加一份複製（見待決）。第一次真正由排程觸發是 2026-11-10 02:30，下次接手看一眼 `backup.log`
- [ ] 11 正本同步：`CLAUDE.md`（部署、Supabase 段）、`SPEC.md`、`docs/使用情境.md`——2026-11-09 進度：已確定的部署與備份做法寫進 `CLAUDE.md`「VM 部署」與「地端自架 Supabase 與每日備份」，`SPEC.md` 索引加這兩節與 README，README 的部署、備份步驟改指向 `CLAUDE.md`（不留兩份）。2026-11-18 切換後已同步：`docs/使用情境.md` 第 2、5 行；`CLAUDE.md` 部署表（VM 為正式站、GitHub Pages 只剩轉址）、「VM 部署」第 1 步、地端 Supabase 節開頭、「驗證等級」的「誰用、錯了的代價」行；`SPEC.md` 索引；README 補一句已切換。**剩**：「Claude 無法直接下 DDL」對地端庫要不要改（Claude 有 VM 金鑰、可 `docker exec`），使用者 2026-12-23 已定（D-6：只限新增），`CLAUDE.md` 已改；第 5、7 條未完成前本條不打勾

### W-1222-slot-taken：搶訂失敗的訊息與測試用假後端（2026-12-22 開；L2，使用者 2026-12-22 各專案方案掃描 MTG-13 選「做」並指示把不需要他決定的部分直接做完；分支 main；規則 `docs/預約規則.md`，AI 定）

**目標**：同事訂會議室時剛好被別人先訂走，他要馬上知道是「被訂走」而不是「網路有問題」，並且看得到對方那筆、不用重填。

**驗收條件**：
- [x] 1 被訂走只顯示一則訊息、不提網路；週表翻到那一週、看得到對方那筆；表單還在——驗收第 1 輪 FAIL（週表停在別週）→ 已修；`tests/unit/booking-flow.spec.mjs` 範例第 1、2、13 列
- [x] 2 斷線或伺服器錯誤時說連線問題、不疊兩則；寫入後重抓失敗不蓋掉結果——驗收 FAIL → 已修；範例第 5、14、15 列
- [x] 3 重抓失敗或沒回應（最多 3 秒）仍只有一則並請重新整理——驗收 PASS；範例第 7、10 列
- [x] 4 一次訂多天部分成功時分清楚原因——驗收 PASS；範例第 12 列
- [x] 5 側欄與行事曆視窗一致；手機寬度看得到訊息；連線類失敗可直接重試、被訂走才要改欄位——驗收 FAIL → 第 1、2 批已修；範例第 16、18、19 列
- [x] 6 修改、刪除既有預約行為不變——驗收 PASS（新舊版各跑一次比對）
- [x] 7 假後端照正式約束判斷撞期，能演斷線、伺服器錯誤、沒回應、兩人同時——驗收 PASS；`tests/unit/mock-guard.spec.mjs`
- [x] 8 查空檔與寫入各 15 秒逾時；寫入逾時說「不確定有沒有訂成」、停止送剩下的日期——第 2 批；範例第 21～23 列
- [x] 9 第 2 批修正（R2-1～R2-4 與返回鍵）經再審——使用者 2026-12-23 同意併入 W-1223-skip-conflict 的驗收，PASS（範例 17～24）
- [ ] 10 真手機（Android Chrome 返回鍵、iOS）驗——未做
- [x] 11 部署到 VM——2026-12-24 00:05，版本 f4c5895

**審查輪數**：驗收（acceptance-tester，opus）1 輪 H0／M5／L1／既有 1，M 全修；再審（code-reviewer，opus）1 輪 H0／M4，第 2 批已修、未經再審。
**未修**：既有——修改預約的三處在 1 秒後重載失敗時仍會用「載入失敗」蓋掉結果；送出後連線才斷仍說「沒有寫入成功」（其實可能已寫入）；一次訂很多天、每筆都慢時處理中沒有總時間上限；結果視窗的「複製／分享」會把「請重新整理頁面」一起帶出去。
**與舊規格的出入**：`docs/ideas/my-calendar/README.md` 第 9 條「所有彈窗都能用 Esc、點外面、返回鍵、× 關閉」——送出處理中只有返回鍵關得掉（最多 15 秒），使用者 2026-12-23 已同意（D-9），README 已補。
**量測**：推薦 L2（命中觸發）→核准 L2｜實作約 30 分＋修正約 26 分＋第 2 批約 21 分｜驗證：停損時間未量｜finding 11／9（驗收 M1～M5、再審 R2-1～R2-3 改變行為；R2-4 補測試；L1 是文件）｜抓到來源：瀏覽器 3／審查 8。

## 構想（未決）

- 系統搬到內部 VM 架設，Supabase 一起地端化：已開工作項 W-1106-vm-migration（見上方「進行中工作項」；決策紀錄 D-3、D-4）
- 從月到半小時的縮放檢視（月總覽、日網格、從空檔帶入表單）：[docs/ideas/scale-zoom-views/](docs/ideas/scale-zoom-views/README.md)（2026-09-27，來自介紹短片）
- 預約時寄 Outlook 會議邀請給與會者（暱稱對信箱、後端代寄、修改／取消同步；已定採系統信箱代寄，先搬內部 VM 再做、後端放 VM，見決策紀錄 D-2）：[docs/ideas/email-invite/](docs/ideas/email-invite/README.md)（2026-11-02，來自同事建議）

## 未修的 M／L 清單

### 2026-12-25 重核總表（散在本檔與封存的舊項目，假後端逐條實跑；原 29 條，W-1225-fix5 修掉 5、新增 4：仍存在 24、已消失 3、查不出 1）

這張表是現況，做或不做由使用者一次決定（見「待決」W-1225）；下方與封存裡的是當時的原文。行號是 2026-12-25 的 `index.html`；「L2」＝要改到 L2 觸發函式。

| 編號 | 同事會碰到什麼 | 狀態 | 位置或證據 | 大小 |
|---|---|---|---|---|
| A1 | 資料服務停掉時，錯誤跳出前週表整週空白、沒有載入中 | 仍存在 | `testConnection`（:4952） | 小 |
| A2 | 手機月檢視「聖誕節」折成 4 行 | 已修（W-1225-fix5，2026-12-25，未部署） | `.mycal-holiday`（:2152） | 小 |
| E1 | 月檢視英文節日名跑出格子（375 寬最明顯，768 寬也有）；2026-12-25 新發現 | 已修（W-1225-fix5，2026-12-25，未部署） | `npm run check:holiday-layout` | 小 |
| A3 | 跨年節日的測試斷言太弱（同事碰不到） | 仍存在 | `tests/unit/mycal-holiday.spec.mjs:36` | 小 |
| A4 | 填表時切中英文，週期期間跳回預設（52→12） | 仍存在 | `updateRecurringPeriodOptions`（:5469） | 小 |
| A5 | 別人的異動蓋掉送出失敗的紅字 | 已消失 | 3fed98c 的 `mycalBookingError` | — |
| A6 | 用鍵盤可以把「選名字」視窗疊開兩層 | 仍存在 | `mycalOpenPicker`（:8757） | 小 |
| A7 | 側欄結果視窗按 Esc 關不掉，手機按返回鍵會離開系統 | 已修（W-1225-fix5，2026-12-25，未部署） | `showModal`（:8217）沒有 `pushState` | 中 |
| A8 | 月檢視用鍵盤在會議上按 Enter，進到日檢視而不是詳情 | 仍存在 | :9395 | 小 |
| A9 | 部分訂成時，黃色標記在視窗後面就播完 | 仍存在 | :9755 | 小 |
| A10 | 行事曆的部分訂成視窗少「頻率／期間」兩行 | 仍存在 | :9741 | 小 |
| A11 | 刪除成功但重繪出錯時誤報刪除失敗（沒找到自然發生的情況） | 仍存在 | `performDelete`（:6414） | 小・L2 |
| A12 | 自己刪除後畫面重繪兩次 | 已消失 | 8e8575a（:5012） | — |
| F7 | 主辦人不在名單內，會議不出現在任何人的日曆：`HH` 10 筆、`景涵` 1 筆，都是過去的（最後一場 2026-10-05） | 仍存在 | 2026-12-24 的本機備份 | 改資料 |
| B1 | 訂 52 週全失敗時訊息視窗關不掉 | 已消失 | 0032688 | — |
| B2 | 修改成功後重抓失敗，「載入失敗」蓋掉成功訊息 | 已修（W-1225-fix5，2026-12-25，未部署） | :7941、:8036 | 小・L2 |
| B3 | 送出後才斷線，其實訂到了卻說沒訂成 | 已修（W-1225-fix5，2026-12-25，未部署） | :3521 | 中・L2 |
| B4 | 一次訂很多天、每筆都慢時一直載入、不能取消 | 仍存在 | :7505 | 中 |
| B5 | 複製或分享結果，會帶出「請重新整理頁面」 | 仍存在 | `createModalActions`（:8184） | 小 |
| C1 | 部分訂成又斷線，沒說是連線問題 | 仍存在 | :7578 | 小 |
| C2 | 查空檔、認週期系列受單次筆數上限影響（VM 上限 1000） | 仍存在 | `checkRecurringConflicts` | 中・L2 |
| C3 | 開頁先收到空清單，下一輪把既有會議當新會議通知 | 仍存在 | 極少 | 小 |
| C4 | 換週一直沒回應時，畫面蓋著載入中、自動更新停住 | 仍存在 | `loadsInFlight` | 小 |
| C5 | 同一筆連改兩次、即時連線晚到時重複通知（正式站即時連線不通，現在遇不到） | 仍存在 | — | 中 |
| C6 | 刪除時斷線沒刪到，之後別人刪同一筆不通知 | 仍存在 | :8911 | 小 |
| C7 | 捲到下面看週表，上方多出會議時畫面被往下推 | 仍存在 | — | 中 |
| C8 | 通知示範片片尾說「Know the moment…」，實際約 1 分鐘內 | 仍存在 | `docs/videos/src/notifications/comp.html:465` | 小，要重新輸出影片 |
| D1 | 雲端備援庫可能沒有名單三張表，切回去時新瀏覽器不能訂 | 查不出 | 要在 Supabase 後台看 | 小 |
| D2 | 有舊「小會議室」預約的那天，日檢視有兩個 302 欄 | 仍存在 | — | 小 |
| B6 | 修改或刪除送出後才斷線，其實已改成／已刪掉，卻說失敗（整串說「全部更新失敗」）；2026-12-25 驗收發現 | 仍存在 | `updateSingleBooking()`、`updateSeriesBookings()`、`performDelete()` | 中・L2 |
| A13 | 「刪除整串」「選擇編輯範圍」「撞期」這幾個舊視窗開著時，手機按返回鍵仍會離開系統（讀程式碼判斷，沒實測） | 仍存在 | `recurringDeleteModal`、`editModeModal` 等沒進視窗堆疊 | 中 |
| B7 | 修改一場剛被別人刪掉的會議，畫面說修改成功，其實資料庫沒有這場（單筆實測，整串同寫法）；2026-12-25 再審發現 | 仍存在 | `updateSingleBooking()`、`updateSeriesBookings()` 沒看實際改到幾筆 | 小・L2 |
| A14 | 新增週期預約等結果時去動了表單，成功視窗的「期間」可能寫成 13 週而不是 3 個月；寫入的日期都對；2026-12-25 再審發現 | 仍存在 | `submitBooking()` 的 `recurringTypeValue` | 小・L2 |

另外發現一段走不到的程式：`confirmSeriesEditWithConflicts()`（:7153）沒有人呼叫，連帶 `updatePartialSeriesBookings()` 也用不到。

W-1106-vm-migration 驗收 6 的瀏覽器驗收（2026-11-09）發現的既有問題（正式站同一份程式碼，非遷移造成）：

- [x] （W-1222-slot-taken 已修，2026-12-22）M（既有，命中 L2 觸發 `saveBooking()`／`submitBooking()`）：側欄送出時若前端衝突檢查放行、被資料庫約束擋下（兩人同時送出的空窗），`index.html:4861` 先顯示 `error.slotTaken`「時段剛被預約」，回到呼叫端後 `index.html:7124` 立刻用 `error.allFailed`「請檢查網路或稍後再試」蓋掉，誤導使用者去查網路。資料沒寫入、沒假裝成功。重現：頁面裡把 `checkRecurringConflicts` 換成回傳空陣列後送出重疊預約（驗收 agent 腳本 `%TEMP%\w1106-verify\verify2.mjs`）。2026-11-09 驗收 7 的雙分頁同時送出 3 次裡重現 2 次，正式切換後最可能被同事回報。
- [ ] M（遷移相關）：地端 `supabase-rest` 停掉時，自架閘道（Envoy）約 5 秒才回 503；這 5 秒週表整週顯示空白列、沒有載入中提示，同事可能以為本週沒預約。5 秒後會跳「Connection Test Failed」，不會假裝成功。證物 `%TEMP%\w1106-verify\v7-C2b-reload-2s.png`、`v7-C2b-reload-5s.png`。
- [x] L（既有）：連不上資料庫時的錯誤文字太技術（列出「Table 'bookings' does not exist / RLS policy misconfigured / check your Supabase setup」給一般同事看）。——2026-11-09 L1 小修（使用者要求）：`index.html:2883,2963,3191,3271` 的 `modal.connFailed`／`error.dbConnect` 改成「連不到預約系統／目前讀不到預約資料，暫時無法查看或預約會議室。請稍後重新整理頁面再試；若一直出現，請聯絡 IT 或系統管理員。」，技術資訊縮成一行小字；`npm test` 91 passed。送出時連不上的「Conflict check failed: TypeError…」在 `checkRecurringConflicts()`（L2 觸發）裡，沒改。

「我的行事曆顯示節日」第 1 輪驗收（2026-10-07；無 H、無風險類 finding；24 組版面矩陣無整頁溢出或日期／節日／會議點重疊）：

- [ ] M：320px 寬（根字級 100%／200%）月檢視的 12/25「🎄聖誕節」近似單字直排，標籤約 57px 高、日期格約 107px；375px 也換行。定位 `index.html:2143-46,2363-67,8552`；[320px／200% 證物](C:/Users/ryanchen.GAMA/.codex/visualizations/2026/10/07/01a115ac-862b-7a80-8802-0a2a8cef28b6/mycal-holiday-320-200.png)。
- [ ] L：跨年政府節日測試 `tests/unit/mycal-holiday.spec.mjs:36` 使用 `toContainText('元旦')`，斷言較弱；後續可改為精確核對完整標籤。

（驗證節奏試行，CLAUDE.md「驗證節奏：分風險收工」延後的非風險類 M 級 finding 記在這裡）

「我的行事曆」第 1 輪審查（2026-09-27，報告 scratchpad `review-my-calendar-r1.md`，行號以該輪快照為準）：

- [ ] F7 舊資料主辦人有 `HH`、`景涵` 等不在名單內的值，這些會議不會出現在任何人的日曆（資料清理由使用者決定）

「我的行事曆」第 2 輪審查（2026-09-27，報告 scratchpad `review-my-calendar-r2.md`）：

- [ ] R2-8 彈窗（側欄與日曆都一樣，既有問題）開著時切語言，已選的週期持續期間被重設回預設值（例：52 → 12）
- [ ] L 級（不擋收工，記錄備查）：~~Realtime 事件會蓋掉日曆彈窗已顯示的錯誤提示~~（2026-12-25 已消失）；鍵盤操作可把選名字彈窗疊開兩次

「我的行事曆」R2 修正的風險類再審（2026-09-27，報告 scratchpad `review-my-calendar-r3-risk.md`，無風險類、無 H）：

- [ ] R3-2 共用的 showModal（側欄既有行為）不走 pushState，部分失敗視窗不能用返回鍵／Esc 關，返回鍵會離開頁面；要不要補由使用者決定
- [ ] 月檢視非 locked 格子裡的會議按鈕按 Enter 會被格子的 keydown 帶去日檢視，打不開詳情（本功能既有，無障礙）
- [ ] L 級：部分失敗時黃色落格在 modal 遮罩後播完；部分失敗 modal 比側欄少「頻率／期間」兩行；performDelete 裡重繪若丟例外會誤報刪除失敗；~~本機刪除後 Realtime 再重繪一次（動畫重播）~~（2026-12-25 已消失）
- （R3-1 游標停在失敗日期、看不到黃色落格：主對話已修，補測試 `tests/unit/booking-flow.spec.mjs`「第一次就失敗」，拔掉修正會紅）
- 單元測試第二輪修正（死代理防線、掃描改遞迴、防撞測試等待送出完成）的最後一輪風險類再審：使用者 2026-09-27 裁定跳過（「這只是個簡單的程式，不要搞這麼複雜」），未經再審；`npm run test:unit` 57 passed（2026-10-11 實跑為 74 passed：之後加了桌面通知測試 26a71a5；併入節日功能後為 79 passed）

使用者 2026-09-27 裁定本功能內處理、不延後（移到功能驗收條件）：F3 邊界月份少算、F4 日期無 min／max、F5 Realtime 不重繪日曆、F9 缺測試。
