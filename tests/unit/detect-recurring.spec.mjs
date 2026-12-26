// GMR-01：detectRecurringBookings() 只認嚴格週期（7 天 weekly、14 天 biweekly、28–31 天 monthly）。
// 透過 page.evaluate 呼叫 index.html 內的真實函式本體，資料走假 Supabase。
import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp } from './support/app.mjs';

function makeRows(dates) {
  return dates.map((date, idx) => ({
    id: idx + 1,
    date,
    room: '302',
    start_time: '10:00:00',
    end_time: '11:00:00',
    title: '產品討論',
    organizer: 'Ray',
    attendees: null,
  }));
}

function targetOf(row) {
  return {
    id: row.id,
    date: row.date,
    room: row.room,
    startTime: row.start_time,
    endTime: row.end_time,
    title: row.title,
    organizer: row.organizer,
  };
}

test.describe('detectRecurringBookings（嚴格間隔判斷）', () => {
  const cases = [
    {
      name: '兩筆隔 72 天（10/01、12/12）不算週期',
      dates: ['2026-10-01', '2026-12-12'],
      expectRecurring: false,
    },
    {
      name: '三筆隔 14、15 天（10/01、10/15、10/30）不算週期',
      dates: ['2026-10-01', '2026-10-15', '2026-10-30'],
      expectRecurring: false,
    },
    {
      name: '三筆各隔 7 天（10/01、10/08、10/15）仍是 weekly',
      dates: ['2026-10-01', '2026-10-08', '2026-10-15'],
      expectRecurring: true,
      expectIntervalType: 'weekly',
    },
    {
      name: '三筆隔 30、31 天（10/01、10/31、12/01）仍是 monthly',
      dates: ['2026-10-01', '2026-10-31', '2026-12-01'],
      expectRecurring: true,
      expectIntervalType: 'monthly',
    },
  ];

  for (const c of cases) {
    test(c.name, async ({ page, mock }) => {
      const rows = makeRows(c.dates);
      mock.seed(rows);
      await gotoApp(page);

      const result = await page.evaluate(
        (target) => detectRecurringBookings(target),
        targetOf(rows[0])
      );

      expect(result.isRecurring).toBe(c.expectRecurring);
      if (c.expectRecurring) {
        expect(result.intervalType).toBe(c.expectIntervalType);
        expect(result.futureBookings.map((b) => b.date)).toEqual(c.dates);
      }
    });
  }
});
