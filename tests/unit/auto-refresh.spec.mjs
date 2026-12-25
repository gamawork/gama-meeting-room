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
    window.__notifiedText = [];
    window.Notification = class {
      static permission = 'granted';
      static requestPermission() { return Promise.resolve('granted'); }
      constructor(title, { tag, body }) { window.__notified.push(tag); window.__notifiedText.push(`${title} ${body}`); }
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

// ---------- L2 驗收後補的規則 12～16 ----------
/** 只算 loadBookings() 那一輪送出的查詢（含接著拿的後幾頁、用編號查的）。 */
const readsSince = (mock, from) => mock.requestLog.slice(from).filter(r => r.method === 'GET').length;
const idle = page => page.waitForFunction(() => isSubmitting === false && loadsInFlight === 0
  && document.getElementById('loadingOverlay').style.display !== 'flex');
/** 切回分頁：不等 60 秒就重抓。 */
const backToTab = async page => { await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await loadsDone(page); };
/** 從側欄把 A 改到 301，等到改完後 1 秒那次重抓也結束。 */
async function moveATo301(page) {
  await page.evaluate(() => editBooking(1));
  await expect(page.locator('#meetingTitle')).toHaveValue('A');
  await page.selectOption('#meetingRoom', '301');
  await submitSidebar(page);
  await idle(page);
  await page.clock.runFor(1_000);
  await idle(page);
}

test.describe('規則 12：清單裡不見的會議，先用編號查一次', () => {
  const FAR = '2027-05-12'; // 查詢範圍只到 2027-03-31

  test('第 15 列：別人把 A 改到查詢範圍外、詳情開著 → 更改通知 1 則寫新日期，不說取消、不說已刪除', async ({ page, mock }) => {
    const app = await open(page, mock);
    await openMycalTab(page);
    await page.evaluate(() => mycalOpenDetail(1));
    setRow(mock, 1, { date: FAR });
    await nextRound(page, app);

    const check = async () => {
      expect(await notified(page)).toEqual(['update-1']);
      expect((await page.evaluate(() => window.__notifiedText))[0]).toContain('5/12');
      await expect(page.locator('#mycalDetailModal')).toBeVisible();
      await expect(page.locator('#mycalDetailBody')).toContainText('5/12');
      await expect(page.locator('#mycalToast')).toBeHidden();
      expect(await table(page)).toEqual([KEEP_ROW]);
    };
    await check();
    await nextRound(page, app); // 詳情還開著：之後每一輪也不能說它被刪了
    await check();
    await page.locator('#mycalDetailModal [data-close]').first().click();
    await nextRound(page, app);
    expect(await notified(page)).toEqual(['update-1']);
    await expect(page.locator('#mycalToast')).toBeHidden();
  });

  test('詳情開著、真的被取消 → 照樣關掉並提示已刪除，取消通知 1 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    await openMycalTab(page);
    await page.evaluate(() => mycalOpenDetail(1));
    dropRow(mock, 1);
    await nextRound(page, app);
    await expect(page.locator('#mycalDetailModal')).toBeHidden();
    await expect(page.locator('#mycalToast')).toHaveText('這筆預約已被刪除。');
    expect(await notified(page)).toEqual(['delete-1']);
  });

  for (const [name, fault] of Object.entries({ '斷線': { offline: true }, '伺服器錯誤': { serverError: true }, '超過 15 秒沒回應': { hang: true } })) {
    test(`第 16 列：用編號查的那次${name} → 畫面不變、0 則；下一輪成功後通知 1 則`, async ({ page, mock }) => {
      const app = await open(page, mock);
      setRow(mock, 1, { date: FAR });
      addRow(mock, B);
      let asked = 0;
      mock.failReads(kind => kind === 'byId' && (asked++, fault));
      await advance(page, MIN);
      await expect.poll(() => asked).toBe(1);
      if (fault.hang) await page.clock.runFor(15_000);
      await loadsDone(page);
      expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
      expect(await notified(page)).toEqual([]);
      await expect(page.locator('#bookingModal')).toBeHidden();

      mock.failReads(null);
      await nextRound(page, app);
      expect(await table(page)).toEqual([B_ROW, KEEP_ROW]);
      expect((await notified(page)).sort()).toEqual(['insert-2', 'update-1']);
    });
  }

  test('用編號查的途中自己刪了另一筆 → 這次結果丟掉，刪掉的不會跑回來', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [A, B, KEEP] });
    mock.allowDeletes();
    dropRow(mock, 1);
    const hold = gate();
    let asked = 0;
    mock.failReads(kind => kind === 'byId' && (asked++, hold));
    await advance(page, MIN);
    await expect.poll(() => asked).toBe(1);
    await page.evaluate(() => performDelete([2]));
    hold.open();
    await loadsDone(page);
    expect(await table(page)).not.toContain(B_ROW);
    mock.failReads(null);
    await nextRound(page, app);
    expect(await table(page)).toEqual([KEEP_ROW]);
    expect(await notified(page)).toEqual(['delete-1']);
  });

  test('一次不見很多筆 → 分批查，照樣各通知一次', async ({ page, mock }) => {
    const many = Array.from({ length: 230 }, (_, i) => row({ id: 1000 + i, date: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, title: `M${i}`, attendees: i < 3 ? 'Ray' : 'Casey' }));
    const app = await open(page, mock, { rows: [KEEP, ...many] });
    mock.table.rows = [KEEP];
    let longest = 0;
    page.on('request', r => { longest = Math.max(longest, r.url().length); });
    await nextRound(page, app);
    expect((await notified(page)).sort()).toEqual(['delete-1000', 'delete-1001', 'delete-1002']);
    expect(longest).toBeLessThan(1000); // 這裡編號只有 4 碼，一批 100 筆約 800 字；230 筆沒分批會超過 1500
  });
});

test.describe('規則 13：伺服器有單次筆數上限就接著拿到齊', () => {
  const rows25 = Array.from({ length: 25 }, (_, i) => row({ id: 100 + i, date: `2026-11-${String(1 + i).padStart(2, '0')}`, title: `T${i}` }));
  const NEW = row({ id: 900, title: '前面多訂的', attendees: 'Casey' });
  const ids = page => page.evaluate(() => bookings.map(b => b.id).sort((a, b) => a - b));
  const all = [...rows25.map(r => r.id)];

  test('第 17 列：一次最多 10 筆、範圍內 25 筆 → 25 筆都在；前面多訂 1 筆 → 26 筆、0 則取消', async ({ page, mock }) => {
    mock.limitRows(10);
    const app = await open(page, mock, { rows: rows25 });
    await loadsDone(page);
    expect(await ids(page)).toEqual(all);
    addRow(mock, NEW);
    await advance(page, MIN);
    await expect.poll(() => ids(page)).toEqual([...all, 900]);
    await loadsDone(page);
    expect(await notified(page)).toEqual([]);
    expect(app.loads()).toBe(6); // 兩輪各 3 頁
  });

  test('同一天同時間的會議很多，分頁剛好切在中間 → 一筆都不少', async ({ page, mock }) => {
    mock.limitRows(3);
    const same = Array.from({ length: 8 }, (_, i) => row({ id: 200 + i, title: `S${i}` }));
    // 真的資料庫排序相同時每次給的順序可能不一樣：沒有用編號排死的話，換一頁就會重複或漏掉
    const query = mock.table.query.bind(mock.table);
    mock.table.query = url => { mock.table.rows.reverse(); return query(url); };
    await open(page, mock, { rows: same });
    await loadsDone(page);
    expect(await ids(page)).toEqual(same.map(r => r.id));
  });

  test('拿第 2 頁時斷線 → 畫面不變、0 則；下一輪恢復', async ({ page, mock }) => {
    mock.limitRows(10);
    await open(page, mock, { rows: rows25 });
    await loadsDone(page);
    addRow(mock, NEW);
    let n = 0;
    mock.failReads(kind => kind === 'load' && ++n === 2 && { offline: true });
    await advance(page, MIN);
    await expect.poll(() => n).toBe(2);
    await loadsDone(page);
    expect(await ids(page)).toEqual(all);
    mock.failReads(null);
    await advance(page, MIN);
    await expect.poll(() => ids(page)).toEqual([...all, 900]);
    expect(await notified(page)).toEqual([]);
  });

  for (const [name, change, expected] of [
    ['多訂 1 筆', mock => addRow(mock, NEW), [...all, 900]],
    ['取消 1 筆', mock => dropRow(mock, 100), all.slice(1)],
  ]) {
    test(`拿第 1 頁跟第 2 頁之間有人在前面${name} → 重拿一份完整的，不多不少`, async ({ page, mock }) => {
      mock.limitRows(10);
      await open(page, mock, { rows: rows25.map(r => ({ ...r, attendees: 'Casey' })) });
      await loadsDone(page);
      let n = 0;
      mock.failReads(kind => { if (kind === 'load' && ++n === 1) change(mock); });
      await advance(page, MIN);
      await expect.poll(() => ids(page)).toEqual(expected);
      expect(await notified(page)).toEqual([]);
    });
  }

  test('伺服器不給總筆數 → 照常更新，也不誤報取消', async ({ page, mock }) => {
    mock.limitRows(Infinity, { omitTotal: true });
    const app = await open(page, mock, { rows: rows25 });
    expect(await ids(page)).toEqual(all);
    mock.limitRows(25, { omitTotal: true }); // 少給、又不說總共幾筆
    addRow(mock, NEW);
    await nextRound(page, app);
    expect(await ids(page)).toEqual([...all, 900]);
    expect(await notified(page)).toEqual([]);
  });

  test('平常一輪只查 1 次', async ({ page, mock }) => {
    const app = await open(page, mock);
    let from = mock.requestLog.length;
    await nextRound(page, app); // 沒有異動
    expect(readsSince(mock, from)).toBe(1);
    addRow(mock, B);
    setRow(mock, 1, { room: '301' });
    from = mock.requestLog.length;
    await nextRound(page, app); // 只有新增、修改
    expect(readsSince(mock, from)).toBe(1);
  });
});

test.describe('規則 14：「自己改的」看內容，不看時間', () => {
  test('第 18 列：我改完 A，30 秒後別人取消 A，切回分頁 → 取消通知 1 則', async ({ page, mock }) => {
    await open(page, mock);
    mock.allowUpdates();
    await moveATo301(page);
    dropRow(mock, 1);
    await advance(page, 30_000);
    await backToTab(page);
    expect(await table(page)).toEqual([KEEP_ROW]);
    expect(await notified(page)).toEqual(['delete-1']);
  });

  test('第 19 列：我改完 A，30 秒後別人把 A 改到 16:00，我再訂另一間 → 更改通知 1 則（A 的 16:00）', async ({ page, mock }) => {
    await open(page, mock);
    mock.allowUpdates();
    mock.allowInserts();
    await moveATo301(page);
    await page.locator('#bookingModal .modal-buttons .btn').first().click();
    await advance(page, 30_000);
    setRow(mock, 1, { start_time: '16:00:00', end_time: '17:00:00' });
    await fillSidebarBasics(page, { title: '另一場', room: '302', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    await submitSidebar(page);
    await idle(page);
    expect(await table(page)).toEqual(['另一場 13:00-14:00', 'A 16:00-17:00', KEEP_ROW]);
    expect(await notified(page)).toEqual(['update-1']);
    expect((await page.evaluate(() => window.__notifiedText))[0]).toContain('16:00');
  });

  for (const [name, fail] of [
    ['被搶', mock => { addRow(mock, row({ id: 50, room: '301', attendees: 'Casey', title: '對方' })); }], // 寫入時由防撞約束擋下
    ['伺服器錯誤', () => ({ serverError: true })],
    ['斷線、沒寫進去', () => ({ offline: true })],
  ]) {
    test(`第 20 列：我修改 A 失敗（${name}），30 秒後別人取消 A → 取消通知 1 則`, async ({ page, mock }) => {
      await open(page, mock);
      mock.allowUpdates(() => fail(mock));
      const patched = page.waitForRequest(r => r.method() === 'PATCH');
      await page.evaluate(() => editBooking(1));
      await expect(page.locator('#meetingTitle')).toHaveValue('A');
      await page.selectOption('#meetingRoom', '301');
      await submitSidebar(page);
      await patched;
      await idle(page);
      dropRow(mock, 1);
      await advance(page, 30_000);
      await backToTab(page);
      expect(await notified(page)).toEqual(['delete-1']);
    });
  }

  test('我刪除 A 失敗（伺服器錯誤），之後別人刪掉 → 取消通知 1 則', async ({ page, mock }) => {
    await open(page, mock);
    mock.allowDeletes(() => ({ serverError: true }));
    await page.evaluate(() => performDelete([1]));
    dropRow(mock, 1);
    await advance(page, 30_000);
    await backToTab(page);
    expect(await notified(page)).toEqual(['delete-1']);
  });

  test('第 21 列：我新增逾時，90 秒後伺服器才寫進去 → 週表出現、0 則；之後別人取消那筆 → 1 則', async ({ page, mock }) => {
    const app = await open(page, mock);
    let sent;
    mock.allowInserts(rows => { sent = rows; return { hang: true }; });
    await fillSidebarBasics(page, { title: '我的', room: '301', date: DATE, startTime: '13:00', endTime: '14:00', organizer: 'Ray' });
    const posted = page.waitForRequest(r => r.method() === 'POST');
    await submitSidebar(page);
    await posted;
    await page.clock.runFor(15_000);
    await idle(page);
    await nextRound(page, app);
    await advance(page, 30_000);
    const [mine] = mock.table.insert(sent);
    await nextRound(page, app, 30_000);
    expect(await table(page)).toContain('我的 13:00-14:00');
    expect(await notified(page)).toEqual([]);

    dropRow(mock, mine.id);
    await nextRound(page, app);
    expect(await notified(page)).toEqual([`delete-${mine.id}`]);
  });

  for (const kind of ['修改', '刪除']) {
    test(`我${kind} A 時斷線、其實寫進去了，抓不到資料 3 分鐘後才看到 → 0 則`, async ({ page, mock }) => {
      const app = await open(page, mock);
      const offline = kind => ['byId', 'load'].includes(kind) && { offline: true }; // 送出後查有沒有寫進去也查不到
      mock.failReads(offline);
      if (kind === '修改') {
        mock.allowUpdates(() => { setRow(mock, 1, { room: '301' }); return { offline: true }; });
        await page.evaluate(() => editBooking(1));
        await expect(page.locator('#meetingTitle')).toHaveValue('A');
        await page.selectOption('#meetingRoom', '301');
        await submitSidebar(page);
      } else {
        mock.allowDeletes(() => { dropRow(mock, 1); return { offline: true }; });
        await page.evaluate(() => performDelete([1]));
      }
      await expect(page.locator('#bookingModal')).toBeVisible();
      await idle(page);
      for (let i = 0; i < 3; i++) await nextRound(page, app);
      mock.failReads(null);
      await nextRound(page, app);
      expect(await page.evaluate(() => bookings.find(b => b.id === 1)?.room)).toBe(kind === '修改' ? '301' : undefined);
      expect(await notified(page)).toEqual([]);
    });
  }

  test('整串修改、整串刪除 → 0 則；之後別人改其中一場 → 1 則', async ({ page, mock }) => {
    const series = ['2026-10-14', '2026-10-21', '2026-10-28'].map((date, i) => row({ id: 11 + i, date, title: '週會', organizer: 'Ray' }));
    const app = await open(page, mock, { rows: [...series, KEEP] });
    mock.allowUpdates();
    mock.allowDeletes();
    page.on('dialog', d => d.accept());
    await page.evaluate(() => editBooking(11));
    await page.locator('.mode-btn-series').click();
    await expect(page.locator('#meetingTitle')).toHaveValue('週會');
    await page.selectOption('#meetingRoom', '會客區');
    await submitSidebar(page);
    await idle(page);
    await page.clock.runFor(1_000);
    await idle(page);
    expect(await page.evaluate(() => bookings.filter(b => b.room === '會客區').length)).toBe(3);
    expect(await notified(page)).toEqual([]);

    setRow(mock, 12, { start_time: '16:00:00', end_time: '17:00:00' });
    await nextRound(page, app);
    expect(await notified(page)).toEqual(['update-12']);

    await page.evaluate(() => performDelete([11, 12, 13]));
    await nextRound(page, app);
    expect(await notified(page)).toEqual(['update-12']);
  });

  test('即時連線先送來我改完的結果，之後別人改同一筆 → 只通知別人那次', async ({ page, mock }) => {
    await open(page, mock);
    await mock.realtime.waitUntilReady();
    mock.allowUpdates();
    await page.evaluate(() => editBooking(1));
    await expect(page.locator('#meetingTitle')).toHaveValue('A');
    await page.selectOption('#meetingRoom', '301');
    await submitSidebar(page);
    await idle(page);
    await mock.realtime.sendChange({ type: 'UPDATE', record: { ...A, room: '301' }, old_record: { id: 1 } });
    await expect.poll(() => page.evaluate(() => bookings.find(b => b.id === 1).room)).toBe('301');
    await mock.realtime.sendChange({ type: 'UPDATE', record: { ...A, room: '會客區' }, old_record: { id: 1 } });
    await expect.poll(() => notified(page)).toEqual(['update-1']);
  });

  test('通知關著時改完 A，之後打開；別人把 A 改回跟我一樣 → 照通知', async ({ page, mock }) => {
    await open(page, mock);
    await page.evaluate(() => mycalSaveNotifyPref('off'));
    mock.allowUpdates();
    await moveATo301(page);
    setRow(mock, 1, { room: '302' });
    await advance(page, 10_000);
    await backToTab(page);
    await page.evaluate(() => mycalSaveNotifyPref('on'));
    setRow(mock, 1, { room: '301' });
    await advance(page, 10_000);
    await backToTab(page);
    expect(await notified(page)).toEqual(['update-1']);
  });

  test('mycalTakeLocalEdit（表格測試）：哪些異動算自己的', async ({ page }) => {
    await gotoApp(page);
    const b = (over = {}) => ({ id: 1, date: DATE, room: '302', startTime: '10:00:00', endTime: '11:00:00', title: 'A', organizer: 'Angus', attendees: 'Ray', ...over });
    const typed = b({ id: undefined, startTime: '10:00', endTime: '11:00' }); // 表單送出去的樣子：時間只到分
    // marks：我送出的 [編號, 預期, 結果]；結果 ok＝成功、no＝資料庫說沒寫進去、?＝不確定。seen：依序看到的異動與算不算自己的
    const cases = [
      { name: '修改：內容相同', marks: [[1, { result: typed }, 'ok']], seen: [['update', b(), true]] },
      { name: '修改：編號不同', marks: [[1, { result: typed }, 'ok']], seen: [['update', b({ id: 2 }), false]] },
      ...Object.entries({ date: '2026-10-15', room: '301', startTime: '09:00:00', endTime: '12:00:00', title: 'X', organizer: 'Casey', attendees: '' })
        .map(([field, value]) => ({ name: `修改：${field} 不同`, marks: [[1, { result: typed }, 'ok']], seen: [['update', b({ [field]: value }), false]] })),
      { name: '修改：別人取消', marks: [[1, { result: typed }, 'ok']], seen: [['delete', b(), false]] },
      { name: '修改：看過一次就用掉', marks: [[1, { result: typed }, 'ok']], seen: [['update', b(), true], ['update', b({ room: '301' }), false], ['update', b(), false]] },
      { name: '修改成功但先看到別人改的：之後改回跟我一樣也算別人的', marks: [[1, { result: typed }, 'ok']], seen: [['update', b({ room: '301' }), false], ['update', b(), false]] },
      { name: '修改不確定、先看到別人改的：我的晚到仍算自己的', marks: [[1, { result: typed }, '?']], seen: [['update', b({ room: '301' }), false], ['update', b(), true]] },
      { name: '修改確定失敗', marks: [[1, { result: typed }, 'no']], seen: [['update', b(), false]] },
      { name: '連改兩次、只看到最後一次：前一次的記號也不留', marks: [[1, { result: typed }, 'ok'], [1, { result: b({ room: '301' }) }, 'ok']], seen: [['update', b({ room: '301' }), true], ['update', b(), false]] },
      { name: '連改兩次、兩次都看到', marks: [[1, { result: typed }, 'ok'], [1, { result: b({ room: '301' }) }, 'ok']], seen: [['update', b(), true], ['update', b({ room: '301' }), true]] },
      { name: '刪除', marks: [[1, { kind: 'delete' }, '?']], seen: [['delete', b(), true]] },
      { name: '刪除不確定、別人改了同一筆', marks: [[1, { kind: 'delete' }, '?']], seen: [['update', b({ room: '301' }), false]] },
      { name: '新增：還不知道編號', marks: [[null, { kind: 'insert', result: typed }, '?']], seen: [['insert', b(), true]] },
      { name: '新增：內容不同', marks: [[null, { kind: 'insert', result: typed }, '?']], seen: [['insert', b({ title: 'X' }), false], ['insert', b(), true]] },
      { name: '新增：別人把另一筆改成跟我一樣', marks: [[null, { kind: 'insert', result: typed }, '?']], seen: [['update', b(), false]] },
      { name: '沒有記號', marks: [], seen: [['insert', b(), false], ['delete', b(), false]] },
    ];
    for (const c of cases) {
      const own = await page.evaluate(({ marks, seen }) => {
        mycalLocalEdits.clear();
        marks.forEach(([id, expected, outcome]) => {
          const edit = mycalMarkLocalEdit(id, expected);
          mycalSettleLocalEdit(edit, { ok: null, no: { code: '23P01' }, '?': { code: '' } }[outcome]);
        });
        return seen.map(([kind, x]) => mycalTakeLocalEdit(kind, x.id, kind === 'delete' ? null : x));
      }, c);
      expect.soft(own, c.name).toEqual(c.seen.map(x => x[2]));
    }
  });
});

test.describe('規則 15：更新畫面不打斷正在點的東西', () => {
  // 週表按鈕的 onclick 傳的是字串，跟正式庫一樣用字串編號才點得到
  const SA = row({ id: 'u-a' });
  const SK = row({ id: 'u-k', date: '2026-10-16', room: '301', title: '別組例會', attendees: 'Casey' });
  const rowOf = (page, title) => page.locator('#scheduleBody tr', { hasText: title });
  const center = async locator => { await locator.scrollIntoViewIfNeeded(); const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

  test('第 22 列：按住「修改」時更新到，放開 → 進入修改；週表隨後更新', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [SA, SK] });
    await page.mouse.move(...await center(rowOf(page, '別組例會').locator('.edit-btn')));
    await page.mouse.down();
    addRow(mock, B);
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]); // 還按著：先不重畫
    expect(await notified(page)).toEqual(['insert-2']); // 通知不用等
    await page.mouse.up();
    await expect(page.locator('#meetingTitle')).toHaveValue('別組例會');
    expect(await page.evaluate(() => isEditMode)).toBe(true);
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
  });

  test('第 22 列：手指按住「修改」時更新到，放開 → 進入修改；週表隨後更新', async ({ page, mock }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const app = await open(page, mock, { rows: [SA, SK] });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const [x, y] = await center(rowOf(page, '別組例會').locator('.edit-btn'));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    addRow(mock, B);
    await page.evaluate(() => autoRefresh());
    expect(app.loads()).toBe(2);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#meetingTitle')).toHaveValue('別組例會');
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
  });

  test('第 22 列：手指放開後隔 300 毫秒才有 click（瀏覽器在等是不是連點）→ 這段時間按鈕不能被換掉', async ({ page, mock }) => {
    await open(page, mock, { rows: [SA, SK] });
    addRow(mock, B);
    const kept = await rowOf(page, '別組例會').locator('.edit-btn').evaluate(async btn => {
      const send = type => btn.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerType: 'touch' }));
      send('pointerdown');
      await autoRefresh();
      send('pointerup');
      await new Promise(resolve => setTimeout(resolve, 300));
      return btn.isConnected;
    });
    expect(kept).toBe(true);
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
  });

  test('第 22 列：按住行事曆的會議時更新到，放開 → 開詳情；行事曆隨後更新', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [SA, SK] });
    await openMycalTab(page);
    await setMycalScale(page, 'week', DATE);
    await page.mouse.move(...await center(page.locator('.mycal-blk[data-id="u-a"]')));
    await page.mouse.down();
    addRow(mock, B);
    await nextRound(page, app);
    await expect(page.locator('.mycal-blk[data-id="2"]')).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('#mycalDetailModal')).toBeVisible();
    await expect(page.locator('.mycal-blk[data-id="2"]')).toHaveCount(1);
  });

  test('放開的事件沒送到（例：開了原生下拉選單）→ 滑鼠再動一下就更新，不會一直卡著', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [SA, SK] });
    await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, buttons: 1, pointerType: 'mouse' })));
    addRow(mock, B);
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW, KEEP_ROW]);
    await page.mouse.move(300, 300);
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
  });

  test('第 23 列：「加入行事曆」選單開著時更新到 → 選單還開著、點得動', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [SA, SK] });
    await rowOf(page, '別組例會').locator('.calendar-btn-dropdown').click();
    addRow(mock, B);
    dropRow(mock, 'u-a');
    await nextRound(page, app);
    expect(await table(page)).toEqual([B_ROW, KEEP_ROW]);
    const menu = rowOf(page, '別組例會').locator('.calendar-menu');
    await expect(menu).toBeVisible();
    await expect(page.locator('.calendar-menu:visible')).toHaveCount(1);
    await expect(rowOf(page, '別組例會').locator('.calendar-btn-dropdown')).toBeFocused();
    await page.evaluate(() => { window.addToGoogleCalendar = id => { window.__added = id; }; });
    await menu.locator('.calendar-option').first().click();
    expect(await page.evaluate(() => window.__added)).toBe('u-k');
  });

  test('第 23 列：選單開著、那筆會議被取消 → 選單跟著消失，不出錯', async ({ page, mock }) => {
    const app = await open(page, mock, { rows: [SA, SK] });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await rowOf(page, '別組例會').locator('.calendar-btn-dropdown').click();
    dropRow(mock, 'u-k');
    await nextRound(page, app);
    expect(await table(page)).toEqual([A_ROW]);
    await expect(page.locator('.calendar-menu:visible')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  const focusCases = [
    ['週表的日曆鈕', '.calendar-btn-dropdown'], ['週表的複製鈕', '.copy-btn'], ['週表的修改鈕', '.edit-btn'], ['週表的刪除鈕', '.delete-btn'],
  ].map(([name, cls]) => [name, async () => {}, page => rowOf(page, '別組例會').locator(cls)]).concat([
    ['行事曆月檢視的日期格', page => setMycalScale(page, 'month', DATE), page => page.locator(`.mycal-day-cell[data-date="${DATE}"]`)],
    ['行事曆月檢視的會議', page => setMycalScale(page, 'month', DATE), page => page.locator('.mycal-ev[data-id="u-a"]')],
    ['行事曆週檢視的會議', page => setMycalScale(page, 'week', DATE), page => page.locator('.mycal-blk[data-id="u-a"]')],
  ]);
  for (const [name, prepare, target] of focusCases) {
    test(`第 23 列：鍵盤焦點停在${name} → 更新後還在同一顆`, async ({ page, mock }) => {
      const app = await open(page, mock, { rows: [SA, SK] });
      if (name.startsWith('行事曆')) await openMycalTab(page);
      await prepare(page);
      await target(page).focus();
      const before = await target(page).elementHandle();
      addRow(mock, B);
      await nextRound(page, app);
      expect(await before.evaluate(el => el.isConnected)).toBe(false); // 真的重畫過
      await expect(target(page)).toBeFocused();
    });
  }

  test('即時連線送來異動也一樣：選單開著、焦點在同一顆', async ({ page, mock }) => {
    await open(page, mock, { rows: [SA, SK] });
    await mock.realtime.waitUntilReady();
    await rowOf(page, '別組例會').locator('.calendar-btn-dropdown').click();
    await mock.realtime.sendChange({ type: 'INSERT', record: B });
    await expect.poll(() => table(page)).toEqual([A_ROW, B_ROW, KEEP_ROW]);
    await expect(rowOf(page, '別組例會').locator('.calendar-menu')).toBeVisible();
    await expect(rowOf(page, '別組例會').locator('.calendar-btn-dropdown')).toBeFocused();
  });
});

test.describe('規則 16：手機寬度填側欄表單時，週表變長變短都不會把表單推走', () => {
  const extra = [B, row({ id: 21, date: '2026-10-15', title: '多1' }), row({ id: 22, date: '2026-10-15', start_time: '15:00:00', end_time: '16:00:00', title: '多2' })];
  // Chrome 會自動補一部分捲動，iPhone 的 Safari 不會：兩種都要對，也不能補兩次
  for (const anchoring of [true, false]) {
    for (const field of ['meetingTitle', 'organizer', 'meetingRoom']) {
      test(`第 24 列：填 #${field}，瀏覽器${anchoring ? '會' : '不會'}自動補捲動 → 欄位位置不變`, async ({ page, mock }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await open(page, mock);
        if (!anchoring) await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
        await page.fill('#meetingTitle', '打到一半');
        const input = page.locator(`#${field}`);
        await input.evaluate(el => { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); el.setSelectionRange?.(2, 3); });
        await page.waitForTimeout(200);
        // 一路量：最後回到原位、但中間跳了一下也算跳。這裡不推時鐘，直接叫一次重抓，免得推 60 秒要量幾千次
        await input.evaluate(el => {
          window.__tops = [];
          (function sample() { window.__tops.push(Math.round(el.getBoundingClientRect().top)); requestAnimationFrame(sample); })();
        });
        const tops = () => page.evaluate(() => [...new Set(window.__tops)]);
        const start = await tops();
        extra.forEach(r => addRow(mock, r));
        await page.evaluate(() => autoRefresh());
        await page.waitForTimeout(200);
        expect((await table(page)).length).toBe(5);
        expect(await tops()).toEqual(start);
        extra.forEach(r => dropRow(mock, r.id));
        await page.evaluate(() => autoRefresh());
        await page.waitForTimeout(200);
        expect((await table(page)).length).toBe(2);
        expect(await tops()).toEqual(start);
        await expect(input).toBeFocused();
        await expect(page.locator('#meetingTitle')).toHaveValue('打到一半');
        if (field === 'meetingTitle') expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([2, 3]);
      });
    }
  }

  test('焦點不在欄位上、畫面上只有表單（例：剛選完日期）→ 表單位置也不變', async ({ page, mock }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, mock);
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    const top = () => page.locator('#meetingTitle').evaluate(el => Math.round(el.getBoundingClientRect().top));
    await page.locator('.sidebar').evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top + 60));
    const start = await top();
    extra.forEach(r => addRow(mock, r));
    await page.evaluate(() => autoRefresh());
    expect((await table(page)).length).toBe(5);
    expect(await top()).toBe(start);
  });

  test('正在看週表（表單沒在畫面上）→ 捲動位置不變', async ({ page, mock }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const app = await open(page, mock);
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    await page.locator('#meetingTitle').evaluate(el => el.focus({ preventScroll: true }));
    await page.evaluate(() => window.scrollTo(0, 60));
    extra.forEach(r => addRow(mock, r));
    await nextRound(page, app);
    expect(await page.evaluate(() => window.scrollY)).toBe(60);
  });
});
