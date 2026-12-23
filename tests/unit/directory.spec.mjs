// 名單與會議室（同事、分組、會議室改從資料庫讀）。規則與範例表：docs/名單與會議室.md，測試編號＝範例表列號。
// 第 12、13 列（資料庫拒收、網頁金鑰的權限）在 tests/sql/member-directory.test.mjs。
// 名單由 mock.directory 提供（tests/unit/support/mock-directory.mjs），預設內容跟搬移前寫死的那份相同。
import { test, expect } from './support/mock-supabase.mjs';
import { gotoApp, setMycalMe, openMycalTab, setMycalScale, openMycalBookingPopup, fillMycalBookingTitle, fillSidebarBasics, submitSidebar } from './support/app.mjs';

const FAILED = { zh: '清單載入失敗，請重新整理', en: 'List failed to load. Please refresh.' };
const XIAOMING = { name: '小明', aliases: ['王小明'], teams: ['QA'], color_group: 5, sort_order: 5900, active: true };
const booking = (over = {}) => ({ id: 1, date: '2026-09-28', room: '302', start_time: '10:00:00', end_time: '11:00:00', title: '產品週會', organizer: 'Ray', attendees: null, ...over });

const texts = async locator => (await locator.allTextContents()).map(s => s.trim());
/** 三個選單各搜尋一次，回傳看得到的名字（與會者選單含分組） */
async function searchMenus(page, query) {
  await page.evaluate(() => { document.getElementById('organizer').blur(); document.getElementById('attendeesSearch').blur(); });
  await page.fill('#organizer', query);
  const organizer = await texts(page.locator('#organizerDropdown.open .organizer-option'));
  await page.fill('#organizer', '');
  await page.fill('#attendeesSearch', query);
  const attendees = await texts(page.locator('#attendeesDropdown.open .attendee-option'));
  await page.fill('#attendeesSearch', '');
  await page.click('#mycalMeChip');
  await page.fill('#mycalPickerSearch', query);
  const picker = await texts(page.locator('#mycalPickerList .organizer-option'));
  await page.click('#mycalPickerModal [data-close]');
  return { organizer, attendees, picker };
}
/** 側欄與會者選單點一個分組 */
async function pickTeam(page, team) {
  await page.click('#attendeesSearch');
  await page.click(`#attendeesDropdown [data-attendee-team="${team}"]`);
}
const chips = page => texts(page.locator('#attendeesSelected .attendee-chip > span'));
const roomOptions = (page, select = '#meetingRoom') => page.locator(`${select} option`).evaluateAll(els => els.map(o => o.value).filter(Boolean));
const modalShown = page => page.locator('#bookingModal').evaluate(el => el.style.display === 'block');
/** 名單已經讀完並套用。用畫面判斷，不看內部變數 */
const directoryApplied = page => expect(page.locator('#meetingRoom option[value="302"]')).toHaveCount(1);

test('範例 1：新增一位在職、屬於 QA 的人 → 重新整理後三個選單找得到，選 QA 會帶入', async ({ page, mock }) => {
  await gotoApp(page);
  expect(await searchMenus(page, '小明')).toEqual({ organizer: [], attendees: [], picker: [] });

  mock.directory.rows.members.push(XIAOMING);
  await gotoApp(page);
  expect(await searchMenus(page, '小明')).toEqual({ organizer: ['小明'], attendees: ['小明'], picker: ['小明'] });
  expect((await searchMenus(page, '王小明')).organizer, '別名也找得到').toEqual(['小明']);
  await pickTeam(page, 'QA');
  expect(await chips(page)).toContain('小明');

  await setMycalMe(page, 'Ray');
  await openMycalTab(page);
  await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
  await expect(page.locator('#mycalFOrganizer option', { hasText: /^小明$/ })).toHaveCount(1);
  await expect(page.locator('#mycalPeopleList option[value="小明"]')).toHaveCount(1);
});

test('範例 2：改成不在職 → 三個選單與分組都沒有他；舊預約的名字與顏色不變', async ({ page, mock }) => {
  // 第二筆的主辦人存的是別名（使用者手打、沒選選單），顏色一樣要照舊
  mock.seed([booking({ organizer: '小威', attendees: '小威, Ray' }), booking({ id: 2, start_time: '13:00:00', end_time: '14:00:00', organizer: 'Brian' })]);
  const tags = () => page.locator('#scheduleBody .booking-tag').evaluateAll(els => els.map(e => [e.textContent, e.className]));
  const teamSizes = async () => {
    await page.click('#attendeesSearch');
    return Object.fromEntries(await page.locator('#attendeesDropdown [data-attendee-team]').evaluateAll(els =>
      els.map(e => [e.dataset.attendeeTeam, Number(e.querySelector('.attendee-team-count').textContent)])));
  };
  const nextWeek = () => page.evaluate(() => changeWeek(1));

  await gotoApp(page);
  await nextWeek();
  const before = await tags();
  expect(before.map(([name]) => name)).toEqual(['小威', '小威', 'Ray', 'Brian']);
  expect(before[0][1]).toContain('booking-tag-purple');
  const sizeBefore = await teamSizes();

  mock.directory.member('小威').active = false;
  await gotoApp(page);
  await nextWeek();
  expect(await tags()).toEqual(before);
  for (const query of ['小威', 'Brian']) {
    expect(await searchMenus(page, query)).toEqual({ organizer: [], attendees: [], picker: [] });
  }
  // 他原本在 TSE、IT、Book Club 三組，各少一人；其他組不變
  expect(await teamSizes()).toEqual({ ...sizeBefore, TSE: sizeBefore.TSE - 1, IT: sizeBefore.IT - 1, 'Book Club': sizeBefore['Book Club'] - 1 });
  await pickTeam(page, 'IT');
  expect(await chips(page)).not.toContain('小威');
  // 手打他的別名就照打的字存，不會變成離職的人
  await page.fill('#organizer', 'Brian');
  await page.locator('#organizer').blur();
  await expect(page.locator('#organizer')).toHaveValue('Brian');
});

test('範例 3：搜尋「Brian」→ 三個選單都找到小威', async ({ page }) => {
  await gotoApp(page);
  expect(await searchMenus(page, 'Brian')).toEqual({ organizer: ['小威'], attendees: ['小威'], picker: ['小威'] });
});

test('範例 4：一人屬於兩組，兩組都選 → 只加入一次', async ({ page, mock }) => {
  expect(mock.directory.member('小威').teams).toEqual(expect.arrayContaining(['TSE', 'IT']));
  await gotoApp(page);
  await pickTeam(page, 'TSE');
  await pickTeam(page, 'IT');
  const selected = await chips(page);
  expect(selected.filter(n => n === '小威')).toHaveLength(1);
  const expected = mock.directory.rows.members.filter(m => m.teams.includes('TSE') || m.teams.includes('IT')).map(m => m.name);
  expect([...selected].sort()).toEqual([...expected].sort());
});

const BROKEN = [
  ['伺服器錯誤', d => d.fail({ serverError: true })],
  ['斷線', d => d.fail({ offline: true })],
  ['只有會議室讀取失敗', d => d.fail({ serverError: true }, 'rooms')],
  ['只有同事讀取失敗', d => d.fail({ serverError: true }, 'members')],
];
const EMPTY = ['members', 'member_teams', 'rooms'].map(table => [`${table} 回傳空清單`, d => { d.rows[table] = []; }]);

for (const [n, cases] of [[5, BROKEN], [7, EMPTY]]) {
  for (const [name, breakIt] of cases) {
    test(`範例 ${n}：以前開過，這次${name} → 用上次的名單，照常可訂、不跳視窗`, async ({ page, mock }) => {
      await gotoApp(page);
      await directoryApplied(page);
      const roomsBefore = await roomOptions(page);

      breakIt(mock.directory);
      await gotoApp(page);
      expect(await modalShown(page)).toBe(false);
      await expect(page.locator('#meetingRoomError')).toBeHidden();
      expect(await roomOptions(page)).toEqual(roomsBefore);
      expect((await searchMenus(page, 'Brian')).organizer).toEqual(['小威']);
      await pickTeam(page, 'QA');
      expect((await chips(page)).length).toBeGreaterThan(1);

      mock.allowInserts();
      await fillSidebarBasics(page, { title: '照常訂', room: '302', date: '2026-10-07', startTime: '10:00', endTime: '11:00', organizer: 'Ray' });
      await submitSidebar(page);
      await expect.poll(() => mock.table.rows.map(r => [r.title, r.room, r.organizer])).toEqual([['照常訂', '302', 'Ray']]);

      // 壞掉那次沒有把存著的那份蓋掉：再開一次還是讀得到
      await gotoApp(page);
      expect(await roomOptions(page)).toEqual(roomsBefore);
    });
  }
}

for (const [name, breakIt] of [...BROKEN, ...EMPTY]) {
  test(`範例 6：第一次開就${name} → 側欄姓名可手打；會議室顯示載入失敗、不能送出`, async ({ page, mock }) => {
    breakIt(mock.directory);
    await gotoApp(page);
    expect(await modalShown(page), '不跳視窗').toBe(false);
    expect(await roomOptions(page)).toEqual([]);
    await expect(page.locator('#meetingRoomError')).toBeVisible();
    for (const lang of ['zh', 'en']) {
      await page.evaluate(l => setLang(l), lang);
      await expect(page.locator('#meetingRoomError')).toHaveText(FAILED[lang]);
    }
    await page.fill('#organizer', '王大明');
    await page.locator('#organizer').blur();
    await expect(page.locator('#organizer')).toHaveValue('王大明');
    await page.fill('#attendeesSearch', '陳小華');
    await page.press('#attendeesSearch', 'Enter');
    expect(await chips(page)).toEqual(['陳小華']);

    // 其他欄位都填好也不能送出；預約重新載入完成（會把送出鈕打開）之後也一樣
    await fillSidebarBasics(page, { title: '訂不了', date: '2026-10-07', startTime: '10:00', endTime: '11:00' });
    await expect(page.locator('#submitBtn')).toBeDisabled();
    await page.evaluate(() => loadBookings());
    await expect(page.locator('#submitBtn')).toBeDisabled();
    // 繞過按鈕直接送出也不會寫入（沒呼叫 allowInserts，任何寫入都會讓這條失敗）
    await page.evaluate(() => submitBooking());
    expect(mock.insertCalls).toHaveLength(0);
  });
}

test('範例 6（我的行事曆）：第一次開就讀不到 → 可手打自己的名字；新增視窗的會議室顯示載入失敗、不能送出', async ({ page, mock }) => {
  mock.seed([booking({ date: '2026-10-07', organizer: '王大明' })]);
  mock.directory.fail({ serverError: true });
  await gotoApp(page);
  await page.evaluate(() => setLang('zh'));
  await openMycalTab(page);
  await expect(page.locator('#mycalPickerList')).toHaveText(FAILED.zh);
  await page.fill('#mycalPickerSearch', ' 王大明 ');
  await page.press('#mycalPickerSearch', 'Enter');
  await expect(page.locator('#mycalMeName')).toHaveText('王大明');

  await setMycalScale(page, 'day', '2026-10-07');
  await expect(page.locator('#mycalView'), '日檢視沒有會議室可以排欄位，要說載入失敗，不能看起來像沒有預約').toContainText(FAILED.zh);
  await setMycalScale(page, 'week', '2026-10-07');
  await expect(page.locator('#mycalView .mycal-blk')).toHaveCount(1);

  for (const lang of ['zh', 'en']) {
    await page.evaluate(l => setLang(l), lang);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 840, e: 870, room: null });
    await fillMycalBookingTitle(page, '訂不了');
    await expect(page.locator('#mycalFOrganizer')).toHaveValue('王大明');
    await page.fill('#mycalFAttInput', '陳小華');
    await page.press('#mycalFAttInput', 'Enter');
    await expect(page.locator('#mycalAttChips .mycal-chip')).toContainText('陳小華');
    expect(await texts(page.locator('#mycalFRoom option'))).toEqual([FAILED[lang]]);
    await expect(page.locator('#mycalFreeHint')).toHaveText(FAILED[lang]);
    await expect(page.locator('#mycalConfirmBtn')).toBeDisabled();
    await page.click('#mycalBookingModal [data-close]');
  }
});

test('讀名單一直沒有回應 → 15 秒後視同失敗', async ({ page, mock }) => {
  await page.addInitScript(() => { // 不真的等 15 秒
    const original = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => original(fn, ms === 15000 ? 300 : ms, ...args);
  });
  mock.directory.fail({ hang: true });
  await gotoApp(page);
  await page.evaluate(() => setLang('zh'));
  await expect(page.locator('#meetingRoomError')).toBeVisible();
  await expect(page.locator('#meetingRoomError')).toHaveText(FAILED.zh);
});

test('範例 8：瀏覽器記得我是 Ray、還沒有存過名單，名單晚到 → 等的時候與到了之後都是 Ray，不要求重選', async ({ page, mock }) => {
  await page.addInitScript(() => localStorage.setItem('gama_my_name', 'Ray'));
  const release = mock.directory.hold();
  await gotoApp(page, { waitDirectory: false });
  await expect(page.locator('#mycalMeName')).toHaveText('Ray');
  await expect(page.locator('#submitBtn'), '會議室還沒到，先不能送出').toBeDisabled();
  await openMycalTab(page);
  await expect(page.locator('#mycalPickerModal')).toBeHidden();

  release();
  await directoryApplied(page);
  await expect(page.locator('#mycalMeName')).toHaveText('Ray');
  await expect(page.locator('#mycalPickerModal')).toBeHidden();
  await expect(page.locator('#mycalView .mycal-empty')).toHaveCount(0);
  await expect(page.locator('#submitBtn')).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem('gama_my_name'))).toBe('Ray');
});

test('範例 9：瀏覽器記得的人已離職 → 請他重新選名字', async ({ page, mock }) => {
  await gotoApp(page);
  await setMycalMe(page, '小威');
  mock.directory.member('小威').active = false;

  // 他開著「我的行事曆」時新名單才到：畫面換成請他選名字
  const release = mock.directory.hold();
  await gotoApp(page, { waitDirectory: false });
  await openMycalTab(page);
  await expect(page.locator('#mycalMeName')).toHaveText('小威');
  release();
  await expect(page.locator('#mycalView .mycal-empty')).toBeVisible();
  await expect(page.locator('#mycalMeName')).toHaveText('Choose your name');

  // 之後再開：切到「我的行事曆」就跳出選名字，名單裡沒有他
  await gotoApp(page);
  await openMycalTab(page);
  await expect(page.locator('#mycalPickerModal')).toBeVisible();
  const names = await texts(page.locator('#mycalPickerList .organizer-option'));
  expect(names).toContain('Ray');
  expect(names).not.toContain('小威');
});

test.describe('範例 10：表單已經選好，名單這時更新 → 選擇都還在，選單換成新的', () => {
  /** 先開過一次（有上次的名單），再開一次並扣住新名單：小威離職、多了小明、會客區排到最前面 */
  async function openWithPendingUpdate(page, mock) {
    await gotoApp(page);
    mock.directory.rows.members.push(XIAOMING);
    mock.directory.member('小威').active = false;
    mock.directory.room('會客區').sort_order = 1;
    const release = mock.directory.hold();
    await gotoApp(page, { waitDirectory: false });
    return async () => {
      release();
      await expect.poll(() => roomOptions(page).then(ids => ids[0]), '新名單已套用').toBe('會客區');
    };
  }

  test('側欄', async ({ page, mock }) => {
    const arrive = await openWithPendingUpdate(page, mock);
    await page.selectOption('#meetingRoom', '302');
    await page.fill('#organizer', '小威');
    for (const name of ['Ray', '小威']) {
      await page.fill('#attendeesSearch', name);
      await page.press('#attendeesSearch', 'Enter');
    }
    await arrive();
    await expect(page.locator('#meetingRoom')).toHaveValue('302');
    await expect(page.locator('#organizer')).toHaveValue('小威');
    expect(await chips(page)).toEqual(['Ray', '小威']);
    // 開著的與會者選單也換成新的
    expect(await texts(page.locator('#attendeesDropdown.open .attendee-option'))).toContain('小明');
  });

  test('我的行事曆的新增視窗', async ({ page, mock }) => {
    const arrive = await openWithPendingUpdate(page, mock);
    await setMycalMe(page, 'Ray');
    await openMycalTab(page);
    await openMycalBookingPopup(page, { date: '2026-10-07', s: 600, e: 630, room: '302' });
    await fillMycalBookingTitle(page, '草稿');
    await page.selectOption('#mycalFOrganizer', '小威');
    for (const name of ['Angus', 'Ken']) {
      await page.fill('#mycalFAttInput', name);
      await page.press('#mycalFAttInput', 'Enter');
    }
    await arrive();
    await expect(page.locator('#mycalFRoom')).toHaveValue('302');
    await expect(page.locator('#mycalFOrganizer')).toHaveValue('小威');
    await expect(page.locator('#mycalFTitle')).toHaveValue('草稿');
    expect(await page.evaluate(() => mycalAttendees)).toEqual(['Angus', 'Ken']);
    await expect(page.locator('#mycalFOrganizer option', { hasText: /^小明$/ })).toHaveCount(1);
    await expect(page.locator('#mycalConfirmBtn')).toBeEnabled();
  });
});

test('範例 11：停用會客區，下週還有 1 筆 → 不能再訂；那筆在週表與日檢視都看得到', async ({ page, mock }) => {
  mock.directory.room('會客區').active = false;
  mock.seed([booking({ room: '會客區', title: '面試' })]);
  await gotoApp(page);
  await page.evaluate(() => { setLang('zh'); changeWeek(1); });
  await expect(page.locator('#scheduleBody .room-cell')).toHaveText(['會客區']);
  expect(await roomOptions(page)).not.toContain('會客區');

  await setMycalMe(page, 'Ray');
  await openMycalTab(page);
  const heads = () => texts(page.locator('.mycal-tg-head'));
  await setMycalScale(page, 'day', '2026-09-28');
  expect(await heads(), '當天有舊預約：欄位還在').toContain('會客區');
  await expect(page.locator('.mycal-blk', { hasText: '面試' })).toBeVisible();
  await expect(page.locator('.mycal-blk', { hasText: '面試' }), '顏色照舊').toHaveAttribute('style', new RegExp(mock.directory.room('會客區').color_bar));

  // 停用那一欄的空白處點了沒反應；點同一個高度的 302 會開新增視窗（證明這個點法有效）
  const columns = page.locator('.mycal-tg-col');
  await columns.nth((await heads()).indexOf('會客區')).click();
  await expect(page.locator('#mycalBookingModal')).toBeHidden();
  await columns.nth((await heads()).indexOf('302')).click();
  await expect(page.locator('#mycalBookingModal')).toBeVisible();
  await page.click('#mycalBookingModal [data-close]');

  await setMycalScale(page, 'day', '2026-09-29');
  expect(await heads(), '當天沒有預約：不用列').not.toContain('會客區');
  await openMycalBookingPopup(page, { date: '2026-09-29', s: 600, e: 630, room: null });
  expect(await roomOptions(page, '#mycalFRoom')).toEqual(await roomOptions(page));
  expect(await roomOptions(page, '#mycalFRoom')).not.toContain('會客區');
});

test('會議室的名稱、顏色、順序照資料；說明視窗「串接 API」的清單也是（規則 9）', async ({ page, mock }) => {
  Object.assign(mock.directory.room('茶水間'), { name_zh: '茶水間（7F）', name_en: 'Pantry 7F', color_bar: '#123456', sort_order: 1 });
  mock.directory.room('會客區').active = false;
  mock.seed([booking({ date: '2026-09-27', room: '茶水間' })]);
  await gotoApp(page);
  const enabled = ['茶水間', '302', '301', '囧尼辦公室', '街口辦公室'];
  expect(await roomOptions(page)).toEqual(enabled);
  await expect(page.locator('#scheduleBody .room-cell')).toHaveText(['Pantry 7F']);
  await page.evaluate(() => setLang('zh'));
  await expect(page.locator('#scheduleBody .room-cell')).toHaveText(['茶水間（7F）']);
  await expect(page.locator('#meetingRoom option').nth(1)).toHaveText('茶水間（7F）');
  expect(await page.locator('[data-api-rooms]').allTextContents()).toEqual([enabled.join('、'), enabled.join(', ')]);

  await setMycalMe(page, 'Ray');
  await openMycalTab(page);
  await setMycalScale(page, 'day', '2026-09-27');
  expect(await texts(page.locator('.mycal-tg-head'))).toEqual(['茶水間（7F）', '302', '301', '囧尼辦公室', '街口辦公室']);
  await expect(page.locator('.mycal-tg-head').first()).toHaveAttribute('style', /#123456/);
  await expect(page.locator('#mycalLegend i').first()).toHaveAttribute('style', /#123456/);
});

test('存在瀏覽器的那份壞掉 → 當作沒有，讀到新的就正常', async ({ page }) => {
  await gotoApp(page);
  for (const bad of ['{bad', 'null', '{"members":[{"active":true}],"teams":[{}],"rooms":[{"active":true}]}']) {
    await page.evaluate(v => {
      const key = Object.keys(localStorage).find(k => k.includes('directory'));
      localStorage.setItem(key, v);
    }, bad);
    await gotoApp(page);
    await directoryApplied(page);
    expect((await searchMenus(page, 'Brian')).organizer).toEqual(['小威']);
  }
});
