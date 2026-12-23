// 預約內容是任何人都能寫的字，放進網頁一律當文字，不能變成標籤或程式碼。
import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp, openMycalTab, setMycalMe } from './support/app.mjs';

const attack = field => `"><img src=x onerror="window.__ran=(window.__ran||[]).concat('${field}')">`;
const booking = over => ({
  id: 'b1', created_at: '2026-09-01T00:00:00Z', date: '2026-09-28', room: '302', start_time: '10:00:00', end_time: '11:00:00',
  title: '產品週會', organizer: 'Ray', attendees: null, ...over,
});
const injected = page => page.evaluate(() => ({ ran: window.__ran || [], images: document.querySelectorAll('img[src="x"]').length }));

async function showWeek(page) {
  await gotoApp(page);
  await page.evaluate(() => mycalJumpTableToWeek('2026-09-28'));
}

test('預約欄位含標籤與程式碼：週表、詳情、我的行事曆月週日都只顯示文字', async ({ page, mock }) => {
  mock.seed([booking({ title: attack('title'), organizer: attack('organizer'), attendees: `Ray, ${attack('attendees')}`, room: attack('room') })]);
  await showWeek(page);
  expect(await injected(page), '週表').toEqual({ ran: [], images: 0 });
  await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(attack('title'));

  await page.locator('#scheduleBody .meeting-cell').click();
  await expect(page.locator('#modalMessage')).toContainText(attack('title'));
  expect(await injected(page), '詳情').toEqual({ ran: [], images: 0 });
  await page.locator('#bookingModal .modal-buttons .btn').click();

  await setMycalMe(page, 'Ray');
  await openMycalTab(page);
  for (const scale of ['month', 'week', 'day']) {
    await page.evaluate(s => { mycalState.scale = s; mycalState.cursor = new Date(2026, 8, 28); mycalRender(); }, scale);
    expect(await injected(page), `我的行事曆 ${scale}`).toEqual({ ran: [], images: 0 });
  }
});

for (const title of ["Ryan's 1on1", 'A\\', "');window.__ran=['title'];('"]) {
  test(`會議名稱是 ${title}：點週表看得到詳情`, async ({ page, mock }) => {
    mock.seed([booking({ title, attendees: "Ray, O'Neil" })]);
    await showWeek(page);
    await page.locator('#scheduleBody .meeting-cell').click();
    await expect(page.locator('#modalMessage')).toContainText(title);
    await expect(page.locator('#modalMessage')).toContainText('10:00-11:00');
    await expect(page.locator('#modalMessage')).toContainText("O'Neil");
    expect((await injected(page)).ran).toEqual([]);
  });
}
