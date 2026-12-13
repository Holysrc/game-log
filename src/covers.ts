// Covers: small thumbnails taken from the owner's own Playnite library by
// tools/covers/sync-covers.ps1. They live in a SEPARATE private gist (so the
// regular sync request stays small); the main gist only carries a tiny pointer
// file `covers-index.json` = { v, gist, rev }. game-log.json is never touched.
// On a device they are kept in IndexedDB and shown through blob: URLs, so the
// list works offline and the rendered HTML stays small.
// Any failure here is silent: the letter cover stays.
import { t } from "./i18n";
import { toast } from "./util";

var DB = "gamelog-covers", STORE = "c", REVKEY = "gamelog-covers-rev";
var urls: Record<string, string> = Object.create(null);
var count = 0, busy = false;
var changed: () => void = function () {};

export function onCoversChanged(fn: () => void): void { changed = fn; }

// must match Get-CoverKey in tools/covers/sync-covers.ps1
export function coverKey(name: string): string {
  return (name || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function coverUrl(name: string): string | null {
  if (!count) return null;
  return urls[coverKey(name)] || null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise(function (ok, fail) {
    var rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE); };
    rq.onsuccess = function () { ok(rq.result); };
    rq.onerror = function () { fail(rq.error); };
  });
}

function setUrls(keys: string[], blobs: Blob[]): void {
  for (var k in urls) URL.revokeObjectURL(urls[k]);
  urls = Object.create(null);
  count = 0;
  for (var i = 0; i < keys.length; i++) {
    urls[keys[i]] = URL.createObjectURL(blobs[i]);
    count++;
  }
}

// startup: bring stored covers into memory, then repaint once
export function loadCovers(): Promise<void> {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return openDb().then(function (db) {
    return new Promise<void>(function (ok, fail) {
      var st = db.transaction(STORE, "readonly").objectStore(STORE);
      var kq = st.getAllKeys(), vq = st.getAll();
      vq.onsuccess = function () {
        setUrls(kq.result as string[], vq.result as Blob[]);
        db.close();
        if (count) changed();
        ok();
      };
      vq.onerror = function () { db.close(); fail(vq.error); };
    });
  }).catch(function () {});
}

function b64ToBlob(b64: string): Blob {
  var bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: "image/jpeg" });
}

function storeAll(all: Record<string, string>): Promise<number> {
  var keys = Object.keys(all), blobs: Blob[] = [];
  keys.forEach(function (k) { blobs.push(b64ToBlob(all[k])); });
  return openDb().then(function (db) {
    return new Promise<number>(function (ok, fail) {
      var tx = db.transaction(STORE, "readwrite"), st = tx.objectStore(STORE);
      st.clear();
      for (var i = 0; i < keys.length; i++) st.put(blobs[i], keys[i]);
      tx.oncomplete = function () { db.close(); setUrls(keys, blobs); ok(keys.length); };
      tx.onerror = tx.onabort = function () { db.close(); fail(tx.error); };
    });
  });
}

// Called by sync after every pull of the main gist with the text of
// covers-index.json (if the file is there). Downloads the pack only when the
// revision differs from the one stored on this device.
export function coversCheck(indexText: string | undefined,
  gh: (method: string, path: string) => Promise<any>): void {
  if (!indexText || busy || typeof indexedDB === "undefined") return;
  var idx: any;
  try { idx = JSON.parse(indexText); } catch (e) { return; }
  if (!idx || typeof idx.rev !== "string" || !/^[0-9a-f]{8,64}$/i.test(idx.gist || "")) return;
  var have: string | null = null;
  try { have = localStorage.getItem(REVKEY); } catch (e) {}
  if (have === idx.rev) return;
  busy = true;
  gh("GET", "/gists/" + idx.gist).then(function (g) {
    var files = (g && g.files) || {};
    var names = Object.keys(files).filter(function (n) { return /^covers-[0-9a-z]+\.json$/.test(n); });
    return Promise.all(names.map(function (n) {
      var f = files[n];
      // GitHub cuts files over 1 MB out of the API answer; the tool keeps
      // chunks smaller, this is only a safety net for huge libraries
      if (f.truncated && /^https:\/\/gist\.githubusercontent\.com\//.test(f.raw_url || "")) {
        return fetch(f.raw_url).then(function (r) {
          if (!r.ok) throw new Error("raw " + r.status);
          return r.text();
        });
      }
      return f.content || "{}";
    }));
  }).then(function (texts) {
    var all: Record<string, string> = Object.create(null);
    texts.forEach(function (txt) {
      var part = JSON.parse(txt);
      for (var k in part) if (typeof part[k] === "string") all[k] = part[k];
    });
    return storeAll(all);
  }).then(function (n) {
    try { localStorage.setItem(REVKEY, idx.rev); } catch (e) {}
    changed();
    toast(t("covers_updated") + n);
  }).catch(function () {}).then(function () { busy = false; });
}
