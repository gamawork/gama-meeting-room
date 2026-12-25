// @ts-check
// 驗證腳本專用設定（tests/scripts/*.check.mjs）。沿用單元測試的假後端、時區與網路防線，
// 但不進 `npm test`：這些是版面檢查，改到相關畫面時才跑。
import base from './playwright.unit.config.js';

export default {
  ...base,
  testDir: './tests/scripts',
  testMatch: '**/*.check.mjs',
  fullyParallel: true, // 每條各有自己的頁面與假資料，互不影響
  workers: 4,
  reporter: [['list']],
};
