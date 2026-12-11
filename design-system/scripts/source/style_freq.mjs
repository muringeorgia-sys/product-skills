// style_freq.mjs — сводка частот стилей по сайту: цвета, шрифты, стили текста, радиусы, тени, отступы, высоты контролов, компоненты по классам.
//   node style_freq.mjs <папка|файл.json> [...] --out <сводка.json> [--md <сводка.md>] [--vars css_vars.json] [--top 25]
// Вход: выходы dom_dump.cjs ({frames:[{elements}]}) и ui/<кадр>.json сайта из библиотеки скриншотов ({elements}).
//   Папки читаются рекурсивно; *_states.json, css_vars*, fonts*, state_rules*, forced_states*, index.json пропускаются.
// Счёт n — уникальные элементы внутри набора (папки или файла dom_dump): липкая шапка на 8 экранах = 1.
// --vars: у значения появляются имена CSS-переменных с тем же значением (цвет сравнивается в hex после пересчёта lab/oklch/color()).
// Без зависимостей.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';

const argv = process.argv.slice(2), opt = {}, inputs = [];
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { opt[argv[i].slice(2)] = argv[i + 1]; i++; } else inputs.push(argv[i]); }
if (!inputs.length || !opt.out) { console.error('Нужно: node style_freq.mjs <папка|файл> [...] --out <сводка.json> [--md <сводка.md>] [--vars css_vars.json] [--top 25]'); process.exit(2); }
const TOP = Number(opt.top) || 25;

// ---------- цвет: любой формат CSS → { hex, a } ----------
const M = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const gam = (x) => (Math.abs(x) <= 0.0031308 ? 12.92 * x : Math.sign(x) * (1.055 * Math.abs(x) ** (1 / 2.4) - 0.055));
const XYZ65_RGB = [[3.2409699419045226, -1.537383177570094, -0.4986107602930034], [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559], [0.05563007969699366, -0.20397695888897652, 1.0569715142428786]];
const D50_D65 = [[0.955473421488075, -0.02309845494876471, 0.06325924320057072], [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323], [0.012314014864481998, -0.020507649298898964, 1.330365926242124]];
const P3_XYZ = [[0.4865709486482162, 0.26566769316909306, 0.1982172852343625], [0.2289745640697488, 0.6917385218365064, 0.079286914093745], [0, 0.04511338185890264, 1.043944368900976]];
const lin = (x) => (Math.abs(x) <= 0.04045 ? x / 12.92 : Math.sign(x) * ((Math.abs(x) + 0.055) / 1.055) ** 2.4);
const labToLin = (L, a, b) => { const e = 216 / 24389, k = 24389 / 27, fy = (L + 16) / 116, fx = a / 500 + fy, fz = fy - b / 200; const xyz = [(fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k) * 0.96422, L > k * e ? fy ** 3 : L / k, (fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k) * 0.82521]; return M(XYZ65_RGB, M(D50_D65, xyz)); };
const oklabToLin = (L, a, b) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
const num = (s, pct = 1) => { if (s == null || s === 'none') return 0; s = String(s); if (s.endsWith('%')) return (parseFloat(s) / 100) * pct; if (s.endsWith('deg')) return parseFloat(s); if (s.endsWith('turn')) return parseFloat(s) * 360; return parseFloat(s); };
const toHex = (rgb, a) => { const out = rgb.some((v) => v < -0.002 || v > 1.002); const hex = '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase(); return { hex, a: +(+a).toFixed(2), ...(out ? { gamut: 'вне sRGB' } : {}) }; };
export function parseColor(s) {
  if (!s) return null; s = String(s).trim().toLowerCase();
  if (s === 'transparent' || s === 'none') return null;
  if (s === 'white') return { hex: '#FFFFFF', a: 1 }; if (s === 'black') return { hex: '#000000', a: 1 };
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) { let x = m[1]; if (x.length <= 4) x = [...x].map((c) => c + c).join(''); const a = x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1; return a === 0 ? null : { hex: '#' + x.slice(0, 6).toUpperCase(), a: +a.toFixed(2) }; }
  m = s.match(/^([a-z-]+)\((.*)\)$/); if (!m) return { raw: s };
  const fn = m[1]; let body = m[2].replace(/,/g, ' ').trim(), alpha = '1';
  if (body.includes('/')) { [body, alpha] = body.split('/').map((x) => x.trim()); }
  let p = body.split(/\s+/);
  if ((fn === 'rgb' || fn === 'rgba') && p.length === 4) alpha = p.pop();
  if ((fn === 'hsl' || fn === 'hsla') && p.length === 4) alpha = p.pop();
  const a = num(alpha, 1); if (a === 0) return null;
  if (fn === 'rgb' || fn === 'rgba') return toHex(p.map((v) => num(v, 255) / 255), a);
  if (fn === 'hsl' || fn === 'hsla') { const h = num(p[0]), S = num(p[1], 1), L = num(p[2], 1); const f = (n) => { const k = (n + h / 30) % 12; return L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return toHex([f(0), f(8), f(4)], a); }
  if (fn === 'lab') return toHex(labToLin(num(p[0], 100), num(p[1], 125), num(p[2], 125)).map(gam), a);
  if (fn === 'lch') { const L = num(p[0], 100), C = num(p[1], 150), H = (num(p[2]) * Math.PI) / 180; return toHex(labToLin(L, C * Math.cos(H), C * Math.sin(H)).map(gam), a); }
  if (fn === 'oklab') return toHex(oklabToLin(num(p[0], 1), num(p[1], 0.4), num(p[2], 0.4)).map(gam), a);
  if (fn === 'oklch') { const L = num(p[0], 1), C = num(p[1], 0.4), H = (num(p[2]) * Math.PI) / 180; return toHex(oklabToLin(L, C * Math.cos(H), C * Math.sin(H)).map(gam), a); }
  if (fn === 'color') { const sp = p.shift(); const v = p.map((x) => num(x, 1)); if (sp === 'srgb') return toHex(v, a); if (sp === 'srgb-linear') return toHex(v.map(gam), a); if (sp === 'display-p3') return toHex(M(XYZ65_RGB, M(P3_XYZ, v.map(lin))).map(gam), a); }
  return { raw: s };
}
const colorKey = (c) => (!c ? null : c.raw ? c.raw : c.a < 1 ? `${c.hex}@${Math.round(c.a * 100)}` : c.hex);
const COLOR_IN = /(?:rgba?|hsla?|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;
const normColors = (s) => String(s).replace(COLOR_IN, (m) => colorKey(parseColor(m)) || 'transparent');
const px = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };

// ---------- классы → компонент ----------
const UTIL = /^-?(m|p|[mp][xytblrse]|w|h|min|max|flex|grid|gap|text|bg|border|rounded|shadow|font|leading|tracking|items|justify|self|place|inline|block|hidden|relative|absolute|fixed|sticky|inset|top|left|right|bottom|z|overflow|cursor|opacity|transition|duration|ease|delay|size|space|col|row|order|shrink|grow|basis|truncate|line|whitespace|break|object|aspect|outline|ring|fill|stroke|underline|uppercase|lowercase|capitalize|select|pointer|sr|group|peer|container|isolate|visible|invisible|static|contents|table|list|decoration|backdrop|blur|translate|scale|rotate|origin|will|appearance|resize|scroll|snap|touch|content|antialiased|italic|not|from|via|to)(-|$)/;
const isNoise = (c) => c.includes(':') || c.includes('[') || UTIL.test(c) || /^(css|sc|jsx|emotion|svelte)-[\w-]+$/.test(c) || /^[a-z]{1,3}\d[\w-]*$/i.test(c);
export const component = (cls, tag, role) => {
  const c = String(cls || '').split(/\s+/).filter(Boolean).find((x) => !isNoise(x));
  if (!c) return `<${tag}${role ? ' ' + role : ''}>`;
  return c.replace(/__[A-Za-z0-9_-]{4,}$/, '').replace(/-[A-Za-z0-9_]{5}$/, '').split(/__|_/)[0];
};

// ---------- чтение входа ----------
const SKIP = /(_states|^css_vars|^fonts|^state_rules|^forced_states|^index|^style_freq)[^/\\]*\.json$/;
const files = [];
const walk = (p) => { const st = statSync(p); if (st.isDirectory()) { for (const f of readdirSync(p)) walk(join(p, f)); } else if (p.endsWith('.json') && !SKIP.test(basename(p))) files.push(p); };
for (const i of inputs) walk(resolve(i));

const groups = ['color_text', 'color_bg', 'color_border', 'font_family', 'text_style', 'letter_spacing', 'radius', 'shadow', 'spacing_padding', 'spacing_gap', 'border_width', 'opacity', 'control_height'];
const T = Object.fromEntries(groups.map((g) => [g, new Map()]));
const comps = new Map();
let WHO = '';
const add = (g, key, ref, extra) => {
  if (key == null || key === '') return;
  let r = T[g].get(key); if (!r) T[g].set(key, (r = { n: 0, sets: new Set(), who: new Map(), ex: [], ...extra }));
  r.n++; r.sets.add(ref.set); r.who.set(WHO, (r.who.get(WHO) || 0) + 1);
  if (r.ex.length < 3 && !r.ex.some((e) => e.set === ref.set)) r.ex.push(ref);
};
const stats = { files: 0, sets: new Set(), elements: 0, unique: 0, skipped_files: [] };
const pads = (s) => { const v = String(s || '').split(/\s+/).map(px); if (!v.length || v.some((x) => x == null)) return []; return v.length === 1 ? [v[0], v[0], v[0], v[0]] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v.length === 3 ? [v[0], v[1], v[2], v[1]] : v.slice(0, 4); };
const borderOf = (st) => {
  if (st.borderTopWidth !== undefined) { const w = px(st.borderTopWidth); return w > 0 && st.borderTopStyle !== 'none' ? { w, style: st.borderTopStyle, color: parseColor(st.borderTopColor) } : null; }
  const m = String(st.border || '').match(/^([\d.]+)px\s+(\w+)\s+(.+)$/); if (!m || +m[1] === 0 || m[2] === 'none') return null; return { w: +m[1], style: m[2], color: parseColor(m[3]) };
};
const seenBySet = new Map();
for (const f of files) {
  let j; try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { stats.skipped_files.push(f); continue; }
  const frames = Array.isArray(j.frames) ? j.frames : Array.isArray(j.elements) ? [{ elements: j.elements }] : null;
  if (!frames) { stats.skipped_files.push(f); continue; }
  stats.files++;
  const set = j.frames ? basename(f, '.json') : basename(dirname(dirname(f))) || basename(dirname(f));
  stats.sets.add(set);
  const seen = seenBySet.get(set) || new Set(); seenBySet.set(set, seen);
  frames.forEach((fr, fi) => {
    for (const e of fr.elements || []) {
      stats.elements++;
      const st = e.style || {}; const [x, y, w, h] = e.rect || [0, 0, 0, 0];
      const key = [e.cls, e.text, Math.round(w), Math.round(h), JSON.stringify(st)].join('|');
      if (seen.has(key)) continue; seen.add(key); stats.unique++;
      const ref = { set, frame: j.frames ? `f${fi + 1}` : basename(f, '.json'), rect: [x, y, w, h], text: (e.text || '').slice(0, 40) };
      WHO = component(e.cls, e.tag, e.role);
      const fs_ = px(st.fontSize), hasText = !!e.text && (e.kind === 'text' || e.kind === 'interactive') && fs_ > 0;
      const c = parseColor(st.color), bg = parseColor(st.backgroundColor), b = borderOf(st);
      if (hasText) {
        add('color_text', colorKey(c), ref);
        const fam = String(st.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
        add('font_family', fam, ref);
        const lh = st.lineHeight === 'normal' ? 'normal' : px(st.lineHeight);
        add('text_style', `${fam}|${fs_}|${st.fontWeight}|${lh}${st.textTransform && st.textTransform !== 'none' ? '|' + st.textTransform : ''}`, ref, { sample: e.text.slice(0, 40) });
        if (st.letterSpacing && st.letterSpacing !== 'normal' && px(st.letterSpacing) !== 0) add('letter_spacing', `${fs_}px|${st.letterSpacing}`, ref);
      }
      if (bg) add('color_bg', colorKey(bg), ref);
      if (b) { add('color_border', colorKey(b.color), ref); add('border_width', `${b.w}px ${b.style}`, ref); }
      if (st.borderRadius && st.borderRadius !== '0px') add('radius', st.borderRadius, ref);
      if (st.boxShadow && st.boxShadow !== 'none') add('shadow', normColors(st.boxShadow), ref);
      for (const v of pads(st.padding)) if (v > 0) add('spacing_padding', v, ref);
      if (st.gap && st.gap !== 'normal') for (const v of String(st.gap).split(/\s+/).map(px)) if (v > 0) add('spacing_gap', v, ref);
      if (st.opacity !== undefined && +st.opacity < 1) add('opacity', st.opacity, ref);
      if (e.kind === 'interactive' && h >= 16 && h <= 96) add('control_height', Math.round(h), ref);
      // компонент: подписи стиля
      let cm = comps.get(WHO); if (!cm) comps.set(WHO, (cm = { n: 0, sets: new Set(), sig: new Map() }));
      cm.n++; cm.sets.add(set);
      const sig = JSON.stringify({ tag: e.tag, h: Math.round(h), color: colorKey(c), bg: colorKey(bg), font: hasText ? `${fs_}/${st.fontWeight}/${st.lineHeight}` : null, radius: st.borderRadius || null, border: b ? `${b.w}px ${b.style} ${colorKey(b.color)}` : null, shadow: st.boxShadow && st.boxShadow !== 'none' ? normColors(st.boxShadow) : null, padding: st.padding || null, ...(e.selected ? { selected: true } : {}), ...(e.disabled ? { disabled: true } : {}) });
      let sg = cm.sig.get(sig); if (!sg) cm.sig.set(sig, (sg = { n: 0, ex: [] }));
      sg.n++; if (sg.ex.length < 3 && !e.covered) sg.ex.push(ref);
    }
  });
}

// ---------- значения → имена CSS-переменных ----------
const varIndex = new Map();
if (opt.vars) {
  const v = JSON.parse(readFileSync(opt.vars, 'utf8'));
  for (const [k, val] of Object.entries(v.root_computed || {})) {
    const c = parseColor(val); const keys = [];
    if (c && !c.raw) keys.push(colorKey(c)); else keys.push(String(val).trim());
    if (/^-?[\d.]+(px|rem)$/.test(val)) keys.push(val.endsWith('rem') ? parseFloat(val) * 16 + 'px' : val);
    if (/(rgb|lab|oklch|#)/.test(val) && /px/.test(val)) keys.push(normColors(val));
    for (const key of keys) { const a = varIndex.get(key) || []; if (a.length < 5) a.push(k); varIndex.set(key, a); }
  }
}
const varsFor = (g, value) => {
  if (!varIndex.size) return undefined;
  const k = typeof value === 'number' ? value + 'px' : String(value);
  const hit = varIndex.get(k) || (g === 'radius' ? varIndex.get(k.split(' ')[0]) : undefined);
  return hit && hit.length ? hit : undefined;
};

const dump = (g) => [...T[g].entries()].map(([k, v]) => ({ value: k, n: v.n, sets: v.sets.size, ...(varsFor(g, k) ? { vars: varsFor(g, k) } : {}), who: [...v.who.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, n]) => `${w} ×${n}`), ...(v.sample ? { sample: v.sample } : {}), examples: v.ex })).sort((a, b) => b.n - a.n);
const out = { made: 'style_freq.mjs', captured: new Date().toISOString(), inputs, note: 'n — уникальные элементы внутри набора; sets — в скольких наборах; vars — CSS-переменные с тем же значением; who — компоненты, где встречается', stats: { ...stats, sets: stats.sets.size }, tokens: {} };
for (const g of groups) out.tokens[g] = dump(g);
out.components = Object.fromEntries([...comps.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, { n: v.n, sets: v.sets.size, signatures: [...v.sig.entries()].map(([s, g]) => ({ ...JSON.parse(s), n: g.n, examples: g.ex })).sort((a, b) => b.n - a.n).slice(0, 12) }]));
writeFileSync(resolve(opt.out), JSON.stringify(out, null, 1));

if (opt.md) {
  const L = [`# Частоты стилей`, '', `- Вход: ${inputs.join(', ')}`, `- Файлов ${stats.files}, наборов ${stats.sets.size}, элементов ${stats.elements}, уникальных ${stats.unique}. Дата ${out.captured.slice(0, 10)}.`, `- n — уникальные элементы внутри набора. Значения — кандидаты в токены; роль токену даёт человек или агент по колонкам «Где» и «Переменные».`, ''];
  for (const g of groups) {
    const rows = out.tokens[g].slice(0, TOP); if (!rows.length) continue;
    L.push(`## ${g} (${out.tokens[g].length})`, '', '| Значение | n | Наборов | Переменные | Где | Пример |', '|---|---|---|---|---|---|');
    for (const r of rows) L.push(`| \`${String(r.value).replace(/\|/g, '/')}\` | ${r.n} | ${r.sets} | ${(r.vars || []).join('<br>')} | ${r.who.join('<br>')} | ${r.examples[0] ? `${r.examples[0].set} → ${r.examples[0].frame}${r.sample ? ' «' + r.sample.replace(/\|/g, '/') + '»' : ''}` : ''} |`);
    L.push('');
  }
  L.push(`## Компоненты по классам (топ ${TOP})`, '', '| Компонент | n | Наборов | Подписей стиля |', '|---|---|---|---|');
  for (const [k, v] of Object.entries(out.components).slice(0, TOP)) L.push(`| \`${k}\` | ${v.n} | ${v.sets} | ${v.signatures.length} |`);
  writeFileSync(resolve(opt.md), L.join('\n') + '\n');
}
console.log(`Файлов ${stats.files}, наборов ${stats.sets.size}, элементов ${stats.elements}, уникальных ${stats.unique}; цветов текста ${T.color_text.size}, фона ${T.color_bg.size}, стилей текста ${T.text_style.size}, радиусов ${T.radius.size}, компонентов ${comps.size}` + (stats.skipped_files.length ? `; пропущено файлов ${stats.skipped_files.length}` : ''));
