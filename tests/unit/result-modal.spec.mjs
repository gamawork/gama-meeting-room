// W-1225：結果視窗（#bookingModal）用 Esc、返回鍵、點背景、×、按鈕都關得掉，返回鍵只關視窗、不離開系統。
// 規則 24 與範例表 51～53 見 docs/預約規則.md，測試名稱的列號相同。
import { test, expect } from './support/mock-supabase.mjs';
import {
  gotoApp, setMycalMe, openMycalTab, setMycalScale, fillSidebarBasics, submitSidebar,
} from './support/app.mjs';

const DATE = '2026-10-14';
const EXISTING = {
  id: 'mine', created_at: '2026-09-01T00:00:00Z', date: DATE, room: '302',
  start_time: '10:00:00', end_time: '11:00:00', title: '既有會議', organizer: 'Ray', attendees: null,
};
const modalOf = page => page.locator('#bookingModal');
const okOf = page => page.locator('#bookingModal .modal-buttons .btn');
const settled = page => page.waitForFunction(() => isSubmitting === false);

async function prepare(page) {
  await gotoApp(page);
  await page.evaluate(() => {
    setLang('zh');
    currentWeekStart = new Date(2026, 9, 12);
    updateWeekDisplay();
    updateSchedule();
  });
}
/** 從側欄送出一筆，等結果視窗出現。ok：訂成；否則寫入時斷線、沒寫進去。 */
async function submitAndWait(page, mock, ok) {
  mock.allowInserts(() => (ok ? undefined : { offline: true }));
  await fillSidebarBasics(page, { title: '我的會議', room: '302', date: DATE, startTime: '14:00', endTime: '15:00', organizer: 'Ray' });
  await submitSidebar(page);
  await settled(page);
  await expect(modalOf(page)).toBeVisible();
}
/** 沒有任何視窗開著、也沒有多出來的歷史紀錄：按一次返回鍵就回到進系統之前的那一頁（測試裡是空白頁）。 */
async function expectAligned(page) {
  await expect.poll(() => page.evaluate(() => [mycalSkipPop, mycalModalStack.length, history.state])).toEqual([0, 0, null]);
  await page.goBack();
  expect(page.url(), '多按才出得去，代表歷史紀錄多了一筆').toBe('about:blank');
}
async function closeBy(page, how) {
  if (how === 'Esc') await page.keyboard.press('Escape');
  else if (how === '返回鍵') await page.goBack();
  else if (how === '×') await modalOf(page).locator('.close').click();
  else if (how === '點背景') await modalOf(page).click({ position: { x: 5, y: 5 } });
  else await okOf(page).click();
}

for (const ok of [true, false]) {
  for (const how of ['Esc', '返回鍵', '確定', '×', '點背景']) {
    test(`第 51 列：側欄${ok ? '訂成' : '失敗'}的結果視窗，用「${how}」關 → 視窗關掉、還在系統裡，之後返回鍵不用多按`, async ({ page, mock }) => {
      await prepare(page);
      const url = page.url();
      await submitAndWait(page, mock, ok);
      await closeBy(page, how);
      expect(page.url()).toBe(url);
      await expect(modalOf(page)).toBeHidden();
      await expect(page.locator('#meetingTitle')).toHaveValue(ok ? '' : '我的會議');
      expect(mock.table.rows).toHaveLength(ok ? 1 : 0);
      await expectAligned(page);
    });
  }
}

test('第 51 列：關掉之後再開一次，返回鍵照樣只關視窗', async ({ page, mock }) => {
  await prepare(page);
  await submitAndWait(page, mock, false);
  await page.keyboard.press('Escape');
  await expect(modalOf(page)).toBeHidden();
  await submitSidebar(page);
  await settled(page);
  await expect(modalOf(page)).toBeVisible();
  await page.goBack();
  await expect(modalOf(page)).toBeHidden();
  await expectAligned(page);
});

for (const how of ['返回鍵', 'Esc']) {
  test(`第 52 列：結果視窗開著時換成另一則訊息 → 按一次${how}就關掉、還在系統裡`, async ({ page, mock }) => {
    await prepare(page);
    const url = page.url();
    await submitAndWait(page, mock, false);
    await page.evaluate(() => showModal('第二則', '換成這則'));
    await expect(page.locator('#modalMessage')).toHaveText('換成這則');
    await closeBy(page, how);
    expect(page.url()).toBe(url);
    await expect(modalOf(page)).toBeHidden();
    await expectAligned(page);
  });
}

for (const how of ['Esc', '返回鍵']) {
  test(`第 53 列：刪除確認框按${how} → 確認框關掉、會議還在`, async ({ page, mock }) => {
    mock.seed([EXISTING]); // 不 allowDeletes()：這條不該有任何刪除請求
    await prepare(page);
    await page.locator('.delete-btn[onclick*="mine"]').first().click();
    await expect(modalOf(page)).toBeVisible();
    await expect(modalOf(page).locator('.modal-buttons button'), '取消、刪除兩顆，才是確認框').toHaveCount(2);
    await closeBy(page, how);
    await expect(modalOf(page)).toBeHidden();
    await expect(page.locator('#scheduleBody .meeting-title')).toHaveText(['既有會議']);
    expect(mock.table.rows).toHaveLength(1);
    await expectAligned(page);
  });
}

// 按下刪除會先關確認框，緊接著又跳失敗訊息：前一筆返回可能還沒走完。間隔不同，瀏覽器處理的先後就不同，所以多試幾種
for (const delay of [0, 1, 3, 8, 20, 60]) {
  test(`規則 24：確認框關掉後 ${delay} 毫秒又跳另一則 → 返回鍵只關視窗，不離開系統`, async ({ page }) => {
    await prepare(page);
    const url = page.url();
    for (let i = 0; i < 5; i++) {
      await page.evaluate(ms => new Promise(done => {
        showModal('確認', '第一則', () => {
          const next = () => { showModal('刪除失敗', '第二則'); done(); };
          if (ms) setTimeout(next, ms); else next();
        });
        document.querySelector('#bookingModal .modal-buttons button:last-child').click();
      }), delay);
      await expect.poll(() => page.evaluate(() => [mycalSkipPop, history.state?.mycalModal]), `第 ${i + 1} 次`).toEqual([0, 1]);
      await page.goBack();
      expect(page.url(), `第 ${i + 1} 次`).toBe(url);
      await expect(modalOf(page)).toBeHidden();
    }
    await expectAligned(page);
  });
}

test('規則 24：真的按刪除但斷線 → 失敗訊息用返回鍵關得掉，會議還在', async ({ page, mock }) => {
  mock.seed([EXISTING]);
  mock.allowDeletes(() => ({ offline: true }));
  await prepare(page);
  const url = page.url();
  await page.locator('.delete-btn[onclick*="mine"]').first().click();
  await page.locator('#bookingModal .modal-buttons button').last().click();
  await expect(page.locator('#bookingModal h3')).toHaveText('刪除失敗');
  await page.goBack();
  expect(page.url()).toBe(url);
  await expect(modalOf(page)).toBeHidden();
  await expectAligned(page);
});

test('規則 24：從行事曆詳情按刪除 → 確認框按返回鍵只關確認框，留在行事曆', async ({ page, mock }) => {
  mock.seed([EXISTING]);
  await prepare(page);
  const url = page.url();
  await setMycalMe(page, 'Ray');
  await openMycalTab(page);
  await setMycalScale(page, 'month', DATE);
  await page.locator('.mycal-ev[data-id="mine"]').click();
  await page.click('#mycalDetailDeleteBtn');
  await expect(modalOf(page)).toBeVisible();
  await expect(page.locator('#mycalDetailModal')).toBeHidden();
  await page.goBack();
  expect(page.url()).toBe(url);
  await expect(modalOf(page)).toBeHidden();
  await expect(page.locator('#tabMycal')).toBeVisible();
  expect(mock.table.rows).toHaveLength(1);
  await expectAligned(page);
});

for (const how of ['Esc', '返回鍵']) {
  test(`規則 24：說明視窗開著時底下跳出結果視窗 → ${how}先關看得到的說明視窗，再關結果視窗`, async ({ page }) => {
    await prepare(page);
    const url = page.url();
    await page.click('#helpBtn');
    await page.evaluate(() => showModal('預約失敗', '晚到的訊息'));
    await expect(page.locator('#helpModal')).toBeVisible();
    await closeBy(page, how);
    await expect(page.locator('#helpModal')).toBeHidden();
    await expect(modalOf(page)).toBeVisible();
    await closeBy(page, how);
    await expect(modalOf(page)).toBeHidden();
    expect(page.url()).toBe(url);
    await expectAligned(page);
  });
}
