// W-1225-edit-truth：修改、刪除會議後，畫面說的要跟資料庫一致。
// 規則 25～27 與範例表 56～65 見 docs/預約規則.md，測試名稱的列號相同。
import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp, fillSidebarBasics, setSidebarRecurring, submitSidebar } from './support/app.mjs';

const FOUR = ['2026-10-14', '2026-10-21', '2026-10-28', '2026-11-04'];
const IDS = [500, 501, 502, 503];
const OLD = '原本的會';
const NEW = '改過的會';
const GONE = '這場會議已經被刪除，沒有改到。';
const NOT_SAVED = '沒有改成，請檢查網路連線後再試一次。';
const UNSURE_EDIT = '沒有收到回應，不確定有沒有改成，請重新整理頁面確認。';
const UNSURE_DELETE = '沒有收到回應，不確定有沒有刪掉，請重新整理頁面確認。';

const seriesRows = FOUR.map((date, i) => ({
  id: IDS[i], created_at: '2026-09-01T00:00:00Z', date, room: '302',
  start_time: '10:00:00', end_time: '11:00:00', title: OLD, organizer: 'Ray', attendees: null,
}));
// 跟要改的那場同一週：整張表被刪到空的時候，重抓會當成沒抓到
const otherBooking = { ...seriesRows[0], id: 900, date: '2026-10-15', start_time: '14:00:00', end_time: '15:00:00', title: '另一場' };

/** 開頁、切中文、週表翻到 10/14 那週，並記下之後跳出的每一則訊息視窗與小提示。 */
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
    window.__toasts = [];
    const originalModal = showModal;
    showModal = (title, message, ...rest) => {
      window.__modals.push({ title, message });
      return originalModal(title, message, ...rest);
    };
    const originalToast = showNotification;
    showNotification = (message, ...rest) => {
      window.__toasts.push(message);
      return originalToast(message, ...rest);
    };
  });
}
/** 進入編輯並把標題改掉，按儲存另外做。整串＝從第一筆起的 4 筆。 */
async function startEdit(page, mode) {
  page.on('dialog', d => d.accept()); // 修改整串會用瀏覽器內建視窗再確認一次
  await page.evaluate(({ mode, OLD }) => {
    const target = bookings.find(b => b.id === 500);
    if (mode === '整串') openEditForm(target, 'series', bookings.filter(b => b.title === OLD));
    else openEditForm(target, 'single');
  }, { mode, OLD });
  await page.waitForFunction(() => isEditMode);
  await page.fill('#meetingTitle', NEW);
}
async function save(page) {
  await submitSidebar(page);
  await page.waitForFunction(() => isSubmitting === false);
}
const remove = (page, ids) => page.evaluate(ids => performDelete(ids), ids);
/** 別人先一步刪掉。 */
const dropRows = (mock, ids) => { mock.table.rows = mock.table.rows.filter(r => !ids.map(String).includes(String(r.id))); };
/** 每一場的寫入結果：plan 的 key 是編號；'gone' 是寫入前被別人刪掉，其他照 allowUpdates() 的寫法。 */
const planUpdates = (mock, plan) => mock.allowUpdates(([id]) => {
  if (plan[id] !== 'gone') return plan[id];
  dropRows(mock, [id]);
  return undefined;
});
const all = value => Object.fromEntries(IDS.map(id => [id, value]));

const modals = page => page.evaluate(() => window.__modals);
const toasts = page => page.evaluate(() => window.__toasts);
const editingNow = page => page.evaluate(() => [isEditMode, currentEditingBooking?.id, document.getElementById('meetingTitle').value]);
const STILL_EDITING = [true, 500, NEW];
const tableTitles = page => page.locator('#scheduleBody .meeting-title');
const inDb = mock => Object.fromEntries(mock.table.rows.map(r => [r.id, r.title]));
const lookups = mock => mock.requestLog.filter(r => r.method === 'GET' && new URLSearchParams(r.search).has('id'));
/** 自己的記號：unsettled 是還不確定的，total 是全部。 */
const marks = page => page.evaluate(() => ({ total: mycalLocalEdits.size, unsettled: [...mycalLocalEdits].filter(e => !e.settled).length }));
/** 只跳出一則訊息視窗，而且正顯示著；回傳它。 */
async function onlyModal(page) {
  const shown = await modals(page);
  expect(shown).toHaveLength(1);
  await expect(page.locator('#bookingModal')).toBeVisible();
  await expect(page.locator('#loadingOverlay')).toBeHidden();
  return shown[0];
}
const closeResult = page => page.locator('#bookingModal .modal-buttons .btn').click();
/** 整串結果裡的計數行，沒有那一行是 undefined。 */
const countsIn = message => {
  const count = label => {
    const line = message.split('<br>').find(l => l.includes(label));
    return line && Number(line.match(/(\d+) 個預約/)[1]);
  };
  return { updated: count('成功更新'), failed: count('更新失敗'), gone: count('已被刪除'), unsure: count('不確定有沒有改成') };
};

const QUERY_FAILS = [{ how: '斷線', fault: { offline: true } }, { how: '3 秒沒回應', fault: { hang: true } }];
const failLookup = (mock, fault) => mock.failReads(kind => ['byId', 'load'].includes(kind) && fault);

// ---------- 修改單筆 ----------
test('第 56 列：修改單筆，那場剛被別人刪掉 → 說已經被刪除，還在編輯，週表上消失', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 500: 'gone' });
  await prepare(page);
  await startEdit(page, '單筆');
  await save(page);

  expect(inDb(mock)).toEqual({ 501: OLD, 502: OLD, 503: OLD, 900: '另一場' });
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: GONE });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
  expect(await marks(page)).toEqual({ total: 0, unsettled: 0 });
  await closeResult(page);
  await expect(tableTitles(page)).toHaveText(['另一場']);
});

test('第 56 列：那場已被刪掉、重抓也失敗 → 同一則訊息，不跳載入失敗', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 500: 'gone' });
  await prepare(page);
  await startEdit(page, '單筆');
  mock.failReads(kind => kind === 'load' && { offline: true });
  await save(page);
  expect(inDb(mock)[500]).toBeUndefined();
  expect((await onlyModal(page)).message).toBe(GONE);
  expect(await editingNow(page)).toEqual(STILL_EDITING);
});

test('第 58 列：修改單筆，斷線但已改成 → 跟修改成功一樣', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 500: { lost: true } });
  await prepare(page);
  await startEdit(page, '單筆');
  await save(page);

  expect(inDb(mock)).toEqual({ 500: NEW, 501: OLD, 502: OLD, 503: OLD, 900: '另一場' });
  const shown = await onlyModal(page);
  expect(shown.title).toBe('會議詳情');
  expect(shown.message).toContain(NEW);
  expect(shown.message).not.toMatch(/網路|不確定|重新整理|沒有改/);
  expect(await page.evaluate(() => isEditMode)).toBe(false);
  expect((await marks(page)).unsettled).toBe(0);
  await closeResult(page);
  await expect(tableTitles(page)).toHaveText([NEW, '另一場']);
});

test('第 59 列：修改單筆，斷線、沒改到 → 說沒有改成，還在編輯；再按一次就改成', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 500: { offline: true } });
  await prepare(page);
  await startEdit(page, '單筆');
  await save(page);

  expect(inDb(mock)[500]).toBe(OLD);
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: NOT_SAVED });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
  expect(await marks(page)).toEqual({ total: 0, unsettled: 0 });

  await closeResult(page);
  mock.allowUpdates();
  await save(page);
  expect(inDb(mock)[500]).toBe(NEW);
  expect((await modals(page)).map(m => m.title)).toEqual(['更新失敗', '會議詳情']);
  expect(await page.evaluate(() => isEditMode)).toBe(false);
});

for (const { how, fault } of QUERY_FAILS) {
  for (const { real, verdict, title } of [
    { real: '其實改成了', verdict: { lost: true }, title: NEW },
    { real: '其實沒改到', verdict: { offline: true }, title: OLD },
  ]) {
    test(`第 60 列：修改單筆，斷線、之後也查不到（${how}），${real} → 說不確定，還在編輯`, async ({ page, mock }) => {
      mock.seed([...seriesRows, otherBooking]);
      planUpdates(mock, { 500: verdict });
      await prepare(page, { realReloadTimeout: how === '3 秒沒回應' });
      await startEdit(page, '單筆');
      failLookup(mock, fault);
      const startedAt = Date.now();
      await save(page);
      expect(Date.now() - startedAt, '查詢與重抓各最多等 3 秒').toBeLessThan(8000);

      expect(inDb(mock)[500]).toBe(title);
      expect(await onlyModal(page)).toEqual({ title: '不確定有沒有改成', message: UNSURE_EDIT });
      expect(await editingNow(page)).toEqual(STILL_EDITING);
      expect(await marks(page), '不確定的記號留著').toEqual({ total: 1, unsettled: 1 });
    });
  }
}

test('規則 26：斷線後用編號查，那場已被別人刪掉 → 說已經被刪除', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowUpdates(([id]) => { dropRows(mock, [id]); return { offline: true }; });
  await prepare(page);
  await startEdit(page, '單筆');
  await save(page);
  expect(inDb(mock)[500]).toBeUndefined();
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: GONE });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
  expect(await marks(page)).toEqual({ total: 0, unsettled: 0 });
});

test('規則 26：伺服器有回錯誤代碼 → 訊息照舊，不查', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 500: { serverError: true } });
  await prepare(page);
  await startEdit(page, '單筆');
  await save(page);
  expect(inDb(mock)[500]).toBe(OLD);
  expect((await onlyModal(page)).title).toBe('衝突檢查失敗');
  expect(lookups(mock)).toEqual([]);
});

for (const mode of ['單筆', '整串']) {
  test(`規則 23：修改${mode}斷線、還在用編號查的時候改去編輯另一筆 → 說的是第一次那筆，打到一半的內容留著`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    planUpdates(mock, all({ lost: true }));
    await prepare(page);
    await startEdit(page, mode);
    let release, reached = false;
    const gate = new Promise(done => { release = done; });
    mock.failReads(kind => { if (kind !== 'byId') return undefined; reached = true; return { wait: gate }; });
    await submitSidebar(page);
    await expect.poll(() => reached).toBe(true);
    await page.evaluate(() => {
      openEditForm(bookings.find(b => b.id === 900), 'single');
      document.getElementById('meetingTitle').value = '另一場改名';
    });
    release();
    await page.waitForFunction(() => isSubmitting === false);

    expect(inDb(mock)).toEqual({ ...all(mode === '整串' ? NEW : OLD), 500: NEW, 900: '另一場' });
    expect((await onlyModal(page)).message).toContain(NEW);
    expect(await editingNow(page)).toEqual([true, 900, '另一場改名']);
  });
}

// ---------- 修改整串 ----------
test('第 57 列：修改整串，其中 1 場剛被刪掉 → 成功 3、已被刪除 1', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 501: 'gone' });
  await prepare(page);
  await startEdit(page, '整串');
  await save(page);

  expect(inDb(mock)).toEqual({ 500: NEW, 502: NEW, 503: NEW, 900: '另一場' });
  const shown = await onlyModal(page);
  expect(shown.title).toBe('批量更新完成');
  expect(countsIn(shown.message)).toEqual({ updated: 3, failed: undefined, gone: 1, unsure: undefined });
  expect(await page.evaluate(() => isEditMode)).toBe(false);
  expect((await marks(page)).unsettled).toBe(0);
});

test('第 57 列：修改整串，4 場都被刪掉 → 說已經被刪除、沒有改到，還在編輯', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, all('gone'));
  await prepare(page);
  await startEdit(page, '整串');
  await save(page);

  expect(inDb(mock)).toEqual({ 900: '另一場' });
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: '這些會議已經被刪除，沒有改到。' });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
  await closeResult(page);
  await expect(tableTitles(page)).toHaveText(['另一場']);
});

test('第 61 列：第 1 場正常、第 2 場斷線但已改成、第 3 場斷線沒改到、第 4 場被刪掉 → 成功 2、更新失敗 1、已被刪除 1', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { 501: { lost: true }, 502: { offline: true }, 503: 'gone' });
  await prepare(page);
  await startEdit(page, '整串');
  await save(page);

  expect(inDb(mock)).toEqual({ 500: NEW, 501: NEW, 502: OLD, 900: '另一場' });
  const shown = await onlyModal(page);
  expect(shown.title).toBe('批量更新完成');
  expect(countsIn(shown.message)).toEqual({ updated: 2, failed: 1, gone: 1, unsure: undefined });
  expect(new URLSearchParams(lookups(mock)[0].search).get('id'), '全部送完後，只查斷線的那幾場').toBe('in.(501,502)');
  expect(await page.evaluate(() => isEditMode)).toBe(false);
  expect((await marks(page)).unsettled).toBe(0);
});

for (const { how, fault } of QUERY_FAILS) {
  test(`第 62 列：修改整串 4 場都斷線，之後也查不到（${how}）→ 說不確定，不說失敗、不說成功`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    planUpdates(mock, { ...all({ offline: true }), 500: { lost: true } });
    await prepare(page, { realReloadTimeout: how === '3 秒沒回應' });
    await startEdit(page, '整串');
    failLookup(mock, fault);
    await save(page);

    expect(inDb(mock)).toEqual({ 500: NEW, 501: OLD, 502: OLD, 503: OLD, 900: '另一場' });
    expect(await onlyModal(page)).toEqual({ title: '不確定有沒有改成', message: UNSURE_EDIT });
    expect(await editingNow(page)).toEqual(STILL_EDITING);
    expect(await marks(page)).toEqual({ total: 4, unsettled: 4 });
  });
}

test('規則 26：整串 1 場改成、3 場不確定，重抓也失敗 → 分開計數、結束編輯，請重新整理只說一次', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, { ...all({ offline: true }), 500: undefined });
  await prepare(page);
  await startEdit(page, '整串');
  failLookup(mock, { offline: true });
  await save(page);
  expect(inDb(mock)).toEqual({ 500: NEW, 501: OLD, 502: OLD, 503: OLD, 900: '另一場' });
  const shown = await onlyModal(page);
  expect(countsIn(shown.message)).toEqual({ updated: 1, failed: undefined, gone: undefined, unsure: 3 });
  expect(shown.message.match(/重新整理/g)).toHaveLength(1);
  expect(await page.evaluate(() => isEditMode)).toBe(false);
});

for (const { name, lookupFails, title, counts } of [
  { name: '2 場被刪、2 場斷線沒改到', lookupFails: false, title: '更新失敗', counts: { updated: undefined, failed: 2, gone: 2, unsure: undefined } },
  { name: '2 場被刪、2 場不確定', lookupFails: true, title: '不確定有沒有改成', counts: { updated: undefined, failed: undefined, gone: 2, unsure: 2 } },
]) {
  test(`規則 26：整串一場都沒改成、原因混合（${name}）→ 逐類計數，還在編輯`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    planUpdates(mock, { 500: 'gone', 501: 'gone', 502: { offline: true }, 503: { offline: true } });
    await prepare(page);
    await startEdit(page, '整串');
    if (lookupFails) failLookup(mock, { offline: true });
    await save(page);
    expect(inDb(mock)).toEqual({ 502: OLD, 503: OLD, 900: '另一場' });
    const shown = await onlyModal(page);
    expect(shown.title).toBe(title);
    expect(countsIn(shown.message)).toEqual(counts);
    expect(await editingNow(page)).toEqual(STILL_EDITING);
  });
}

test('規則 26：整串 4 場都斷線、查過都沒改到 → 說沒有改成、請檢查網路，還在編輯', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  planUpdates(mock, all({ offline: true }));
  await prepare(page);
  await startEdit(page, '整串');
  await save(page);
  expect(inDb(mock)).toEqual({ ...all(OLD), 900: '另一場' });
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: NOT_SAVED });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
});

// ---------- 刪除 ----------
for (const { mode, ids, toast, left } of [
  { mode: '單筆', ids: [500], toast: { key: 'notify.deleted' }, left: { 501: OLD, 502: OLD, 503: OLD, 900: '另一場' } },
  { mode: '整串', ids: IDS, toast: { key: 'notify.deletedN', n: 4 }, left: { 900: '另一場' } },
]) {
  test(`第 63 列：刪除${mode}，斷線但已刪掉 → 跟刪除成功一樣，週表上消失`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    mock.allowDeletes(() => ({ lost: true }));
    await prepare(page);
    await remove(page, ids);

    expect(inDb(mock)).toEqual(left);
    expect(await modals(page)).toEqual([]);
    expect(await toasts(page)).toEqual([await page.evaluate(({ key, n }) => t(key, { n }), toast)]);
    await expect(tableTitles(page)).toHaveText(['另一場']);
    await expect(page.locator('#loadingOverlay')).toBeHidden();
    expect((await marks(page)).unsettled).toBe(0);
  });

  test(`第 64 列：刪除${mode}時斷線、沒刪到 → 刪除失敗，會議還在；再刪一次就刪掉`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    mock.allowDeletes(() => ({ offline: true }));
    await prepare(page);
    await remove(page, ids);

    expect(inDb(mock)).toEqual({ ...all(OLD), 900: '另一場' });
    expect((await onlyModal(page)).title).toBe('刪除失敗');
    expect(await toasts(page)).toEqual([]);
    expect(await marks(page)).toEqual({ total: 0, unsettled: 0 });
    await closeResult(page);
    await expect(tableTitles(page)).toHaveText([OLD, '另一場']);

    mock.allowDeletes();
    await remove(page, ids);
    expect(inDb(mock)).toEqual(left);
    expect(await modals(page)).toHaveLength(1);
  });
}

for (const { how, fault, real, verdict, stays } of [
  { ...QUERY_FAILS[0], real: '其實刪掉了', verdict: { lost: true }, stays: false },
  { ...QUERY_FAILS[0], real: '其實沒刪到', verdict: { offline: true }, stays: true },
  { ...QUERY_FAILS[1], real: '其實刪掉了', verdict: { lost: true }, stays: false },
]) {
  test(`第 65 列：刪除時斷線，之後也查不到（${how}），${real} → 說不確定，不說失敗、不說成功`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    mock.allowDeletes(() => verdict);
    await prepare(page, { realReloadTimeout: how === '3 秒沒回應' });
    failLookup(mock, fault);
    const startedAt = Date.now();
    await remove(page, [500]);
    expect(Date.now() - startedAt, '查詢與重抓各最多等 3 秒').toBeLessThan(8000);

    expect(inDb(mock)[500]).toBe(stays ? OLD : undefined);
    expect(await onlyModal(page)).toEqual({ title: '不確定有沒有刪掉', message: UNSURE_DELETE });
    expect(await toasts(page)).toEqual([]);
    expect(await marks(page)).toEqual({ total: 1, unsettled: 1 });
  });
}

test('規則 27：整串刪除斷線，查到還有任何一場在 → 算沒刪成', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowDeletes(() => { dropRows(mock, [500, 501, 502]); return { offline: true }; });
  await prepare(page);
  await remove(page, IDS);
  expect(inDb(mock)).toEqual({ 503: OLD, 900: '另一場' });
  expect((await onlyModal(page)).title).toBe('刪除失敗');
  expect(await toasts(page)).toEqual([]);
});

test('規則 27：伺服器有回錯誤代碼 → 照舊說刪除失敗，不查', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowDeletes(() => ({ serverError: true }));
  await prepare(page);
  await remove(page, [500]);
  expect(inDb(mock)[500]).toBe(OLD);
  expect((await onlyModal(page)).title).toBe('刪除失敗');
  expect(lookups(mock)).toEqual([]);
});

// ---------- 訂成的訊息 ----------
test('規則 26：整串 4 場伺服器都有回錯誤代碼 → 維持「所有預約更新都失敗了」，不查', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowUpdates(() => ({ serverError: true }));
  await prepare(page);
  await startEdit(page, '整串');
  await save(page);
  expect(await onlyModal(page)).toEqual({ title: '更新失敗', message: '所有預約更新都失敗了，請稍後重試。' });
  expect(lookups(mock)).toEqual([]);
  expect(await editingNow(page)).toEqual(STILL_EDITING);
});

/** 寫入的 15 秒上限縮短；要在 prepare() 之後呼叫，才不會連它放寬的那個上限一起縮短。 */
const shortenWriteTimeout = page => page.evaluate(() => {
  const original = window.setTimeout;
  window.setTimeout = (fn, ms, ...args) => original(fn, ms === 15000 ? 1500 : ms, ...args);
});

test('第 66 列：修改單筆，15 秒沒有回應 → 說不確定，還在編輯', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowUpdates(() => ({ hang: true }));
  await prepare(page);
  await startEdit(page, '單筆');
  await shortenWriteTimeout(page);
  await save(page);
  expect(await onlyModal(page)).toEqual({ title: '不確定有沒有改成', message: UNSURE_EDIT });
  expect(await editingNow(page)).toEqual(STILL_EDITING);
  expect(inDb(mock)[500]).toBe(OLD);
  expect(await marks(page), '之後才寫進去時，還認得是自己改的').toEqual({ total: 1, unsettled: 1 });
});

test('第 67 列：修改整串，第 2 場 15 秒沒有回應 → 停止送出，成功 1、不確定 1、還沒送出 2', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  const sent = [];
  mock.allowUpdates(([id]) => { sent.push(Number(id)); return Number(id) === 501 ? { hang: true } : undefined; });
  await prepare(page);
  await startEdit(page, '整串');
  await shortenWriteTimeout(page);
  await save(page);
  const { message } = await onlyModal(page);
  expect(message).toContain('成功更新：</strong>1 個預約');
  expect(message).toContain('不確定有沒有改成，請重新整理頁面確認：</strong>1 個預約');
  expect(message).toContain('還沒送出：</strong>2 個預約');
  expect(message).not.toContain('更新失敗');
  expect(sent).toEqual([500, 501]);
  expect(inDb(mock)).toEqual({ 500: NEW, 501: OLD, 502: OLD, 503: OLD, 900: '另一場' });
});

test('第 67 列：修改整串，第 1 場就 15 秒沒有回應 → 說不確定，還在編輯', async ({ page, mock }) => {
  mock.seed([...seriesRows, otherBooking]);
  mock.allowUpdates(() => ({ hang: true }));
  await prepare(page);
  await startEdit(page, '整串');
  await shortenWriteTimeout(page);
  await save(page);
  const { title, message } = await onlyModal(page);
  expect(title).toBe('不確定有沒有改成');
  expect(message).toContain('重新整理頁面確認：</strong>1 個預約');
  expect(message).toContain('還沒送出：</strong>3 個預約');
  expect(await editingNow(page)).toEqual(STILL_EDITING);
});

for (const { mode, ids } of [{ mode: '單筆', ids: [500] }, { mode: '整串', ids: IDS }]) {
  test(`第 68 列：刪除${mode}，15 秒沒有回應 → 說不確定，會議還在畫面上`, async ({ page, mock }) => {
    mock.seed([...seriesRows, otherBooking]);
    mock.allowDeletes(() => ({ hang: true }));
    await prepare(page);
    await shortenWriteTimeout(page);
    await remove(page, ids);
    expect(await onlyModal(page)).toEqual({ title: '不確定有沒有刪掉', message: UNSURE_DELETE });
    expect(await toasts(page)).toEqual([]);
    await expect(tableTitles(page).filter({ hasText: OLD })).toHaveCount(1);
    expect(await marks(page)).toEqual({ total: ids.length, unsettled: ids.length });
  });
}

test('A14：訂每月 3 個月，等重抓時把表單的頻率改掉 → 成功視窗的期間仍是 3個月', async ({ page, mock }) => {
  mock.allowInserts();
  await prepare(page);
  await fillSidebarBasics(page, { title: '我的會議', room: '302', date: FOUR[0], startTime: '10:00', endTime: '11:00', organizer: 'Ray' });
  await setSidebarRecurring(page, { type: 'monthly', weeks: 13 });
  let release, reached = false;
  const gate = new Promise(done => { release = done; });
  mock.failReads(kind => { if (kind !== 'load') return undefined; reached = true; return { wait: gate }; });
  await submitSidebar(page);
  await expect.poll(() => reached).toBe(true);
  await page.evaluate(() => { document.getElementById('recurringType').value = 'weekly'; });
  release();
  await page.waitForFunction(() => isSubmitting === false);

  expect(mock.table.rows).toHaveLength(3);
  const period = (await onlyModal(page)).message.split('<br>').find(l => l.includes('期間'));
  expect(period).toContain('3個月');
});
