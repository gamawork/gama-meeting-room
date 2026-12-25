// MTG-06：週期預約撞到部分日期，先問要不要跳過，按「跳過」才訂其餘的日期。
// 規則 11～20 與範例表 25～40 見 docs/預約規則.md，測試名稱的列號相同。
// 沒呼叫 mock.allowInserts() 的測試，任何一筆寫入都會被假後端記成違規、測試直接失敗。
import { test, expect } from './support/mock-supabase.mjs';
import {
  gotoApp, setMycalMe, openMycalTab, openMycalBookingPopup, fillMycalBookingTitle,
  setMycalRecurring, submitMycalBooking, fillSidebarBasics, setSidebarRecurring, submitSidebar,
} from './support/app.mjs';

const [D1, D2, D3, D4] = ['2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28'];
const FOUR = [D1, D2, D3, D4];
const TITLE = '我的例會';
const BOTH = ['側欄', '行事曆視窗'];

const othersRow = (date, over = {}) => ({
  date, room: '302', start_time: '10:00', end_time: '11:00', title: '產品週會', organizer: 'Someone', attendees: null, ...over,
});
const seedRows = rows => rows.map((r, i) => ({ id: 100 + i, ...r }));

/** 開頁、切語言，並記下之後跳出的每一則訊息視窗（驗「最多一則」）。 */
async function prepare(page, lang = 'zh') {
  await gotoApp(page);
  await page.evaluate(lang => {
    setLang(lang);
    window.__modals = [];
    const original = showModal;
    showModal = (title, message, ...rest) => {
      window.__modals.push({ title, message });
      return original(title, message, ...rest);
    };
  }, lang);
}
/** 從指定的入口填好表單，送出另外按。weeks 給 0 就是單次預約。 */
async function fillFrom(page, from, { date = D1, type = 'weekly', weeks = 4 } = {}) {
  if (from === '側欄') {
    await fillSidebarBasics(page, { title: TITLE, room: '302', date, startTime: '10:00', endTime: '11:00', organizer: 'Ray' });
    if (weeks) await setSidebarRecurring(page, { type, weeks });
  } else {
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date, s: 600, e: 660, room: '302' });
    await fillMycalBookingTitle(page, TITLE);
    if (weeks) await setMycalRecurring(page, { type, weeks });
  }
}
const submitFrom = (page, from) => (from === '側欄' ? submitSidebar(page) : submitMycalBooking(page));
const settled = page => page.waitForFunction(() => isSubmitting === false);
const modals = page => page.evaluate(() => window.__modals);
const dialogOf = page => page.locator('#skipConflictModal');
const goOf = page => page.locator('#skipConflictGo');
const backOf = page => page.locator('#skipConflictBack');
const hintOf = page => page.locator('#mycalFreeHint');
const mine = mock => mock.table.rows.filter(r => r.title === TITLE).map(r => r.date);

/** 結果視窗只有一則；回傳某個標籤那一行裡的日期，以及場數。 */
async function readResult(page) {
  const shown = await modals(page);
  expect(shown.map(m => m.title)).toEqual(['會議詳情']);
  const lines = shown[0].message.split('<br>');
  const lineOf = label => lines.find(l => l.includes(label)) || '';
  return {
    sessions: Number((lineOf('建立場次').match(/(\d+) 場/) || [])[1]),
    lineOf,
    datesOn: label => lineOf(label).match(/\d{4}-\d{2}-\d{2}/g) || [],
  };
}

test('splitDatesByConflict：撞到的天數以日期計，同一天撞幾場都算 1 天', async ({ page }) => {
  await gotoApp(page);
  const cases = [
    { name: '沒撞到', dates: FOUR, hit: [], toBook: FOUR, toSkip: [] },
    { name: '撞 1 天', dates: FOUR, hit: [D2], toBook: [D1, D3, D4], toSkip: [D2] },
    { name: '同一天撞兩場', dates: FOUR, hit: [D2, D2], toBook: [D1, D3, D4], toSkip: [D2] },
    { name: '查回來的順序是亂的', dates: FOUR, hit: [D3, D1, D3], toBook: [D2, D4], toSkip: [D1, D3] },
    { name: '全撞', dates: FOUR, hit: FOUR, toBook: [], toSkip: FOUR },
    { name: '單次撞到', dates: [D2], hit: [D2], toBook: [], toSkip: [D2] },
  ];
  const actual = await page.evaluate(cases => cases.map(c => splitDatesByConflict(c.dates, c.hit.map(date => ({ date, booking: {} })))), cases);
  cases.forEach((c, i) => expect(actual[i], c.name).toEqual({ toBook: c.toBook, toSkip: c.toSkip }));
});

for (const { row, name, others } of [
  { row: 25, name: '都沒被占', others: [] },
  { row: 32, name: '10/14 頭尾相接', others: [othersRow(D2, { start_time: '09:00', end_time: '10:00' }), othersRow(D2, { start_time: '11:00', end_time: '12:00' })] },
  { row: 33, name: '10/14 被占的是 301', others: [othersRow(D2, { room: '301' })] },
]) {
  test(`第 ${row} 列：${name} → 不出現確認框，4 筆都訂成`, async ({ page, mock }) => {
    mock.seed(seedRows(others));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, '側欄');
    await submitFrom(page, '側欄');
    await settled(page);
    await expect(dialogOf(page)).toBeHidden();
    expect(mine(mock)).toEqual(FOUR);
    const result = await readResult(page);
    expect(result.sessions).toBe(4);
    expect(result.lineOf('已跳過')).toBe('');
  });
}

for (const from of BOTH) {
  test(`第 26 列（${from}）：撞 10/14 → 先列出撞到的那場，按「跳過」才寫其餘 3 筆，結果寫明已跳過`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(D2, { title: '<b>產品</b>週會' })]));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, from);
    await submitFrom(page, from);

    await expect(dialogOf(page)).toBeVisible();
    await expect(page.locator('#skipConflictTitle')).toHaveText('有 1 天已經被訂走');
    await expect(page.locator('#skipConflictIntro')).toHaveText('共 4 場，撞到的是：');
    await expect(page.locator('#skipConflictList li')).toHaveText([/2026-10-14（三）\s*10:00–11:00 <b>產品<\/b>週會／Someone/]);
    await expect(goOf(page)).toHaveText('跳過這 1 天，訂其餘 3 場');
    await expect(backOf(page)).toHaveText('回去改');
    await page.waitForTimeout(300); // 沒按之前不管等多久都不能寫
    expect(mock.insertCalls).toHaveLength(0);

    await goOf(page).click();
    await settled(page);
    await expect(dialogOf(page)).toBeHidden();
    expect(mine(mock)).toEqual([D1, D3, D4]);
    const result = await readResult(page);
    expect(result.sessions).toBe(3);
    expect(result.datesOn('已跳過')).toEqual([D2]);
    expect(result.lineOf('被別人訂走')).toBe('');
    await expect(page.locator('#modalMessage')).toBeVisible();
    await expect(page.locator('#mycalBookingModal')).toBeHidden();
    // 關掉確認框時退的那一筆瀏覽紀錄要對得起來，不然下一個視窗的返回鍵會失靈：結果視窗開著時只佔一筆，關掉後歸零
    const historyState = () => page.evaluate(() => [mycalSkipPop, mycalModalStack.length, history.state]);
    await expect.poll(historyState).toEqual([0, 1, { mycalModal: 1 }]);
    await page.keyboard.press('Escape');
    await expect.poll(historyState).toEqual([0, 0, null]);
  });

  for (const how of ['回去改', '×', 'Esc', '點框外', '返回鍵']) {
    test(`第 27 列（${from}、${how}）：取消 → 0 筆、表單還在、可以再送出`, async ({ page, mock }) => {
      await prepare(page);
      await fillFrom(page, from);
      mock.table.insert([othersRow(D2)]); // 開頁之後對方才訂的，本地還不知道
      await submitFrom(page, from);
      await expect(dialogOf(page)).toBeVisible();

      if (how === '回去改') await backOf(page).click();
      else if (how === '×') await dialogOf(page).locator('[data-close]').click();
      else if (how === 'Esc') await page.keyboard.press('Escape');
      else if (how === '點框外') await page.mouse.click(5, 5);
      else await page.evaluate(() => history.back());
      await expect(dialogOf(page)).toBeHidden();
      await settled(page);
      expect(mock.insertCalls).toHaveLength(0);
      expect(await modals(page)).toEqual([]);

      if (from === '側欄') {
        await expect(page.locator('#meetingTitle')).toHaveValue(TITLE);
        await expect(page.locator('#meetingDate')).toHaveValue(D1);
        await expect(page.locator('#recurringBooking')).toBeChecked();
        await expect(page.locator('#recurringWeeks')).toHaveValue('4');
        await expect(page.locator('#submitBtn')).toBeEnabled();
        // 規則 12：週表翻到撞到的那一週，看得到對方那筆
        await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(['產品週會']);
      } else {
        await expect(page.locator('#mycalBookingModal')).toBeVisible();
        await expect(page.locator('#mycalFTitle')).toHaveValue(TITLE);
        await expect(page.locator('#mycalFRecurWeeks')).toHaveValue('4');
        await expect(page.locator('#mycalFRecurWeeks')).toBeEnabled();
        await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
      }

      mock.allowInserts();
      await submitFrom(page, from);
      await goOf(page).click();
      await settled(page);
      expect(mine(mock)).toEqual([D1, D3, D4]);
    });
  }

  test(`第 28 列（${from}）：4 天全撞 → 沒有「跳過」，說明每一場都撞到`, async ({ page, mock }) => {
    mock.seed(seedRows(FOUR.map(d => othersRow(d))));
    await prepare(page);
    await fillFrom(page, from);
    await submitFrom(page, from);
    await settled(page);
    await expect(dialogOf(page)).toBeHidden();
    const shown = from === '側欄' ? page.locator('#modalMessage') : hintOf(page);
    await expect(shown).toBeVisible();
    await expect(shown).toContainText('共 4 場，每一場都已經被訂走');
    for (const d of FOUR) await expect(shown).toContainText(d);
    if (from === '行事曆視窗') await expect(page.locator('#mycalConfirmBtn')).toBeDisabled(); // 規則 9
  });

  test(`第 29 列（${from}）：第一天被占 → 可以送出，跳過後訂其餘 3 筆`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(D1)]));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, from);
    if (from === '行事曆視窗') {
      await expect(hintOf(page)).toHaveText('第一次已被預約，送出時可選擇跳過');
      await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
      await page.uncheck('#mycalFRecurring'); // 改回單次就跟原本一樣鎖住
      await expect(page.locator('#mycalConfirmBtn')).toBeDisabled();
      await setMycalRecurring(page, { type: 'weekly', weeks: 4 });
    }
    await submitFrom(page, from);
    await goOf(page).click();
    await settled(page);
    expect(mine(mock)).toEqual([D2, D3, D4]);
    const result = await readResult(page);
    expect(result.sessions).toBe(3);
    expect(result.datesOn('已跳過')).toEqual([D1]);
  });

  test(`第 36 列（${from}）：確認框開著時 10/21 又被訂走 → 「已跳過」與「剛剛被別人訂走」分開寫，加起來等於 4 場`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(D2)]));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, from);
    await submitFrom(page, from);
    await expect(dialogOf(page)).toBeVisible();
    mock.table.insert([othersRow(D3)]);
    await goOf(page).click();
    await settled(page);
    expect(mine(mock)).toEqual([D1, D4]);
    const result = await readResult(page);
    expect(result.datesOn('已跳過')).toEqual([D2]);
    expect(result.datesOn('被別人訂走')).toEqual([D3]);
    expect(result.sessions).toBe(mine(mock).length);
    expect(result.sessions + result.datesOn('已跳過').length + result.datesOn('被別人訂走').length).toBe(4);
  });

  test(`第 37 列（${from}）：按跳過後其餘 3 天同時被搶 → 被別人訂走＋3 個日期，另外列已跳過`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(D2)]));
    let taken = false;
    mock.allowInserts(() => {
      if (!taken) mock.table.insert([D1, D3, D4].map(d => othersRow(d)));
      taken = true;
    });
    await prepare(page);
    await fillFrom(page, from);
    await submitFrom(page, from);
    await goOf(page).click();
    await settled(page);
    expect(mine(mock)).toEqual([]);
    const shown = from === '側欄' ? page.locator('#modalMessage') : hintOf(page);
    await expect(shown).toBeVisible();
    const parts = (await shown.innerHTML()).split('<br><br>');
    const datesIn = text => FOUR.filter(d => (parts.find(p => p.includes(text)) || '').includes(d));
    expect(datesIn('被別人訂走')).toEqual([D1, D3, D4]);
    expect(datesIn('已跳過')).toEqual([D2]);
    await expect(shown).not.toContainText('網路');
  });

  test(`第 39 列（${from}）：「跳過」連按兩下 → 3 筆，不會變 6 筆`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(D2)]));
    mock.setLatency(100);
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, from);
    await submitFrom(page, from);
    await expect(dialogOf(page)).toBeVisible();
    await page.evaluate(() => { const go = document.getElementById('skipConflictGo'); go.click(); go.click(); });
    await settled(page);
    expect(mock.insertCalls).toHaveLength(3);
    expect(mine(mock)).toEqual([D1, D3, D4]);
    expect(await modals(page)).toHaveLength(1);
  });
}

test('第 30 列：前 3 天都被占 → 跳過 3 天，只訂 1 場', async ({ page, mock }) => {
  mock.seed(seedRows([D1, D2, D3].map(d => othersRow(d))));
  mock.allowInserts();
  await prepare(page);
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await expect(goOf(page)).toHaveText('跳過這 3 天，訂其餘 1 場');
  await goOf(page).click();
  await settled(page);
  expect(mine(mock)).toEqual([D4]);
  const result = await readResult(page);
  expect(result.sessions).toBe(1);
  expect(result.datesOn('已跳過')).toEqual([D1, D2, D3]);
  expect(result.lineOf('已跳過')).toContain('3 天');
});

test('第 31 列：10/14 同一天撞兩場 → 寫 1 天，兩場都列出來', async ({ page, mock }) => {
  mock.seed(seedRows([
    othersRow(D2, { start_time: '10:30', end_time: '11:00', title: '後半場' }),
    othersRow(D2, { start_time: '10:00', end_time: '10:30', title: '前半場' }),
  ]));
  mock.allowInserts();
  await prepare(page);
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await expect(page.locator('#skipConflictTitle')).toHaveText('有 1 天已經被訂走');
  await expect(page.locator('#skipConflictList li')).toHaveText([/10:00–10:30 前半場.*10:30–11:00 後半場/s]);
  await expect(goOf(page)).toHaveText('跳過這 1 天，訂其餘 3 場');
  await goOf(page).click();
  await settled(page);
  expect(mine(mock)).toEqual([D1, D3, D4]);
  expect((await readResult(page)).datesOn('已跳過')).toEqual([D2]);
});

for (const { row, name, from, form, skip, booked } of [
  { row: 34, name: '跨月每週', from: '行事曆視窗', form: { date: '2026-10-21', weeks: 3 }, skip: '2026-11-04', booked: ['2026-10-21', '2026-10-28'] },
  {
    row: 35, name: '跨年每月', from: '側欄', form: { date: '2026-12-15', type: 'monthly', weeks: 26 }, skip: '2027-02-16',
    booked: ['2026-12-15', '2027-01-19', '2027-03-16', '2027-04-20', '2027-05-18'],
  },
]) {
  test(`第 ${row} 列（${name}）：跳過 ${skip}，其餘 ${booked.length} 筆都訂成`, async ({ page, mock }) => {
    mock.seed(seedRows([othersRow(skip)]));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, from, form);
    await submitFrom(page, from);
    await goOf(page).click();
    await settled(page);
    expect(mine(mock)).toEqual(booked);
    const result = await readResult(page);
    expect(result.sessions).toBe(booked.length);
    expect(result.datesOn('已跳過')).toEqual([skip]);
  });
}

test('第 38 列：跳過後 10/21 寫入時斷線 → 列為沒寫成，不說被搶', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2)]));
  mock.allowInserts(([row]) => row.date === D3 && { offline: true });
  await prepare(page);
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await goOf(page).click();
  await settled(page);
  expect(mine(mock)).toEqual([D1, D4]);
  const result = await readResult(page);
  expect(result.sessions).toBe(2);
  expect(result.datesOn('已跳過')).toEqual([D2]);
  expect(result.datesOn('部分日期預約失敗')).toEqual([D3]);
  expect(result.lineOf('被別人訂走')).toBe('');
});

test('第 40 列：單次撞到 → 跟原本一樣只顯示撞期清單，沒有「跳過」', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2)]));
  await prepare(page);
  await fillFrom(page, '側欄', { date: D2, weeks: 0 });
  await submitFrom(page, '側欄');
  await settled(page);
  await expect(dialogOf(page)).toBeHidden();
  const shown = await modals(page);
  expect(shown.map(m => m.title)).toEqual(['預約失敗 - 時間衝突']);
  expect(shown[0].message).toContain('以下日期有衝突，無法預約');
  expect(shown[0].message).not.toContain('每一場');
});

test('規則 16：訂 2 週、跳過 1 天、剩下那天被搶 → 寫出是哪一天被搶，也列出已跳過', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D1)]));
  mock.allowInserts(([row]) => { mock.table.insert([othersRow(row.date)]); });
  await prepare(page);
  await fillFrom(page, '側欄', { weeks: 2 });
  await submitFrom(page, '側欄');
  await goOf(page).click();
  await settled(page);
  const [{ message }] = await modals(page);
  const parts = message.split('<br><br>');
  expect(parts.find(p => p.includes('被別人訂走'))).toContain(D2);
  expect(parts.find(p => p.includes('已跳過'))).toContain(D1);
});

test('規則 16：跳過 1 天、其餘全部斷線 → 說檢查網路，不說被搶，已跳過的另外列', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2)]));
  mock.allowInserts(() => ({ offline: true }));
  await prepare(page);
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await goOf(page).click();
  await settled(page);
  const [{ message }] = await modals(page);
  const parts = message.split('<br><br>');
  expect(message).toContain('請檢查網路連線');
  expect(message).not.toContain('被別人訂走');
  expect(FOUR.filter(d => parts.find(p => p.includes('失敗的日期')).includes(d))).toEqual([D1, D3, D4]);
  expect(FOUR.filter(d => parts.find(p => p.includes('已跳過')).includes(d))).toEqual([D2]);
});

test('規則 17：查空檔失敗 → 一筆都不寫，也不出現「跳過」', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2)]));
  mock.failReads(kind => kind === 'check' && { offline: true });
  await prepare(page);
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await settled(page);
  await expect(dialogOf(page)).toBeHidden();
  expect((await modals(page))[0].message).toContain('衝突檢測時發生錯誤');
});

test('規則 18：行事曆視窗處理中按返回鍵關掉後才查到撞期 → 確認框照樣出現，跳過後結果視窗說清楚', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2)]));
  await prepare(page);
  await fillFrom(page, '行事曆視窗');
  mock.setLatency(500);
  mock.allowInserts();
  await submitFrom(page, '行事曆視窗');
  await page.evaluate(() => history.back());
  await expect(page.locator('#mycalBookingModal')).toBeHidden();
  await expect(dialogOf(page)).toBeVisible();
  expect(mock.insertCalls).toHaveLength(0);
  await goOf(page).click();
  await settled(page);
  expect(mine(mock)).toEqual([D1, D3, D4]);
  expect((await readResult(page)).datesOn('已跳過')).toEqual([D2]);
});

test('規則 18：第一天被占但頻率或期間沒選好 → 先請他選，不說可以跳過', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D1)]));
  await prepare(page);
  await fillFrom(page, '行事曆視窗');
  await page.evaluate(() => { document.getElementById('mycalFRecurWeeks').value = ''; mycalValidate(); });
  await expect(hintOf(page)).toHaveText('請選擇頻率與持續期間');
  await expect(page.locator('#mycalConfirmBtn')).toBeDisabled();
});

test.describe('規則 19：國定假日只提示、照訂', () => {
  // 10/09 補假（國定假日）、10/16 補行上班日（有說明但不放假）、10/23 放假但沒說明（一般週末的資料長這樣）
  const HOLIDAYS = [
    { date: '20261009', description: '國慶日補假', isHoliday: true },
    { date: '20261016', description: '補行上班', isHoliday: false },
    { date: '20261023', description: '', isHoliday: true },
  ];
  const FRIDAYS = ['2026-10-09', '2026-10-16', '2026-10-23', '2026-10-30'];
  const serveHolidays = (page, handler) => page.route('https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/2026.json', handler);
  const json = body => route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const holidayLine = page => page.locator('#skipConflictHoliday');

  test('撞 10/30、10/09 是補假 → 確認框多一行，按跳過照樣訂 10/09', async ({ page, mock }) => {
    await serveHolidays(page, json(HOLIDAYS));
    mock.seed(seedRows([othersRow(FRIDAYS[3])]));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, '側欄', { date: FRIDAYS[0] });
    await submitFrom(page, '側欄');
    await expect(holidayLine(page)).toBeVisible();
    await expect(holidayLine(page)).toContainText('2026-10-09');
    await expect(holidayLine(page)).toContainText('補假');
    await expect(holidayLine(page)).not.toContainText(/2026-10-16|2026-10-23|2026-10-30/);
    await goOf(page).click();
    await settled(page);
    expect(mine(mock)).toEqual(FRIDAYS.slice(0, 3));
  });

  test('沒撞期、有一場落在補假 → 不跳框，直接訂', async ({ page, mock }) => {
    await serveHolidays(page, json(HOLIDAYS));
    mock.allowInserts();
    await prepare(page);
    await fillFrom(page, '側欄', { date: FRIDAYS[0] });
    await submitFrom(page, '側欄');
    await settled(page);
    await expect(dialogOf(page)).toBeHidden();
    expect(mine(mock)).toEqual(FRIDAYS);
  });

  for (const [how, handler] of [['抓不到', route => route.abort()], ['一直沒回應', () => {}]]) {
    test(`假日資料${how} → 沒有那一行，確認框與預約照常`, async ({ page, mock }) => {
      await serveHolidays(page, handler);
      mock.seed(seedRows([othersRow(FRIDAYS[3])]));
      mock.allowInserts();
      await prepare(page);
      await fillFrom(page, '側欄', { date: FRIDAYS[0] });
      await submitFrom(page, '側欄');
      await expect(dialogOf(page)).toBeVisible();
      await expect(holidayLine(page)).toBeHidden();
      await goOf(page).click();
      await settled(page);
      expect(mine(mock)).toEqual(FRIDAYS.slice(0, 3));
    });
  }

  test('情人節（自訂節日）不算國定假日；上一次的提示不會留到下一次', async ({ page, mock }) => {
    await serveHolidays(page, json(HOLIDAYS));
    mock.seed(seedRows([othersRow(FRIDAYS[3]), othersRow('2027-02-07')]));
    await prepare(page);
    await fillFrom(page, '側欄', { date: FRIDAYS[0] });
    await submitFrom(page, '側欄');
    await expect(holidayLine(page)).toBeVisible();
    await backOf(page).click();
    await settled(page);
    await fillFrom(page, '側欄', { date: '2027-02-07', weeks: 2 }); // 第 2 場是 02/14
    await submitFrom(page, '側欄');
    await expect(dialogOf(page)).toBeVisible();
    await expect(holidayLine(page)).toBeHidden();
  });
});

test.describe('規則 20：內容太長時只有清單捲動，按鈕與 × 一直看得到', () => {
  const SIZES = [{ width: 1280, height: 720 }, { width: 375, height: 667 }];
  const inView = async (...locators) => { for (const l of locators) await expect(l).toBeInViewport({ ratio: 1 }); };
  /** 清單真的比框高（不然這條測不到東西），捲到底看得到最後一天。 */
  async function expectScrollable(list, lastDate) {
    expect(await list.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(50);
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const lastVisible = await list.evaluate((el, lastDate) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node = null;
      while (walker.nextNode()) if (walker.currentNode.textContent.includes(lastDate)) node = walker.currentNode;
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect(), box = el.getBoundingClientRect();
      return text.top >= box.top - 1 && text.bottom <= box.bottom + 1;
    }, lastDate);
    expect(lastVisible).toBe(true);
  }

  test('手機上勾「週期性預約」→ 展開的頻率與期間直接看得到，不用自己往下捲', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await prepare(page);
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: D1, s: 10 * 60, e: 11 * 60, room: '302' });
    await page.check('#mycalFRecurring');
    await inView(page.locator('#mycalFRecurType'), page.locator('#mycalFRecurWeeks'), page.locator('#mycalConfirmBtn'));
  });

  for (const size of SIZES) {
    const at = `${size.width}×${size.height}`;

    test(`52 場撞 15 天的確認框（${at}）`, async ({ page, mock }) => {
      await page.setViewportSize(size);
      await prepare(page);
      const dates = await page.evaluate(() => generateRecurringDates('2026-10-07', 'weekly', 52));
      const taken = dates.filter((_, i) => i % 3 === 1).slice(0, 15);
      mock.table.insert(taken.map(d => othersRow(d)));
      mock.allowInserts();
      await fillFrom(page, '側欄', { weeks: 52 });
      await submitFrom(page, '側欄');
      await expect(goOf(page)).toHaveText('跳過這 15 天，訂其餘 37 場');
      await inView(goOf(page), backOf(page), dialogOf(page).locator('[data-close]'), page.locator('#skipConflictTitle'));
      await expectScrollable(page.locator('#skipConflictList'), taken[14]);
      await inView(goOf(page), backOf(page), dialogOf(page).locator('[data-close]'));
      await goOf(page).click();
      await settled(page);
      const result = await readResult(page);
      expect(result.sessions).toBe(37);
      expect(result.datesOn('已跳過')).toEqual(taken);
      await inView(page.locator('#bookingModal .close'), page.locator('#bookingModal .modal-buttons .btn'));
    });

    for (const why of ['全部斷線', '全部撞到']) {
      test(`側欄訂 52 週${why}（${at}）→ 結果視窗關得掉`, async ({ page, mock }) => {
        await page.setViewportSize(size);
        await prepare(page);
        const dates = await page.evaluate(() => generateRecurringDates('2026-10-07', 'weekly', 52));
        if (why === '全部撞到') mock.table.insert(dates.map(d => othersRow(d)));
        else mock.allowInserts(() => ({ offline: true }));
        await fillFrom(page, '側欄', { weeks: 52 });
        await submitFrom(page, '側欄');
        await settled(page);
        const close = page.locator('#bookingModal .close');
        const ok = page.locator('#bookingModal .modal-buttons .btn');
        await inView(close, ok, page.locator('#bookingModal h3'));
        await expectScrollable(page.locator('#modalMessage'), dates[51]);
        await inView(close, ok);
        await ok.click();
        await expect(page.locator('#bookingModal')).toBeHidden();
      });

      test(`行事曆視窗訂 52 週${why}（${at}）→ 紅字在框內捲、視窗關得掉，× 與確認鈕不用捲就看得到`, async ({ page, mock }) => {
        await page.setViewportSize(size);
        await prepare(page);
        const dates = await page.evaluate(() => generateRecurringDates('2026-10-07', 'weekly', 52));
        if (why === '全部撞到') mock.table.insert(dates.map(d => othersRow(d)));
        else mock.allowInserts(() => ({ offline: true }));
        await fillFrom(page, '行事曆視窗', { weeks: 52 });
        await submitFrom(page, '行事曆視窗');
        await settled(page);
        const close = page.locator('#mycalBookingModal [data-close]');
        const confirm = page.locator('#mycalConfirmBtn');
        await inView(close, confirm, hintOf(page));
        await expectScrollable(hintOf(page), dates[51]);
        await page.locator('#mycalFRecurWeeks').scrollIntoViewIfNeeded(); // 表單最後一欄捲得到
        await inView(close, confirm, page.locator('#mycalFRecurWeeks'));
        await close.click();
        await expect(page.locator('#mycalBookingModal')).toBeHidden();
      });
    }
  }
});

test('英文介面：確認框與結果都是英文', async ({ page, mock }) => {
  mock.seed(seedRows([othersRow(D2, { title: 'Product sync' })]));
  mock.allowInserts();
  await prepare(page, 'en');
  await fillFrom(page, '側欄');
  await submitFrom(page, '側欄');
  await expect(goOf(page)).toHaveText(/Skip/);
  expect(await dialogOf(page).innerText()).not.toMatch(/[\u4e00-\u9fff（）]|skip\./);
  await goOf(page).click();
  await settled(page);
  const [{ message }] = await modals(page);
  expect(message.split('<br>').find(l => l.includes('Skipped'))).toContain(D2);
});
