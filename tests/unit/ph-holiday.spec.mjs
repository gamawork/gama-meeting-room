import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp, setMycalMe, openMycalTab, setMycalScale } from './support/app.mjs';

// 齒輪設定「顯示菲律賓節日」。固定時間是 2026-09-27，可瀏覽範圍到 2027-02。
const TW_2027 = [{ date: '20270101', description: '開國紀念日', isHoliday: true }];
const cdn = year => `https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`;
const routeTw = page => page.route(cdn(2027), route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TW_2027) }));

async function enablePh(page) {
  await page.click('#settingsBtn');
  await page.check('#showPhHolidays');
  await page.click('#settingsModal .mycal-x');
}
async function showWeek(page) {
  await page.evaluate(() => { currentWeekStart = new Date(2026, 11, 28); updateSchedule(); });
}
const dateCell = (page, mmdd) => page.locator('#scheduleBody .date-cell').filter({ hasText: mmdd });

test('齒輪開出設定彈窗，預設不勾、畫面沒有菲律賓節日；Esc 可關', async ({ page }) => {
  await gotoApp(page);
  await showWeek(page);
  await setMycalMe(page, 'Ryan');
  await page.click('#settingsBtn');
  await expect(page.getByLabel('Show Philippine holidays')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settingsModal')).toBeHidden();
  await expect(page.locator('#scheduleBody .holiday-tag-ph')).toHaveCount(0);
  await openMycalTab(page);
  await setMycalScale(page, 'month', '2026-12-30');
  await expect(page.locator('.mycal-day-cell[data-date="2026-12-30"] .mycal-holiday')).toHaveCount(0);
});

test('勾選後週表、月、週、日都附國旗顯示，同日台灣在前；取消就消失', async ({ page }) => {
  await routeTw(page);
  await gotoApp(page);
  await showWeek(page);
  await setMycalMe(page, 'Ryan');
  await enablePh(page);

  await expect(dateCell(page, '12/30').locator('.holiday-tag-ph')).toHaveText('Rizal Day');
  await expect(dateCell(page, '12/30').locator('.holiday-tag-ph svg.ph-flag')).toHaveCount(1);
  await expect(dateCell(page, '12/31').locator('.holiday-tag-ph')).toHaveText('Last Day of the Year');
  // 同日兩個節日：週表這格沿用台灣節日的中文名，菲律賓的跟介面語言（英文）
  await expect(dateCell(page, '01/01').locator('.holiday-tag')).toHaveText(['🎉元旦', "New Year's Day"]);

  await openMycalTab(page);
  const both = ["🎉New Year's Day", "New Year's Day"];
  await setMycalScale(page, 'month', '2027-01-01');
  const cell = page.locator('.mycal-day-cell[data-date="2027-01-01"]');
  await expect(cell.locator('.mycal-holiday')).toHaveText(both);
  await expect(cell.locator('.mycal-holiday').nth(1).locator('svg.ph-flag')).toHaveCount(1);
  await setMycalScale(page, 'week', '2027-01-01');
  await expect(page.locator('.mycal-tg-head[data-date="2027-01-01"] .mycal-holiday')).toHaveText(both);
  await setMycalScale(page, 'day', '2027-01-01');
  await expect(page.locator('#mycalViewTitle .mycal-holiday')).toHaveText(both);

  // 在行事曆頁籤取消勾選，當下就重繪
  await page.click('#settingsBtn');
  await page.uncheck('#showPhHolidays');
  await expect(page.locator('#mycalViewTitle .mycal-holiday')).toHaveText(["🎉New Year's Day"]);
  await expect(page.locator('#scheduleBody .holiday-tag-ph')).toHaveCount(0);
});

test('今日節日面板顯示菲律賓節日，跟中英文切換', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T02:00:00.000Z'));
  await gotoApp(page);
  const panel = page.locator('#todayHolidayPanel');
  await expect(panel).not.toContainText('Rizal Day');
  await enablePh(page);
  await expect(panel.locator('.th-name')).toHaveText(['Rizal Day']);
  await expect(panel.locator('svg.ph-flag')).toHaveCount(1);
  await page.evaluate(() => setLang('zh'));
  await expect(panel.locator('.th-name')).toHaveText(['黎剎紀念日']);
  await expect(page.locator('#scheduleBody .holiday-tag-ph').first()).toBeAttached();
});

test('中英文切換時週表與行事曆的菲律賓節日名稱跟著換', async ({ page }) => {
  await gotoApp(page);
  await showWeek(page);
  await setMycalMe(page, 'Ryan');
  await enablePh(page);
  await page.evaluate(() => setLang('zh'));
  await expect(dateCell(page, '12/30').locator('.holiday-tag-ph')).toHaveText('黎剎紀念日');
  await openMycalTab(page);
  await setMycalScale(page, 'month', '2026-12-30');
  const cell = page.locator('.mycal-day-cell[data-date="2026-12-30"] .mycal-holiday');
  await expect(cell).toHaveText('黎剎紀念日');
  await page.evaluate(() => setLang('en'));
  await expect(cell).toHaveText('Rizal Day');
});

test('重新整理後保留勾選；清掉 localStorage 回到不勾', async ({ page }) => {
  await gotoApp(page);
  await enablePh(page);
  await page.reload();
  await page.click('#settingsBtn');
  await expect(page.locator('#showPhHolidays')).toBeChecked();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click('#settingsBtn');
  await expect(page.locator('#showPhHolidays')).not.toBeChecked();
});

test('台灣節日 CDN 失敗時，菲律賓節日與會議照常顯示', async ({ page, mock }) => {
  mock.seed([{ id: 9301, date: '2027-01-01', start_time: '10:00', end_time: '11:00', room: '302', title: '照常顯示的會議', organizer: 'Ryan' }]);
  await gotoApp(page);
  await page.route(cdn(2027), route => route.abort());
  await showWeek(page);
  await setMycalMe(page, 'Ryan');
  await enablePh(page);
  await openMycalTab(page);
  await setMycalScale(page, 'day', '2027-01-01');
  await expect.poll(() => page.evaluate(() => holidayYearsLoaded[2027])).toBe('error');
  await expect(page.locator('#mycalViewTitle .mycal-holiday')).toHaveText(["New Year's Day"]);
  await expect(page.locator('.mycal-blk').filter({ hasText: '照常顯示的會議' })).toBeVisible();
  await expect(dateCell(page, '01/01').locator('.holiday-tag-ph')).toHaveText("New Year's Day");
});
