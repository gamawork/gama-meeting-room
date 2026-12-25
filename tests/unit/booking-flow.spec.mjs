// F9：共用送出路徑接線測試。日曆彈窗（mycalSubmitBooking）與側欄（submitBooking）
// 都走 checkAndSaveBookings() → saveBooking()，時段防撞三層全在，這裡驗證接線本身是對的：
// 送出的內容正確、衝突檢查真的有先跑、409/23P01 會被接住、雙擊只送一次。
import { test, expect, SLOT_CONFLICT_CODES } from './support/mock-supabase.mjs';
import {
  gotoApp, setMycalMe, openMycalTab, openTableTab, openMycalBookingPopup, fillMycalBookingTitle,
  setMycalRecurring, submitMycalBooking, fillSidebarBasics, setSidebarRecurring, submitSidebar,
} from './support/app.mjs';

test.describe('(a) 日曆彈窗：空檔點開 → 填主題 → 送出', () => {
  test('POST body 正確，且送出前有先發衝突檢查的 GET', async ({ page, mock }) => {
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, 'Design Review');
    mock.allowInserts();

    const before = mock.requestLog.length;
    await submitMycalBooking(page);
    await expect(page.locator('#mycalBookingModal')).toBeHidden();

    const newEntries = mock.requestLog.slice(before);
    const postIdx = newEntries.findIndex(e => e.method === 'POST');
    const conflictGetIdx = newEntries.findIndex(e => e.method === 'GET' && e.search.includes('in.'));
    expect(postIdx, JSON.stringify(newEntries)).toBeGreaterThan(-1);
    expect(conflictGetIdx, JSON.stringify(newEntries)).toBeGreaterThan(-1);
    expect(conflictGetIdx).toBeLessThan(postIdx);

    expect(mock.insertCalls).toHaveLength(1);
    const body = mock.insertCalls[0][0];
    expect(body).toMatchObject({
      date: '2026-10-07', room: '302', start_time: '10:00', end_time: '10:30',
      title: 'Design Review', organizer: 'Ray', attendees: null,
    });
  });
});

test.describe('(b) 日曆彈窗：週期預約', () => {
  test('送出筆數與日期等於 generateRecurringDates() 的結果', async ({ page, mock }) => {
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '週會');
    await setMycalRecurring(page, { type: 'weekly', weeks: 3 });
    mock.allowInserts();

    const expectedDates = await page.evaluate(() => generateRecurringDates('2026-10-07', 'weekly', 3));
    expect(expectedDates).toEqual(['2026-10-07', '2026-10-14', '2026-10-21']);

    await submitMycalBooking(page);
    await expect(page.locator('#mycalBookingModal')).toBeHidden();

    expect(mock.insertCalls).toHaveLength(3);
    expect(mock.insertCalls.map(c => c[0].date)).toEqual(expectedDates);
    for (const call of mock.insertCalls) {
      expect(call[0]).toMatchObject({ room: '302', start_time: '10:00', end_time: '10:30', title: '週會', organizer: 'Ray' });
    }
  });
});

test.describe('(c) 日曆彈窗：假回應 409/23P01', () => {
  test('錯誤訊息出現在日曆彈窗內，彈窗不關', async ({ page, mock }) => {
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, 'Design Review');
    mock.allowInserts(() => ({ conflict: SLOT_CONFLICT_CODES[0] }));

    await submitMycalBooking(page);

    // 彈窗維持開啟、輸入保留
    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    await expect(page.locator('#mycalFTitle')).toHaveValue('Design Review');
    // 錯誤顯示在彈窗自己的提示行，不是被彈窗蓋住看不到的 #bookingModal
    await expect(page.locator('#mycalFreeHint')).toHaveClass(/mycal-bad/);
    const expectedMsg = await page.evaluate(() => t('error.slotTakenByOther'));
    await expect(page.locator('#mycalFreeHint')).toContainText(expectedMsg);
    const topModalDisplay = await page.locator('#bookingModal').evaluate(el => getComputedStyle(el).display);
    expect(topModalDisplay).toBe('none');
  });
});

test.describe('(d) 側欄：送出同樣走到同一支 POST', () => {
  test('POST body 正確', async ({ page, mock }) => {
    await gotoApp(page);
    await fillSidebarBasics(page, {
      title: '側欄會議', room: '302', date: '2026-10-08', startTime: '14:00', endTime: '14:30', organizer: 'Ray',
    });
    mock.allowInserts();
    await submitSidebar(page);
    await expect(page.locator('#bookingModal')).toBeVisible();

    expect(mock.insertCalls).toHaveLength(1);
    expect(mock.insertCalls[0][0]).toMatchObject({
      date: '2026-10-08', room: '302', start_time: '14:00', end_time: '14:30',
      title: '側欄會議', organizer: 'Ray',
    });
  });
});

test.describe('(e) 雙擊送出只發出一次 POST（重入鎖 isSubmitting）', () => {
  // 用真的滑鼠連點兩下測不出這顆鎖：submitBooking()/mycalSubmitBooking() 一開頭就同步
  // isSubmitting=true 並 showLoading(true) 把送出鈕 disabled，兩者幾乎同時生效，Playwright
  // 帶 actionability 檢查的 page.click() 對 disabled 按鈕連點兩次，第二次只會等按鈕重新啟用
  // （已經送出完成之後）才真的點下去，測不到「衝突檢查到寫入之間的空窗」這個重入鎖真正要擋的情境。
  // 直接呼叫兩次全域函式，繞過 DOM disabled 檢查，才是在測 isSubmitting 這顆鎖本身。
  test('側欄：submitBooking() 疊呼叫兩次', async ({ page, mock }) => {
    mock.setLatency(250); // 撐開衝突檢查到寫入之間的空窗
    await gotoApp(page);
    await fillSidebarBasics(page, {
      title: '雙擊測試', room: '302', date: '2026-10-09', startTime: '09:00', endTime: '09:30', organizer: 'Ray',
    });
    mock.allowInserts();

    await page.evaluate(() => { submitBooking(); submitBooking(); });
    await expect(page.locator('#bookingModal')).toBeVisible({ timeout: 10_000 });
    expect(mock.insertCalls).toHaveLength(1);
  });

  test('日曆彈窗：mycalSubmitBooking() 疊呼叫兩次', async ({ page, mock }) => {
    mock.setLatency(250);
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-10', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '雙擊測試');
    mock.allowInserts();

    await page.evaluate(() => {
      const fakeEvent = { preventDefault() {} };
      mycalSubmitBooking(fakeEvent);
      mycalSubmitBooking(fakeEvent);
    });
    await expect(page.locator('#mycalBookingModal')).toBeHidden({ timeout: 10_000 });
    expect(mock.insertCalls).toHaveLength(1);
  });
});

test.describe('日曆彈窗週期預約部分失敗（第 2 筆假回 23P01）', () => {
  test('彈窗關閉、最上層改用列出失敗日期的 modal（跟側欄部分失敗同一種呈現），不出現「已新增 N 筆」的 toast', async ({ page, mock }) => {
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '週會-部分失敗');
    await setMycalRecurring(page, { type: 'weekly', weeks: 2 });

    let callCount = 0;
    mock.allowInserts(() => {
      callCount++;
      if (callCount === 2) return { conflict: SLOT_CONFLICT_CODES[0] };
      return undefined;
    });

    await submitMycalBooking(page);
    await expect(page.locator('#mycalBookingModal')).toBeHidden();

    expect(mock.insertCalls).toHaveLength(2);
    // 第一筆成功、確實寫進資料庫
    expect(mock.table.rows.some(r => r.date === '2026-10-07')).toBe(true);
    expect(mock.table.rows.some(r => r.date === '2026-10-14')).toBe(false);

    // 最上層是列出失敗日期的 modal，不是「已新增 N 筆」的 toast
    await expect(page.locator('#bookingModal')).toBeVisible();
    const modalMessage = await page.locator('#modalMessage').innerHTML();
    expect(modalMessage).toContain('2026-10-14');

    const toastHidden = await page.locator('#mycalToast').isHidden();
    expect(toastHidden).toBe(true);
  });

  test('第一次就失敗、成功的在下個月：畫面跟著第一筆成功的紀錄走，黃色落格看得到', async ({ page, mock }) => {
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await page.evaluate(() => mycalSetScale('month', '2026-10-28'));
    await openMycalBookingPopup(page, { date: '2026-10-28', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '週會-首次失敗');
    await setMycalRecurring(page, { type: 'weekly', weeks: 2 });

    let callCount = 0;
    mock.allowInserts(() => {
      callCount++;
      if (callCount === 1) return { conflict: SLOT_CONFLICT_CODES[0] };
      return undefined;
    });

    await submitMycalBooking(page);
    await expect(page.locator('#mycalBookingModal')).toBeHidden();
    expect(mock.table.rows.some(r => r.date === '2026-11-04')).toBe(true);

    // 月檢視要翻到 11 月，11/4 那筆以黃色落格出現
    const cursor = await page.evaluate(() => mycalState.cursor.getMonth() + 1);
    expect(cursor).toBe(11);
    // 限定在 11/4 那一格斷言，不要對整頁 .mycal-new 計數（審查 L 級 finding：原本沒限定
    // 格子，月檢視如果別的格子也意外套上 mycal-new，這條測試看不出來）。
    await expect(page.locator('.mycal-day-cell[data-date="2026-11-04"] .mycal-new')).toHaveCount(1);
  });
});

test.describe('第 1 層防撞：假表裡先放一筆衝突的預約，POST 不該發生', () => {
  // 原本共用送出路徑的第 1 層防撞閘門（checkAndSaveBookings 裡呼叫
  // checkRecurringConflicts 的那段）完全沒被測到——拔掉判斷（M11）或只檢查第一個日期（M12），
  // 49 條既有測試照樣全綠。這裡補三條，各自對應日曆彈窗單次、日曆彈窗週期（撞在非第一次）、
  // 側欄單次三種路徑。

  test('(a) 日曆彈窗單次預約撞到既有會議：送出鈕被本地即時檢查擋下（disabled），insertCalls 為 0', async ({ page, mock }) => {
    mock.seed([
      { id: 100, date: '2026-10-07', room: '302', start_time: '10:00:00', end_time: '10:30:00', title: '既有會議', organizer: 'Someone', attendees: null },
    ]);
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    // 跟既有會議完全相同的時段／房間；mycalOpenBooking() 開窗時的 mycalValidate() 就會用本地
    // 已載入的 bookings 擋下（mycalIsFree），把送出鈕直接 disable——連點都點不下去。
    // 這條測的是「本地即時檢查」這一層本身（CLAUDE.md 定義的時段防撞第 1 層是
    // checkRecurringConflicts，不是這裡；伺服器端那道檢查由 (b)(c) 負責，見下方註解與
    // review-unit-tests-r2.md R2-5：這裡不點送出、insertCalls 為 0 是同義反覆，不代表任何一層
    // 伺服器端檢查失效都會被這條抓到）。
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '撞期會議');
    // 不呼叫 mock.allowInserts()：這條本來就不該有任何 POST，任何一筆 POST 都直接變成
    // violation，由 page fixture 的 teardown 判定失敗（R2-2）。

    // 不呼叫 submitMycalBooking()：送出鈕就是被本地即時檢查 disable，click() 只會一路等到
    // timeout（實測過），這裡直接斷言按鈕狀態跟提示文字才是這一層真正要驗的行為。
    await expect(page.locator('#mycalConfirmBtn')).toBeDisabled();
    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    await expect(page.locator('#mycalFreeHint')).toHaveClass(/mycal-bad/);
    const expectedHint = await page.evaluate(() => t('mycal.booking.hintTaken', { room: tRoom('302') }));
    await expect(page.locator('#mycalFreeHint')).toHaveText(expectedHint);
    expect(mock.insertCalls).toHaveLength(0);
  });

  test('(b) 日曆彈窗週期預約：只有第 2 次撞到既有會議 → 出現確認框，按「回去改」後沒有任何 POST（抓 M12：只檢查第一個日期）', async ({ page, mock }) => {
    // 衝突刻意放在第 2 次（10/14），第 1 次（10/07）本地沒有衝突，所以 mycalValidate() 會放行、
    // 真的送到 mycalSubmitBooking → checkAndSaveBookings → checkRecurringConflicts(['2026-10-07','2026-10-14'],...)。
    // M12（只拿 datesToBook.slice(0,1) 做檢查）會漏掉 10/14 這筆，讓兩次都寫進去。
    mock.seed([
      { id: 101, date: '2026-10-14', room: '302', start_time: '10:00:00', end_time: '10:30:00', title: '既有會議', organizer: 'Someone', attendees: null },
    ]);
    await gotoApp(page);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '週期撞期');
    await setMycalRecurring(page, { type: 'weekly', weeks: 2 });
    // R2-2：不呼叫 mock.allowInserts()。這條期望「完全沒有 POST」，任何一筆 POST 都會因為
    // insertHandler 是 null 而被 mock 直接記成 violation 並 abort，由 page fixture 的
    // teardown 判定失敗——不必再靠讀取 insertCalls 的時機來判斷有沒有寫入。

    await submitMycalBooking(page);
    // D-5（2026-12-23）：撞到部分日期改成先問要不要跳過，沒按「跳過」前一筆都不寫（docs/預約規則.md 第 11、12 條）
    await expect(page.locator('#skipConflictModal')).toBeVisible();
    await expect(page.locator('#skipConflictList')).toContainText('2026-10-14');
    await page.click('#skipConflictBack');

    // R2-2（原本的踩坑）：先前在這裡用「等 UI 訊號 settle 再讀 insertCalls」，但 #bookingModal
    // 可見／#mycalFreeHint 變 mycal-bad 這兩個訊號在「衝突提示剛顯示」的當下就已經成立，
    // 不代表 checkAndSaveBookings() 的整個 for 迴圈（含所有 POST）都跑完了——對抗式再審用
    // mock.setLatency(1500) 撐開送出流程後，M15（拿掉 index.html 的 conflict return null，
    // 也就是「顯示衝突訊息但照樣寫入」）在這個寫法下會全綠（假陰性）。
    // 真正代表流程結束的訊號是 isSubmitting 變回 false（submitBooking()/mycalSubmitBooking()
    // 用同一顆全域重入鎖，finally 區塊才會把它設回 false），等到這裡才讀取／斷言後續狀態，
    // 不管零延遲還是加了延遲都一樣可靠。
    await page.waitForFunction(() => isSubmitting === false);

    await expect(page.locator('#skipConflictModal')).toBeHidden();
    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    expect(mock.insertCalls).toHaveLength(0);
  });

  test('(c) 側欄送出撞到既有會議：不該有任何 POST（側欄沒有本地即時檢查，直接驗證 checkAndSaveBookings 本身）', async ({ page, mock }) => {
    // 側欄的 validateBookingForm() 只檢查必填欄位，沒有 mycalValidate() 那種本地 mycalIsFree
    // 預檢，所以這條會真的走到 checkAndSaveBookings → checkRecurringConflicts 的伺服器端檢查，
    // 直接驗證 M11（忽略衝突結果照樣寫入）、M15（顯示衝突訊息但照樣寫入）會不會讓這裡變紅。
    mock.seed([
      { id: 102, date: '2026-10-11', room: '302', start_time: '14:00:00', end_time: '14:30:00', title: '既有會議', organizer: 'Someone', attendees: null },
    ]);
    await gotoApp(page);
    await fillSidebarBasics(page, {
      title: '側欄撞期', room: '302', date: '2026-10-11', startTime: '14:00', endTime: '14:30', organizer: 'Ray',
    });
    // R2-2：同 (b)，不呼叫 mock.allowInserts()，任何 POST 都直接是 violation。
    await submitSidebar(page);

    // 同 (b)：等 isSubmitting 變回 false，代表 checkAndSaveBookings() 整段（含所有可能的
    // POST）真的跑完了，不是只等某個 UI 訊號提前出現。
    await page.waitForFunction(() => isSubmitting === false);

    await expect(page.locator('#bookingModal')).toBeVisible();
    const modalMessage = await page.locator('#modalMessage').innerHTML();
    expect(modalMessage).toContain('2026-10-11');
    expect(mock.insertCalls).toHaveLength(0);
  });
});

test.describe('MTG-13：送出後的結果訊息（範例表見 docs/預約規則.md，編號相同）', () => {
  const DATE = '2026-10-14';
  const FOUR_WEEKS = ['2026-10-14', '2026-10-21', '2026-10-28', '2026-11-04'];
  const othersRow = (date = DATE) => ({
    date, room: '302', start_time: '10:00', end_time: '11:00', title: '別人的會議', organizer: 'Angus', attendees: null,
  });

  /** 開頁、切中文、週表翻到 10/14 那週，並記下之後跳出的每一則訊息視窗（驗「最多一則」）。 */
  async function prepare(page, lang = 'zh') {
    await gotoApp(page);
    await page.evaluate(lang => {
      setLang(lang);
      currentWeekStart = new Date(2026, 9, 12);
      updateWeekDisplay();
      updateSchedule();
      window.__modals = [];
      const original = showModal;
      showModal = (title, message, ...rest) => {
        window.__modals.push({ title, message });
        return original(title, message, ...rest);
      };
    }, lang);
  }
  const fillForm = (page, over = {}) => fillSidebarBasics(page, {
    title: '我的會議', room: '302', date: DATE, startTime: '10:00', endTime: '11:00', organizer: 'Ray', ...over,
  });
  const settled = page => page.waitForFunction(() => isSubmitting === false);
  const modals = page => page.evaluate(() => window.__modals);
  /** 關掉訊息後，週表上 10/14 那週看得到的會議主題。 */
  async function closeAndReadTable(page) {
    await page.locator('#bookingModal .modal-buttons .btn').click();
    await expect(page.locator('#bookingModal')).toBeHidden();
    return page.locator('#scheduleBody .meeting-title').allTextContents();
  }
  const expectFormKept = async (page, title = '我的會議') => {
    await expect(page.locator('#meetingTitle')).toHaveValue(title);
    await expect(page.locator('#meetingDate')).toHaveValue(DATE);
    await expect(page.locator('#startTime')).toHaveValue('10:00');
    await expect(page.locator('#organizer')).toHaveValue('Ray');
  };
  /** 別人在「查完空檔」與「寫入」之間先訂走這些日期：第一筆寫入到達時才放進假表，由假後端的約束擋下。 */
  function othersTakeBeforeWrite(mock, dates, verdictOf = () => undefined) {
    let taken = false;
    mock.allowInserts(([row]) => {
      if (!taken) mock.table.insert(dates.map(othersRow));
      taken = true;
      return verdictOf(row);
    });
  }
  async function openCalendarPopup(page) {
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: DATE, s: 600, e: 660, room: '302' });
    await fillMycalBookingTitle(page, '我的會議');
  }

  test('第 1 列：兩人都查到空檔、同時送出 → 慢的只看到「被別人訂走」，關掉後週表看得到對方那筆、表單還在', async ({ page, peerPage, mock }) => {
    mock.allowInserts();
    await prepare(page);
    await prepare(peerPage);
    await fillForm(page, { title: 'A 的會議' });
    await fillForm(peerPage, { title: 'B 的會議' });
    mock.holdInsertsUntilChecked(2);
    await submitSidebar(page);
    await expect.poll(() => mock.insertCalls.length).toBe(1); // A 的寫入先到，扣在門口等 B 查完
    await submitSidebar(peerPage);
    await settled(page);
    await settled(peerPage);

    expect(mock.insertCalls, 'B 也要真的送出寫入，才算排演到同時搶').toHaveLength(2);
    expect(mock.table.rows.map(r => r.title)).toEqual(['A 的會議']);
    expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);

    const shown = await modals(peerPage);
    expect(shown.map(m => m.message).join('\n')).not.toContain('網路');
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('預約失敗 - 時間衝突');
    expect(shown[0].message).toContain('被別人訂走');
    expect(shown[0].message).toContain('週表已更新');
    expect(await closeAndReadTable(peerPage)).toEqual(['A 的會議']);
    await expectFormKept(peerPage, 'B 的會議');
  });

  test('第 2 列：對方已寫入、我才送出 → 撞期清單，週表更新', async ({ page, mock }) => {
    await prepare(page);
    await fillForm(page);
    mock.table.insert([othersRow()]); // 我開頁之後對方才訂的，本地還不知道
    await submitSidebar(page); // 不 allowInserts()：這條不該有任何寫入
    await settled(page);

    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('預約失敗 - 時間衝突');
    expect(shown[0].message).toContain('別人的會議');
    expect(shown[0].message).toContain('週表已更新');
    expect(await closeAndReadTable(page)).toEqual(['別人的會議']);
    await expectFormKept(page);
  });

  for (const { row, name, peer } of [
    { row: 3, name: '時段頭尾相接', peer: { startTime: '11:00', endTime: '12:00' } },
    { row: 4, name: '不同會議室', peer: { room: '301' } },
  ]) {
    test(`第 ${row} 列：同時送出、${name} → 兩人都成功`, async ({ page, peerPage, mock }) => {
      mock.allowInserts();
      await prepare(page);
      await prepare(peerPage);
      await fillForm(page);
      await fillForm(peerPage, peer);
      mock.holdInsertsUntilChecked(2);
      await submitSidebar(page);
      await submitSidebar(peerPage);
      await settled(page);
      await settled(peerPage);
      expect(mock.table.rows).toHaveLength(2);
      expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);
      expect((await modals(peerPage)).map(m => m.title)).toEqual(['會議詳情']);
    });
  }

  test('第 5 列：寫入時斷線 → 請檢查網路連線，不說被搶、不重抓週表', async ({ page, mock }) => {
    mock.allowInserts(() => ({ offline: true }));
    await prepare(page);
    await fillForm(page);
    const loadsBefore = mock.requestLog.filter(e => e.search.includes('order=')).length;
    await submitSidebar(page);
    await settled(page);
    expect(mock.table.rows).toHaveLength(0);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('預約失敗');
    expect(shown[0].message).toContain('請檢查網路連線');
    expect(shown[0].message).toContain(DATE);
    expect(shown[0].message).not.toContain('被別人訂走');
    expect(mock.requestLog.filter(e => e.search.includes('order='))).toHaveLength(loadsBefore);
    await expectFormKept(page);
  });

  test('第 6 列：查空檔時就斷線 → 維持現有的衝突檢查失敗訊息，不寫入', async ({ page, mock }) => {
    await prepare(page);
    await fillForm(page);
    mock.failReads(kind => kind === 'check' && { offline: true });
    await submitSidebar(page); // 不 allowInserts()：這條不該有任何寫入
    await settled(page);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('預約失敗');
    expect(shown[0].message).toContain('衝突檢測時發生錯誤');
    await expectFormKept(page);
  });

  for (const [how, fault] of [['斷線', { offline: true }], ['一直沒回應', { hang: true }]]) {
    test(`第 7 列：被搶、重抓週表也${how} → 被別人訂走＋請重新整理頁面，最多等 3 秒，不跳載入失敗`, async ({ page, mock }) => {
      await prepare(page);
      await fillForm(page);
      othersTakeBeforeWrite(mock, [DATE]);
      mock.failReads(kind => kind === 'load' && fault);
      const startedAt = Date.now();
      await submitSidebar(page);
      await settled(page);
      expect(Date.now() - startedAt).toBeLessThan(5000);
      expect(mock.table.rows.map(r => r.title)).toEqual(['別人的會議']);
      const shown = await modals(page);
      expect(shown).toHaveLength(1);
      expect(shown[0].message).toContain('被別人訂走');
      expect(shown[0].message).toContain('請重新整理頁面');
      expect(shown[0].message).not.toContain('週表已更新');
      await expect(page.locator('#loadingOverlay')).toBeHidden();
      await expectFormKept(page);
    });
  }

  test('第 8 列：訂 4 週、4 天都被搶 → 被別人訂走＋4 個日期，沒有「網路」', async ({ page, mock }) => {
    await prepare(page);
    await fillForm(page);
    await setSidebarRecurring(page, { type: 'weekly', weeks: 4 });
    othersTakeBeforeWrite(mock, FOUR_WEEKS);
    await submitSidebar(page);
    await settled(page);
    expect(mock.table.rows.filter(r => r.title === '我的會議')).toHaveLength(0);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('預約失敗 - 時間衝突');
    expect(shown[0].message).toContain('被別人訂走');
    expect(shown[0].message).not.toContain('網路');
    for (const date of FOUR_WEEKS) expect(shown[0].message).toContain(date);
    await expectFormKept(page);
  });

  test('第 9 列：訂 4 週、2 天被搶 2 天斷線 → 兩段原因，各列自己的日期', async ({ page, mock }) => {
    await prepare(page);
    await fillForm(page);
    await setSidebarRecurring(page, { type: 'weekly', weeks: 4 });
    const [d1, d2, d3, d4] = FOUR_WEEKS;
    othersTakeBeforeWrite(mock, [d1, d3], row => [d2, d4].includes(row.date) && { offline: true });
    await submitSidebar(page);
    await settled(page);
    expect(mock.table.rows.filter(r => r.title === '我的會議')).toHaveLength(0);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    const parts = shown[0].message.split('<br><br>');
    const datesIn = part => FOUR_WEEKS.filter(d => part.includes(d));
    expect(datesIn(parts.find(p => p.includes('被別人訂走')))).toEqual([d1, d3]);
    expect(datesIn(parts.find(p => p.includes('網路')))).toEqual([d2, d4]);
  });

  test('第 10 列：行事曆視窗單筆被搶 → 紅字在視窗內、視窗不關，關掉後週表看得到對方那筆', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    othersTakeBeforeWrite(mock, [DATE]);
    await submitMycalBooking(page);
    await settled(page);
    expect(mock.table.rows.map(r => r.title)).toEqual(['別人的會議']);
    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    const hint = page.locator('#mycalFreeHint');
    await expect(hint).toHaveClass(/mycal-bad/);
    await expect(hint).toContainText('被別人訂走');
    await expect(hint).toContainText('週表已更新');
    await expect(hint).not.toContainText('網路');
    await expect(page.locator('#mycalFTitle')).toHaveValue('我的會議');
    expect(await modals(page)).toHaveLength(0);

    await page.keyboard.press('Escape');
    await openTableTab(page);
    await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(['別人的會議']);
  });

  test('第 10 列＋第 7 列：行事曆視窗被搶、重抓超過 3 秒才回來 → 晚到的資料不會蓋掉紅字', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    othersTakeBeforeWrite(mock, [DATE], () => { mock.setLatency(4000); });
    await submitMycalBooking(page);
    await settled(page);
    const hint = page.locator('#mycalFreeHint');
    await expect(hint).toContainText('請重新整理頁面');
    await page.waitForTimeout(1500); // 等過第 4 秒，讓沒取消的回應有機會進來
    await expect(hint).toContainText('被別人訂走');
    await expect(hint).toContainText('請重新整理頁面');
  });

  test('行事曆視窗寫入時斷線 → 紅字說檢查網路，視窗不關', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    mock.allowInserts(() => ({ offline: true }));
    await submitMycalBooking(page);
    await settled(page);
    await expect(page.locator('#mycalBookingModal')).toBeVisible();
    await expect(page.locator('#mycalFreeHint')).toHaveClass(/mycal-bad/);
    await expect(page.locator('#mycalFreeHint')).toContainText('請檢查網路連線');
    expect(await modals(page)).toHaveLength(0);
  });

  test('第 11 列：連按兩下送出 → 寫入 1 筆、一則成功訊息', async ({ page, mock }) => {
    mock.allowInserts();
    await prepare(page);
    await fillForm(page);
    await page.evaluate(() => { submitBooking(); submitBooking(); });
    await settled(page);
    expect(mock.insertCalls).toHaveLength(1);
    expect(mock.table.rows).toHaveLength(1);
    expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);
  });

  for (const from of ['側欄', '行事曆視窗']) {
    test(`第 12 列（${from}）：訂 4 週、1 天被搶 1 天斷線 → 結果視窗依原因分兩行，重抓失敗也不跳載入失敗`, async ({ page, mock }) => {
      await prepare(page);
      const [d1, d2, d3, d4] = FOUR_WEEKS;
      if (from === '側欄') {
        await fillForm(page);
        await setSidebarRecurring(page, { type: 'weekly', weeks: 4 });
      } else {
        await openCalendarPopup(page);
        await setMycalRecurring(page, { type: 'weekly', weeks: 4 });
      }
      othersTakeBeforeWrite(mock, [d2], row => row.date === d3 && { offline: true });
      mock.failReads(kind => kind === 'load' && { offline: true });
      await (from === '側欄' ? submitSidebar(page) : submitMycalBooking(page));
      await settled(page);
      await page.waitForTimeout(1500); // 側欄成功後原本會在 1 秒後再載入一次

      expect(mock.table.rows.filter(r => r.title === '我的會議').map(r => r.date)).toEqual([d1, d4]);
      const shown = await modals(page);
      expect(shown.map(m => m.title)).toEqual(['會議詳情']);
      const lines = shown[0].message.split('<br>');
      const datesIn = line => FOUR_WEEKS.filter(d => line.includes(d));
      expect(datesIn(lines.find(l => l.includes('被別人訂走')))).toEqual([d2]);
      expect(datesIn(lines.find(l => l.includes('部分日期預約失敗')))).toEqual([d3]);
      expect(shown[0].message).toContain('請重新整理頁面');
    });
  }

  const [D1, D2, D3, D4] = FOUR_WEEKS;
  /** 從指定的入口填好表單（weeks > 1 就勾每週），送出另外按。 */
  async function fillFrom(page, from, weeks = 1) {
    if (from === '側欄') {
      await fillForm(page);
      if (weeks > 1) await setSidebarRecurring(page, { type: 'weekly', weeks });
    } else {
      await openCalendarPopup(page);
      if (weeks > 1) await setMycalRecurring(page, { type: 'weekly', weeks });
    }
  }
  const submitFrom = (page, from) => (from === '側欄' ? submitSidebar(page) : submitMycalBooking(page));
  const hintOf = page => page.locator('#mycalFreeHint');

  // cancelSkip：撞到部分日期會先跳確認框（D-5），這筆按「回去改」；之後直接回到表單，沒有結果視窗可關
  for (const { from, weeks, when, taken, day, cancelSkip } of [
    { from: '側欄', weeks: 1, when: '寫入時被搶', taken: [D1], day: '10/14' },
    { from: '側欄', weeks: 4, when: '寫入時第 2、3 天被搶', taken: [D2, D3], day: '10/21' },
    { from: '側欄', weeks: 4, when: '送出前就查到第 2、3 天撞期', taken: [D3, D2], day: '10/21', cancelSkip: true },
    { from: '行事曆視窗', weeks: 1, when: '寫入時被搶', taken: [D1], day: '10/14' },
  ]) {
    test(`第 13 列（${from}、訂 ${weeks} 天）：週表停在本週、${when} → 關掉訊息後週表在 ${day} 那週，看得到對方那筆`, async ({ page, mock }) => {
      await prepare(page);
      await page.evaluate(() => { currentWeekStart = new Date(todayWeekStart); updateWeekDisplay(); updateSchedule(); });
      await fillFrom(page, from, weeks);
      if (when.startsWith('送出前')) mock.table.insert(taken.map(othersRow)); // 不 allowInserts()：這條不該有任何寫入
      else othersTakeBeforeWrite(mock, taken);
      await submitFrom(page, from);
      if (cancelSkip) await page.click('#skipConflictBack');
      await settled(page);

      if (cancelSkip) {
        expect(await modals(page)).toEqual([]);
        await expect(page.locator('#bookingModal')).toBeHidden();
        await expect(page.locator('#skipConflictModal')).toBeHidden();
        await expectFormKept(page);
        await expect(page.locator('#recurringWeeks')).toHaveValue(String(weeks));
        expect(mock.table.rows.filter(r => r.title === '我的會議')).toEqual([]);
      } else if (from === '側欄') {
        await closeAndReadTable(page);
      } else {
        await page.keyboard.press('Escape');
        await openTableTab(page);
      }
      await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(['別人的會議']);
      await expect(page.locator('#scheduleBody tr', { hasText: '別人的會議' })).toContainText(day);
    });
  }

  for (const from of ['側欄', '行事曆視窗']) {
    test(`第 14 列（${from}）：訂 4 週、後 2 天斷線、之後查詢與重新載入也失敗 → 停在結果視窗說不確定，不跳載入失敗`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from, 4);
      mock.allowInserts(([row]) => [D3, D4].includes(row.date) && { offline: true });
      mock.failReads(kind => ['verify', 'load'].includes(kind) && { offline: true });
      await submitFrom(page, from);
      await settled(page);
      await page.waitForTimeout(1500); // 晚一點才跳出來的訊息也要抓到

      expect(mock.table.rows.map(r => r.date)).toEqual([D1, D2]);
      expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);
      const message = page.locator('#modalMessage');
      await expect(message).toBeVisible();
      await expect(message).toContainText('2 場');
      await expect(message).toContainText(`不確定有沒有訂成，請重新整理頁面確認： ${D3}, ${D4}`);
      await expect(message).not.toContainText('部分日期預約失敗');
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
    });
  }

  for (const { from, how, fault } of [
    { from: '側欄', how: '斷線', fault: { offline: true } },
    { from: '行事曆視窗', how: '一直沒回應', fault: { hang: true } },
  ]) {
    test(`第 15 列（${from}）：單筆訂成、重新載入${how} → 成功訊息留著，加一句請重新整理頁面`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from);
      mock.allowInserts();
      mock.failReads(kind => kind === 'load' && fault);
      await submitFrom(page, from);
      await settled(page);
      await page.waitForTimeout(1500);

      expect(mock.table.rows.map(r => r.title)).toEqual(['我的會議']);
      expect((await modals(page)).map(m => m.title)).toEqual(['會議詳情']);
      const message = page.locator('#modalMessage');
      await expect(message).toBeVisible();
      await expect(message).toContainText('我的會議');
      await expect(message).toContainText(DATE);
      await expect(message).toContainText('請重新整理頁面');
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
      await expect(page.locator('#loadingOverlay')).toBeHidden();
    });
  }

  for (const { height, weeks } of [{ height: 812, weeks: 4 }, { height: 667, weeks: 1 }]) {
    test(`第 16 列：行事曆視窗在手機 375×${height} 訂 ${weeks} 天被搶 → 紅字在看得到的範圍內`, async ({ page, mock }) => {
      await page.setViewportSize({ width: 375, height });
      await prepare(page);
      await fillFrom(page, '行事曆視窗', weeks);
      othersTakeBeforeWrite(mock, FOUR_WEEKS.slice(0, weeks));
      await submitMycalBooking(page);
      await settled(page);
      await expect(hintOf(page)).toContainText('被別人訂走');
      await expect(hintOf(page)).toBeInViewport({ ratio: 0.95 });
    });
  }

  const loadCount = mock => mock.requestLog.filter(e => e.search.includes('order=')).length;
  /** 行事曆視窗單筆被搶、重抓一直沒回應：停在「已經寫完、正在等重抓」的那最多 3 秒。 */
  async function waitInReload(page, mock) {
    await prepare(page);
    await openCalendarPopup(page);
    othersTakeBeforeWrite(mock, [DATE]);
    mock.failReads(kind => kind === 'load' && { hang: true });
    const before = loadCount(mock);
    await submitMycalBooking(page);
    await expect.poll(() => loadCount(mock)).toBe(before + 1);
  }

  test('第 17 列：行事曆視窗被搶、還在等重抓 → 顯示處理中、欄位停用、關不掉；結果出來才看得到紅字、才關得掉', async ({ page, mock }) => {
    await waitInReload(page, mock);

    const popup = page.locator('#mycalBookingModal');
    const button = page.locator('#mycalConfirmBtn');
    const expectProcessing = async () => {
      expect(await page.evaluate(() => isSubmitting), '要還在等重抓，這段斷言才有意義').toBe(true);
      await expect(popup).toBeVisible();
      await expect(button).toBeDisabled();
      await expect(button).toHaveText('處理中…');
      await expect(hintOf(page)).toHaveText('處理中…');
    };
    const enabledFields = () => page.evaluate(() => [...document.getElementById('mycalBookingForm').elements].filter(el => !el.disabled).map(el => el.id));
    await expectProcessing();
    expect(await enabledFields()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await popup.locator('[data-close]').click();
    await mock.realtime.sendChange({ type: 'INSERT', record: { id: 99, ...othersRow('2026-10-15'), room: '301' } });
    await page.waitForFunction(() => bookings.some(b => b.id === 99));
    await expectProcessing();

    await settled(page);
    await expect(popup).toBeVisible();
    await expect(hintOf(page)).toContainText('被別人訂走');
    await expect(button).toHaveText('確認預約');
    expect(await enabledFields()).toContain('mycalFRoom');
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
  });

  test('第 17 列：鎖住的是實際送出的那一格，不是結果出來時畫面上選的那一格', async ({ page, mock }) => {
    await waitInReload(page, mock);
    await page.evaluate(() => { // 欄位已停用，這裡直接改值只是為了驗「記住哪一格」這件事本身
      const room = document.getElementById('mycalFRoom');
      room.value = '301';
      room.dispatchEvent(new Event('change'));
    });
    await settled(page);
    await expect(page.locator('#mycalFRoom')).toHaveValue('301');
    await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
  });

  /** 失敗訊息顯示後，先後來一筆不相關的即時更新、改主題，兩次都要還是那則紅字。 */
  async function expectRedSurvives(page, mock, shownText, button) {
    const expectStillRed = async () => {
      await expect(hintOf(page)).toContainText(shownText);
      await expect(hintOf(page)).toHaveClass(/mycal-bad/);
      await (button === '鎖住' ? expect(page.locator('#mycalConfirmBtn')).toBeDisabled() : expect(page.locator('#mycalConfirmBtn')).toBeEnabled());
    };
    await expectStillRed();
    await mock.realtime.sendChange({ type: 'INSERT', record: { id: 99, ...othersRow('2026-10-15'), room: '301' } });
    await page.waitForFunction(() => bookings.some(b => b.id === 99));
    await expectStillRed();
    await fillMycalBookingTitle(page, '改了主題');
    await expectStillRed();
  }

  for (const { when, shownText } of [{ when: '寫入時被搶', shownText: '被別人訂走' }, { when: '送出前就查到撞期', shownText: '別人的會議' }]) {
    test(`第 18 列：行事曆視窗${when}的紅字，不相關的即時更新與改主題都蓋不掉、送出鈕鎖住；換會議室才重新判定`, async ({ page, mock }) => {
      await prepare(page);
      await openCalendarPopup(page);
      if (when === '寫入時被搶') othersTakeBeforeWrite(mock, [DATE]);
      else mock.table.insert([othersRow()]); // 不 allowInserts()：這條不該有任何寫入
      mock.failReads(kind => kind === 'load' && { offline: true });
      await submitMycalBooking(page);
      await settled(page);
      await expectRedSurvives(page, mock, shownText, '鎖住');

      await page.selectOption('#mycalFRoom', '301');
      await expect(hintOf(page)).toContainText('空著');
      await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
    });
  }

  for (const { why, shownText } of [
    { why: '寫入時斷線', shownText: '請檢查網路連線' },
    { why: '寫入時伺服器錯誤', shownText: '請檢查網路連線' },
    { why: '查空檔時斷線', shownText: '衝突檢測時發生錯誤' },
  ]) {
    test(`第 19 列：行事曆視窗${why} → 紅字留著、送出鈕可以再按，同一格重試就訂成`, async ({ page, mock }) => {
      await prepare(page);
      await openCalendarPopup(page);
      let failing = true;
      const fault = why.endsWith('斷線') ? { offline: true } : { serverError: true };
      mock.allowInserts(() => failing && why.startsWith('寫入') && fault);
      mock.failReads(kind => failing && why.startsWith('查空檔') && kind === 'check' && fault);
      await submitMycalBooking(page);
      await settled(page);
      expect(mock.table.rows).toHaveLength(0);
      await expectRedSurvives(page, mock, shownText, '可以再按');

      failing = false;
      await submitMycalBooking(page);
      await settled(page);
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
      expect(mock.table.rows.map(r => [r.date, r.room])).toEqual([[DATE, '302']]);
    });
  }

  for (const from of ['側欄', '行事曆視窗']) {
    test(`第 20 列（${from}）：單筆訂成、重抓也成功 → 不叫使用者重新整理，週表看得到自己那筆`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from);
      mock.allowInserts();
      await submitFrom(page, from);
      await settled(page);
      if (from === '側欄') {
        const shown = await modals(page);
        expect(shown.map(m => m.title)).toEqual(['會議詳情']);
        expect(shown[0].message).not.toContain('請重新整理');
        await closeAndReadTable(page);
      } else {
        await expect(page.locator('#mycalToast')).toBeVisible();
        await expect(page.locator('#mycalToast')).toContainText('我的會議');
        await expect(page.locator('#bookingModal')).toBeHidden();
        expect(await modals(page)).toEqual([]);
        await openTableTab(page);
      }
      await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(['我的會議']); // 假後端不會回送即時更新，只有重抓才看得到
    });
  }

  /** 把 15 秒的請求逾時縮成 0.3 秒，其他計時器照常：秒數改掉的話，下面幾條會等不到結果而紅。 */
  const shortenRequestTimeout = page => page.evaluate(() => {
    const original = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => original(fn, ms === 15000 ? 300 : ms, ...args);
  });
  /** 伺服器收到了、也寫進去了，但回應一直沒回來。 */
  const savedButNoReply = mock => row => { mock.table.insert([row]); return { hang: true }; };

  test('第 21 列（側欄）：寫入超過 15 秒沒回應 → 說不確定有沒有訂成，不說失敗或被搶；表單還在、週表重抓過', async ({ page, mock }) => {
    await prepare(page);
    await shortenRequestTimeout(page);
    await fillForm(page);
    mock.allowInserts(([row]) => savedButNoReply(mock)(row));
    await submitSidebar(page);
    await settled(page);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('不確定有沒有訂成');
    expect(shown[0].message).toContain('不確定有沒有訂成，請重新整理頁面確認');
    expect(shown[0].message).not.toMatch(/沒有訂成。|失敗|被別人訂走|還沒送出/);
    await expect(page.locator('#loadingOverlay')).toBeHidden();
    await expectFormKept(page);
    expect(await closeAndReadTable(page)).toEqual(['我的會議']);
  });

  test('第 21 列（行事曆視窗）：寫入超過 15 秒沒回應 → 紅字說不確定，關得掉；其實有寫進去的話，再按一次也不會重複訂', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    await shortenRequestTimeout(page);
    mock.allowInserts(([row]) => savedButNoReply(mock)(row));
    await submitMycalBooking(page);
    await settled(page);
    const popup = page.locator('#mycalBookingModal');
    await expect(popup).toBeVisible();
    await expect(hintOf(page)).toContainText('不確定有沒有訂成，請重新整理頁面確認');
    await expect(hintOf(page)).not.toContainText('被別人訂走');
    await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();

    await submitMycalBooking(page);
    await settled(page);
    expect(mock.insertCalls).toHaveLength(1);
    expect(mock.table.rows).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
  });

  for (const { from, taken } of [{ from: '側欄', taken: [D2] }, { from: '行事曆視窗', taken: [] }]) {
    test(`第 22 列（${from}）：訂 4 週、第 3 天寫入沒回應${taken.length ? '、第 2 天被搶' : ''} → 停止送第 4 天，結果視窗分開列`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from, 4);
      await shortenRequestTimeout(page);
      othersTakeBeforeWrite(mock, taken, row => row.date === D3 && { hang: true });
      await submitFrom(page, from);
      await settled(page);

      expect(mock.insertCalls.map(([row]) => row.date)).toEqual([D1, D2, D3]);
      const shown = await modals(page);
      expect(shown.map(m => m.title)).toEqual(['會議詳情']);
      const datesOn = label => {
        const line = shown[0].message.split('<br>').find(l => l.includes(label)) || '';
        return FOUR_WEEKS.filter(d => line.includes(d));
      };
      expect(datesOn('已訂成')).toEqual(taken.length ? [D1] : [D1, D2]);
      expect(datesOn('被別人訂走')).toEqual(taken);
      expect(datesOn('不確定有沒有訂成，請重新整理頁面確認')).toEqual([D3]);
      expect(datesOn('還沒送出')).toEqual([D4]);
      expect(shown[0].message).not.toContain('部分日期預約失敗');
      await expect(page.locator('#mycalBookingModal')).toBeHidden();
    });
  }

  test('第 22 列：訂 4 週、第 1 天斷線、第 2 天寫入沒回應 → 一筆都沒確定訂成也分開列，標題不寫失敗', async ({ page, mock }) => {
    await prepare(page);
    await fillFrom(page, '側欄', 4);
    await shortenRequestTimeout(page);
    mock.allowInserts(([row]) => (row.date === D1 ? { offline: true } : { hang: true }));
    await submitSidebar(page);
    await settled(page);
    expect(mock.insertCalls).toHaveLength(2);
    const shown = await modals(page);
    expect(shown.map(m => m.title)).toEqual(['不確定有沒有訂成']);
    const datesIn = text => FOUR_WEEKS.filter(d => (shown[0].message.split('<br><br>').find(p => p.includes(text)) || '').includes(d));
    expect(datesIn('沒有寫入成功')).toEqual([D1]);
    expect(datesIn('不確定有沒有訂成，請重新整理頁面確認')).toEqual([D2]);
    expect(datesIn('還沒送出')).toEqual([D3, D4]);
  });

  for (const from of ['側欄', '行事曆視窗']) {
    test(`第 23 列（${from}）：查空檔超過 15 秒沒回應 → 當成連線問題，不寫入，可以再送`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from);
      await shortenRequestTimeout(page);
      mock.failReads(kind => kind === 'check' && { hang: true });
      await submitFrom(page, from); // 不 allowInserts()：這條不該有任何寫入
      await settled(page);
      const shown = from === '側欄' ? page.locator('#modalMessage') : hintOf(page);
      await expect(shown).toBeVisible();
      await expect(shown).toContainText('衝突檢測時發生錯誤');
      await expect(shown).toContainText('等了 15 秒沒有回應');
      await expect(shown).not.toContainText('Abort');
      if (from === '側欄') await expectFormKept(page);
      else await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
    });
  }

  test('第 41 列：修改一筆時查空檔超過 15 秒沒回應 → 當成連線問題，沒改到、還在編輯；恢復後再按一次就改成', async ({ page, mock }) => {
    mock.table.rows.push({
      id: 'mine', created_at: '2026-09-01T00:00:00Z', date: '2026-10-14', room: '302',
      start_time: '10:00:00', end_time: '11:00:00', title: '原本的會', organizer: 'Ray', attendees: null,
    });
    await prepare(page);
    await shortenRequestTimeout(page);
    let stuck = true;
    mock.failReads(kind => stuck && kind === 'check' && { hang: true });
    await page.locator('.edit-btn[onclick*="mine"]').first().click();
    await page.waitForFunction(() => isEditMode);
    await page.fill('#meetingTitle', '改過的會');
    await page.selectOption('#startTime', '14:00');
    await page.selectOption('#endTime', '15:00');
    await page.click('#submitBtn'); // 不 allowUpdates()：這時不該有任何修改請求

    await expect(page.locator('#modalMessage')).toContainText('等了 15 秒沒有回應');
    await expect(page.locator('#modalMessage')).not.toContainText('Abort');
    expect(mock.table.rows[0]).toMatchObject({ title: '原本的會', start_time: '10:00:00' });
    await page.locator('#bookingModal .modal-buttons .btn').click();
    expect(await page.evaluate(() => isEditMode)).toBe(true);
    await expect(page.locator('#meetingTitle')).toHaveValue('改過的會');

    stuck = false;
    mock.allowUpdates();
    await page.click('#submitBtn');
    await expect.poll(() => mock.table.rows[0].title).toBe('改過的會');
    expect(mock.table.rows[0].start_time).toMatch(/^14:00/);
  });

  test('第 24 列：行事曆視窗處理中按返回鍵 → 視窗照關、不補歷史紀錄；處理完用結果視窗說被搶', async ({ page, mock }) => {
    await waitInReload(page, mock);
    const popup = page.locator('#mycalBookingModal');
    expect(await page.evaluate(() => history.state)).toEqual({ mycalModal: 1 });
    await page.evaluate(() => history.back());
    await expect(popup).toBeHidden();
    // 補歷史紀錄的做法在 Chrome 會被跳過，使用者再按一次返回就離開網站
    expect(await page.evaluate(() => history.state)).toBe(null);

    // 還在處理時點空檔：先不開新視窗，免得兩筆共用同一個處理中狀態
    await page.evaluate(() => mycalOpenBooking({ date: '2026-10-15', s: 600, e: 660, room: '302' }));
    await expect(popup).toBeHidden();
    await expect(page.locator('#mycalToast')).toHaveText('處理中…');

    await settled(page);
    expect((await modals(page)).map(m => m.title)).toEqual(['預約失敗 - 時間衝突']);
    await expect(page.locator('#modalMessage')).toBeVisible();
    await expect(page.locator('#modalMessage')).toContainText('被別人訂走');
  });

  test('第 24 列：處理中按返回鍵、後來訂成了 → 照樣顯示小提示，不會關到之後開的別的視窗', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    mock.setLatency(500);
    mock.allowInserts();
    await submitMycalBooking(page);
    await page.evaluate(() => history.back());
    await expect(page.locator('#mycalBookingModal')).toBeHidden();
    expect(await page.evaluate(() => isSubmitting), '要還在處理中，這條才有意義').toBe(true);
    await page.click('#helpBtn');
    await settled(page);
    expect(mock.table.rows).toHaveLength(1);
    await expect(page.locator('#mycalToast')).toContainText('我的會議');
    await expect(page.locator('#helpModal')).toBeVisible();
  });

  test('第 18 列：關掉視窗再開同一格 → 不留上一次的紅字', async ({ page, mock }) => {
    await prepare(page);
    await openCalendarPopup(page);
    mock.allowInserts(() => ({ offline: true }));
    await submitMycalBooking(page);
    await settled(page);
    await page.keyboard.press('Escape');
    await openMycalBookingPopup(page, { date: DATE, s: 600, e: 660, room: '302' });
    await fillMycalBookingTitle(page, '我的會議');
    await expect(hintOf(page)).toContainText('空著');
    await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
  });

  test('第 11 列（跨入口）：側欄還在送出時，行事曆視窗也送出 → 只寫入 1 筆', async ({ page, mock }) => {
    await prepare(page);
    await fillForm(page);
    await openCalendarPopup(page);
    mock.setLatency(250); // 撐開衝突檢查到寫入之間的空窗
    mock.allowInserts();
    await page.evaluate(() => { submitBooking(); mycalSubmitBooking({ preventDefault() {} }); });
    await settled(page);
    expect(mock.insertCalls).toHaveLength(1);
  });

  test('英文介面：被搶時不出現 network', async ({ page, mock }) => {
    await prepare(page, 'en');
    await fillForm(page);
    othersTakeBeforeWrite(mock, [DATE]);
    await submitSidebar(page);
    await settled(page);
    const shown = await modals(page);
    expect(shown).toHaveLength(1);
    expect(shown[0].message).toContain('Someone else');
    expect(shown[0].message).not.toMatch(/network/i);
  });
});
