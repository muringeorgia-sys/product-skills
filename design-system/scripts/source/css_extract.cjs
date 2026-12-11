// css_extract.cjs — код страницы → CSS-переменные, темы, правила состояний, шрифты, состояния живых элементов.
//   node css_extract.cjs <url> --out <папка> [--mobile] [--viewport 1440x900] [--force 20] [--no-dark]
//                        [--channel msedge|chrome|chromium] [--headed] [--max-rules 6000]
// Запуск из корня проекта (там node_modules/playwright). Страница только читается: формы не отправляются, клики не делаются.
// Выход в <папка>:
//   css_vars.json     — переменные :root/body (вычисленные), переменные по селекторам, темы (селекторы и @media), тёмная тема по prefers-color-scheme
//   state_rules.json  — правила состояний из таблиц стилей: :hover :focus :active :disabled :checked, [aria-*], [data-state], классы-модификаторы
//   forced_states.json— состояния живых элементов: CDP CSS.forcePseudoState (hover, focus, focus-visible, active), атрибут disabled, классы-модификаторы
//   fonts.json        — @font-face, document.fonts, шрифт body
//   index.json        — паспорт выгрузки: url, дата, профиль, счётчики, таблицы стилей, которые не прочитаны
const fs = require('fs'), path = require('path');
const { parseArgs, openBrowser, contextOptions, goto, noMotion, NO_MOTION_ID } = require('./lib.cjs');

const { pos, opt } = parseArgs(process.argv.slice(2), ['mobile', 'headed', 'no-dark']);
const url = pos[0];
if (!url || !opt.out || opt.out === true) { console.error('Нужно: node css_extract.cjs <url> --out <папка> [--mobile] [--force 20] [--no-dark]'); process.exit(2); }
const OUT = path.resolve(opt.out);
const FORCE = opt.force === undefined ? 20 : Number(opt.force) || 0;
const MAX_RULES = Number(opt['max-rules']) || 6000;

// ---------- в странице: какие таблицы стилей не читаются через CSSOM (чужой домен) ----------
function listBlockedFn(skipId) {
  const out = [];
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === skipId) continue;
    try { void sh.cssRules; } catch { out.push(sh.href); }
  }
  return out;
}

// ---------- в странице: разбор всех правил ----------
function extractFn({ skipId, extraTexts, maxRules }) {
  const sheets = [], unread = [];
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === skipId) continue;
    try { sheets.push({ src: sh.href || 'inline', rules: sh.cssRules }); } catch { /* текст пришёл через CDP */ }
  }
  for (const sh of document.adoptedStyleSheets || []) sheets.push({ src: 'adopted', rules: sh.cssRules });
  for (const t of extraTexts) {
    try { const s = new CSSStyleSheet(); s.replaceSync(t.text); sheets.push({ src: t.url, rules: s.cssRules }); }
    catch (e) { unread.push(t.url + ' (разбор: ' + String(e.message).slice(0, 60) + ')'); }
  }

  const splitSel = (s) => { const o = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; if (ch === ',' && d === 0) { o.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) o.push(cur.trim()); return o; };
  const STATE_WORD = 'disabled|active|selected|checked|focused|focus|hover|hovered|pressed|error|invalid|open|opened|expanded|current|loading|readonly';
  const PSEUDO = /:(hover|focus-visible|focus-within|focus|active|disabled|enabled|checked|indeterminate|user-invalid|invalid|placeholder-shown|read-only|visited|open)(?![\w-])/g;
  const ATTR = /\[\s*(aria-(?:selected|checked|pressed|expanded|disabled|invalid|current|busy)|data-(?:state|disabled|selected|active|highlighted|focus-visible|focus|hover|pressed|checked|invalid|open|loading)|disabled|checked|selected|open|readonly)(?:\s*[~|^$*]?=\s*["']?([^"'\]]*)["']?)?\s*\]/g;
  const MOD = new RegExp('\\.((?:is|has)-(?:' + STATE_WORD + ')|[A-Za-z][\\w-]*?(?:_|--)(?:' + STATE_WORD + ')(?:[_-][\\w-]*)?)(?![\\w-])', 'g');
  const NOT = /:not\(([^()]*)\)/g;
  const hasState = (s) => { PSEUDO.lastIndex = ATTR.lastIndex = MOD.lastIndex = 0; return PSEUDO.test(s) || ATTR.test(s) || MOD.test(s); };
  const parseState = (sel) => {
    const states = []; let base = sel;
    base = base.replace(NOT, (m, inner) => { if (!hasState(inner)) return m; const p = parseState(inner); p.states.forEach((x) => states.push('!' + x)); return ''; });
    base = base.replace(PSEUDO, (m, w) => { states.push(':' + w); return ''; });
    base = base.replace(ATTR, (m, a, v) => { states.push('[' + a + (v !== undefined ? '=' + v : '') + ']'); return ''; });
    base = base.replace(MOD, (m, cls) => { const w = (cls.match(new RegExp('(?:^(?:is|has)-|_|--)(' + STATE_WORD + ')')) || [])[1] || cls; states.push('.' + w); return '.' + cls.replace(new RegExp('(?:_|--)(?:' + STATE_WORD + ')(?:[_-][\\w-]*)?$'), '').replace(/^(?:is|has)-.*/, ''); });
    base = base.replace(/\.(?=[\s>+~]|$)/g, '').replace(/\s+/g, ' ').trim() || '*';
    return { states: [...new Set(states)], base };
  };
  const componentOf = (base) => {
    const last = base.split(/\s*[>+~\s]\s*/).filter(Boolean).pop() || base;
    // утилиты Tailwind (hover\:bg-x, data-\[state\=open\]\:text-y): группа = семейство свойства после варианта
    const tw = last.match(/\.((?:[\w-]|\\.)*?\\:)+(-?[a-z]+)/);
    if (tw) return 'tw:' + tw[2];
    const cls = (last.match(/\.([A-Za-z][\w-]*)/) || [])[1];
    if (!cls) return (last.match(/^[a-z][a-z0-9-]*/) || ['*'])[0] + (last.match(/\[role=?["']?(\w+)/) ? '[role=' + RegExp.$1 + ']' : '');
    return cls.replace(/__[\w-]+$/, '').replace(/(?:_|--)[\w-]+$/, '').replace(/-[A-Za-z0-9_]{5}$/, '');
  };
  // из cssText, а не по лонгхендам: шорткат с var() даёт пустые лонгхенды (border-radius: var(--r) → border-top-left-radius: "")
  const decls = (style, cap = 30) => { const o = {}; let d = 0, cur = ''; const push = () => { const i = cur.indexOf(':'); if (i > 0 && Object.keys(o).length < cap) o[cur.slice(0, i).trim()] = cur.slice(i + 1).trim(); cur = ''; }; for (const ch of style.cssText) { if (ch === '(') d++; else if (ch === ')') d--; if (ch === ';' && d === 0) push(); else cur += ch; } push(); return o; };
  const GLOBAL = /^(:root|html|body|\*|:host)(?=$|[\[.:\s])/;
  const THEME = /(^|[^a-z])(dark|light|theme|night|scheme)/i;

  const vars = { global: {}, scoped: {}, scoped_selectors: 0 }, themes = {}, fontFaces = [];
  const stateRules = []; const byState = {}; let total = 0, keyframes = 0, pcsDark = 0;

  const walk = (rules, cond, parentSel) => {
    for (const r of rules) {
      if (r.type === 5 /* font-face */) { const s = r.style; fontFaces.push({ family: s.getPropertyValue('font-family').replace(/["']/g, '').trim(), weight: s.getPropertyValue('font-weight'), style: s.getPropertyValue('font-style'), src: (s.getPropertyValue('src').match(/url\(["']?([^"')]+)/) || [])[1] || '' }); continue; }
      if (r.type === 7 /* keyframes */) { keyframes++; continue; }
      if (r.styleSheet) { try { walk(r.styleSheet.cssRules, [cond, r.media && r.media.mediaText ? '@media ' + r.media.mediaText : ''].filter(Boolean).join(' & '), parentSel); } catch { unread.push((r.href || '@import') + ' (чужой домен)'); } continue; }
      if (r.selectorText === undefined) {
        if (r.cssRules) {
          const c = r.media ? '@media ' + r.media.mediaText : r.conditionText !== undefined ? (r.constructor.name.replace(/^CSS|Rule$/g, '').toLowerCase() + ' ' + r.conditionText) : r.name !== undefined ? '@layer ' + r.name : '';
          walk(r.cssRules, [cond, c].filter(Boolean).join(' & '), parentSel);
        }
        continue;
      }
      total++;
      if (/prefers-color-scheme:\s*dark/.test(cond)) pcsDark++;
      let selText = r.selectorText;
      if (parentSel) selText = splitSel(selText).map((s) => s.includes('&') ? s.replace(/&/g, parentSel) : parentSel + ' ' + s).join(', ');
      const st = r.style; const own = decls(st);
      const varKeys = Object.keys(own).filter((k) => k.startsWith('--'));
      if (varKeys.length) {
        const all = {}; for (let i = 0; i < st.length; i++) { const k = st[i]; if (k.startsWith('--')) all[k] = st.getPropertyValue(k).trim(); }
        const key = (cond ? cond + ' ' : '') + selText;
        const parts = splitSel(selText);
        if (parts.some((p) => GLOBAL.test(p))) Object.assign((vars.global[key] ||= {}), all);
        else if (vars.scoped_selectors < 400) { vars.scoped[key] = all; vars.scoped_selectors++; }
        else vars.scoped_selectors++;
        if (THEME.test(key)) { const t = (themes[key] ||= { cond: cond || null, selector: selText, n: 0, vars: {} }); Object.assign(t.vars, all); t.n = Object.keys(t.vars).length; }
      }
      for (const part of splitSel(selText)) {
        if (!hasState(part)) continue;
        const { states, base } = parseState(part);
        if (!states.length) continue;
        const stateKey = states.sort().join('+');
        byState[stateKey] = (byState[stateKey] || 0) + 1;
        if (stateRules.length < maxRules) stateRules.push({ component: componentOf(base), base, state: stateKey, selector: part.slice(0, 300), cond: cond || null, decls: own });
      }
      if (r.cssRules && r.cssRules.length) walk(r.cssRules, cond, splitSel(selText)[0]);
    }
  };
  for (const s of sheets) { try { walk(s.rules, '', ''); } catch (e) { unread.push(s.src + ' (обход: ' + String(e.message).slice(0, 60) + ')'); } }

  const rootVars = (el) => { const s = getComputedStyle(el), o = {}; for (let i = 0; i < s.length; i++) { const k = s[i]; if (k.startsWith('--')) o[k] = s.getPropertyValue(k).trim(); } return o; };
  const root = rootVars(document.documentElement), bodyAll = rootVars(document.body), body = {};
  for (const k in bodyAll) if (bodyAll[k] !== root[k]) body[k] = bodyAll[k];
  const B = getComputedStyle(document.body);
  const docFonts = [...document.fonts].map((f) => ({ family: f.family.replace(/["']/g, ''), weight: f.weight, style: f.style, status: f.status }));
  const htmlAttrs = [...document.documentElement.attributes].map((a) => a.name + '=' + a.value.slice(0, 60));

  const components = {};
  for (const r of stateRules) { const c = (components[r.component] ||= { n: 0, states: {}, rules: [] }); c.n++; c.states[r.state] = (c.states[r.state] || 0) + 1; if (c.rules.length < 40) c.rules.push(r); }

  return {
    sheets: sheets.length, unread,
    vars: { root_computed: root, body_computed_diff: body, rules_global: vars.global, rules_scoped: vars.scoped, scoped_selectors_total: vars.scoped_selectors },
    themes, html_attrs: htmlAttrs,
    body: { background: B.backgroundColor, color: B.color, fontFamily: B.fontFamily, fontSize: B.fontSize, lineHeight: B.lineHeight, colorScheme: getComputedStyle(document.documentElement).colorScheme },
    states: { rules_total: total, state_rules: Object.values(byState).reduce((a, b) => a + b, 0), kept: stateRules.length, by_state: Object.fromEntries(Object.entries(byState).sort((a, b) => b[1] - a[1])), components: Object.fromEntries(Object.entries(components).sort((a, b) => b[1].n - a[1].n)) },
    fonts: { font_face: fontFaces, document_fonts: docFonts },
    keyframes, pcs_dark_rules: pcsDark,
  };
}

// ---------- в странице: кандидаты для принудительных состояний ----------
function markTargetsFn(limit) {
  const SEL = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=option],[role=menuitem],[tabindex]:not([tabindex="-1"])';
  const seen = new Set(), res = [];
  for (const e of document.querySelectorAll(SEL)) {
    const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue;
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none') continue;
    const sig = e.tagName + '|' + [...e.classList].slice(0, 2).join('.') + '|' + (e.getAttribute('role') || '') + '|' + (e.type || '');
    if (seen.has(sig)) continue; seen.add(sig);
    const id = String(res.length); e.setAttribute('data-ds-src', id);
    res.push({ id, tag: e.tagName.toLowerCase(), cls: [...e.classList].slice(0, 3).join(' '), role: e.getAttribute('role') || '', type: e.type || '', text: (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 50), rect: [r.left, r.top + scrollY, r.width, r.height].map(Math.round), disabled: !!(e.disabled || e.getAttribute('aria-disabled') === 'true') });
    if (res.length >= limit) break;
  }
  return res;
}
const KEYS = ['color', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'borderTopStyle', 'boxShadow', 'outlineColor', 'outlineStyle', 'outlineWidth', 'outlineOffset', 'opacity', 'textDecorationLine', 'fontWeight', 'cursor', 'transform', 'filter'];
function readFn([sel, keys]) {
  const e = document.querySelector(sel); if (!e) return null;
  const s = getComputedStyle(e), o = {}; for (const k of keys) o[k] = s[k];
  const inner = [...e.querySelectorAll('*')].find((c) => [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
  if (inner) o.innerColor = getComputedStyle(inner).color;
  const svg = e.querySelector('svg'); if (svg) { const ss = getComputedStyle(svg); o.svgFill = ss.fill; o.svgColor = ss.color; }
  return o;
}
const diff = (a, b) => { if (!a || !b) return null; const o = {}; for (const k in b) if (a[k] !== b[k]) o[k] = b[k]; return Object.keys(o).length ? o : 'без изменений'; };

// ---------- в странице: классы-модификаторы на обычном экземпляре ----------
function modifiersFn([mods, keys, cap]) {
  const read = (e) => { const s = getComputedStyle(e), o = {}; for (const k of keys) o[k] = s[k]; return o; };
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4; };
  const out = [];
  for (const [base, list] of Object.entries(mods)) {
    const inst = [...document.getElementsByClassName(base)].filter(vis);
    if (!inst.length) continue;
    const plain = inst.find((e) => !list.some((m) => e.classList.contains(m))) || inst[0];
    const def = read(plain), item = { base, sample: (plain.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40), forced: {}, on_page: {} };
    for (const m of list) {
      if (!plain.classList.contains(m)) { plain.classList.add(m); const v = read(plain); plain.classList.remove(m); const d = {}; for (const k of keys) if (v[k] !== def[k]) d[k] = v[k]; item.forced[m] = Object.keys(d).length ? d : 'без изменений'; }
      const real = inst.find((e) => e.classList.contains(m)); if (real) { const v = read(real), d = {}; for (const k of keys) if (v[k] !== def[k]) d[k] = v[k]; item.on_page[m] = d; }
    }
    item.default = def; out.push(item);
    if (out.length >= cap) break;
  }
  return out;
}

async function cdpTexts(page, blocked) {
  if (!blocked.length) return [];
  const cdp = await page.context().newCDPSession(page);
  const headers = [];
  cdp.on('CSS.styleSheetAdded', (e) => headers.push(e.header));
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  await page.waitForTimeout(500);
  const out = [];
  for (const href of blocked) {
    const h = headers.find((x) => x.sourceURL === href);
    if (!h) { out.push({ url: href, text: null }); continue; }
    try { const { text } = await cdp.send('CSS.getStyleSheetText', { styleSheetId: h.styleSheetId }); out.push({ url: href, text }); }
    catch { out.push({ url: href, text: null }); }
  }
  await cdp.detach().catch(() => {});
  return out;
}

async function forcedStates(page, limit, modMap) {
  const targets = await page.evaluate(markTargetsFn, limit);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const items = [];
  for (const t of targets) {
    const sel = `[data-ds-src="${t.id}"]`;
    let nodeId; try { ({ nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })); } catch { continue; }
    if (!nodeId) continue;
    const def = await page.evaluate(readFn, [sel, KEYS]); if (!def) continue;
    const item = { ...t, default: def };
    for (const st of ['hover', 'focus', 'focus-visible', 'active']) {
      try { await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [st] }); await page.waitForTimeout(40); item[st] = diff(def, await page.evaluate(readFn, [sel, KEYS])); } catch { item[st] = 'ошибка замера'; }
      await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }).catch(() => {});
    }
    if (['button', 'input', 'select', 'textarea'].includes(t.tag) && !t.disabled) {
      const v = await page.evaluate(([s, keys]) => { const e = document.querySelector(s); e.setAttribute('disabled', ''); const st = getComputedStyle(e), o = {}; for (const k of keys) o[k] = st[k]; e.removeAttribute('disabled'); return o; }, [sel, KEYS]);
      item.disabled_attr = diff(def, v);
    }
    items.push(item);
  }
  await cdp.detach().catch(() => {});
  const modifiers = Object.keys(modMap).length ? await page.evaluate(modifiersFn, [modMap, KEYS, 40]) : [];
  return { targets: items, modifiers };
}

// классы-модификаторы из правил состояний: базовый класс → [модификаторы]
function modifierMap(stateRules) {
  const map = {};
  for (const c of Object.values(stateRules.components)) for (const r of c.rules) {
    for (const m of r.selector.matchAll(/\.([A-Za-z][\w-]*?)((?:_|--)(?:disabled|active|selected|checked|focused|hovered|pressed|error|invalid|open|opened|expanded|current|loading)(?:[_-][\w-]*)?)(?![\w-])/g)) {
      const base = m[1], full = m[1] + m[2];
      (map[base] ||= new Set()).add(full);
    }
  }
  return Object.fromEntries(Object.entries(map).slice(0, 60).map(([k, v]) => [k, [...v].slice(0, 8)]));
}

(async () => {
  const killer = setTimeout(() => { console.error('Таймаут 300 с'); process.exit(3); }, 300000);
  fs.mkdirSync(OUT, { recursive: true });
  const { browser, devices } = await openBrowser(opt);
  const index = { url, captured: new Date().toISOString(), profile: opt.mobile ? 'mobile Pixel 7' : 'desktop ' + (opt.viewport && opt.viewport !== true ? opt.viewport : '1440x900'), browser: opt.channel && opt.channel !== true ? opt.channel : 'msedge', files: {} };
  try {
    const ctx = await browser.newContext(contextOptions(opt, devices));
    const page = await ctx.newPage();
    await goto(page, url);
    index.final_url = page.url(); index.title = await page.title();
    await noMotion(page);
    const blocked = await page.evaluate(listBlockedFn, NO_MOTION_ID);
    const texts = await cdpTexts(page, blocked);
    const res = await page.evaluate(extractFn, { skipId: NO_MOTION_ID, extraTexts: texts.filter((t) => t.text), maxRules: MAX_RULES });
    const unread = [...res.unread, ...texts.filter((t) => !t.text).map((t) => t.url + ' (текст не получен)')];

    // тёмная тема: только пользовательский путь (prefers-color-scheme). Атрибуты темы не выставляем — это ломает страницы.
    const darkMedia = res.pcs_dark_rules;
    let dark = { prefers_color_scheme_rules: darkMedia, emulated: null, theme_selectors: Object.entries(res.themes).filter(([k, t]) => /dark|night/i.test(k) && t.n >= 3).sort((a, b) => b[1].n - a[1].n).map(([k, t]) => k + ' (' + t.n + ')') };
    if (!opt['no-dark']) {
      const c2 = await browser.newContext(contextOptions(opt, devices, { colorScheme: 'dark' }));
      const p2 = await c2.newPage();
      await goto(p2, url);
      const d = await p2.evaluate(() => { const s = getComputedStyle(document.documentElement), o = {}; for (let i = 0; i < s.length; i++) { const k = s[i]; if (k.startsWith('--')) o[k] = s.getPropertyValue(k).trim(); } const B = getComputedStyle(document.body); return { vars: o, body: { background: B.backgroundColor, color: B.color }, html_attrs: [...document.documentElement.attributes].map((a) => a.name + '=' + a.value.slice(0, 60)) }; });
      const changed = {}; for (const k in d.vars) if (d.vars[k] !== res.vars.root_computed[k]) changed[k] = { light: res.vars.root_computed[k] ?? null, dark: d.vars[k] };
      dark.emulated = { method: 'Playwright colorScheme: dark (как настройка ОС пользователя)', body_light: { background: res.body.background, color: res.body.color }, body_dark: d.body, html_attrs_light: res.html_attrs, html_attrs_dark: d.html_attrs, changed_vars: Object.keys(changed).length, diff: changed };
      await c2.close();
    }

    const cssVars = { url, captured: index.captured, note: 'root_computed — вычисленные значения на <html> (var() подставлены); rules_global — как написано в CSS по селекторам :root/html/body; rules_scoped — переменные компонентов (до 400 селекторов); themes — селекторы и @media со словами dark/light/theme', ...res.vars, themes: res.themes, html_attrs: res.html_attrs, body: res.body, dark };
    const stateRules = { url, captured: index.captured, note: 'Правила из таблиц стилей, где в селекторе есть состояние. state: :псевдокласс, [атрибут=значение], .слово-модификатора, !x — внутри :not(). base — селектор без состояния. component — первый класс последней части base без модификаторов и хэша.', ...res.states };
    let forced = { targets: [], modifiers: [] };
    if (FORCE > 0) forced = await forcedStates(page, FORCE, modifierMap(res.states));

    const write = (name, data) => { fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 1)); index.files[name] = fs.statSync(path.join(OUT, name)).size; };
    write('css_vars.json', cssVars);
    write('state_rules.json', stateRules);
    write('forced_states.json', { url, captured: index.captured, method: 'CDP CSS.forcePseudoState по одному псевдоклассу; переходы отключены; disabled_attr — атрибут disabled на время замера; modifiers — классы-модификаторы из state_rules.json, навешанные на обычный экземпляр (forced) и реальные экземпляры (on_page). Значения — только изменившиеся свойства.', ...forced });
    write('fonts.json', { url, captured: index.captured, body_font: { family: res.body.fontFamily, size: res.body.fontSize, lineHeight: res.body.lineHeight }, ...res.fonts });
    index.counts = { stylesheets: res.sheets, unread: unread.length, root_vars: Object.keys(res.vars.root_computed).length, global_var_selectors: Object.keys(res.vars.rules_global).length, scoped_var_selectors: res.vars.scoped_selectors_total, themes: Object.keys(res.themes).length, rules_total: res.states.rules_total, state_rules: res.states.state_rules, state_components: Object.keys(res.states.components).length, forced_targets: forced.targets.length, modifiers: forced.modifiers.length, font_faces: res.fonts.font_face.length, keyframes: res.keyframes };
    index.unread_stylesheets = unread;
    index.dark = { prefers_color_scheme_rules: dark.prefers_color_scheme_rules, changed_vars_emulated: dark.emulated ? dark.emulated.changed_vars : 'не проверяли (--no-dark)', theme_selectors: dark.theme_selectors.slice(0, 10) };
    write('index.json', index);
    console.log(JSON.stringify({ out: OUT, ...index.counts, top_states: Object.entries(res.states.by_state).slice(0, 8).map(([k, n]) => k + '×' + n).join(' '), dark: index.dark }, null, 1));
  } catch (e) {
    console.error('ОШИБКА: ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
    process.exitCode = 1;
  } finally { clearTimeout(killer); await browser.close().catch(() => {}); }
})();
