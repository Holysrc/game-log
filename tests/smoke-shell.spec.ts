// §9 smoke: RU/EN, PWA manifest, desktop grid ≥860px, no horizontal overflow.
import { test, expect, openApp, openCard, meta, L, expectNoHorizontalOverflow } from "./app";
import { tinyState, makeState } from "./fixtures";

test("all visible chrome is translated", async ({ page }, ti) => {
  const { tr, lang } = meta(ti);
  await openApp(page, ti, tinyState());
  await expect(page.locator("h1")).toHaveText(tr.title);
  const tabs = page.locator(".tab");
  // each tab = icon + label + counter; the «all» label carries a long and a short form
  for (let i = 0; i < tr.tabs.length; i++) await expect(tabs.nth(i).locator(".tlabel")).toHaveText(tr.tabs[i]);
  await expect(page.locator("#addBtn")).toHaveAttribute("aria-label", tr.add); // кнопка-иконка «+»
  await expect(page.locator("#search")).toHaveAttribute("placeholder", tr.searchPh);

  // switching language re-renders everything
  const other = lang === "ru" ? "en" : "ru";
  await page.locator("#gearBtn").click();
  await page.locator("#langSel").selectOption(other);
  await expect(page.locator("h1")).toHaveText(L[other].title);
  expect(await page.evaluate(() => localStorage.getItem("gamelog-lang"))).toBe(other);
});

test("PWA manifest and icons are reachable", async ({ page, request }, ti) => {
  await openApp(page, ti, tinyState());
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.json/);
  const mf = await request.get("http://localhost:8123/manifest.json");
  expect(mf.ok()).toBe(true);
  const json = await mf.json();
  expect(json.name).toBeTruthy();
  expect(json.icons?.length).toBeGreaterThan(0);
  for (const icon of json.icons) {
    const r = await request.get(`http://localhost:8123/${icon.src}`);
    expect(r.ok(), `icon ${icon.src} must exist`).toBe(true);
  }
});

test("desktop ≥860px uses a wide multi-column layout", async ({ page }, ti) => {
  const { form } = meta(ti);
  test.skip(form !== "desktop", "desktop layout only");
  await openApp(page, ti, tinyState());
  const bodyW = await page.evaluate(() => document.body.getBoundingClientRect().width);
  expect(bodyW, "desktop body must be wider than the 560px phone column").toBeGreaterThan(700);
  // «Играю» — витрина карточек: на десктопе сетка в две колонки
  const cols = await page
    .locator(".cards")
    .first()
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(cols).toBe(2);
});

test("desktop grid rows have equal card heights", async ({ page }, ti) => {
  test.skip(meta(ti).form !== "desktop", "desktop layout only");
  await openApp(page, ti, tinyState());
  await page.locator(".tab").nth(6).click(); // catalog: cards with very different content
  await page.locator("#viewBtn").click(); // список → карточки
  const cards = page.locator(".cards .card");
  const a = await cards.nth(0).boundingBox();
  const b = await cards.nth(1).boundingBox();
  expect(Math.abs(a!.height - b!.height), "side-by-side cards must align").toBeLessThanOrEqual(1);
});

test("desktop cards: detail opens full-width below the row, neighbor keeps height", async ({ page }, ti) => {
  test.skip(meta(ti).form !== "desktop", "desktop layout only");
  // below 1200px the detail stays inline; wider screens show it in the right pane
  await page.setViewportSize({ width: 1100, height: 800 });
  await openApp(page, ti, tinyState());
  await page.locator(".tab").nth(6).click(); // catalog
  await page.locator("#viewBtn").click(); // список → карточки
  const tiles = page.locator(".cards .card");
  const before = (await tiles.nth(1).boundingBox())!;
  await tiles.nth(0).locator(".name").click();
  const detail = page.locator(".dcell .detail");
  await expect(detail).toBeVisible();
  // сосед по ряду не растянулся
  const after = (await tiles.nth(1).boundingBox())!;
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
  // окно раскрытия — на всю ширину сетки и ниже ряда
  const gridBox = (await page.locator(".cards").first().boundingBox())!;
  const dBox = (await page.locator(".dcell").boundingBox())!;
  expect(dBox.width).toBeGreaterThan(gridBox.width * 0.95);
  const tileBox = (await tiles.nth(0).boundingBox())!;
  expect(dBox.y).toBeGreaterThanOrEqual(tileBox.y + tileBox.height - 2);
  // раскрытая карточка выделена контуром — отличается от закрытого соседа
  const openBorder = await tiles.nth(0).evaluate((el) => getComputedStyle(el).borderTopColor);
  const closedBorder = await tiles.nth(1).evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(openBorder).not.toBe(closedBorder);
});

test("theme switching applies the picked palette and persists", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  // default: «Mega»
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mega");
  await page.locator("#gearBtn").click();
  await expect(page.locator("#themeBtns .thbtn")).toHaveCount(4);
  await page.locator('#themeBtns .thbtn[data-theme-id="ff"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ff");
  await expect(page.locator('#themeBtns .thbtn[data-theme-id="ff"]')).toHaveAttribute("aria-pressed", "true");
  const gold = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--gold").trim()
  );
  expect(gold.toLowerCase()).toBe("#f5d08a"); // Fantasy gold
  expect(await page.evaluate(() => localStorage.getItem("gamelog-theme"))).toBe("ff");
  // survives reload, switches back cleanly
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "ff");
  await page.locator("#gearBtn").click();
  await page.locator('#themeBtns .thbtn[data-theme-id="mega"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mega");
});

test("the pre-redesign «genesis» theme id maps to Mega", async ({ page }, ti) => {
  await page.addInitScript(() => localStorage.setItem("gamelog-theme", "genesis"));
  await openApp(page, ti, tinyState());
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mega");
});

test("full 1500-game fixture renders with correct stats", async ({ page }, ti) => {
  const st = makeState(); // default 1500
  const expected = { playing: 0, backlog: 0, done: 0 };
  for (const g of st.games)
    if (g.status in expected) (expected as any)[g.status]++;
  await openApp(page, ti, st);
  await expect(page.locator("#stPlaying")).toHaveText(String(expected.playing));
  await expect(page.locator("#stBacklog")).toHaveText(String(expected.backlog));
  await expect(page.locator("#stDone")).toHaveText(String(expected.done));
  await expect(page.locator(".yearhead").first()).toBeVisible();
  expect(await page.locator(".card").count()).toBeGreaterThan(1000);
});

test.describe("mobile: no horizontal overflow anywhere", () => {
  test.beforeEach(({}, ti) => {
    test.skip(meta(ti).form !== "mobile", "mobile-only check");
  });

  test("main list with realistic 300-game fixture", async ({ page }, ti) => {
    await openApp(page, ti, makeState(300));
    await expectNoHorizontalOverflow(page);
  });

  test("settings panel open with sync spoiler and help", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    await page.locator("#gearBtn").click();
    await expect(page.locator("#settingsWin")).toBeVisible();
    // no sync configured → spoiler is auto-expanded already
    await expect(page.locator("#syncBody")).toBeVisible();
    await page.locator("#syncHelpBtn").click();
    await expect(page.locator("#syncHelp")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test("open card with full action panel", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    await openCard(page, "Skyrim Special Edition");
    await expectNoHorizontalOverflow(page);
  });

  test("backlog tab with dicebar and series search", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    await page.locator(".tab").nth(2).click();
    await expectNoHorizontalOverflow(page);
    await page.locator(".tab").nth(0).click();
    await page.locator("#search").fill("Final Fantasy");
    await expect(page.locator(".sersum")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
