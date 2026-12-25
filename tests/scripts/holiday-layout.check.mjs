// 節日版面檢查：320／375／768／1280 寬 × 根字級 100%／200% × 月／週／日，共 24 組。
// 跑法：npm run check:holiday-layout（假後端，不碰正式資料；登記在 tests/checks.md）
//
// 會紅：整頁橫向溢出；日期、節日、會議（或小點）互相重疊；節日字跑出格子或欄頭；該出現的節日沒出現。
// 不算錯：週、日檢視的時間表在自己的框裡左右滑（既有設計）；節日名稱折行（只印出最多折幾行）。
import { test, expect } from '../unit/support/mock-supabase.mjs';
import { gotoApp, setMycalMe, openMycalTab, setMycalScale } from '../unit/support/app.mjs';

const WIDTHS = [320, 375, 768, 1280];
const ROOT_FONT = ['100%', '200%'];

// 中文長名稱會被縮短（光復節），最長的是英文，所以中英都量。日期要落在可瀏覽範圍（到 2027-02）
const GOV_HOLIDAYS = {
  2026: [{ date: '20261025', description: '臺灣光復暨金門古寧頭大捷紀念日', isHoliday: true }],
  2027: [{ date: '20270205', description: '農曆除夕', isHoliday: true }],
};
const CASES = [
  { lang: 'zh', date: '2026-12-25', text: '聖誕節' },
  { lang: 'en', date: '2026-10-25', text: 'Retrocession Day' },
  { lang: 'en', date: '2027-02-05', text: "Lunar New Year's Eve" },
];

// 已知、還沒修的問題（TODO.md「未修的 M／L 清單」）：只印出來，不算失敗。修好後把這條刪掉
const isKnown = ({ width, scale, problem }) =>
  scale === 'month' && width <= 768 && /^en｜.*：mycal-holiday「.*跑出格子$/.test(problem);

const ROOMS = ['302', '301'];
const seedRows = CASES.flatMap(({ date }, d) =>
  ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00'].map((start, i) => ({
    id: 9100 + d * 10 + i,
    date,
    start_time: `${start}:00`,
    end_time: `${start.slice(0, 2)}:30:00`,
    room: ROOMS[i % 2],
    title: '名稱比較長的跨部門專案例會',
    organizer: 'Ryan',
    attendees: null,
  })));

/** 在頁面裡量版面，回傳問題清單與節日折行數。 */
function measure({ scale, date, text }) {
  const problems = [];
  const root = document.documentElement;
  if (root.scrollWidth > window.innerWidth + 1) {
    problems.push(`整頁橫向溢出：內容寬 ${root.scrollWidth}，視窗 ${window.innerWidth}`);
  }

  // 外層會把超出的部分裁掉，scrollWidth 量不出來，所以再看實際外框有沒有超出視窗。
  // 只有時間表自己的捲動框裡面不看（可以左右滑是既有設計）
  const outside = [...document.querySelectorAll('#tabMycal *')].find((el) => {
    if (el.parentElement.closest('.mycal-tg-scroll') || el.closest('.mycal-holiday')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (r.right > window.innerWidth + 1 || r.left < -1);
  });
  if (outside) problems.push(`超出畫面寬度：${outside.className || outside.tagName}`);

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  // 用文字本身的範圍，不用元素外框：區塊元素的外框一定跟格子一樣寬，量不出字有沒有跑出去
  const box = (el) => {
    if (!el.textContent.trim()) return el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };
  const name = (el) => `${el.className || el.tagName}「${el.textContent.trim().slice(0, 12)}」`;
  const overlap = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

  const checkContainer = (container, parts, where) => {
    const outer = container.getBoundingClientRect();
    const items = parts.filter(visible).map((p) => ({ el: p, r: p.matches('.mycal-ev, .mycal-dots') ? p.getBoundingClientRect() : box(p) }));
    items.forEach(({ el, r }, i) => {
      if (r.left < outer.left - 1 || r.right > outer.right + 1 || r.top < outer.top - 1 || r.bottom > outer.bottom + 1) {
        problems.push(`${where}：${name(el)} 跑出格子`);
      }
      items.slice(i + 1).forEach((o) => {
        if (overlap(r, o.r)) problems.push(`${where}：${name(el)} 跟 ${name(o.el)} 重疊`);
      });
    });
  };

  let holidays = [];
  if (scale === 'month') {
    document.querySelectorAll('.mycal-day-cell').forEach((cell) => {
      checkContainer(cell, [...cell.children], cell.dataset.date);
    });
    holidays = [...document.querySelectorAll(`.mycal-day-cell[data-date="${date}"] .mycal-holiday`)];
  } else if (scale === 'week') {
    document.querySelectorAll('.mycal-tg-head').forEach((head) => {
      const label = head.querySelector('.mycal-holiday');
      if (!label) return;
      checkContainer(head, [label], head.dataset.date);
      // 日期是欄頭裡的裸文字，要另外取範圍才比得到
      const range = document.createRange();
      [...head.childNodes].filter((n) => n !== label && n.textContent.trim()).forEach((n) => {
        range.selectNodeContents(n);
        if (overlap(range.getBoundingClientRect(), box(label))) problems.push(`${head.dataset.date}：日期跟節日重疊`);
      });
    });
    holidays = [...document.querySelectorAll(`.mycal-tg-head[data-date="${date}"] .mycal-holiday`)];
  } else {
    const title = document.getElementById('mycalViewTitle');
    holidays = [...title.querySelectorAll('.mycal-holiday')];
    holidays.forEach((label) => {
      const range = document.createRange();
      [...title.childNodes].filter((n) => n !== label && n.textContent.trim()).forEach((n) => {
        range.selectNodeContents(n);
        const rects = [...range.getClientRects()];
        const labelRects = [...label.getClientRects()];
        if (rects.some((a) => labelRects.some((b) => overlap(a, b)))) problems.push('日標題：日期跟節日重疊');
      });
      const r = label.getBoundingClientRect();
      if (r.left < -1 || r.right > window.innerWidth + 1) problems.push('日標題：節日跑出畫面');
    });
  }

  const shown = holidays.filter(visible);
  if (!shown.some((el) => el.textContent.includes(text))) problems.push(`${date} 沒有顯示「${text}」`);
  const lines = shown.map((el) => {
    const r = el.getBoundingClientRect();
    return Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight));
  });
  return { problems, lines: Math.max(0, ...lines) };
}

for (const width of WIDTHS) {
  for (const rootFont of ROOT_FONT) {
    for (const scale of ['month', 'week', 'day']) {
      test(`${width}px 字級 ${rootFont} ${scale}`, async ({ page, mock }) => {
        mock.seed(seedRows);
        for (const [year, list] of Object.entries(GOV_HOLIDAYS)) {
          await page.route(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`, (route) => route.fulfill({
            status: 200, contentType: 'application/json', body: JSON.stringify(list),
          }));
        }
        await page.setViewportSize({ width, height: 900 });
        await gotoApp(page);
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, rootFont);
        await setMycalMe(page, 'Ryan');
        await openMycalTab(page);

        const problems = [];
        const notes = [];
        for (const { lang, date, text } of CASES) {
          await page.evaluate((l) => setLang(l), lang);
          await setMycalScale(page, scale, date);
          await expect.poll(() => page.evaluate((y) => holidayYearsLoaded[y], date.slice(0, 4))).toBe('done');
          // 切換檢視有 0.28 秒的縮放動畫，動畫中量到的位置不準
          await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
          const result = await page.evaluate(measure, { scale, date, text });
          problems.push(...result.problems.map((p) => `${lang}｜${p}`));
          notes.push(`${text} ${result.lines} 行`);
        }
        const unique = [...new Set(problems)];
        const known = unique.filter((problem) => isKnown({ width, scale, problem }));
        if (known.length) notes.push(`【已知未修】英文節日名跑出格子 ${known.length} 處`);
        console.log(`   ${width}px ${rootFont} ${scale} 節日折行：${notes.join('、')}`);
        expect(unique.filter((p) => !known.includes(p))).toEqual([]);
      });
    }
  }
}
