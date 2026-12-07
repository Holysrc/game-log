// Themes: CSS-variable presets on <html data-theme>. Device-local
// (localStorage), never synced — like language and dice filters.
import { t } from "./i18n";

var TKEY = "gamelog-theme";

// «Mega» is the default palette of styles.css; the others override variables.
export var THEMES: Array<{ id: string; label: string; themeColor: string; swatch: string }> = [
  { id: "mega", label: "Mega", themeColor: "#0A0A0D", swatch: "linear-gradient(135deg,#E23B2E 50%,#FFD438 50%)" },
  { id: "sonic", label: "Speed", themeColor: "#070C22", swatch: "linear-gradient(135deg,#2E6BE6 50%,#FFC220 50%)" },
  { id: "corps", label: "Corps", themeColor: "#0D0E08", swatch: "linear-gradient(135deg,#D63A1E 50%,#E8A020 50%)" },
  { id: "ff", label: "Fantasy", themeColor: "#070A18", swatch: "linear-gradient(135deg,#2A4DB8 50%,#F5D08A 50%)" }
];

function known(id: string): boolean {
  return THEMES.some(function (th) { return th.id === id; });
}

export var theme = "mega";
try {
  var saved = localStorage.getItem(TKEY) || "";
  if (saved === "genesis") saved = "mega"; // id of the pre-redesign Sega theme
  if (known(saved)) theme = saved;
} catch (e) {}

export function applyTheme(): void {
  document.documentElement.setAttribute("data-theme", theme);
  var def = THEMES.filter(function (th) { return th.id === theme; })[0] || THEMES[0];
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", def.themeColor);
}

export function setTheme(id: string): void {
  theme = known(id) ? id : "mega";
  try { localStorage.setItem(TKEY, theme); } catch (e) {}
  applyTheme();
  applyThemeLang();
}

export function applyThemeLang(): void {
  var box = document.getElementById("themeBtns")!;
  box.setAttribute("aria-label", t("theme_aria"));
  // theme names are proper nouns — same in both locales
  box.innerHTML = THEMES.map(function (th) {
    return '<button type="button" class="thbtn" data-theme-id="' + th.id + '" aria-pressed="'
      + (th.id === theme) + '"><span class="thsw" style="background:' + th.swatch + '"></span>'
      + '<span class="thname">' + th.label + '</span></button>';
  }).join("");
}

export function wireTheme(): void {
  document.getElementById("themeBtns")!.addEventListener("click", function (e: any) {
    var b = e.target.closest(".thbtn");
    if (b) setTheme(b.dataset.themeId);
  });
}
