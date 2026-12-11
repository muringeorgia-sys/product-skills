// app_res.mjs — токены из исходников СВОЕГО приложения: Android res/values*, Jetpack Compose, iOS *.colorset.
//   node app_res.mjs <папка репозитория> --out <app_res.json> [--md <app_res.md>]
// Только свой код (репозиторий продукта, к которому есть доступ). Чужие приложения не декомпилировать.
// Читает:
//   res/values*/colors.xml, dimens.xml, styles.xml, themes.xml, attrs.xml (любые *.xml в values*) — <color>, <dimen>, <style>/<item>
//     values-night* → тёмная тема; квалификаторы папки (values-sw600dp, values-v31) сохраняются
//   *.kt — Compose: val Имя = Color(0xAARRGGBB), val Имя = 12.dp / 14.sp, lightColorScheme(...) / darkColorScheme(...)
//   *.colorset/Contents.json — iOS: цвет и вариант для appearance dark
// Выход: { android: {colors, dimens, styles}, compose: {colors, dims, schemes}, ios: {colors}, counts }. Без зависимостей.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename, dirname, relative, resolve } from 'node:path';

const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { opt[argv[i].slice(2)] = argv[i + 1]; i++; } else pos.push(argv[i]); }
const ROOT = pos[0] && resolve(pos[0]);
if (!ROOT || !opt.out) { console.error('Нужно: node app_res.mjs <папка репозитория> --out <app_res.json> [--md <app_res.md>]'); process.exit(2); }

const SKIP_DIR = /^(node_modules|build|\.git|\.gradle|Pods|DerivedData|\.idea)$/;
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); let st; try { st = statSync(p); } catch { continue; } if (st.isDirectory()) { if (!SKIP_DIR.test(f)) walk(p); } else files.push(p); } };
walk(ROOT);
const rel = (p) => relative(ROOT, p).split('\\').join('/');
const argb = (h) => { h = h.replace(/^#|^0x/i, ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); if (h.length === 6) return { hex: '#' + h.toUpperCase(), a: 1 }; if (h.length === 8) return { hex: '#' + h.slice(2).toUpperCase(), a: +(parseInt(h.slice(0, 2), 16) / 255).toFixed(2) }; return { raw: h }; };

const android = { colors: {}, dimens: {}, styles: {} }, compose = { colors: {}, dims: {}, schemes: {} }, ios = { colors: {} };
for (const f of files) {
  const r = rel(f);
  const vm = r.match(/(?:^|\/)res\/(values[^/]*)\/[^/]+\.xml$/);
  if (vm) {
    const q = vm[1], theme = /-night/.test(q) ? 'dark' : 'light', x = readFileSync(f, 'utf8');
    for (const m of x.matchAll(/<color\s+name="([^"]+)"[^>]*>\s*([^<\s]+)\s*<\/color>/g)) { const e = (android.colors[m[1]] ||= {}); e[theme === 'dark' ? 'dark' : q === 'values' ? 'light' : q] = m[2].startsWith('#') ? { ...argb(m[2]), src: r } : { ref: m[2], src: r }; }
    for (const m of x.matchAll(/<dimen\s+name="([^"]+)"[^>]*>\s*([^<\s]+)\s*<\/dimen>/g)) (android.dimens[m[1]] ||= {})[q] = m[2];
    for (const m of x.matchAll(/<style\s+name="([^"]+)"(?:\s+parent="([^"]*)")?[^>]*>([\s\S]*?)<\/style>/g)) {
      const items = {}; for (const it of m[3].matchAll(/<item\s+name="([^"]+)"[^>]*>\s*([^<]*?)\s*<\/item>/g)) items[it[1]] = it[2];
      (android.styles[m[1]] ||= {})[q] = { parent: m[2] || null, items, src: r };
    }
    continue;
  }
  if (f.endsWith('.kt')) {
    const x = readFileSync(f, 'utf8');
    for (const m of x.matchAll(/val\s+(\w+)\s*(?::\s*Color\s*)?=\s*Color\(\s*0x([0-9A-Fa-f]{6,8})\s*\)/g)) compose.colors[m[1]] = { ...argb(m[2]), src: r };
    for (const m of x.matchAll(/val\s+(\w+)\s*(?::\s*\w+\s*)?=\s*([\d.]+)\.(dp|sp)\b/g)) compose.dims[m[1]] = { value: +m[2], unit: m[3], src: r };
    for (const m of x.matchAll(/(light|dark)ColorScheme\s*\(([\s\S]*?)\n\s*\)/g)) {
      const roles = {}; for (const a of m[2].matchAll(/(\w+)\s*=\s*([\w.]+(?:\([^)]*\))?)/g)) roles[a[1]] = a[2];
      compose.schemes[m[1] + ' · ' + r] = roles;
    }
    continue;
  }
  if (/\.colorset\/Contents\.json$/.test(r)) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf8')), name = basename(dirname(f), '.colorset'), e = {};
      for (const c of j.colors || []) {
        const dark = (c.appearances || []).some((a) => a.value === 'dark'), comp = c.color?.components || {};
        const ch = (v) => { v = String(v); return v.startsWith('0x') ? parseInt(v, 16) : v.includes('.') || +v <= 1 ? Math.round(+v * 255) : +v; };
        const hex = comp.red !== undefined ? '#' + [comp.red, comp.green, comp.blue].map((v) => ch(v).toString(16).padStart(2, '0')).join('').toUpperCase() : null;
        e[dark ? 'dark' : 'light'] = { hex, a: comp.alpha !== undefined ? +comp.alpha : 1, space: c.color?.['color-space'] || null };
      }
      ios.colors[name] = { ...e, src: r };
    } catch { /* битый json — пропуск */ }
  }
}
const counts = { files: files.length, android_colors: Object.keys(android.colors).length, android_colors_with_dark: Object.values(android.colors).filter((c) => c.dark).length, android_dimens: Object.keys(android.dimens).length, android_styles: Object.keys(android.styles).length, compose_colors: Object.keys(compose.colors).length, compose_dims: Object.keys(compose.dims).length, compose_schemes: Object.keys(compose.schemes).length, ios_colors: Object.keys(ios.colors).length, ios_colors_with_dark: Object.values(ios.colors).filter((c) => c.dark).length };
writeFileSync(resolve(opt.out), JSON.stringify({ made: 'app_res.mjs', root: ROOT, captured: new Date().toISOString(), counts, android, compose, ios }, null, 1));
if (opt.md) {
  const v = (e) => (!e ? '—' : e.hex ? e.hex + (e.a < 1 ? `@${Math.round(e.a * 100)}` : '') : e.ref || e.raw || '—');
  const L = ['# Ресурсы приложения', '', `- Репозиторий: ${ROOT}`, `- ${JSON.stringify(counts)}`, ''];
  if (counts.android_colors) { L.push('## Android colors', '', '| Имя | light | dark | Файл |', '|---|---|---|---|'); for (const [k, e] of Object.entries(android.colors)) L.push(`| \`${k}\` | ${v(e.light)} | ${v(e.dark)} | ${(e.light || e.dark || {}).src || ''} |`); L.push(''); }
  if (counts.compose_colors) { L.push('## Compose colors', '', '| Имя | Значение | Файл |', '|---|---|---|'); for (const [k, e] of Object.entries(compose.colors)) L.push(`| \`${k}\` | ${v(e)} | ${e.src} |`); L.push(''); }
  if (counts.ios_colors) { L.push('## iOS colorsets', '', '| Имя | light | dark | Файл |', '|---|---|---|---|'); for (const [k, e] of Object.entries(ios.colors)) L.push(`| \`${k}\` | ${v(e.light)} | ${v(e.dark)} | ${e.src} |`); L.push(''); }
  if (counts.android_dimens) { L.push('## Android dimens', '', '| Имя | Значения по квалификаторам |', '|---|---|'); for (const [k, e] of Object.entries(android.dimens)) L.push(`| \`${k}\` | ${Object.entries(e).map(([q, x]) => q + ': ' + x).join('<br>')} |`); L.push(''); }
  writeFileSync(resolve(opt.md), L.join('\n') + '\n');
}
console.log(JSON.stringify(counts));
