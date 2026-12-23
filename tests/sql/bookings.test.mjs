// 防撞約束與網頁角色的基本操作，在真的 Postgres 上跑（docs/ideas/vm-migration/scripts/rebuild-schema.sql）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, anon, book, one, rejects } from './support/db.mjs';

const count = db => one(db, 'select count(*)::int from public.bookings');

// 建新表前後都要成立：新表與 trigger 不可以改變預約的行為
for (const [label, files] of [['只有 bookings', []], ['建了異動紀錄與名單之後', ['booking-changes.sql', 'member-directory.sql']]]) {
  test(`${label}：重疊的第二筆被擋（23P01），頭尾相接、別間、別天可以`, async t => {
    const db = await createDb(t, files);
    await book(db);
    await rejects(book(db, { start_time: '10:30', end_time: '11:30' }), '23P01');
    assert.equal(await count(db), 1);
    await book(db, { start_time: '11:00', end_time: '12:00' });
    await book(db, { start_time: '09:00', end_time: '10:00' });
    await book(db, { room: '301' });
    await book(db, { date: '2026-10-15' });
    assert.equal(await count(db), 5);
  });

  test(`${label}：網頁角色能新增、讀、修改、刪除；改到重疊時段被擋`, async t => {
    const db = await createDb(t, files);
    const id = await book(db);
    await book(db, { start_time: '11:00', end_time: '12:00' });
    await anon(db, 'update public.bookings set title = $1 where id = $2', ['改名', id]);
    assert.deepEqual((await anon(db, 'select title from public.bookings where id = $1', [id])).rows, [{ title: '改名' }]);
    await rejects(anon(db, "update public.bookings set end_time = '11:30' where id = $1", [id]), '23P01');
    await anon(db, 'delete from public.bookings where id = $1', [id]);
    assert.equal(await count(db), 1);
  });
}
