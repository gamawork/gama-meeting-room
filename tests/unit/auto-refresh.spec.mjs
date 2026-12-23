// 週表自動更新（MTG-04）：規則與範例表在 docs/週表更新規則.md，「第 N 列」編號相同。
// 時間用 Playwright 的時鐘推進，不真的等 60 秒。
import { test, expect } from './support/mock-supabase.mjs';
import {
  gotoApp, openMycalTab, openMycalBookingPopup, fillMycalBookingTitle, submitMycalBooking,
  setMycalScale, fillSidebarBasics, submitSidebar,
} from './support/app.mjs';

const NOW = '2026-10-12T00:00:00.000Z'; // 台北 10/12（一）08:00，週表一開頁就是 A 那一週
const MIN = 60_000;
const DATE = '2026-10-14';

const row = (over = {}) => ({
  id: 1, date: DATE, room: '302', start_time: '10:00:00', end_time: '11:00:00', title: 'A', organizer: 'Angus', attendees: 'Ray', ...over,
});
const A = row();
const B = row({ id: 2, start_time: '15:00:00', end_time: '16:00:00', title: 'B' });
const C = row({ id: 3, room: '301', title: 'C', attendees: 'Casey' });
/** 跟 Ray 無關、從頭到尾都在：刪掉 A 之後清單才不會是空的（空清單另有規則 9）。 */
const KEEP = row({ id: 9, date: '2026-10-16', room: '301', title: '別組例會', attendees: 'Casey' });

/** 開頁：Ray、中文、桌面通知已開。回傳「整批重抓」送出的次數怎麼數。 */
async function open(page, mock, { rows = [A, KEEP], now = NOW, goto = gotoApp } = {}) {
  await page.clock.install({ time: new Date(now) });
  await page.addInitScript(() => {
    window.__notified = [];
    window.Notification = class {
      static permission = 'granted';
      static requestPermission() { return Promise.resolve('granted'); }
      constructor(title, { tag }) { window.__notified.push(tag); }
      close() {}
    };
    localStorage.setItem('gama_my_name', 'Ray');
    localStorage.setItem('gama_notify', 'on');
    localStorage.setItem('gama_lang', 'zh');
  });
  mock.seed(rows);
  let loads = 0;
  // 週期偵測的查詢也有 order，只有 loadBookings() 會再照 start_time 排
  page.on('request', r => { if (r.method() === 'GET' && decodeURIComponent(r.url()).includes('start_time.asc')) loads++; });
  await goto(page);
  return { loads: () => loads };
}

/** 推進頁面時鐘。分段走，讓即時連線每 30 秒一次的心跳來得及收到回應。 */
async function advance(page, ms) {
  for (let left = ms; left > 0; left -= 20_000) await page.clock.runFor(Math.min(left, 20_000));
}
/** 推進到下一輪（預設 60 秒），等到真的多抓一次而且處理完。不能推過頭 15 秒，不然會變成在測逾時。 */
async function nextRound(page, app, ms = MIN) {
  const before = app.loads();
  await advance(page, ms);
  await expect.poll(app.loads, { message: '過 60 秒應該重抓一次' }).toBe(before + 1);
  await loadsDone(page);
}
const loadsDone = page => page.waitForFunction(() => loadsInFlight === 0);
const table = page => page.evaluate(() => [...document.querySelectorAll('#scheduleBody tr')]
  .filter(tr => tr.querySelector('.meeting-title'))
  .map(tr => `${tr.querySelector('.meeting-title').textContent} ${tr.querySelector('.time-cell').textContent}`));
/** 跳過的通知，依序列出種類與編號，例：'insert-2'。 */
const notified = page => page.evaluate(() => window.__notified.map(tag => tag.replace('mycal-notify-', '')));
const setRow = (mock, id, patch) => { mock.table.rows = mock.table.rows.map(r => (r.id === id ? { ...r, ...patch } : r)); };
const addRow = (mock, r) => { mock.table.rows.push({ ...r }); };
const dropRow = (mock, id) => { mock.table.rows = mock.table.rows.filter(r => r.id !== id); };
function gate() {
  let open;
  const wait = new Promise(res => { open = res; });
  return { wait, open };
}
const A_ROW = 'A 10:00-11:00';
const B_ROW = 'B 15:00-16:00';
const KEEP_ROW = '別組例會 10:00-11:00';

test.describe('diffBookings（純函式，表格測試）', () => {
  const b = (id, over = {}) => ({ id, date: '2026-10-14', room: '302', startTime: '10:00:00', endTime: '11:00:00', title: 'T', organizer: 'Angus', attendees: 'Ray', ...over });
  const R1 = { start: '2026-09-01', end: '2027-02-28' };
  const R2 = { start: '2026-09-08', end: '2027-03-07' }; // 往後移一週
  const cases = [
    { name: '完全相同', before: [b(1), b(2)], after: [b(1), b(2)], expected: [] },
    { name: '只有順序不同', before: [b(1), b(2)], after: [b(2), b(1)], expected: [] },
    { name: '兩邊都空', before: [], after: [], expected: [] },
    { name: '新增', before: [b(1)], after: [b(1), b(2)], expected: ['insert 2'] },
    { name: '取消', before: [b(1), b(2)], after: [b(2)], expected: ['delete 1'] },
    ...Object.entries({ date: '2026-10-15', room: '301', startTime: '09:00:00', endTime: '12:00:00', title: 'X', organizer: 'Casey', attendees: '' })
      .map(([field, value]) => ({ name: `修改 ${field}`, before: [b(1)], after: [b(1, { [field]: value })], expected: ['update 1'] })),
    { name: '三種同時', before: [b(1), b(2)], after: [b(2, { room: '301' }), b(3)], expected: ['delete 1', 'insert 3', 'update 2'] },
    { name: '範圍後移：剛進範圍的不算新增', before: [], after: [b(1, { date: '2027-03-01' })], ranges: [R1, R2], expected: [] },
    { name: '範圍後移：剛離開範圍的不算取消', before: [b(1, { date: '2026-09-07' })], after: [], ranges: [R1, R2], expected: [] },
    { name: '範圍後移：舊範圍最後一天多一筆，算新增', before: [], after: [b(1, { date: '2027-02-28' })], ranges: [R1, R2], expected: ['insert 1'] },
    { name: '範圍後移：新範圍第一天少一筆，算取消', before: [b(1, { date: '2026-09-08' })], after: [], ranges: [R1, R2], expected: ['delete 1'] },
    { name: '範圍後移：從快離開的日子改到剛進來的日子，算修改', before: [b(1, { date: '2026-09-07' })], after: [b(1, { date: '2027-03-01' })], ranges: [R1, R2], expected: ['update 1'] },
  ];
  test('新增、修改、取消，跨週時只比兩次範圍重疊的部分', async ({ page }) => {
    await gotoApp(page);
    for (const c of cases) {
      const changes = await page.evaluate(({ before, after, ranges }) => diffBookings(before, after, ...ranges), { ranges: [R1, R1], ...c });
      expect.soft(changes.map(x => `${x.kind} ${(x.after || x.before).id}`).sort(), c.name).toEqual(c.expected);
      for (const x of changes) {
        expect.soft(x.before, c.name).toEqual(c.before.find(o => o.id === (x.after || x.before).id) ?? null);
        expect.soft(x.after, c.name).toEqual(c.after.find(o => o.id === (x.after || x.before).id) ?? null);
      }
    }
  });
});

test.describe('別人的異動', () => {
  test('第 1 列：別人新增 B（有 Ray）→ 60 秒後週表出現 B、新增通知 1 則；開頁載入不通知', async ({ page, mock }) => {
    const app = await open(page, mock);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
    addRow(mock, B);
    await advance(page, MIN - 10_000);
    expect(app.loads()).toBe(1); // 還沒到時間
    expect(await notified(page)).toEqual([]);
    await nextRound(page, app, 10_000);
    expect(await table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual(['insert-2']);
  });

  test('第 2 列：別人把 A 改到 14:00 → 週表換成 14:00、更改通知 1 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    setRow(mock, 1, { start_time: '14:00:00', end_time: '15:00:00' });
    await nextRound(page, app);
    expect(await table(page)).toEqual(['A 14:00-15:00', KEEP_ROW]);
    expect(await notified(page)).toEqual(['update-1']);
  });

  test('第 3 列：別人刪掉 A → 週表沒有 A、取消通知 1 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    dropRow(mock, 1);
    await nextRound(page, app);
    expect(await table(page)).toEqual([KEEP_ROW]);
    expect(await notified(page)).toEqual(['delete-1']);
  });

  test('第 4 列：別人新增跟 Ray 無關的 C → 週表出現 C、0 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    addRow(mock, C);
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, 'C 10:00-11:00', KEEP_ROW]);
    expect(await notified(page)).toEqual([]);
  });

  test('第 5 列：沒有異動 → 週表與我的行事曆的畫面節點都不變、不顯示載入中、0 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    await openMycalTab(page);
    await page.evaluate(() => {
      window.__nodes = [document.querySelector('#scheduleBody tr'), document.querySelector('#mycalView').firstElementChild];
      window.__loadingShown = 0;
      new MutationObserver(() => { window.__loadingShown++; }).observe(document.getElementById('loadingOverlay'), { attributes: true });
    });
    await nextRound(page, app);
    await nextRound(page, app); // 每一輪都會再排下一輪
    expect(await page.evaluate(() => window.__nodes.map(n => n.isConnected))).toEqual([true, true]);
    expect(await page.evaluate(() => window.__loadingShown)).toBe(0);
    expect(await notified(page)).toEqual([]);
  });

  test('第 6 列：切走 30 秒再切回 → 馬上抓；3 秒前剛抓過 → 不抓', async ({ page, mock }) => {
    const app = await open(page, mock);
    const setHidden = hidden => page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    addRow(mock, B);
    await setHidden(true);
    await page.clock.runFor(30_000);
    expect(app.loads()).toBe(1); // 切走的那一下不抓
    await setHidden(false);
    await expect.poll(app.loads).toBe(2);
    await loadsDone(page);
    expect(await table(page)).toContain(B_ROW);

    await setHidden(true);
    await page.clock.runFor(3_000);
    await setHidden(false);
    await page.clock.runFor(30_000);
    expect(app.loads()).toBe(2);
    await setHidden(true); // 背景分頁到時間照抓
    await nextRound(page, app);
  });

  test('第 14 列：開頁時載入失敗、手上沒有資料 → 下一輪抓到就出現、0 則', async ({ page, mock }) => {
    mock.failReads(kind => kind === 'load' && { serverError: true });
    const app = await open(page, mock);
    expect(await table(page)).toEqual([]);
    mock.failReads(null);
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual([]);
  });

  test('第 14 列：開頁時連線測試就失敗（還沒走到載入）→ 下一輪照樣抓到', async ({ page, mock }) => {
    mock.failReads(() => ({ offline: true }));
    const app = await open(page, mock, {
      goto: async p => { await p.goto('/index.html'); await expect(p.locator('#bookingModal')).toBeVisible(); },
    });
    expect(app.loads()).toBe(0);
    mock.failReads(null);
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual([]);
  });
});

test.describe('第 7 列：正在做的事不受影響', () => {
  test('側欄填到一半', async ({ page, mock }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    const app = await open(page, mock);
    await fillSidebarBasics(page, { title: '打到一半', room: '301', date: '2026-10-15', startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    await page.evaluate(() => window.scrollTo(0, 300));
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(0);
    await page.locator('#meetingTitle').evaluate(el => el.focus({ preventScroll: true }));

    addRow(mock, B);
    await nextRound(page, app);

    expect(await table(page)).toContain(B_ROW);
    await expect(page.locator('#meetingTitle')).toHaveValue('打到一半');
    await expect(page.locator('#meetingTitle')).toBeFocused();
    await expect(page.locator('#meetingRoom')).toHaveValue('301');
    await expect(page.locator('#meetingDate')).toHaveValue('2026-10-15');
    await expect(page.locator('#startTime')).toHaveValue('13:00');
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  });

  test('行事曆新增視窗填到一半：視窗、內容、底下時間格的捲動位置都在，底下出現 B', async ({ page, mock }) => {
    await page.setViewportSize({ width: 900, height: 500 });
    const app = await open(page, mock);
    await openMycalTab(page);
    await setMycalScale(page, 'week', DATE);
    const scroll = () => page.locator('#mycalView .mycal-tg-scroll').evaluate(el => [el.scrollTop, el.scrollLeft]);
    await page.locator('#mycalView .mycal-tg-scroll').evaluate(el => { el.scrollTop = 120; el.scrollLeft = 80; });
    const scrolled = await scroll();
    expect(Math.min(...scrolled)).toBeGreaterThan(0);
    await openMycalBookingPopup(page, { date: DATE, s: 900, e: 930, room: '302' });
    await fillMycalBookingTitle(page, '草稿');

    addRow(mock, B);
    await nextRound(page, app);

    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    await expect(page.locator('#mycalFTitle')).toHaveValue('草稿');
    await expect(page.locator('#mycalFTitle')).toBeFocused();
    await expect(page.locator('#mycalFRoom')).toHaveValue('302');
    await expect(page.locator('#mycalView .mycal-blk[data-id="2"]')).toBeVisible();
    expect(await scroll()).toEqual(scrolled);
  });

  test('已顯示的送出失敗紅字還在', async ({ page, mock }) => {
    const app = await open(page, mock);
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: DATE, s: 780, e: 810, room: '302' });
    await fillMycalBookingTitle(page, '草稿');
    mock.allowInserts(() => ({ serverError: true }));
    await submitMycalBooking(page);
    await page.waitForFunction(() => isSubmitting === false);
    const hint = page.locator('#mycalFreeHint');
    await expect(hint).toContainText('請檢查網路連線');
    const shown = await hint.innerHTML();

    addRow(mock, B);
    await nextRound(page, app);
    await expect(page.locator('#mycalView .mycal-ev[data-id="2"]')).toHaveCount(1);
    expect(await hint.innerHTML()).toBe(shown);
  });
});

test.describe('第 8 列：自己的寫入處理中，時間到就跳過這一次', () => {
  const fillNew = page => fillSidebarBasics(page, { title: '我的', room: '301', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
  const cases = [
    { name: '新增', start: async (page, mock, held) => { mock.allowInserts(() => held); await fillNew(page); await submitSidebar(page); }, result: '我的 13:00-14:00' },
    {
      name: '修改',
      start: async (page, mock, held) => {
        mock.allowUpdates(() => held);
        await page.evaluate(() => editBooking(1));
        await expect(page.locator('#meetingTitle')).toHaveValue('A');
        await page.fill('#meetingTitle', '我改的');
        await submitSidebar(page);
      },
      result: '我改的 10:00-11:00',
    },
    { name: '刪除', start: async (page, mock, held) => { mock.allowDeletes(() => held); await page.evaluate(() => { performDelete([1]); }); }, gone: A_ROW },
  ];
  for (const { name, start, result, gone } of cases) {
    test(`${name}處理中不抓；結果出來後照常恢復`, async ({ page, mock }) => {
      const app = await open(page, mock);
      const hold = gate();
      const reached = page.waitForRequest(r => ['POST', 'PATCH', 'DELETE'].includes(r.method()));
      // 新增一筆最多等 15 秒就逾時，所以先推進到快到時間才送出，讓「時間到」落在處理中
      await page.clock.runFor(MIN - 8_000);
      await start(page, mock, hold);
      await reached;
      await page.clock.runFor(10_000);
      await page.waitForTimeout(200); // 真的有抓的話，請求這時已經送出
      expect(app.loads()).toBe(1);

      hold.open();
      await page.waitForFunction(() => isSubmitting === false && document.getElementById('loadingOverlay').style.display === 'none');
      await page.clock.runFor(2_000); // 修改後 1 秒重抓
      await loadsDone(page);
      addRow(mock, B);
      const before = app.loads();
      await advance(page, MIN);
      await expect.poll(app.loads).toBeGreaterThan(before);
      await loadsDone(page);
      const rows = await table(page);
      expect(rows).toContain(B_ROW);
      if (result) expect(rows).toContain(result);
      if (gone) expect(rows).not.toContain(gone);
      expect(await notified(page)).toEqual(['insert-2']); // 自己改的不通知，只有 B
    });
  }
});

test.describe('跟即時連線並存', () => {
  test('第 9 列：抓的途中即時連線先送來 B → B 不消失、不變兩筆、通知 1 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    await mock.realtime.waitUntilReady();
    const hold = gate();
    mock.failReads(kind => kind === 'load' && hold);
    await advance(page, MIN);
    await expect.poll(app.loads).toBe(2); // 這次抓到的是還沒有 B 的舊資料，扣住還沒回來
    mock.failReads(null);
    addRow(mock, B);
    await mock.realtime.sendChange({ type: 'INSERT', record: B });
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);

    hold.open();
    await loadsDone(page);
    expect(await table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
    expect(app.loads()).toBe(2); // 丟掉就好，不另外補抓
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual(['insert-2']);
  });

  test('規則 4：自己送出後的重抓途中，即時連線送來 B → 重抓一次最新的，B 跟自己那筆都在、不誤報取消', async ({ page, mock }) => {
    const app = await open(page, mock);
    await mock.realtime.waitUntilReady();
    mock.allowInserts();
    const hold = gate();
    mock.failReads(kind => kind === 'load' && hold);
    await fillSidebarBasics(page, { title: '我的', room: '301', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    await submitSidebar(page);
    await expect.poll(app.loads).toBe(2);
    mock.failReads(null);
    addRow(mock, B);
    await mock.realtime.sendChange({ type: 'INSERT', record: B });
    await expect.poll(() => table(page)).toContain(B_ROW);
    hold.open();
    await page.waitForFunction(() => isSubmitting === false);
    expect(await table(page)).toEqual([A_ROW, '我的 13:00-14:00', B_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual(['insert-2']);
  });

  test('規則 10：重抓先看到新增、修改、取消，即時連線才送來同樣三筆 → 各只通知一次', async ({ page, mock }) => {
    const D = row({ id: 4, date: '2026-10-15', title: 'D' });
    const app = await open(page, mock, { rows: [A, D, KEEP] });
    await mock.realtime.waitUntilReady();
    addRow(mock, B);
    setRow(mock, 1, { room: '301' });
    dropRow(mock, 4);
    await nextRound(page, app);
    const once = ['delete-4', 'insert-2', 'update-1'];
    expect((await notified(page)).sort()).toEqual(once);

    await mock.realtime.sendChange({ type: 'INSERT', record: B });
    await mock.realtime.sendChange({ type: 'UPDATE', record: { ...A, room: '301' }, old_record: { id: 1 } });
    await mock.realtime.sendChange({ type: 'DELETE', old_record: { id: 4 } });
    // 訊息依序處理：最後這筆出現時，前三筆一定處理完了
    await mock.realtime.sendChange({ type: 'INSERT', record: C });
    await expect.poll(() => table(page)).toContain('C 10:00-11:00');
    expect((await notified(page)).sort()).toEqual(once);
  });
});

test.describe('第 10 列：抓不到就保留原本畫面，恢復後照常', () => {
  const faults = {
    '斷線': { offline: true },
    '伺服器錯誤': { serverError: true },
    '超過 15 秒沒回應': { hang: true },
    '空清單': { empty: true },
  };
  for (const [name, fault] of Object.entries(faults)) {
    test(name, async ({ page, mock }) => {
      const app = await open(page, mock);
      addRow(mock, B);
      mock.failReads(kind => kind === 'load' && fault);
      const before = app.loads();
      await advance(page, MIN);
      await expect.poll(app.loads).toBe(before + 1);
      if (fault.hang) await page.clock.runFor(15_000);
      await loadsDone(page);
      expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
      await expect(page.locator('#bookingModal')).toBeHidden();
      await expect(page.locator('#loadingOverlay')).toBeHidden();
      expect(await notified(page)).toEqual([]);

      mock.failReads(null);
      await nextRound(page, app);
      expect(await table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
      expect(await notified(page)).toEqual(['insert-2']);
    });
  }
});

test.describe('自己改的不通知，別人的照通知', () => {
  const submitMine = async page => {
    await fillSidebarBasics(page, { title: '我的', room: '301', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    await submitSidebar(page);
    await page.waitForFunction(() => isSubmitting === false);
  };
  const MINE_ROW = '我的 13:00-14:00';

  test('第 11 列：自己新增、修改、刪除後的重抓與下一輪 → 0 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    mock.allowInserts();
    mock.allowUpdates();
    mock.allowDeletes();
    await submitMine(page);
    expect(await table(page)).toContain(MINE_ROW);
    await page.locator('#bookingModal .modal-buttons .btn').first().click();
    await nextRound(page, app);

    await page.evaluate(() => editBooking(1));
    await expect(page.locator('#meetingTitle')).toHaveValue('A');
    await page.selectOption('#meetingRoom', '301');
    await submitSidebar(page);
    await page.waitForFunction(() => isSubmitting === false);
    await page.clock.runFor(1_000); // 修改後 1 秒重抓
    await loadsDone(page);
    expect(await page.evaluate(() => bookings.find(b => b.id === 1).room)).toBe('301');
    await nextRound(page, app);

    await page.evaluate(() => performDelete([1]));
    expect(await table(page)).not.toContain(A_ROW);
    await nextRound(page, app);
    expect(await notified(page)).toEqual([]);
  });

  test('第 11 列：送出後那次重抓失敗，隔了超過 60 秒的下一輪才看到自己那筆 → 還是 0 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    mock.allowInserts();
    mock.failReads(kind => kind === 'load' && { serverError: true });
    await submitMine(page);
    await advance(page, MIN); // 這一輪也失敗
    await expect.poll(app.loads).toBe(3);
    await loadsDone(page);
    expect(await table(page)).not.toContain(MINE_ROW);
    mock.failReads(null);
    await nextRound(page, app);
    expect(await table(page)).toContain(MINE_ROW);
    expect(await notified(page)).toEqual([]);
  });

  test('第 11 列：寫入逾時但其實寫進去了（畫面說不確定）→ 重抓看到自己那筆，0 則', async ({ page, mock }) => {
    await open(page, mock);
    mock.allowInserts(([r]) => { mock.table.insert([r]); return { hang: true }; });
    await fillSidebarBasics(page, { title: '我的', room: '301', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    const posted = page.waitForRequest(r => r.method() === 'POST');
    await submitSidebar(page);
    await posted;
    await page.clock.runFor(15_000);
    await page.waitForFunction(() => isSubmitting === false);
    expect(await table(page)).toContain(MINE_ROW);
    expect(await notified(page)).toEqual([]);
  });

  test('第 12 列：自己送出後的重抓順便帶回別人新增的 B → 只有 B 通知 1 則', async ({ page, mock }) => {
    await open(page, mock);
    mock.allowInserts(() => { addRow(mock, B); });
    await submitMine(page);
    expect(await table(page)).toEqual([A_ROW, MINE_ROW, B_ROW, KEEP_ROW]);
    expect(await notified(page)).toEqual(['insert-2']);
  });
});

test('第 13 列：頁面開過週日午夜、查詢範圍往後移一週 → 進出範圍的預約 0 則，範圍內的異動照通知', async ({ page, mock }) => {
  // 2026-07-05（日）23:59：範圍 5/30～11/30；過午夜到 7/6（一）變成 6/1～12/3
  const leaving = row({ id: 5, date: '2026-05-31', title: '離開範圍' });
  const entering = row({ id: 6, date: '2026-12-02', title: '進入範圍' });
  const inside = row({ id: 7, date: '2026-07-08', title: '一直在' });
  const app = await open(page, mock, { rows: [leaving, inside, entering], now: '2026-07-05T15:59:00.000Z' });
  const ids = () => page.evaluate(() => bookings.map(b => b.id).sort());
  expect(await ids()).toEqual([5, 7]);
  await nextRound(page, app);
  await nextRound(page, app); // 第一輪可能還差幾毫秒才過午夜
  expect(await ids()).toEqual([6, 7]);
  expect(await notified(page)).toEqual([]);

  addRow(mock, row({ id: 8, date: '2026-07-09', title: '新的' }));
  await nextRound(page, app);
  expect(await notified(page)).toEqual(['insert-8']);
});
