# SPEC — Gama Meeting Room（索引）

> 本專案規格正本的索引：列出各子檔管什麼。規格內容留在各子檔，這裡不複述。
> 改了「系統做什麼」的改動，對應的子檔要在同一個 commit 更新（全域 `rules/judgment.md` R2 第 5 項；修 bug、重構、純樣式、產生物不算）。
> 進度、驗收清單、交接在 `TODO.md`，不在這裡。

| 子檔 | 管什麼 | 狀態 |
|---|---|---|
| `CLAUDE.md`「Supabase」「Realtime」「時段防撞（三層）」節 | 資料庫欄位（`bookings.attendees`）、`supabase_realtime` publication 前提、防撞三層合約與建立 SQL（`bookings_no_overlap`） | 現行，已套用到正式資料庫（見各節日期） |
| `CLAUDE.md`「部署」節 | GitHub Pages／Cloudflare 介紹頁的部署方式，以及系統依賴介紹頁影片與網址的合約（四個 `data-video`、`.help-launch-link`）；「VM 部署」小節：內部 VM 的手動部署（push 後跑 `deploy-site.sh`）與退回上一版、網頁與 API 同網址（nginx）、說明彈窗「串接 API」段只在 VM 版顯示的合約 | VM 為正式站（2026-11-18 起）；GitHub Pages 只剩轉址，Cloudflare 介紹頁現行 |
| `CLAUDE.md`「地端自架 Supabase 與每日備份」節 | VM 上自架 Supabase 的位置與連法、每日備份（02:30、留 7 份）、還原演練與正式還原做法 | 現行：2026-11-18 起為正式資料庫（雲端只當備援）；結構與約束的建立 SQL 以上方「Supabase」節為準 |
| `docs/ideas/vm-migration/README.md` | 搬內部 VM＋自架 Supabase 的規劃、VM 現況、安裝與試搬紀錄、切換後驗收清單（W-1106-vm-migration） | 進行中；部署與備份的做法以 `CLAUDE.md` 為正本 |
| `docs/使用情境.md` | 專案層使用情境（對象、環境、錯了的代價、全站必驗）與已完成功能的情境卡（目前有「我的行事曆顯示節日」：月／週／日顯示節日、不受只看我的／全部影響、CDN 失敗不影響會議） | 使用者確認 2026-10-07，現行 |
| `docs/預約規則.md` | 送出新預約後寫入什麼、顯示哪一則訊息（被別人訂走、斷線、部分訂成、重抓週表），含範例表；側欄與「我的行事曆」共用 | AI 定 2026-12-22（MTG-13）；第 11～20 條跳過撞到的日子 2026-12-23（MTG-06，D-5）；第 22～24 條送出後斷線、修改預約的結果、結果視窗怎麼關 2026-12-25（W-1225-fix5）；第 25～28 條修改、刪除的結果跟資料庫一致 2026-12-25（W-1225-edit-truth） |
| `docs/週表更新規則.md` | 開著的畫面多久跟上別人的異動、桌面通知何時跳，含範例表 | 做法使用者選定、條文 AI 定 2026-12-23（MTG-04） |
| `docs/名單與會議室.md` | 同事、分組、會議室三張資料表的規則與範例表；誰讀得到、離職與停用怎麼處理 | 條文 AI 定 2026-12-22（MTG-18）；2026-12-24 上線 |
| `docs/預約異動紀錄.md` | 修改、刪除預約時資料庫記下什麼、誰讀得到 | 條文 AI 定 2026-12-23（MTG-10） |
| `docs/ideas/my-calendar/README.md` | 「我的行事曆」頁籤規格：「做完長這樣才算對」17 條（含使用者 2026-09-27 追加的第 11、13–17 條）、正式版與樣稿差異；「節日與設定彈窗」節：齒輪設定與菲律賓節日（週表也適用）；樣稿 `mockup.html` | 方向使用者 2026-09-27 確認，正式版已上線（4774435、26a71a5） |
| `docs/ideas/scale-zoom-views/README.md` | 月→日縮放檢視的構想與 5 張畫面（來自介紹短片，不是規格） | 構想，未決定要做；「我的行事曆」已實作其中一部分 |
| `tests/unit/logic.spec.mjs` | 例表：`checkRecurringConflicts`（防撞第 1 層，半開區間）、`generateRecurringDates`、`mycalIsMine` 的輸入 → 預期值 | 預期值取自現行輸出，不是使用者給的範例表；未標「已核准」 |
| `TESTING.md` | 測試怎麼跑、資料庫安全、單元測試防線與已驗證的變異（測試文件，不是產品規格） | 現行 |
| `docs/videos/README.md` | 介紹短片原始檔與重新渲染方式（製作文件，不是產品規格） | 現行 |
| `決策紀錄.md` | 使用者裁定與取消項索引（D-1：2026-10-19 meeting-room UI 不做＝W-1011-calmenu-clip、W-0928-month-mine-first 不修；D-2 會議邀請信；D-3、D-4 搬內部 VM＋自架 Supabase；D-5 週期預約可跳過撞到的日期；D-6 地端建表由 Claude 執行；D-7 週表自動更新；D-8 備份第二份放公司電腦；D-9 送出處理中不能關視窗） | 現行；使用者 2026-09-27 的裁定仍寫在 `TODO.md` 的 W-0927-my-calendar 與「未修的 M／L 清單」末段，歸檔 W-0927-my-calendar 時搬入 |

文件互相矛盾時，實際程式碼最高（judgment R9）。
