// GMR-02：修改預約撞到別人時段時的擋法（單筆／整串衝突視窗、不送 PATCH、系列衝突統計）。
// 只改標題的自身排除已由 lost-response.spec.mjs 第 48～50 列間接守住，這裡不重寫。
import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp, submitSidebar } from './support/app.mjs';

const FOUR = ['2026-10-14', '2026-10-21', '2026-10-28', '2026-11-04'];
const IDS = [500, 501, 502, 503];

const seriesRows = FOUR.map((date, i) => ({
  id: IDS[i],
  created_at: '2026-09-01T00:00:00Z',
  date,
  room: '302',
  start_time: '10:00:00',
  end_time: '11:00:00',
  title: '我的週會',
  organizer: 'Ray',
  attendees: null,
}));

async function prepareZh(page) {
  await gotoApp(page);
  await page.evaluate(() => setLang('zh'));
}

async function openEditAndChangeTime(page, mode, startTime, endTime) {
  await page.evaluate((editMode) => {
    const target = bookings.find(b => b.id === 500);
    if (editMode === 'series') {
      openEditForm(target, 'series', bookings.filter(b => b.title === '我的週會'));
    } else {
      openEditForm(target, 'single');
    }
  }, mode);
  await page.waitForFunction(() => isEditMode);
  await page.selectOption('#startTime', startTime);
  await page.selectOption('#endTime', endTime);
}

const patchRequests = (mock) => mock.requestLog.filter(r => r.method === 'PATCH');

test.describe('修改預約撞到別人時', () => {
  test('單筆改到別人時段 → 跳出 #editConflictModal、不送 PATCH、資料不變、仍在編輯', async ({ page, mock }) => {
    const other = {
      id: 600,
      created_at: '2026-09-02T00:00:00Z',
      date: '2026-10-14',
      room: '302',
      start_time: '11:00:00',
      end_time: '12:00:00',
      title: '別人的會',
      organizer: 'Amy',
      attendees: null,
    };
    mock.seed([seriesRows[0], other]);
    await prepareZh(page);
    await openEditAndChangeTime(page, 'single', '11:00', '12:00');
    await submitSidebar(page);

    const modal = page.locator('#editConflictModal');
    await expect(modal).toBeVisible();
    const message = page.locator('#editConflictMessage');
    await expect(message).toContainText('預約衝突');
    await expect(message).toContainText('2026-10-14');
    await expect(message).toContainText('11:00 - 12:00');
    await expect(message).toContainText('別人的會');
    await expect(message).toContainText('Amy');

    expect(patchRequests(mock)).toEqual([]);
    expect(mock.table.rows.find(r => r.id === 500)).toMatchObject({
      start_time: '10:00:00',
      end_time: '11:00:00',
    });
    expect(await page.evaluate(() => isEditMode)).toBe(true);

    await page.locator('#editConflictOptions .conflict-btn-cancel').click();
    await expect(modal).toBeHidden();
    expect(await page.evaluate(() => isEditMode)).toBe(true);
  });

  test('整串 4 場其中 1 場撞到別人 → 跳出 #seriesEditConflictModal、不送 PATCH、4 筆都不變', async ({ page, mock }) => {
    const other = {
      id: 600,
      created_at: '2026-09-02T00:00:00Z',
      date: '2026-10-21',
      room: '302',
      start_time: '14:00:00',
      end_time: '15:00:00',
      title: '別人的會',
      organizer: 'Amy',
      attendees: null,
    };
    mock.seed([...seriesRows, other]);
    await prepareZh(page);
    await openEditAndChangeTime(page, 'series', '14:00', '15:00');
    await submitSidebar(page);

    const modal = page.locator('#seriesEditConflictModal');
    await expect(modal).toBeVisible();
    const message = page.locator('#seriesConflictMessage');
    await expect(message).toContainText('系列編輯衝突');
    await expect(message).toContainText('共 4 個預約，其中 1 個產生衝突：');
    await expect(message).toContainText('2026-10-21');
    await expect(message).toContainText('別人的會');
    await expect(message).toContainText('14:00-15:00');
    await expect(message).not.toContainText('2026-10-14');
    await expect(message).not.toContainText('2026-10-28');
    await expect(message).not.toContainText('2026-11-04');

    expect(patchRequests(mock)).toEqual([]);
    for (const id of IDS) {
      expect(mock.table.rows.find(r => r.id === id)).toMatchObject({
        start_time: '10:00:00',
        end_time: '11:00:00',
      });
    }
    expect(await page.evaluate(() => isEditMode)).toBe(true);

    await page.locator('#seriesConflictOptions .conflict-btn-cancel').click();
    await expect(modal).toBeHidden();
    expect(await page.evaluate(() => isEditMode)).toBe(true);
  });

  test('checkSeriesEditConflicts（4 場撞 1 場）回傳正確統計與衝突清單', async ({ page, mock }) => {
    const other = {
      id: 600,
      created_at: '2026-09-02T00:00:00Z',
      date: '2026-10-21',
      room: '302',
      start_time: '14:00:00',
      end_time: '15:00:00',
      title: '別人的會',
      organizer: 'Amy',
      attendees: null,
    };
    mock.seed([...seriesRows, other]);
    await gotoApp(page);

    const stats = await page.evaluate(
      ({ ids, dates }) => checkSeriesEditConflicts(ids, dates, '302', '14:00', '15:00'),
      { ids: IDS, dates: FOUR }
    );

    expect(stats.totalDates).toBe(4);
    expect(stats.conflictDates).toBe(1);
    expect(stats.successDates).toBe(3);
    expect(stats.conflicts).toHaveLength(1);
    expect(stats.conflicts[0].date).toBe('2026-10-21');
    expect(stats.conflicts[0].booking.id).toBe(600);
  });
});
