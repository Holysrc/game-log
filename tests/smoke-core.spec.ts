// §9 smoke: tabs/stats, year groups, "+ Beaten in…", stars, notes,
// suggestions, series chip, favorites, sorts, search/#nodata.
import { test, expect, openApp, openCard, openEdit, saveEdit, meta, toast } from "./app";
import { tinyState, makeState } from "./fixtures";

test.describe("tabs & stats", () => {
  test("header stats and status tabs filter cards", async ({ page }, ti) => {
    const { tr } = meta(ti);
    await openApp(page, ti, tinyState());
    await expect(page.locator("#stPlaying")).toHaveText("1");
    await expect(page.locator("#stBacklog")).toHaveText("5");
    await expect(page.locator("#stDone")).toHaveText("5");

    const tabs = page.locator(".tab");
    await expect(tabs).toHaveCount(9); // 8 tabs + conditional «no data» chip
    for (let i = 0; i < 8; i++) await expect(tabs.nth(i).locator(".tlabel")).toHaveText(tr.tabs[i]);

    await tabs.nth(1).click(); // playing
    await expect(page.locator(".card")).toHaveCount(1);
    await expect(page.locator(".card .name")).toHaveText("Alpha Quest");

    await page.locator('.tab[data-f="dropped"]').click();
    await expect(page.locator(".card")).toHaveCount(1);
    await expect(page.locator(".card .name")).toHaveText("Zeta Zephyr");

    await tabs.nth(6).click(); // catalog: every game exactly once
    await expect(page.locator(".card")).toHaveCount(12);

    await tabs.nth(7).click(); // favorites
    await expect(page.locator(".card")).toHaveCount(1);
    await expect(page.locator(".card .name")).toHaveText("Delta Drift");
  });

  test("status change moves card between sections", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    // редизайн: статус меняется в форме «Изменить» → выбор → «Сохранить»
    const card = await openEdit(page, "Beta Blade");
    await card.locator(`.opt[data-s="playing"]`).click();
    await saveEdit(page);
    await expect(page.locator("#stPlaying")).toHaveText("2");
    const playingSec = page.locator(".sec", { has: page.locator(`.yearhead[data-key="playing"]`) });
    await expect(playingSec.locator(".card", { hasText: "Beta Blade" })).toHaveCount(1);
  });
});

test.describe("year groups", () => {
  test("groups by year desc, «long ago ×N», collapse persists after reload", async ({ page }, ti) => {
    const { tr } = meta(ti);
    await openApp(page, ti, tinyState());
    const heads = page.locator(".yearhead");
    // playing, backlog, 2024, 2023, 2015, 2012, 1998, long-ago, dropped
    await expect(heads).toHaveCount(9);
    await expect(heads.nth(2)).toContainText(`${tr.doneLbl} · 2024`);
    await expect(heads.nth(7)).toContainText(tr.longAgo);
    // ×3 replay marker inside long-ago section (rows show it as a gold ×N)
    const agoSec = page.locator(".sec", { has: page.locator(`.yearhead[data-key="y0"]`) });
    await expect(agoSec.locator(".xmult")).toContainText("×3");
    // sticky headers
    const pos = await heads.nth(2).evaluate((el) => getComputedStyle(el).position);
    expect(pos).toBe("sticky");

    // collapse backlog section, must survive reload
    const backlogHead = page.locator(`.yearhead[data-key="backlog"]`);
    await backlogHead.click();
    await expect(backlogHead).toHaveClass(/col/);
    const backlogSec = page.locator(".sec", { has: backlogHead });
    await expect(backlogSec.locator(".card")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(`.yearhead[data-key="backlog"]`)).toHaveClass(/col/);
  });

  test("remove year returns game out of the group", async ({ page }, ti) => {
    const { tr } = meta(ti);
    await openApp(page, ti, tinyState());
    // «Убрать из года» живёт в форме редактирования годовой карточки
    const card = await openEdit(page, "Epsilon Echo", "0");
    await card.locator(`button[data-act="rmyear"]`).click();
    await expect(page.locator(".yearhead", { hasText: tr.longAgo })).toHaveCount(0);
    // still beaten in 2023
    const sec2023 = page.locator(".sec", { has: page.locator(`.yearhead[data-key="y2023"]`) });
    await expect(sec2023.locator(".card", { hasText: "Epsilon Echo" })).toHaveCount(1);
  });
});

test("«+ Beaten in…» select adds a run with count", async ({ page }, ti) => {
  const { tr } = meta(ti);
  await openApp(page, ti, tinyState());
  const cy = new Date().getFullYear();
  const card = await openCard(page, "Beta Blade");
  await card.locator(`[data-role="precount"]`).fill("2");
  await card.locator(`select[data-act="addyearsel"]`).selectOption(String(cy));
  await expect(toast(page)).toContainText(`${tr.addedTo} ${cy} ×2`);
  const sec = page.locator(".sec", { has: page.locator(`.yearhead[data-key="y${cy}"]`) });
  await expect(sec.locator(".card", { hasText: "Beta Blade" }).locator(".xmult")).toContainText("×2");
  await expect(page.locator("#stDone")).toHaveText("6");
});

test("«+ Beaten in…» works from a year-group card too", async ({ page }, ti) => {
  const { tr } = meta(ti);
  await openApp(page, ti, tinyState());
  const cy = new Date().getFullYear();
  const card = await openCard(page, "Delta Drift", "2024");
  await card.locator(`select[data-act="addyearsel"]`).selectOption(String(cy));
  await expect(toast(page)).toContainText(`${tr.addedTo} ${cy}`);
  const sec = page.locator(".sec", { has: page.locator(`.yearhead[data-key="y${cy}"]`) });
  await expect(sec.locator(".card", { hasText: "Delta Drift" })).toHaveCount(1);
  // the 2024 run is untouched
  const sec24 = page.locator(".sec", { has: page.locator(`.yearhead[data-key="y2024"]`) });
  await expect(sec24.locator(".card", { hasText: "Delta Drift" })).toHaveCount(1);
});

test("stars render, community score chip, rating editable", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const delta = page.locator(`.card[data-ctx="2024"]`, { hasText: "Delta Drift" });
  await expect(delta.locator(".cs")).toHaveText("91");
  await expect(delta.locator(".cs")).toHaveClass(/hi/);
  const open = await openCard(page, "Delta Drift", "2024");
  await open.locator(`.rate .star`).nth(4).click();
  await expect(page.locator(".card.open .rate .star.on, .dcell .rate .star.on")).toHaveCount(5);
});

test("quick note: 📝 icon opens an inline editor without edit mode", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const card = await openCard(page, "Beta Blade"); // заметки нет — виден 📝
  await card.locator('[data-act="noteadd"]').click();
  const ta = page.locator('textarea[data-act="notequick"]');
  await ta.fill("quick note here");
  await ta.blur();
  await expect(
    page.locator(".card", { hasText: "Beta Blade" }).locator(".micnote").first()
  ).toBeVisible();
  // заметка появилась текстом в раскрытии, 📝-кнопка исчезла
  await expect(page.locator(".card.open .fval, .dcell .fval", { hasText: "quick note here" })).toBeVisible();
  await expect(page.locator('.card.open [data-act="noteadd"], .dcell [data-act="noteadd"]')).toHaveCount(0);
});

test("note saved and 📝 marker appears", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const card = await openEdit(page, "Beta Blade");
  await card.locator('textarea[data-ed="note"]').fill("test note here");
  await saveEdit(page);
  // строка получает маркер 📝, заметка видна в раскрытии
  await expect(
    page.locator(".card", { hasText: "Beta Blade" }).locator(".micnote").first()
  ).toBeVisible();
  await expect(page.locator(".card.open .fval, .dcell .fval", { hasText: "test note here" })).toBeVisible();
});

test("custom suggestions work by tap for platform, launcher and series", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const card = await openEdit(page, "Gamma Grove");
  // the form must stay open after each suggestion tap (§9)
  await card.locator(`input[data-ed="plat"]`).focus();
  await card.locator(".sug .sugbtn", { hasText: /^PC$/ }).first().click();
  await expect(card.locator(`input[data-ed="plat"]`)).toHaveValue("PC");
  await card.locator(`input[data-ed="src"]`).focus();
  await card.locator(".sug .sugbtn", { hasText: /^GOG$/ }).first().click();
  await expect(card.locator(`input[data-ed="src"]`)).toHaveValue("GOG");
  await card.locator(`input[data-ed="series"]`).focus();
  await card.locator(".sug .sugbtn", { hasText: /^Souls$/ }).first().click();
  await expect(card.locator(`input[data-ed="series"]`)).toHaveValue("Souls");
  await expect(page.locator(".card.open .detail.editing, .dcell .detail.editing")).toBeVisible();
  // «Сохранить» коммитит выбранное: просмотр и строка отражают значения
  await saveEdit(page);
  const open = page.locator(".card.open, .dcell.inpane");
  await expect(open.locator(".fval", { hasText: /^PC$/ })).toHaveCount(1);
  await expect(open.locator(".fval", { hasText: /^GOG$/ })).toHaveCount(1);
  await expect(
    page.locator(".card", { hasText: "Gamma Grove" }).locator(".micser")
  ).toHaveAttribute("title", /Souls/);
});

test("series chip ❖ filters and shows series summary", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const ff = page.locator(".card", { hasText: "Final Fantasy VII" }).first();
  await ff.locator(".micser").click();
  await expect(page.locator("#search")).toHaveValue("Final Fantasy");
  const sum = page.locator(".sersum");
  await expect(sum).toBeVisible();
  await expect(sum).toContainText("Final Fantasy");
  await expect(sum.locator(".n").nth(0)).toHaveText("2"); // games
  await expect(sum.locator(".n").nth(1)).toHaveText("1"); // beaten
});

test("favorite toggles and shows ⚑", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const card = await openCard(page, "Beta Blade");
  await card.locator(`button[data-act="fav"]`).click();
  await expect(
    page.locator(".card", { hasText: "Beta Blade" }).locator(".favmark").first()
  ).toBeVisible();
  await page.locator(".tab").nth(7).click();
  await expect(page.locator(".card")).toHaveCount(2);
});

test("sorts apply and persist", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  await page.locator(".tab").nth(6).click(); // catalog
  await page.locator("#sortSel").selectOption("name");
  await expect(page.locator(".card .name").first()).toHaveText("Alpha Quest");
  await page.locator("#sortSel").selectOption("cs");
  await expect(page.locator(".card .name").first()).toHaveText("Final Fantasy VII");
  const stored = await page.evaluate(() => localStorage.getItem("gamelog-sort"));
  expect(stored).toBe("cs");
});

test.describe("search", () => {
  test("prefix search, clear button, #nodata filter", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    await page.locator("#search").fill("Skyrim");
    await expect(page.locator(".card")).toHaveCount(2);
    await expect(page.locator("#clearSearch")).toBeVisible();

    await page.locator("#clearSearch").click();
    await expect(page.locator("#search")).toHaveValue("");
    await expect(page.locator(".card .name", { hasText: "Alpha Quest" })).toHaveCount(1);

    await page.locator("#search").fill("#nodata");
    await expect(page.locator(".card")).toHaveCount(1);
    await expect(page.locator(".card .name")).toHaveText("Gamma Grove");
  });

  test("no matches shows empty-search state", async ({ page }, ti) => {
    await openApp(page, ti, tinyState());
    await page.locator("#search").fill("Qqqqqzzz");
    await expect(page.locator(".empty")).toBeVisible();
  });
});

test.describe("toggling neighbors keeps the tapped card in place", () => {
  // закрытие чужого раскрытия не должно утаскивать список из-под пальца
  async function assertStablePos(page: any, cards: any, to: number) {
    await cards.nth(0).locator(".name").click();
    await page.waitForTimeout(120);
    await cards.nth(to).scrollIntoViewIfNeeded();
    const before = (await cards.nth(to).boundingBox())!.y;
    await cards.nth(to).locator(".name").click();
    await page.waitForTimeout(400);
    const after = (await cards.nth(to).boundingBox())!.y;
    const delta = after - before;
    if (Math.abs(delta) > 2) {
      // единственный допустимый сдвиг — доскролл ВНИЗ, чтобы показать окно
      // раскрытия у нижнего края; карточка при этом остаётся на экране
      expect(delta, "движение допустимо только вниз-к-показу окна").toBeLessThan(0);
      const d = (await page.locator(".card.open .detail, .dcell .detail").boundingBox())!;
      const vh = page.viewportSize()!.height;
      expect(d.y + d.height).toBeLessThanOrEqual(vh + 4);
      expect(after).toBeGreaterThanOrEqual(0);
    }
  }

  test("list view: neighbor below", async ({ page }, ti) => {
    await openApp(page, ti, makeState(120));
    const sec = page.locator(".sec", { has: page.locator('.yearhead[data-key="backlog"]') });
    await assertStablePos(page, sec.locator(".panel > .card"), 2);
  });

  test("cards view: side neighbor (same row)", async ({ page }, ti) => {
    await openApp(page, ti, makeState(120));
    await page.locator("#viewBtn").click();
    const sec = page.locator(".sec", { has: page.locator('.yearhead[data-key="backlog"]') });
    await assertStablePos(page, sec.locator(".cards > .card"), 1);
  });

  test("cards view: neighbor in the next row", async ({ page }, ti) => {
    await openApp(page, ti, makeState(120));
    await page.locator("#viewBtn").click();
    const sec = page.locator(".sec", { has: page.locator('.yearhead[data-key="backlog"]') });
    await assertStablePos(page, sec.locator(".cards > .card"), 2);
  });
});

test("switching between open tiles swaps the window content without re-animating", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  await page.locator(".tab").nth(6).click(); // catalog
  await page.locator("#viewBtn").click(); // карточки
  const tiles = page.locator(".cards > .card");
  await tiles.nth(0).locator(".name").click();
  await expect(page.locator(".dcell .detail")).toHaveClass(/anim/); // первое открытие — с анимацией
  await tiles.nth(1).locator(".name").click();
  // окно переиспользовано: контент второй карточки, без повторной анимации
  const name1 = (await tiles.nth(1).locator(".name").textContent())!;
  await expect(page.locator(".dcell .dname")).toHaveText(name1);
  await expect(page.locator(".dcell .detail")).not.toHaveClass(/anim/);
  // золотая обводка перешла к активной
  await expect(tiles.nth(1)).toHaveClass(/open/);
  await expect(tiles.nth(0)).not.toHaveClass(/open/);
});

test("opening a card at the bottom edge reveals its detail window", async ({ page }, ti) => {
  await openApp(page, ti, makeState(120));
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(200);
  const last = page.locator("#list .card").last();
  await last.locator(".name").click();
  await page.waitForTimeout(400); // авто-доскролл к окну раскрытия
  const vh = page.viewportSize()!.height;
  const open = (await page.locator(".card.open").boundingBox())!;
  const detail = (await page.locator(".card.open .detail, .dcell .detail").boundingBox())!;
  expect(open.y, "верх карточки не должен уйти за экран").toBeGreaterThanOrEqual(0);
  expect(detail.y, "окно раскрытия должно быть видно").toBeLessThan(vh - 100);
});

test("in-place detail updates don't replay the open animation", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const card = await openCard(page, "Beta Blade");
  // настоящее открытие помечено .anim (класс анимации раскрытия)
  await expect(page.locator(".card.open .detail, .dcell .detail")).toHaveClass(/anim/);
  // 📝 и «Изменить» обновляют окно на месте — без переоткрытия
  await card.locator('[data-act="noteadd"]').click();
  await expect(page.locator(".card.open .detail, .dcell .detail")).not.toHaveClass(/anim/);
  await page.locator('.card.open [data-act="edit"], .dcell [data-act="edit"]').click();
  await expect(page.locator(".card.open .detail.editing, .dcell .detail.editing")).toBeVisible();
  await expect(page.locator(".card.open .detail, .dcell .detail")).not.toHaveClass(/anim/);
});

test("empty app shows empty state", async ({ page }, ti) => {
  await openApp(page, ti, null);
  await expect(page.locator(".empty")).toBeVisible();
});

test("«no data» chip shows count, filters on tap, hides when clean", async ({ page }, ti) => {
  await openApp(page, ti, tinyState());
  const chip = page.locator("#nodataChip");
  await expect(chip).toBeVisible(); // Gamma Grove has no source/genres/cs
  await expect(chip).toContainText("1");
  await chip.click();
  await expect(page.locator("#search")).toHaveValue("#nodata");
  await expect(page.locator(".card")).toHaveCount(1);
  await expect(page.locator(".card .name")).toHaveText("Gamma Grove");
  // fill the gap → chip disappears on next render
  await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem("gamelog-v1")!);
    const g = st.games.find((x: any) => x.name === "Gamma Grove");
    g.source = "Steam";
    g.genres = "RPG";
    localStorage.setItem("gamelog-v1", JSON.stringify(st));
  });
  await page.reload();
  await expect(page.locator("#nodataChip")).toBeHidden();
});
