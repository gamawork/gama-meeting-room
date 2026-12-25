// 假後端自己的測試：它判斷「撞期」的方式要跟正式資料庫的約束 bookings_no_overlap 一樣，
// 否則其他測試的「不會重複預約」都是假的。這裡直接用頁面裡的 supabaseClient 送請求，不經過預約表單。
import { test, expect, SLOT_CONFLICT_CODES } from './support/mock-supabase.mjs';
import { gotoApp } from './support/app.mjs';

const DATE = '2026-10-14';
const row = (room, start, end, title = '測試') => ({
  date: DATE, room, start_time: start, end_time: end, title, organizer: 'Ray', attendees: null,
});
const EXISTING = { id: 1, ...row('302', '10:00:00', '11:00:00', '既有會議') };

const insert = (page, r) => page.evaluate(async r => {
  const { data, error, status } = await supabaseClient.from('bookings').insert([r]).select();
  return { data, code: error?.code ?? null, message: error?.message ?? null, status };
}, r);

test.describe('新增：照正式約束判斷重疊（MTG-驗證 範例表 4 列）', () => {
  test('第 1 列：同會議室重疊 → 409／23P01，不寫入', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    mock.allowInserts();
    await gotoApp(page);
    const res = await insert(page, row('302', '10:30', '11:30'));
    expect(res).toMatchObject({ status: 409, code: SLOT_CONFLICT_CODES[0], data: null });
    expect(mock.table.rows).toHaveLength(1);
  });

  test('第 2 列：頭尾相接 → 成功', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    mock.allowInserts();
    await gotoApp(page);
    expect(await insert(page, row('302', '11:00', '12:00'))).toMatchObject({ status: 201, code: null });
    expect(mock.table.rows).toHaveLength(2);
  });

  test('第 3 列：同時段、不同會議室 → 成功', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    mock.allowInserts();
    await gotoApp(page);
    expect(await insert(page, row('301', '10:00', '11:00'))).toMatchObject({ status: 201, code: null });
    expect(mock.table.rows).toHaveLength(2);
  });

  test('第 4 列：兩個頁面都查完空檔才同時送出 → 一個成功、一個 409，共 1 筆', async ({ page, peerPage, mock }) => {
    mock.allowInserts();
    await gotoApp(page);
    await gotoApp(peerPage);
    mock.holdInsertsUntilChecked(2);
    const checkThenInsert = p => p.evaluate(async r => {
      const conflicts = await checkRecurringConflicts([r.date], r.room, r.start_time, r.end_time);
      const { status } = await supabaseClient.from('bookings').insert([r]).select();
      return { conflicts: conflicts.length, status };
    }, row('302', '10:00', '11:00'));
    const results = await Promise.all([checkThenInsert(page), checkThenInsert(peerPage)]);
    expect(results.map(r => r.conflicts), '兩邊都要查到空檔，才算排演到「同時搶」').toEqual([0, 0]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(mock.table.rows).toHaveLength(1);
  });
});

test.describe('修改：同一條約束', () => {
  const update = (page, id, patch) => page.evaluate(async ({ id, patch }) => {
    const { error, status } = await supabaseClient.from('bookings').update(patch).eq('id', id);
    return { code: error?.code ?? null, status };
  }, { id, patch });

  test('改到別人的時段 → 409／23P01，原資料不變；改到相接的時段、只改自己標題 → 成功', async ({ page, mock }) => {
    mock.seed([EXISTING, { id: 2, ...row('302', '13:00:00', '14:00:00') }]);
    mock.allowUpdates();
    await gotoApp(page);
    expect(await update(page, 2, { start_time: '10:30', end_time: '11:30' })).toEqual({ status: 409, code: SLOT_CONFLICT_CODES[0] });
    expect(mock.table.rows.find(r => r.id === 2)).toMatchObject({ start_time: '13:00:00', end_time: '14:00:00' });
    expect(await update(page, 2, { start_time: '11:00', end_time: '12:00' })).toEqual({ status: 204, code: null });
    expect(mock.table.rows.find(r => r.id === 2)).toMatchObject({ start_time: '11:00:00', end_time: '12:00:00' });
    expect(await update(page, 1, { title: '改標題' })).toEqual({ status: 204, code: null });
    expect(mock.table.rows).toHaveLength(2);
  });

  test('接了 .select() → 200 與改到的列；一列都沒改到 → 200 與空清單', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    mock.allowUpdates();
    await gotoApp(page);
    const updateAndSelect = id => page.evaluate(async id => {
      const { data, error, status } = await supabaseClient.from('bookings').update({ title: '改標題' }).eq('id', id).select();
      return { data, error, status };
    }, id);
    expect(await updateAndSelect(1)).toEqual({ status: 200, error: null, data: [{ ...EXISTING, title: '改標題' }] });
    expect(await updateAndSelect(99)).toEqual({ status: 200, error: null, data: [] });
  });
});

test.describe('演失敗：伺服器錯誤與斷線', () => {
  test('修改、刪除寫進去了但回應斷掉 → 前端看到的跟斷線一樣，資料其實變了；customizer 拿得到是哪幾筆', async ({ page, mock }) => {
    mock.seed([EXISTING, { id: 2, ...row('301', '10:00:00', '11:00:00', '另一場') }, { id: 3, ...row('301', '13:00:00', '14:00:00', '第三場') }]);
    const asked = [];
    mock.allowUpdates(ids => { asked.push(ids); return ids[0] === '1' ? { lost: true } : undefined; });
    mock.allowDeletes(ids => { asked.push(ids); return { lost: true }; });
    await gotoApp(page);
    const res = await page.evaluate(async () => {
      const brief = ({ data, error, status }) => ({ data, code: error?.code ?? null, message: error?.message ?? '', status });
      const from = () => supabaseClient.from('bookings');
      return {
        lost: brief(await from().update({ title: '改標題' }).eq('id', 1).select()),
        normal: brief(await from().update({ title: '改標題' }).eq('id', 2).select()),
        deleted: brief(await from().delete().in('id', [2, 3])),
      };
    });
    expect(res.lost).toMatchObject({ status: 0, data: null, code: '' });
    expect(res.lost.message).toContain('Failed to fetch');
    expect(res.normal).toMatchObject({ status: 200, code: null });
    expect(res.deleted).toMatchObject({ status: 0, data: null, code: '' });
    expect(mock.table.rows).toEqual([{ ...EXISTING, title: '改標題' }]);
    expect(asked).toEqual([['1'], ['2'], ['2', '3']]);
  });

  test('指定某一筆新增失敗 → 那筆不寫入，其他照常', async ({ page, mock }) => {
    mock.allowInserts(([r]) => ({ 錯誤: { serverError: true }, 斷線: { offline: true } })[r.title]);
    await gotoApp(page);
    expect(await insert(page, row('302', '09:00', '10:00', '錯誤'))).toMatchObject({ status: 500, code: 'XX000' });
    const offline = await insert(page, row('302', '10:00', '11:00', '斷線'));
    expect(offline).toMatchObject({ status: 0, data: null });
    expect(offline.message).toContain('Failed to fetch');
    expect(await insert(page, row('302', '11:00', '12:00', '正常'))).toMatchObject({ status: 201 });
    expect(mock.table.rows.map(r => r.title)).toEqual(['正常']);
  });

  test('寫進去了但回應斷掉 → 前端看到的跟斷線一樣，資料其實在；撞到約束照樣回 409', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    mock.allowInserts(() => ({ lost: true }));
    await gotoApp(page);
    const lost = await insert(page, row('302', '11:00', '12:00', '斷在回應'));
    expect(lost).toMatchObject({ status: 0, data: null, code: '' });
    expect(lost.message).toContain('Failed to fetch');
    expect(mock.table.rows.map(r => r.title)).toEqual(['既有會議', '斷在回應']);
    expect(await insert(page, row('302', '10:30', '11:00'))).toMatchObject({ status: 409, code: SLOT_CONFLICT_CODES[0] });
    expect(mock.table.rows).toHaveLength(2);
  });

  test('送出後查有沒有寫進去（帶時間條件）跟送出前查空檔分得開；時間照資料庫的樣子比，頭尾相接不算', async ({ page, mock }) => {
    mock.seed([EXISTING]);
    await gotoApp(page);
    const kinds = [];
    mock.failReads(kind => { kinds.push(kind); });
    const found = await page.evaluate(async () => {
      const query = (start, end) => supabaseClient.from('bookings').select('*')
        .in('date', ['2026-10-14']).eq('room', '302').lt('start_time', end).gt('end_time', start);
      const counts = [];
      for (const [start, end] of [['10:00', '11:00'], ['10:30', '12:00'], ['11:00', '12:00'], ['09:00', '10:00']]) {
        counts.push((await query(start, end)).data.length);
      }
      await supabaseClient.from('bookings').select('*').in('date', ['2026-10-14']).eq('room', '302');
      return counts;
    });
    expect(found).toEqual([1, 1, 0, 0]);
    expect(kinds).toEqual(['verify', 'verify', 'verify', 'verify', 'check']);
  });

  test('指定某一種讀取失敗 → 只有那一種失敗', async ({ page, mock }) => {
    await gotoApp(page);
    mock.failReads(kind => kind === 'check' && { offline: true });
    const res = await page.evaluate(async () => {
      const check = await supabaseClient.from('bookings').select('*').in('date', ['2026-10-14']);
      const other = await supabaseClient.from('bookings').select('id').limit(1);
      return { check: check.status, other: other.status };
    });
    expect(res).toEqual({ check: 0, other: 200 });
  });
});
