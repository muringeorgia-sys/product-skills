// Наложения и обрезка текста на слайдах (решение PO Р5, 30.11.2026).
//   HTML-колода 1920×1080 (section.slide): браузер рисует каждый слайд, берём рамки строк текста.
//   pptx: рамки фигур с текстом из XML (a:off / a:ext), без групп и наследования из макета.
// Запуск браузера - из корня проекта: playwright берётся из его node_modules.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

// --- HTML ---
// В браузере: строки текста (Range.getClientRects) и SVG <text>; пересечение строк разных блоков,
// выход за край слайда, обрезка контейнером с overflow hidden.
function slideReport(i) {
  const slides = [...document.querySelectorAll("section.slide")];
  slides.forEach((s, k) => { s.classList.toggle("active", k === i); s.classList.toggle("visible", k === i); });
  const slide = slides[i];
  const sr = slide.getBoundingClientRect();
  const vis = (el) => { for (let e = el; e && e !== slide; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false; } return true; };
  const block = (el) => { for (let e = el; e && e !== slide; e = e.parentElement) { const d = getComputedStyle(e).display; if (!/^inline/.test(d) && d !== "contents") return e; } return slide; };
  const items = [];
  const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el || el.closest("svg") || !vis(el)) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const b = block(el);
    // Чернила строки: от верха заглавных до низа выносных, ~0,15-1,0 кегля от верха области строки.
    const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
    for (const q of r.getClientRects()) {
      if (q.width <= 1 || q.height <= 1) continue;
      const top = q.top + Math.max(0, (q.height - 1.2 * fs) / 2);
      items.push({ el: b, own: el, x: q.left, y: top + 0.15 * fs, w: q.width, h: 0.85 * fs, t: n.textContent.trim() });
    }
  }
  for (const el of slide.querySelectorAll("svg text")) {
    if (!el.textContent.trim() || !vis(el)) continue;
    const q = el.getBoundingClientRect();
    if (q.width > 1 && q.height > 1) items.push({ el, own: el, svg: true, x: q.left, y: q.top, w: q.width, h: q.height, t: el.textContent.trim() });
  }
  const out = [];
  const short = (s) => s.replace(/\s+/g, " ").slice(0, 40);
  const seen = new Set();
  for (let a = 0; a < items.length; a++) {
    for (let b = a + 1; b < items.length; b++) {
      const A = items[a], B = items[b];
      if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
      const ix = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const iy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      // Подписи графика (SVG) на одной линии ближе 11 px читаются как одна - «слиплись» (WBR 22.11, слайды 2-3).
      const glued = A.svg && B.svg && ix > -11 && ix <= 3 && iy > 0.5 * Math.min(A.h, B.h);
      if ((ix > 3 && iy > 2) || glued) {
        const key = short(A.t) + "|" + short(B.t);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: glued ? "слиплись" : "наложение", text: `«${short(A.t)}» и «${short(B.t)}»${glued ? `, зазор ${Math.round(-ix)} px` : ""}` });
      }
    }
  }
  // Текст под фигурой: сверху в точке строки другой элемент, не сам текст и не его фон (WBR 25.11, слайд 29: круг закрыл цифру).
  const covered = new Set();
  for (const A of items) {
    const ys = A.y + A.h / 2;
    const xs = [A.x + A.w * 0.25, A.x + A.w / 2, A.x + A.w * 0.75];
    for (const x of xs) {
      if (x < sr.left || x > sr.right || ys < sr.top || ys > sr.bottom) continue;
      const top = document.elementFromPoint(x, ys);
      if (!top || top === A.own || A.own.contains(top) || top.contains(A.own)) continue;
      // Считаем только фигуры графика: прозрачный холст svg, кнопки и блоки HTML дают ложные срабатывания.
      if (!/^(circle|ellipse|rect|path|polygon)$/i.test(top.tagName) || !slide.contains(top)) continue;
      const cs = getComputedStyle(top);
      if (cs.pointerEvents === "none" || Number(cs.opacity) === 0 || cs.fill === "none") continue;
      if (!covered.has(A.t)) { covered.add(A.t); out.push({ kind: "закрыт", text: `«${short(A.t)}» под ${top.tagName.toLowerCase()}${top.textContent.trim() ? ` «${short(top.textContent.trim())}»` : ""}` }); }
      break;
    }
  }
  const clipped = new Set();
  for (const A of items) {
    const outSlide = A.x < sr.left - 1 || A.y < sr.top - 1 || A.x + A.w > sr.right + 1 || A.y + A.h > sr.bottom + 1;
    let clip = outSlide ? "за краем слайда" : "";
    if (!clip) {
      for (let e = A.el; e && e !== slide; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (!/hidden|clip/.test(cs.overflow + cs.overflowX + cs.overflowY)) continue;
        const c = e.getBoundingClientRect();
        if (A.x + A.w > c.right + 2 || A.y + A.h > c.bottom + 2 || A.x < c.left - 2 || A.y < c.top - 2) { clip = "обрезан контейнером"; break; }
      }
    }
    if (clip && !clipped.has(A.t)) { clipped.add(A.t); out.push({ kind: "обрезка", text: `«${short(A.t)}» ${clip}` }); }
  }
  // Блоки текста для сверки данных: текст элемента и его место (строки таблиц собираются по высоте).
  const byEl = new Map();
  for (const A of items) {
    if (!byEl.has(A.own)) byEl.set(A.own, { t: (A.own.textContent || "").replace(/\s+/g, " ").trim(), x: A.x, y: A.y + A.h / 2 });
  }
  const blocks = [...byEl.values()].filter((v) => v.t);
  // Чистый вид (PO 09.12): текст не мельче 18 px, подписи графика (SVG) не мельче 16 px; номер страницы и навигация не в счёт.
  const small = [];
  for (const A of items) {
    if (A.own.closest(".pgn, .bnav, nav")) continue;
    let px = parseFloat(getComputedStyle(A.own).fontSize) || 16;
    if (A.svg) { const m = A.own.getScreenCTM && A.own.getScreenCTM(); if (m) px *= Math.hypot(m.a, m.b); }
    if (px < (A.svg ? 16 : 18) - 0.5) small.push(`${Math.round(px)} px «${short(A.t)}»`);
  }
  // Заголовок слайда (первый h1/h2): число строк на экране (PO 08–09.12: коротко, в одну строку).
  const h = slide.querySelector("h1, h2");
  let title = null;
  if (h && vis(h)) {
    const rg = document.createRange(); rg.selectNodeContents(h);
    const lines = new Set([...rg.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 4))).size;
    title = { t: h.textContent.replace(/\s+/g, " ").trim(), lines };
  }
  // Разметка «плитка = последняя точка графика» (договор T01): data-tile / data-last + data-value.
  const marks = [...slide.querySelectorAll("[data-tile], [data-last]")].map((e) => ({
    kind: e.hasAttribute("data-tile") ? "tile" : "last",
    id: e.getAttribute("data-tile") ?? e.getAttribute("data-last"),
    value: e.getAttribute("data-value"),
  }));
  return { issues: out, blocks, small: [...new Set(small)], title, marks };
}

export async function htmlLayout(file) {
  let chromium;
  try {
    ({ chromium } = createRequire(path.join(process.cwd(), "package.json"))("playwright"));
  } catch {
    return { error: "playwright не найден: запусти из корня проекта Mashina.kg" };
  }
  let browser;
  for (const channel of [undefined, "msedge", "chrome"]) {
    try { browser = await chromium.launch(channel ? { channel } : {}); break; } catch { /* следующий */ }
  }
  if (!browser) return { error: "нет браузера для playwright (chromium, Edge, Chrome)" };
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(path.resolve(file)).href);
  await page.addStyleTag({ content: "*{transition:none!important;animation:none!important}.deck-stage{transform:none!important}" });
  await page.waitForTimeout(500);
  const count = await page.evaluate(() => document.querySelectorAll("section.slide").length);
  const slides = [];
  for (let i = 0; i < count; i++) slides.push({ n: i + 1, ...(await page.evaluate(slideReport, i)) });
  const texts = await page.evaluate(() => [...document.querySelectorAll("section.slide")].map((s) => s.textContent.replace(/\s+/g, " ")));
  await browser.close();
  return { slides, texts };
}

// --- pptx ---
// Рамки фигур с текстом на слайде; пересечение рамок двух фигур с текстом.
export function pptxLayout(slideXml) {
  const shapes = [];
  for (const m of slideXml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
    const body = m[1];
    const t = [...body.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join(" ").trim();
    const off = body.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
    const ext = body.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
    if (!t || !off || !ext) continue;
    shapes.push({ t, x: +off[1], y: +off[2], w: +ext[1], h: +ext[2] });
  }
  const out = [];
  const short = (s) => s.slice(0, 40);
  for (let a = 0; a < shapes.length; a++) {
    for (let b = a + 1; b < shapes.length; b++) {
      const A = shapes[a], B = shapes[b];
      const ix = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const iy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (ix > 12700 * 2 && iy > 0.2 * Math.min(A.h, B.h)) out.push({ kind: "наложение", text: `«${short(A.t)}» на «${short(B.t)}»` });
    }
  }
  return out;
}

export const readFile = (f) => fs.readFileSync(f, "utf8");
