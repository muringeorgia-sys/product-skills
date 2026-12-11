// dom_dump.cjs — вычисленные стили видимых элементов страниц по экранам прокрутки → JSON для style_freq.mjs.
//   node dom_dump.cjs <url> [<url> ...] --out <папка> [--urls список.txt] [--frames 3] [--mobile] [--viewport 1440x900]
//                     [--screenshot] [--channel msedge|chrome|chromium] [--headed]
// Запуск из корня проекта (node_modules/playwright). Только чтение: без кликов и отправки форм.
// Выход: <папка>/<slug>.json = { url, title, platform, viewport, captured, frames: [{ scrollY, elements: [...] }] }
//   элемент: tag, role, cls (до 3 классов), text (≤ 80, номера телефонов и e-mail → «[скрыто]»), rect [x, y, w, h] от верха окна, kind, style.
// --screenshot: <slug>_fNN.png на экран (для библиотеки скриншотов; личные данные закрашивать по правилам проекта).
const fs = require('fs'), path = require('path');
const { parseArgs, openBrowser, contextOptions, goto, noMotion, slug } = require('./lib.cjs');

const { pos, opt } = parseArgs(process.argv.slice(2), ['mobile', 'headed', 'screenshot']);
const urls = [...pos];
if (opt.urls && opt.urls !== true) urls.push(...fs.readFileSync(opt.urls, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#')));
if (!urls.length || !opt.out || opt.out === true) { console.error('Нужно: node dom_dump.cjs <url> [...] --out <папка> [--frames 3] [--mobile] [--screenshot]'); process.exit(2); }
const OUT = path.resolve(opt.out);
const FRAMES = Math.max(1, Number(opt.frames) || 3);

const STYLE_KEYS = ['color', 'backgroundColor', 'backgroundImage', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textTransform', 'borderRadius', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderBottomWidth', 'borderBottomColor', 'boxShadow', 'padding', 'gap', 'opacity', 'width', 'height'];

function dumpFn(keys) {
  const W = innerWidth, H = innerHeight;
  const PRIV = /\+?\d[\d\s()‒–-]{8,}\d|[\w.+-]+@[\w-]+\.[\w.]+/;
  const INTER = 'a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=menuitem],[role=combobox],[role=slider],[tabindex]:not([tabindex="-1"])';
  const out = [];
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  for (const e of document.body.querySelectorAll('*')) {
    if (out.length >= 1200) break;
    const tag = e.tagName.toLowerCase();
    if (['script', 'style', 'noscript', 'path', 'g', 'br', 'source', 'meta', 'link', 'defs', 'use'].includes(tag)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) continue;
    const s = getComputedStyle(e);
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) continue;
    const inter = e.matches(INTER), own = ownText(e);
    const deco = (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0 || s.boxShadow !== 'none' || s.backgroundImage !== 'none';
    const media = ['img', 'svg', 'video', 'canvas', 'picture'].includes(tag);
    if (!inter && !own && !deco && !media) continue;
    const cx = Math.min(Math.max(r.left + r.width / 2, 0), W - 1), cy = Math.min(Math.max(r.top + r.height / 2, 0), H - 1);
    const top = document.elementFromPoint(cx, cy);
    const covered = top && !(top === e || e.contains(top) || top.contains(e));
    let text = (inter ? (e.innerText || e.getAttribute('aria-label') || e.getAttribute('placeholder') || '') : own).replace(/\s+/g, ' ').trim();
    if (PRIV.test(text)) text = '[скрыто]';
    const st = {}; for (const k of keys) st[k] = s[k];
    if (st.backgroundImage === 'none') delete st.backgroundImage; else st.backgroundImage = st.backgroundImage.slice(0, 120);
    out.push({
      tag, role: e.getAttribute('role') || '', cls: [...e.classList].slice(0, 3).join(' '), text: text.slice(0, 80),
      rect: [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10),
      kind: inter ? 'interactive' : own ? 'text' : media ? 'media' : 'container',
      ...(e.disabled || e.getAttribute('aria-disabled') === 'true' ? { disabled: true } : {}),
      ...(e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-pressed') === 'true' || e.checked || e.getAttribute('data-state') === 'active' || e.getAttribute('data-state') === 'checked' ? { selected: true } : {}),
      ...(covered ? { covered: true } : {}),
      ...(s.position === 'fixed' || s.position === 'sticky' ? { pos: s.position } : {}),
      style: st,
    });
  }
  return { scrollY: Math.round(scrollY), docH: document.documentElement.scrollHeight, elements: out };
}

(async () => {
  const killer = setTimeout(() => { console.error('Таймаут'); process.exit(3); }, 120000 * urls.length + 60000);
  fs.mkdirSync(OUT, { recursive: true });
  const { browser, devices } = await openBrowser(opt);
  const ctx = await browser.newContext(contextOptions(opt, devices));
  const page = await ctx.newPage();
  const platform = opt.mobile ? 'web-mobile' : 'web-desktop';
  let fails = 0;
  for (const url of urls) {
    const name = slug(url);
    try {
      await goto(page, url);
      await noMotion(page);
      const vp = page.viewportSize();
      const frames = [];
      for (let i = 0; i < FRAMES; i++) {
        await page.evaluate((y) => window.scrollTo(0, y), Math.round(i * vp.height * 0.9));
        await page.waitForTimeout(700);
        const f = await page.evaluate(dumpFn, STYLE_KEYS);
        if (i > 0 && f.scrollY === frames[frames.length - 1].scrollY) break; // конец страницы
        frames.push(f);
        if (opt.screenshot) await page.screenshot({ path: path.join(OUT, `${name}_f${String(i + 1).padStart(2, '0')}.png`) });
      }
      const data = { url, final_url: page.url(), title: await page.title(), platform, viewport: [vp.width, vp.height], captured: new Date().toISOString(), frames };
      fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 1));
      console.log(`${name}: экранов ${frames.length}, элементов ${frames.reduce((a, f) => a + f.elements.length, 0)}`);
    } catch (e) { fails++; console.log(`ОШИБКА ${url}: ${String(e.message || e).split('\n')[0].slice(0, 160)}`); }
  }
  clearTimeout(killer); await browser.close();
  process.exitCode = fails === urls.length ? 1 : 0;
})();
