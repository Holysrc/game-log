// Covers pack: a pointer file in the main gist leads to a separate covers
// gist; thumbnails land in IndexedDB and replace the letter covers.
// Real network is never touched.
import { test, expect, openApp } from "./app";
import { tinyState } from "./fixtures";

const GIST = "TESTGIST123";
const CGIST = "abcdef0123456789";
// 12×16 red JPEG
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAQAAwDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDGooorgPrj/9k=";

test("covers pack from the gist replaces letter covers and survives reload", async ({ page }, ti) => {
  const local = tinyState();
  let packGets = 0, patched = false;
  await openApp(page, ti, local, {
    syncCfg: { token: "test-token", gist: GIST },
    beforeGoto: async () => {
      await page.route(`https://api.github.com/gists/${GIST}`, (route) => {
        if (route.request().method() === "PATCH") { patched = true; return route.fulfill({ status: 200, json: {} }); }
        return route.fulfill({
          status: 200,
          json: {
            files: {
              "game-log.json": { content: JSON.stringify(local) },
              "covers-index.json": { content: JSON.stringify({ v: 1, gist: CGIST, rev: "rev-1" }) }
            }
          }
        });
      });
      await page.route(`https://api.github.com/gists/${CGIST}`, (route) => {
        packGets++;
        return route.fulfill({
          status: 200,
          json: {
            files: {
              "covers-0.json": { content: JSON.stringify({ alphaquest: JPEG }) },
              "covers-1.json": { content: JSON.stringify({ darksouls2: JPEG }) }
            }
          }
        });
      });
    }
  });
  const alpha = page.locator(".card", { hasText: "Alpha Quest" }).first();
  await expect(alpha.locator("img.cimg")).toHaveCount(1);
  await expect(page.locator(".card", { hasText: "Dark Souls 2" }).first().locator("img.cimg")).toHaveCount(1);
  // no cover in the pack → the letter stays
  await expect(page.locator(".card", { hasText: "Beta Blade" }).first().locator("img.cimg")).toHaveCount(0);
  // the image really decodes
  await expect.poll(() => alpha.locator("img.cimg").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(12);
  expect(packGets).toBe(1);

  // same revision → no second download, covers come from IndexedDB
  await page.reload();
  await expect(page.locator(".card", { hasText: "Alpha Quest" }).first().locator("img.cimg")).toHaveCount(1);
  expect(packGets).toBe(1);
  // covers never make the app write to the journal
  expect(patched).toBe(false);
});
