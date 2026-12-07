// Shared test harness: app opener, i18n expectations, console-clean auto-check.
import { test as base, expect, Page, TestInfo } from "@playwright/test";
import { State } from "./fixtures";

export { expect };

export const L = {
  ru: {
    title: "Журнал игр",
    tabs: ["Все игрыВсе", "Играю", "Беклог", "Пройдено", "Отложено", "Брошено", "Библиотека", "Избранное"],
    add: "Добавить",
    doneLbl: "Пройдено",
    playingLbl: "Играю",
    backlogLbl: "Беклог",
    droppedLbl: "Брошено",
    onholdLbl: "Отложено",
    longAgo: "Давно",
    dicePick: "Судьба выбрала",
    addedTo: "добавлена в",
    impDone: "Импорт: добавлено",
    merged: "Объединено",
    restored: "Восстановлено из",
    sync: "синк",
    searchPh: "Поиск",
    resTitle: "Итоги",
    resAll: "Всё время",
    resEmpty: "За этот период прохождений нет",
    resGoty: "Игра года",
    resBeaten: "Пройдено игр",
    resRuns: "Прохождений",
    resHours: "Часов в играх",
    resVsPrev: "К прошлому году",
    resByYear: "По годам",
    resByGenres: "По жанрам",
    resLongest: "Самая длинная",
    resSeriesAll: "Главная серия",
    bakRolled: "Откачено на ",
    diceTitle: "Кубик судьбы",
    dicePool: "В пуле: ",
    diceEmpty: "Пул пуст — ослабь фильтры"
  },
  en: {
    title: "Game Log",
    tabs: ["All gamesAll", "Playing", "Backlog", "Beaten", "On hold", "Dropped", "Library", "Favorites"],
    add: "Add",
    doneLbl: "Beaten",
    playingLbl: "Playing",
    backlogLbl: "Backlog",
    droppedLbl: "Dropped",
    onholdLbl: "On hold",
    longAgo: "Way back",
    dicePick: "Fate has chosen",
    addedTo: "added to",
    impDone: "Import: added",
    merged: "Merged",
    restored: "Restored from",
    sync: "sync",
    searchPh: "Search",
    resTitle: "Results",
    resAll: "All time",
    resEmpty: "No completions in this period",
    resGoty: "Game of the year",
    resBeaten: "Games beaten",
    resRuns: "Playthroughs",
    resHours: "Hours played",
    resVsPrev: "Vs last year",
    resByYear: "By year",
    resByGenres: "By genre",
    resLongest: "Longest game",
    resSeriesAll: "Top series",
    bakRolled: "Rolled back to ",
    diceTitle: "Dice of fate",
    dicePool: "In the pool: ",
    diceEmpty: "Pool is empty — loosen the filters"
  }
} as const;

export type Lang = keyof typeof L;

export function meta(testInfo: TestInfo) {
  const lang = (testInfo.project.metadata.lang || "ru") as Lang;
  const form = (testInfo.project.metadata.form || "mobile") as "mobile" | "desktop";
  return { lang, form, tr: L[lang] };
}

type Fx = { consoleIssues: string[] };

export const test = base.extend<Fx>({
  consoleIssues: [
    async ({ page }, use) => {
      const issues: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" || msg.type() === "warning") {
          issues.push(`${msg.type()}: ${msg.text()}`);
        }
      });
      page.on("pageerror", (err) => issues.push(`pageerror: ${err.message}`));
      await use(issues);
      const allowed: RegExp[] = [
        // harness-induced: config blocks SW registration in non-offline tests
        /Service Worker registration blocked by Playwright/,
        ...((page as any).__allowedConsole || [])
      ];
      const real = issues.filter((i) => !allowed.some((re) => re.test(i)));
      expect(real, "console must be clean (§7)").toEqual([]);
    },
    { auto: true }
  ]
});

export async function openApp(
  page: Page,
  testInfo: TestInfo,
  state?: State | null,
  opts: {
    syncCfg?: { token: string; gist: string };
    beforeGoto?: () => Promise<void>;
  } = {}
) {
  const { lang } = meta(testInfo);
  await page.addInitScript(
    ({ state, lang, syncCfg }) => {
      try {
        // seed fixture only once so reload-persistence keeps user changes
        if (state && !localStorage.getItem("gamelog-v1"))
          localStorage.setItem("gamelog-v1", JSON.stringify(state));
        localStorage.setItem("gamelog-lang", lang);
        if (syncCfg) localStorage.setItem("gamelog-sync-v1", JSON.stringify(syncCfg));
        // force fallback paths (download link / file input) instead of FS Access pickers
        Object.defineProperty(window, "showSaveFilePicker", { value: undefined });
        Object.defineProperty(window, "showOpenFilePicker", { value: undefined });
      } catch (e) {}
    },
    { state: state ?? null, lang, syncCfg: opts.syncCfg ?? null }
  );
  // real network is forbidden in tests: block everything non-local.
  // Sync specs register their mocks AFTER this, so they take precedence.
  await page.route("**/*", (r) =>
    r.request().url().startsWith("http://localhost") ? r.continue() : r.abort()
  );
  if (opts.beforeGoto) await opts.beforeGoto();
  await page.goto("/");
  await expect(page.locator("h1")).toContainText(meta(testInfo).tr.title);
  // pixel fonts decode async (font-display:swap); wait them out so late
  // reflow does not shift layout between Playwright's aim and click
  await page.evaluate(() => (document as any).fonts.ready.then(() => {}));
}

// permit console noise that a test deliberately provokes (e.g. mocked network failure)
export function allowConsole(page: Page, re: RegExp) {
  ((page as any).__allowedConsole ||= []).push(re);
}

export async function expectNoHorizontalOverflow(page: Page) {
  const over = await page.evaluate(() => {
    const d = document.documentElement;
    return { sw: d.scrollWidth, cw: d.clientWidth };
  });
  expect(over.sw, `scrollWidth ${over.sw} must not exceed viewport ${over.cw}`).toBeLessThanOrEqual(
    over.cw + 1
  );
}

export async function openCard(page: Page, name: string, ctx = "s") {
  const card = page.locator(`.card[data-ctx="${ctx}"]`, { hasText: name }).first();
  await card.locator(".name").click();
  await expect(page.locator(".card.open")).toHaveCount(1);
  // on a wide desktop the detail of the open card lives in the right pane
  return page.locator(".card.open, .dcell.inpane");
}

// redesign: fields are editable only inside the explicit edit mode.
// Раскрытие строки живёт внутри .card.open, раскрытие тайла — в соседней
// ячейке .dcell; хелперы работают с обоими контейнерами.
export function openDetail(page: Page) {
  return page.locator(".card.open:has(.detail), .dcell").first();
}

export async function openEdit(page: Page, name: string, ctx = "s") {
  await openCard(page, name, ctx);
  const editBtn = page.locator('.card.open [data-act="edit"], .dcell [data-act="edit"]').first();
  const editing = page.locator(".card.open .detail.editing, .dcell .detail.editing");
  await editBtn.click();
  try {
    await expect(editing).toBeVisible({ timeout: 3000 });
  } catch {
    // под параллельной нагрузкой клик изредка попадает в перестраиваемый узел
    await editBtn.click();
    await expect(editing).toBeVisible();
  }
  return openDetail(page);
}

export async function saveEdit(page: Page) {
  await page.locator('.card.open [data-act="saveedit"], .dcell [data-act="saveedit"]').first().click();
}

export function toast(page: Page) {
  return page.locator("#toast.show");
}
