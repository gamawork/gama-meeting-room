// 手動試玩：`npm run try` 開一個看得到的瀏覽器接假後端，自己點，不會寫到任何真的地方。
// 關掉瀏覽器視窗就結束，資料不保留。一般跑測試（npm test）時自動跳過。
// 時鐘固定在 2026-09-27；刪除預約沒有做進假後端，按了會顯示刪除失敗、結束時這條會標成失敗，屬正常。
import { test } from './support/mock-supabase.mjs';
import { gotoApp } from './support/app.mjs';

test('手動試玩（npm run try）', async ({ page, mock }) => {
  test.skip(process.env.npm_lifecycle_event !== 'try', '只在 npm run try 時開');
  test.setTimeout(0);
  mock.seed([
    { id: 1, date: '2026-09-28', room: '302', start_time: '10:00:00', end_time: '11:00:00', title: '產品週會', organizer: 'Ray', attendees: null },
    { id: 2, date: '2026-09-30', room: '301', start_time: '14:00:00', end_time: '15:00:00', title: '設計討論', organizer: 'Angus', attendees: 'Ray' },
  ]);
  mock.allowInserts();
  mock.allowUpdates();
  await gotoApp(page);
  await page.waitForEvent('close', { timeout: 0 });
});
