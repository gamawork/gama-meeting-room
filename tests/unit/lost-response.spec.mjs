// W-1225：送出後斷線、修改後重抓失敗，畫面說的要跟實際有沒有訂到一致。
// 規則 22、23 與範例表 42～50 見 docs/預約規則.md，測試名稱的列號相同。
import { test, expect } from './support/mock-supabase.mjs';
import {
  gotoApp, setMycalMe, openMycalTab, openTableTab, openMycalBookingPopup, fillMycalBookingTitle,
  setMycalRecurring, submitMycalBooking, fillSidebarBasics, setSidebarRecurring, submitSidebar,
} from './support/app.mjs';

const FOUR = ['2026-10-14', '2026-10-21', '2026-10-28', '2026-11-04'];
const [D1, D2, D3, D4] = FOUR;
const TITLE = '我的會議';
const BOTH = ['側欄', '行事曆視窗'];
const UNSURE = '不確定有沒有訂成，請重新整理頁面確認';

const othersRow = (date, over = {}) => ({
  date, room: '302', start_time: '10:00', end_time: '11:00', title: '別人的會議', organizer: 'Angus', attendees: null, ...over,
});

/** 開頁、切中文、週表翻到 10/14 那週，並記下之後跳出的每一則訊息視窗（驗「最多一則」）。 */
async function prepare(page, { realReloadTimeout = false } = {}) {
  await gotoApp(page);
  if (!realReloadTimeout) {
    // 電腦忙的時候假後端也可能超過 3 秒才回；不驗逾時的測試把上限放寬，才不會被當成沒回應
    await page.evaluate(() => {
      const original = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => original(fn, ms === BOOKING_RELOAD_TIMEOUT_MS ? 15000 : ms, ...args);
    });
  }
  await page.evaluate(() => {
    setLang('zh');
    currentWeekStart = new Date(2026, 9, 12);
    updateWeekDisplay();
    updateSchedule();
    window.__modals = [];
    const original = showModal;
    showModal = (title, message, ...rest) => {
      window.__modals.push({ title, message });
      return original(title, message, ...rest);
    };
  });
}
/** 從指定的入口填好表單（weeks > 1 就勾每週），送出另外按。 */
async function fillFrom(page, from, { date = D1, type = 'weekly', weeks = 1 } = {}) {
  if (from === '側欄') {
    await fillSidebarBasics(page, { title: TITLE, room: '302', date, startTime: '10:00', endTime: '11:00', organizer: 'Ray' });
    if (weeks > 1) await setSidebarRecurring(page, { type, weeks });
  } else {
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date, s: 600, e: 660, room: '302' });
    await fillMycalBookingTitle(page, TITLE);
    if (weeks > 1) await setMycalRecurring(page, { type, weeks });
  }
}
const submitFrom = (page, from) => (from === '側欄' ? submitSidebar(page) : submitMycalBooking(page));
const settled = page => page.waitForFunction(() => isSubmitting === false);
const modals = page => page.evaluate(() => window.__modals);
const mine = mock => mock.table.rows.filter(r => r.title === TITLE).map(r => r.date);
const tableTitles = page => page.locator('#scheduleBody .meeting-title');
/** 送出寫入之後才發出的讀取（loadBookings() 帶 order=）。 */
const reloadsAfterPost = mock => mock.requestLog.slice(mock.requestLog.findIndex(r => r.method === 'POST'))
  .filter(r => r.method === 'GET' && r.search.includes('order='));
/** 結果視窗只有一則「會議詳情」；回傳某個標籤那一行裡的日期，以及場數。 */
async function readResult(page) {
  const shown = await modals(page);
  expect(shown.map(m => m.title)).toEqual(['會議詳情']);
  const lines = shown[0].message.split('<br>');
  const lineOf = label => lines.find(l => l.includes(label)) || '';
  return {
    message: shown[0].message,
    sessions: Number((lineOf('建立場次').match(/(\d+) 場/) || [])[1]),
    datesOn: label => lineOf(label).match(/\d{4}-\d{2}-\d{2}/g) || [],
  };
}

for (const from of BOTH) {
  test(`第 42 列（${from}）：寫入時斷線、其實寫進去了 → 跟訂成一樣`, async ({ page, mock }) => {
    await prepare(page);
    await fillFrom(page, from);
    mock.allowInserts(() => ({ lost: true }));
    await submitFrom(page, from);
    await settled(page);

    expect(mine(mock)).toEqual([D1]);
    if (from === '側欄') {
      const shown = await modals(page);
      expect(shown.map(m => m.title)).toEqual(['會議詳情']);
      expect(shown[0].message).not.toMatch(/沒有寫入成功|網路|不確定|請重新整理/);
      await expect(page.locator('#meetingTitle')).toHaveValue('');
      await page.locator('#bookingModal .modal-buttons .btn').click();
    } else {
      await expect(page.locator('#mycalToast')).toBeVisible();
      await expect(page.locator('#mycalToast')).toContainText(TITLE);
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
      await expect(page.locator(`.mycal-day-cell[data-date="${D1}"] .mycal-ev.mycal-new`)).toHaveCount(1);
      expect(await modals(page)).toEqual([]);
      await openTableTab(page);
    }
    await expect(tableTitles(page)).toHaveText([TITLE]);
  });
}

test('第 42 列：查到的內容有一處不同（與會者）→ 不算自己那筆，說被別人訂走', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄');
  mock.allowInserts(([row]) => { mock.table.insert([{ ...row, attendees: 'Angus' }]); return { offline: true }; });
  await submitSidebar(page);
  await settled(page);
  const shown = await modals(page);
  expect(shown).toHaveLength(1);
  expect(shown[0].message).toContain('被別人訂走');
});

test('第 42 列：查出來已經訂成 → 之後的即時更新不通知自己', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄');
  mock.allowInserts(() => ({ lost: true }));
  await submitSidebar(page);
  await settled(page);
  expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);
  expect(await page.evaluate(() => [...mycalLocalEdits].filter(edit => !edit.settled).length)).toBe(0);
});

for (const from of BOTH) {
  test(`第 43 列（${from}）：訂 4 週，第 2 天斷線但寫進去了、第 3 天斷線沒寫進去 → 3 場，只有第 3 天沒寫成`, async ({ page, mock }) => {
    await prepare(page);
    await fillFrom(page, from, { weeks: 4 });
    mock.allowInserts(([row]) => ({ [D2]: { lost: true }, [D3]: { offline: true } })[row.date]);
    await submitFrom(page, from);
    await settled(page);

    expect(mock.insertCalls.map(([row]) => row.date), '斷線後照樣送後面的日期').toEqual(FOUR);
    expect(mine(mock)).toEqual([D1, D2, D4]);
    const result = await readResult(page);
    expect(result.sessions).toBe(3);
    expect(result.datesOn('部分日期預約失敗')).toEqual([D3]);
    expect(result.message).not.toMatch(/不確定|被別人訂走|請重新整理/);
  });
}

test('第 43 列：第 1 天斷線但寫進去了、第 2 天斷線沒寫進去 → 行事曆標黃的是最早訂成的那天', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '行事曆視窗', { weeks: 4 });
  mock.allowInserts(([row]) => ({ [D1]: { lost: true }, [D2]: { offline: true } })[row.date]);
  await submitFrom(page, '行事曆視窗');
  await settled(page);
  expect((await readResult(page)).sessions).toBe(3);
  await expect(page.locator(`.mycal-day-cell[data-date="${D1}"] .mycal-ev.mycal-new`)).toHaveCount(1);
});

for (const { from, how, fault, verdict, booked } of [
  { from: '側欄', how: '斷線', fault: { offline: true }, verdict: { offline: true }, booked: [] },
  { from: '側欄', how: '3 秒沒回應', fault: { hang: true }, verdict: { lost: true }, booked: [D1] },
  { from: '行事曆視窗', how: '斷線', fault: { offline: true }, verdict: { lost: true }, booked: [D1] },
  { from: '行事曆視窗', how: '3 秒沒回應', fault: { hang: true }, verdict: { offline: true }, booked: [] },
]) {
  test(`第 44 列（${from}）：寫入時斷線、之後也查不到（${how}）→ 說不確定，不說沒訂成`, async ({ page, mock }) => {
    await prepare(page, { realReloadTimeout: how === '3 秒沒回應' });
    await fillFrom(page, from);
    mock.allowInserts(() => verdict);
    mock.failReads(kind => ['verify', 'load'].includes(kind) && fault);
    const startedAt = Date.now();
    await submitFrom(page, from);
    await settled(page);
    expect(Date.now() - startedAt, '查詢與重抓各最多等 3 秒').toBeLessThan(8000);

    expect(mine(mock)).toEqual(booked);
    const shown = from === '側欄' ? page.locator('#modalMessage') : page.locator('#mycalFreeHint');
    await expect(shown).toBeVisible();
    await expect(shown).toHaveText(`沒有收到回應，${UNSURE}。`);
    if (from === '側欄') {
      expect((await modals(page)).map(m => m.title)).toEqual(['不確定有沒有訂成']);
      await expect(page.locator('#meetingTitle')).toHaveValue(TITLE);
    } else {
      expect(await modals(page)).toEqual([]);
      await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
      await page.keyboard.press('Escape');
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
    }
  });
}

test('第 44 列（英文）：查不到 → 沒有「too long」這種只適用逾時的說法', async ({ page, mock }) => {
  await prepare(page);
  await page.evaluate(() => setLang('en'));
  await fillFrom(page, '側欄');
  mock.allowInserts(() => ({ offline: true }));
  mock.failReads(kind => kind === 'verify' && { offline: true });
  await submitSidebar(page);
  await settled(page);
  const shown = await modals(page);
  expect(shown.map(m => m.title)).toEqual(['Booking Not Confirmed']);
  expect(shown[0].message).toContain('Please refresh the page to check');
  expect(shown[0].message).not.toMatch(/too long|failed/i);
});

for (const from of BOTH) {
  test(`第 45 列（${from}）：寫入時斷線、沒寫進去，那格隨後被別人訂走 → 說被別人訂走，不說網路`, async ({ page, mock }) => {
    await prepare(page);
    await fillFrom(page, from);
    mock.allowInserts(() => { mock.table.insert([othersRow(D1)]); return { offline: true }; });
    await submitFrom(page, from);
    await settled(page);

    expect(mock.table.rows.map(r => r.title)).toEqual(['別人的會議']);
    const shown = from === '側欄' ? page.locator('#modalMessage') : page.locator('#mycalFreeHint');
    await expect(shown).toContainText('被別人訂走');
    await expect(shown).toContainText('週表已更新');
    await expect(shown).not.toContainText('網路');
    if (from === '行事曆視窗') await expect(page.locator('#mycalConfirmBtn')).toBeDisabled();
  });
}

test('第 45 列：第 2 天斷線後查到是別人的、第 3 天寫入時被搶 → 週表翻到最早被訂走的那天', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄', { weeks: 4 });
  mock.allowInserts(([row]) => {
    if (row.date === D2) { mock.table.insert([othersRow(D2), othersRow(D3)]); return { offline: true }; }
    return undefined;
  });
  await submitSidebar(page);
  await settled(page);
  expect((await readResult(page)).datesOn('被別人訂走')).toEqual([D2, D3]);
  await page.locator('#bookingModal .modal-buttons .btn').click();
  await expect(page.locator('#scheduleBody tr', { hasText: '別人的會議' })).toContainText('10/21');
});

test('第 46 列：斷線但寫進去的那天超出週表載入範圍 → 那天算訂成', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄', { weeks: 52 });
  const dates = await page.evaluate(d => generateRecurringDates(d, 'weekly', 52), D1);
  const last = dates[dates.length - 1];
  expect(last > await page.evaluate(() => loadedRange.end), '最後一天要在載入範圍外，這條才有意義').toBe(true);
  mock.allowInserts(([row]) => row.date === last && { lost: true });
  await submitSidebar(page);
  await settled(page);
  expect(mine(mock)).toEqual(dates);
  const result = await readResult(page);
  expect(result.sessions).toBe(52);
  expect(result.message).not.toMatch(/部分日期預約失敗|不確定|請重新整理/);
});

test('第 47 列：訂 4 週，第 1 天斷線沒寫進去、第 2 天逾時 → 沒寫成、不確定、還沒送出分開列', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄', { weeks: 4 });
  await page.evaluate(() => {
    const original = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => original(fn, ms === 15000 ? 1500 : ms, ...args);
  });
  mock.allowInserts(([row]) => (row.date === D1 ? { offline: true } : { hang: true }));
  await submitSidebar(page);
  await settled(page);

  expect(mock.table.rows).toEqual([]);
  const verified = mock.requestLog.filter(r => r.search.includes('start_time=')).map(r => new URLSearchParams(r.search).get('date'));
  expect(verified, '只查斷線的那天，查一次').toEqual([`in.(${D1})`]);
  const shown = await modals(page);
  expect(shown.map(m => m.title)).toEqual(['不確定有沒有訂成']);
  const datesIn = text => FOUR.filter(d => (shown[0].message.split('<br><br>').find(p => p.includes(text)) || '').includes(d));
  expect(datesIn('沒有寫入成功')).toEqual([D1]);
  expect(datesIn(UNSURE)).toEqual([D2]);
  expect(datesIn('還沒送出')).toEqual([D3, D4]);
});

test('規則 5：斷線、查過確定沒寫進去 → 說檢查網路，不重抓週表', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄');
  mock.allowInserts(() => ({ offline: true }));
  await submitSidebar(page);
  await settled(page);
  const shown = await modals(page);
  expect(shown).toHaveLength(1);
  expect(shown[0].message).toContain('網路');
  expect(reloadsAfterPost(mock)).toEqual([]);
});

test('規則 22：伺服器有回錯誤代碼 → 確定沒寫進去，不用再查', async ({ page, mock }) => {
  await prepare(page);
  await fillFrom(page, '側欄');
  mock.allowInserts(() => ({ serverError: true }));
  await submitSidebar(page);
  await settled(page);
  expect((await modals(page))[0].message).toContain('網路');
  expect(mock.requestLog.filter(r => r.search.includes('start_time='))).toEqual([]);
});

// ---------- 修改既有預約（規則 23） ----------
const seriesRows = FOUR.map((date, i) => ({
  id: 500 + i, created_at: '2026-09-01T00:00:00Z', date, room: '302',
  start_time: '10:00:00', end_time: '11:00:00', title: '原本的會', organizer: 'Ray', attendees: null,
}));
/** 進入編輯並把標題改掉，按儲存另外做。整串＝從第一筆起的 4 筆。 */
async function startEdit(page, mode) {
  page.on('dialog', d => d.accept()); // 修改整串會用瀏覽器內建視窗再確認一次
  await page.evaluate(mode => {
    const target = bookings.find(b => b.id === 500);
    if (mode === '整串') openEditForm(target, 'series', bookings.filter(b => b.title === '原本的會'));
    else openEditForm(target, 'single');
  }, mode);
  await page.waitForFunction(() => isEditMode);
  await page.fill('#meetingTitle', '改過的會');
}
const EDITS = [
  { row: 48, mode: '單筆', changed: ['改過的會', '原本的會', '原本的會', '原本的會'] },
  { row: 49, mode: '整串', changed: Array(4).fill('改過的會') },
];
for (const { row, mode, changed } of EDITS) {
  for (const { how, fault } of [{ how: '斷線', fault: { offline: true } }, { how: '3 秒沒回應', fault: { hang: true } }]) {
    test(`第 ${row} 列：修改${mode}成功、重抓失敗（${how}）→ 停在成功視窗，加一句請重新整理頁面`, async ({ page, mock }) => {
      mock.seed(seriesRows);
      mock.allowUpdates();
      await prepare(page, { realReloadTimeout: how === '3 秒沒回應' });
      await startEdit(page, mode);
      mock.failReads(kind => kind === 'load' && fault);
      await submitSidebar(page);
      await settled(page);
      await page.waitForTimeout(1500); // 晚一點才跳出來的「載入失敗」也要抓到

      expect(mock.table.rows.map(r => r.title)).toEqual(changed);
      const shown = await modals(page);
      expect(shown.map(m => m.title)).not.toContain('載入失敗');
      expect(shown).toHaveLength(1);
      const message = page.locator('#modalMessage');
      await expect(message).toBeVisible();
      await expect(message).toContainText('改過的會');
      await expect(message).toContainText('沒有抓到最新的預約，請重新整理頁面。');
      await expect(page.locator('#loadingOverlay')).toBeHidden();
      expect(await page.evaluate(() => isEditMode)).toBe(false);
    });
  }

  test(`第 50 列：修改${mode}成功、重抓也成功 → 不叫使用者重新整理，關掉後週表是新的內容`, async ({ page, mock }) => {
    mock.seed(seriesRows);
    mock.allowUpdates();
    await prepare(page);
    await startEdit(page, mode);
    await submitSidebar(page);
    await settled(page);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].message).toContain('改過的會');
    expect(shown[0].message).not.toContain('重新整理');
    await page.locator('#bookingModal .modal-buttons .btn').click();
    expect(await tableTitles(page).allTextContents(), '關掉的當下就要是新的').toEqual(['改過的會']);
  });
}

/** 扣住某一種請求；reached() 是請求已經送到，release() 放行。 */
function holdRequest(mock, phase) {
  let release, reached = false;
  const gate = new Promise(done => { release = done; });
  const verdict = () => { reached = true; return { wait: gate }; };
  if (phase === '查空檔') mock.failReads(kind => kind === 'check' && verdict());
  if (phase === '寫入') mock.allowUpdates(() => verdict());
  if (phase === '重抓') mock.failReads(kind => kind === 'load' && verdict());
  return { release, reached: () => reached };
}
const otherBooking = { ...seriesRows[0], id: 900, date: '2026-10-15', start_time: '14:00:00', end_time: '15:00:00', title: '另一場' };
/** 等待途中改去編輯另一筆，主題打到一半。 */
async function switchToOther(page) {
  await page.evaluate(() => {
    openEditForm(bookings.find(b => b.id === 900), 'single');
    document.getElementById('meetingTitle').value = '另一場改名';
  });
}
const editingNow = page => page.evaluate(() => [isEditMode, currentEditingBooking?.id, document.getElementById('meetingTitle').value]);

for (const { mode, changed } of EDITS) {
  for (const phase of ['查空檔', '寫入', '重抓']) {
    test(`第 54 列：修改${mode}存檔後，還在${phase}時開始編輯另一筆 → 只改到原本那筆，打到一半的內容留著`, async ({ page, mock }) => {
      mock.seed([...seriesRows, otherBooking]);
      mock.allowUpdates();
      await prepare(page);
      await startEdit(page, mode);
      const held = holdRequest(mock, phase);
      await submitSidebar(page);
      await expect.poll(held.reached).toBe(true);
      await switchToOther(page);
      held.release();
      await settled(page);

      expect(mock.table.rows.map(r => r.title)).toEqual([...changed, '另一場']);
      expect(mock.table.rows.at(-1)).toMatchObject({ date: '2026-10-15', start_time: '14:00:00' });
      const shown = await modals(page);
      expect(shown).toHaveLength(1);
      expect(shown[0].message).toContain('改過的會');
      expect(shown[0].message).toContain(D1);
      if (mode === '整串') expect(shown[0].message).toContain(`${D1} – ${D4}`);
      expect(shown[0].message).not.toContain('2026-10-15');
      expect(await editingNow(page)).toEqual([true, 900, '另一場改名']);
    });
  }
}

test('第 55 列：新增預約寫完、還在等重抓時開始編輯另一筆 → 打到一半的內容留著', async ({ page, mock }) => {
  mock.seed([otherBooking]);
  mock.allowInserts();
  await prepare(page);
  await fillFrom(page, '側欄');
  const held = holdRequest(mock, '重抓');
  await submitSidebar(page);
  await expect.poll(held.reached).toBe(true);
  await switchToOther(page);
  held.release();
  await settled(page);

  expect(mine(mock)).toEqual([D1]);
  await readResult(page);
  expect(await editingNow(page)).toEqual([true, 900, '另一場改名']);
});

test('規則 23：跳過衝突、只改其餘幾筆的那條路徑，重抓失敗也不跳載入失敗', async ({ page, mock }) => {
  mock.seed(seriesRows);
  mock.allowUpdates();
  await prepare(page);
  await startEdit(page, '整串');
  mock.failReads(kind => kind === 'load' && { offline: true });
  await page.evaluate(() => updatePartialSeriesBookings(futureBookingsToEdit.slice(1)));
  await page.waitForTimeout(1500);
  expect(mock.table.rows.map(r => r.title)).toEqual(['原本的會', '改過的會', '改過的會', '改過的會']);
  const shown = await modals(page);
  expect(shown).toHaveLength(1);
  expect(shown[0].message).toContain('沒有抓到最新的預約，請重新整理頁面。');
  expect(shown[0].message).toMatch(/跳過衝突：<\/strong>1 個預約/);
});
