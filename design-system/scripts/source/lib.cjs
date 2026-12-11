// Общие функции скриптов анализа источника: аргументы, Playwright, открытие страницы.
// Playwright берётся из node_modules текущей папки (запуск из корня проекта) или из PLAYWRIGHT_PATH.
const path = require('path');

const NO_MOTION_ID = 'ds-source-no-motion';

function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_PATH, path.join(process.cwd(), 'node_modules', 'playwright'), 'playwright'];
  for (const t of tries) { if (!t) continue; try { return require(t); } catch { /* следующий */ } }
  throw new Error('playwright не найден: запусти из корня проекта, где есть node_modules/playwright, или задай PLAYWRIGHT_PATH');
}

// --ключ значение | --флаг (флаги перечислены в bools) | позиционные
function parseArgs(argv, bools = []) {
  const pos = [], opt = {}, B = new Set(bools);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (B.has(k)) { opt[k] = true; continue; }
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) opt[k] = true; else { opt[k] = v; i++; }
  }
  return { pos, opt };
}

// Браузер и контекст. --channel msedge (по умолчанию) | chrome | chromium; --mobile — профиль Pixel 7 (390×844, dpr 2.625);
// --viewport 1440x900; --headed — окно за краем экрана (часть сайтов отдаёт headless другую вёрстку или капчу).
async function openBrowser(opt = {}) {
  const { chromium, devices } = loadPlaywright();
  const channel = opt.channel && opt.channel !== true ? opt.channel : 'msedge';
  const browser = await chromium.launch({
    ...(channel === 'chromium' ? {} : { channel }),
    headless: !opt.headed,
    args: opt.headed ? ['--window-position=-2400,0'] : [],
  });
  return { browser, devices };
}
function contextOptions(opt, devices, extra = {}) {
  let o;
  if (opt.mobile) { const { defaultBrowserType, ...d } = devices['Pixel 7']; o = d; }
  else {
    const [w, h] = String(opt.viewport && opt.viewport !== true ? opt.viewport : '1440x900').split('x').map(Number);
    o = { viewport: { width: w, height: h }, deviceScaleFactor: 1 };
  }
  return { ...o, locale: 'ru-RU', ...extra };
}

async function goto(page, url, { settle = 1500 } = {}) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(settle);
}

// Отключить переходы и анимации: иначе замер ловит середину перехода (цвет hover «между» двумя значениями).
async function noMotion(page) {
  await page.evaluate((id) => {
    if (document.getElementById(id)) return;
    const s = document.createElement('style'); s.id = id;
    s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
    document.head.appendChild(s);
  }, NO_MOTION_ID);
}

const slug = (url) => String(url).replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80) || 'page';

module.exports = { NO_MOTION_ID, loadPlaywright, parseArgs, openBrowser, contextOptions, goto, noMotion, slug };
