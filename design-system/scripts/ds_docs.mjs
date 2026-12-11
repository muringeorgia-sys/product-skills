#!/usr/bin/env node
// Документация DS продукта: проверка и сборка. Без внешних пакетов.
//   node ds_docs.mjs check <папка DS>   — дубли, группы, связи, токены, реестр, устаревшие блоки; код 1 при ошибке
//   node ds_docs.mjs build <папка DS>   — пересобрать реестр, блоки центра, обратные ссылки; текст вне блоков не трогает
//   node ds_docs.mjs sig <папка DS> <signatures_*.json>... [--dry] — свести вывод 05-signature.js в figma/signatures.json, ключ = id компонента
//   node ds_docs.mjs selftest           — прогон на fixtures/ok и fixtures/broken
// Правила структуры: ../references/docs-structure.md
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const STATUSES = ['draft', 'built', 'tested', 'stable', 'deprecated'];
const LEVELS = ['atom', 'molecule', 'block', 'internal'];
const CARD = ['none', 'draft', 'figma'];
const REQUIRED = ['id', 'name', 'group', 'level', 'platforms', 'status', 'updated'];
const PLATFORM_PREFIX = /^(android|ios|web-desktop|web-mobile|web|desktop|mobile|app)[_]/;
// Ошибки, при которых build не пишет файлы: без них нельзя однозначно собрать реестр.
const STRUCTURAL = new Set(['no-hub', 'dup-id', 'id-file', 'multi-group', 'missing-field', 'no-frontmatter']);

const posix = p => p.split(path.sep).join('/');
const enc = p => p.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29'); // кириллицу не кодируем: ссылки читает человек
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const walk = d => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
const empty = v => v == null || v === '' || v === '—' || v === '-' || (Array.isArray(v) && v.length === 0);
const norm = s => String(s || '').toLowerCase().replace(PLATFORM_PREFIX, '').replace(/[\s_\-.·/]+/g, '');

// ---------- разбор ----------
function unquote(s) { s = s.trim(); return /^(['"]).*\1$/.test(s) ? s.slice(1, -1) : s; }
function parseValue(raw) {
  let v = raw.trim();
  if (/^['"]/.test(v)) { const m = v.match(/^(['"])(.*?)\1/); return m ? m[2] : v; }
  v = v.replace(/\s+#.*$/, '').trim();
  if (v.startsWith('[') && v.endsWith(']')) return v.slice(1, -1).split(',').map(unquote).filter(x => x !== '');
  return v;
}
function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) {
    const mm = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (mm) fm[mm[1]] = parseValue(mm[2]);
  }
  return fm;
}
const asList = v => empty(v) ? [] : Array.isArray(v) ? v : String(v).split(',').map(s => s.trim()).filter(Boolean);
const stripCode = t => t.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
const stripGen = t => t.replace(/<!--gen:[\w.-]+-->[\s\S]*?<!--\/gen-->/g, '');
const GEN_RE = /<!--gen:([\w.-]+)-->([\s\S]*?)<!--\/gen-->/g;
function genBlocks(text) { const r = {}; for (const m of text.matchAll(GEN_RE)) r[m[1]] = m[2].trim(); return r; }
function replaceGen(text, name, body) {
  const re = new RegExp(`<!--gen:${name.replace(/[.]/g, '\\.')}-->[\\s\\S]*?<!--\\/gen-->`);
  return re.test(text) ? text.replace(re, `<!--gen:${name}-->\n${body}\n<!--/gen-->`) : null;
}

function tokenNamesFromMd(text) {
  const out = [];
  for (const line of stripGen(text).replace(/```[\s\S]*?```/g, '').split('\n')) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|/);
    if (m && !/^-+$/.test(m[1])) out.push(m[1].trim());
  }
  return out;
}
function tokenNamesFromJson(obj, pathParts = [], out = []) {
  if (Array.isArray(obj)) { obj.forEach(x => tokenNamesFromJson(x, pathParts, out)); return out; }
  if (obj && typeof obj === 'object') {
    if (typeof obj.token === 'string') out.push(obj.token);
    else if (typeof obj.name === 'string' && ('value' in obj || 'hex' in obj || 'light' in obj || '$value' in obj)) out.push(obj.name);
    else if ('$value' in obj && pathParts.length) out.push(pathParts.join('/'));
    for (const [k, v] of Object.entries(obj)) if (v && typeof v === 'object' && !k.startsWith('$')) tokenNamesFromJson(v, [...pathParts, k], out);
  }
  return out;
}

// ---------- загрузка DS ----------
function load(root) {
  const errors = [], warnings = [];
  const E = (code, file, msg) => errors.push({ code, file, msg });
  const W = (code, file, msg) => warnings.push({ code, file, msg });
  const rel = f => posix(path.relative(root, f));

  const hubs = fs.readdirSync(root).filter(f => /^Дизайн-система.*\.md$/.test(f));
  if (hubs.length !== 1) E('no-hub', '.', hubs.length ? `центров несколько: ${hubs.join(', ')}` : 'нет центра «Дизайн-система-<Продукт>.md»');
  const hub = hubs.length ? path.join(root, hubs[0]) : null;
  const hubText = hub ? read(hub) : '';

  // группы, объявленные в центре: раздел «## Группы», строки | `id` | имя | роль |
  const groups = [];
  const gm = stripGen(hubText).match(/^#{2,3}\s+Группы[^\n]*\n([\s\S]*?)(?=^#{1,3}\s|(?![\s\S]))/m);
  if (gm) for (const line of gm[1].split('\n')) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|\s*([^|]*)\|/);
    if (m) groups.push({ id: m[1].trim(), name: m[2].trim() });
  }
  if (hub && !groups.length) W('no-groups', rel(hub), 'в центре нет таблицы «## Группы» — группы компонентов не сверяются');

  // токены: tokens/** (md, json) и tokens*.json|md в корне (только чтение, как в пилоте Auto.ru)
  const tokenFiles = [...walk(path.join(root, 'tokens')), ...fs.readdirSync(root).filter(f => /^tokens.*\.(json|md)$/i.test(f)).map(f => path.join(root, f))]
    .filter(f => /\.(json|md)$/i.test(f));
  const tokens = new Map(); // name -> {md, json}
  const mdOwner = new Map();
  for (const f of tokenFiles) {
    let names = [];
    if (f.endsWith('.md')) names = tokenNamesFromMd(read(f));
    else { try { names = tokenNamesFromJson(JSON.parse(read(f))); } catch (e) { E('bad-json', rel(f), 'JSON не читается: ' + e.message); } }
    for (const n of new Set(names)) {
      const t = tokens.get(n) || {};
      if (f.endsWith('.md')) {
        if (mdOwner.has(n) && mdOwner.get(n) !== rel(f)) { if (rel(f).startsWith('tokens/') && mdOwner.get(n).startsWith('tokens/')) W('dup-token', rel(f), `токен \`${n}\` описан и в ${mdOwner.get(n)}`); }
        else { mdOwner.set(n, rel(f)); t.md = t.md || rel(f); }
      } else t.json = t.json || rel(f);
      tokens.set(n, t);
    }
  }

  // компоненты
  const comps = [];
  for (const f of walk(path.join(root, 'components')).filter(f => f.endsWith('.md'))) {
    const text = read(f), fm = frontmatter(text), r = rel(f);
    if (!fm) { E('no-frontmatter', r, 'нет шапки --- … ---'); continue; }
    const stem = path.basename(f, '.md');
    for (const k of REQUIRED) if (empty(fm[k])) E('missing-field', r, `нет поля ${k}`);
    if (fm.id && fm.id !== stem) E('id-file', r, `id «${fm.id}» не совпадает с именем файла «${stem}»`);
    const g = asList(fm.group);
    if (g.length > 1) E('multi-group', r, `групп ${g.length} (${g.join(', ')}) — у компонента ровно одна группа`);
    comps.push({ file: f, rel: r, text, fm, id: fm.id || stem, group: g[0] || null, groups: g,
      platforms: asList(fm.platforms), tokens: asList(fm.tokens), uses: asList(fm.uses) });
  }
  return { root, hub, hubText, groups, tokens, tokenFiles, comps, errors, warnings, E, W, rel };
}

// ---------- проверки ----------
function validate(ds) {
  const { comps, groups, tokens, E, W, root, hub, hubText, rel } = ds;
  const byId = new Map();
  for (const c of comps) {
    if (byId.has(c.id)) E('dup-id', c.rel, `id «${c.id}» уже у ${byId.get(c.id).rel}`);
    else byId.set(c.id, c);
  }
  const groupIds = new Set(groups.map(g => g.id));
  const nodes = new Map(), fnames = new Map(), names = new Map(), pairs = new Set();
  for (const c of comps) {
    const fm = c.fm;
    if (groups.length && c.groups.length === 1 && !groupIds.has(c.group)) E('unknown-group', c.rel, `группы «${c.group}» нет в таблице «Группы» центра`);
    if (!empty(fm.status) && !STATUSES.includes(fm.status)) E('bad-status', c.rel, `статус «${fm.status}», можно: ${STATUSES.join(', ')}`);
    if (!empty(fm.level) && !LEVELS.includes(fm.level)) E('bad-level', c.rel, `уровень «${fm.level}», можно: ${LEVELS.join(', ')}`);
    if (!empty(fm.card) && !CARD.includes(fm.card)) E('bad-card', c.rel, `card «${fm.card}», можно: ${CARD.join(', ')}`);
    if (!empty(fm.updated) && !/^\d{4}-\d{2}-\d{2}$/.test(fm.updated)) W('bad-date', c.rel, `updated «${fm.updated}» не ГГГГ-ММ-ДД`);
    if (['built', 'tested', 'stable'].includes(fm.status) && empty(fm.figma_node)) E('no-node', c.rel, `статус ${fm.status} без figma_node`);
    if (['tested', 'stable'].includes(fm.status) && empty(fm.tested)) E('no-test-date', c.rel, `статус ${fm.status} без даты теста (поле tested)`);
    if (fm.status === 'deprecated') {
      if (empty(fm.replaced_by)) E('bad-replaced-by', c.rel, 'deprecated без replaced_by');
      else if (!byId.has(fm.replaced_by)) E('bad-replaced-by', c.rel, `replaced_by «${fm.replaced_by}» — такого компонента нет`);
    }
    if (fm.level === 'internal') {
      const o = byId.get(fm.owner);
      if (empty(fm.owner) || !o) E('bad-owner', c.rel, `внутренняя часть: owner «${fm.owner || ''}» — такого компонента нет`);
      else if (o.group !== c.group) E('owner-group', c.rel, `группа «${c.group}» ≠ группе владельца «${o.group}» (${o.rel})`);
      if (!empty(fm.figma_name) && !String(fm.figma_name).startsWith('.')) W('internal-name', c.rel, `внутренняя часть: имя в Figma должно начинаться с точки — «.${fm.figma_name}»`);
    }
    const m = c.id.match(PLATFORM_PREFIX);
    if (m && c.platforms.length && !c.platforms.includes(m[1])) W('prefix-platform', c.rel, `префикс «${m[1]}» не входит в platforms [${c.platforms.join(', ')}]`);
    if (!empty(fm.figma_node)) {
      const n = String(fm.figma_node);
      if (nodes.has(n)) E('dup-node', c.rel, `узел Figma ${n} уже у ${nodes.get(n).rel}`); else nodes.set(n, c);
    }
    if (!empty(fm.figma_name)) {
      const n = String(fm.figma_name);
      if (fnames.has(n)) E('dup-figma-name', c.rel, `имя набора в Figma «${n}» уже у ${fnames.get(n).rel}`); else fnames.set(n, c);
    }
    for (const key of new Set([norm(c.id), norm(fm.name), norm(fm.figma_name)].filter(Boolean))) {
      const other = names.get(key);
      // разные платформы без общих (android_price и web_price) — разные наборы по правилу префиксов, не дубль
      const disjoint = other && other.platforms.length && c.platforms.length && !other.platforms.some(p => c.platforms.includes(p));
      if (other && other !== c && other.group !== c.group && !disjoint && !pairs.has(other.rel + c.rel) && pairs.add(other.rel + c.rel)) W('similar-name', c.rel, `похоже на ${other.rel} (группа «${other.group}»), а здесь «${c.group}» — проверь, не дубль ли`);
      if (!other) names.set(key, c);
    }
    for (const t of c.tokens) {
      const ok = t.endsWith('/*') ? [...tokens.keys()].some(k => k.startsWith(t.slice(0, -1))) : tokens.has(t);
      if (!ok) E('unknown-token', c.rel, `токена \`${t}\` нет в tokens/`);
    }
    for (const u of c.uses) {
      if (!byId.has(u)) E('unknown-uses', c.rel, `вложенного компонента «${u}» нет`);
      else {
        const uc = byId.get(u);
        if (uc.fm.status === 'deprecated') W('uses-deprecated', c.rel, `использует устаревший «${u}» → замена «${uc.fm.replaced_by}»`);
        if (uc.fm.level === 'internal' && uc.fm.owner !== c.id) W('internal-foreign', c.rel, `внутренняя часть «${u}» принадлежит «${uc.fm.owner}»`);
      }
    }
  }

  // ссылки во всех md
  for (const f of walk(root).filter(f => f.endsWith('.md'))) {
    const text = stripCode(read(f));
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      let x = m[1];
      if (/^(https?:|mailto:|#)/.test(x)) continue;
      x = x.split('#')[0]; if (!x) continue;
      try { x = decodeURI(x); } catch { /* оставить как есть */ }
      if (!fs.existsSync(path.resolve(path.dirname(f), x))) E('broken-link', rel(f), `ссылка не открывается: ${m[1]}`);
    }
  }

  // реестр ↔ файлы, центр упоминает всех
  const regFile = path.join(root, 'КОМПОНЕНТЫ.md');
  if (!fs.existsSync(regFile)) E('no-registry', '.', 'нет реестра КОМПОНЕНТЫ.md — запусти build');
  else {
    const reg = read(regFile);
    const listed = new Set([...reg.matchAll(/\]\(components\/([^)#]+)\.md\)/g)].map(m => decodeURI(m[1])));
    for (const c of comps) if (!listed.has(path.basename(c.file, '.md'))) E('registry-missing', 'КОМПОНЕНТЫ.md', `нет строки компонента ${c.rel}`);
    const files = new Set(comps.map(c => path.basename(c.file, '.md')));
    for (const l of listed) if (!files.has(l)) E('registry-extra', 'КОМПОНЕНТЫ.md', `строка без файла: components/${l}.md`);
  }
  if (hub) for (const c of comps) if (!hubText.includes(`components/${path.basename(c.file)}`)) E('hub-missing', rel(hub), `центр не ссылается на ${c.rel}`);

  // сигнатуры (мягко): figma/signatures.json из scripts/figma/05-signature.js — { sets: { <id компонента>: { figmaId, name } } }
  const sigFile = path.join(root, 'figma', 'signatures.json');
  if (fs.existsSync(sigFile)) {
    try {
      const raw = read(sigFile), j = JSON.parse(raw);
      if (j && j.sets && typeof j.sets === 'object') {
        for (const c of comps) {
          if (empty(c.fm.figma_node)) continue;
          const sg = j.sets[c.id];
          const hasMembers = Object.keys(j.sets).some(k => k.startsWith(c.id + '/'));
          if (!sg && hasMembers) continue; // семейство: сигнатуры членов <id>/<член>
          if (!sg) W('no-signature', c.rel, `нет сигнатуры «${c.id}» в figma/signatures.json`);
          else {
            if (sg.figmaId && String(sg.figmaId) !== String(c.fm.figma_node)) W('signature-node', c.rel, `figma_node ${c.fm.figma_node} ≠ узлу в сигнатуре ${sg.figmaId}`);
            if (sg.name && !empty(c.fm.figma_name) && sg.name !== c.fm.figma_name) W('signature-name', c.rel, `figma_name «${c.fm.figma_name}» ≠ имени в сигнатуре «${sg.name}»`);
          }
        }
        const byNode = new Map(comps.filter(c => !empty(c.fm.figma_node)).map(c => [String(c.fm.figma_node), c.id]));
        for (const [k, sg] of Object.entries(j.sets)) {
          if (byId.has(k) || (k.includes('/') && byId.has(k.split('/')[0]))) continue; // <id>/<член> — член семейства (иконки)
          const real = sg && sg.figmaId && byNode.get(String(sg.figmaId));
          if (real) E('signature-key', 'figma/signatures.json', `ключ «${k}» ≠ id компонента «${real}» (узел ${sg.figmaId}) — запусти ds_docs.mjs sig`);
          else W('signature-extra', 'figma/signatures.json', `сигнатура «${k}» без файла компонента`);
        }
      } else {
        const ids = new Set(raw.match(/\d+:\d+/g) || []);
        for (const c of comps) if (!empty(c.fm.figma_node) && !ids.has(String(c.fm.figma_node))) W('no-signature', c.rel, `узла ${c.fm.figma_node} нет в figma/signatures.json`);
      }
    } catch (e) { W('bad-json', 'figma/signatures.json', e.message); }
  }
  return byId;
}

// ---------- сборка блоков ----------
function relLink(fromFile, toRel, root) { return posix(path.relative(path.dirname(fromFile), path.join(root, toRel))); }
const cell = v => empty(v) ? '—' : Array.isArray(v) ? v.join(', ') : String(v);

function expected(ds, byId) {
  const { root, comps, groups, tokens, hub } = ds;
  const order = new Map(groups.map((g, i) => [g.id, i]));
  const sorted = [...comps].sort((a, b) => ((order.get(a.group) ?? 999) - (order.get(b.group) ?? 999)) || String(a.group).localeCompare(String(b.group)) || a.id.localeCompare(b.id));
  const groupName = id => (groups.find(g => g.id === id) || {}).name || id;
  const usedBy = new Map();
  for (const c of comps) for (const u of c.uses) { if (!usedBy.has(u)) usedBy.set(u, []); usedBy.get(u).push(c); }
  const tokenUsers = new Map();
  for (const c of comps) for (const t of c.tokens) { if (!tokenUsers.has(t)) tokenUsers.set(t, []); tokenUsers.get(t).push(c); }
  const out = new Map(); // file -> {block: body}
  const put = (file, name, body) => { if (!out.has(file)) out.set(file, {}); out.get(file)[name] = body; };

  // реестр
  const regFile = path.join(root, 'КОМПОНЕНТЫ.md');
  const rows = ['| id | Имя | Группа | Уровень | Платформы | Узел Figma | Статус | Description | Тест | Обновлено |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const c of sorted) {
    const f = c.fm;
    const st = f.status === 'deprecated' ? `deprecated → ${f.replaced_by}` : cell(f.status);
    rows.push(`| [${c.id}](components/${enc(path.basename(c.file))}) | ${cell(f.name)} | ${cell(c.group)} | ${cell(f.level)}${f.level === 'internal' ? ` (${f.owner})` : ''} | ${cell(c.platforms)} | ${cell(f.figma_node)} | ${st} | ${cell(f.card)} | ${cell(f.tested)} | ${cell(f.updated)} |`);
  }
  put(regFile, 'registry', rows.join('\n'));

  // центр
  if (hub) {
    const by = s => comps.filter(c => c.fm.status === s).length;
    const counts = [
      `- Компонентов: ${comps.length} (${STATUSES.map(s => `${s} ${by(s)}`).join(', ')})`,
      `- Групп: ${new Set(comps.map(c => c.group)).size}; внутренних частей: ${comps.filter(c => c.fm.level === 'internal').length}`,
      `- Description в Figma: ${comps.filter(c => c.fm.card === 'figma').length} из ${comps.filter(c => c.fm.level !== 'internal' && c.fm.status !== 'deprecated').length}`,
      `- Токенов: ${tokens.size}; файлов токенов: ${ds.tokenFiles.length}`,
    ].join('\n');
    put(hub, 'counts', counts);
    const gl = ['| Группа | Компонентов | Компоненты |', '|---|---|---|'];
    const gids = [...new Set(sorted.map(c => c.group))];
    for (const g of gids) {
      const list = sorted.filter(c => c.group === g).map(c => `[${c.fm.name || c.id}](components/${enc(path.basename(c.file))})${c.fm.status === 'deprecated' ? ' (устар.)' : ''}`);
      gl.push(`| ${groupName(g)} (\`${g}\`) | ${list.length} | ${list.join(' · ')} |`);
    }
    put(hub, 'groups', gl.join('\n'));
  }

  // компонент: связи
  const tokLink = (from, t) => {
    const base = t.endsWith('/*') ? [...tokens.keys()].find(k => k.startsWith(t.slice(0, -1))) : t;
    const d = base && tokens.get(base);
    const target = d && (d.md || d.json);
    return target ? `[\`${t}\`](${enc(relLink(from, target, root))})` : `\`${t}\` (не найден)`;
  };
  const compLink = (from, c) => `[${c.fm.name || c.id}](${enc(relLink(from, c.rel, root))})`;
  for (const c of comps) {
    const lines = [];
    lines.push(`- Группа: ${groupName(c.group)} (\`${c.group}\`)`);
    lines.push(`- Токены: ${c.tokens.length ? c.tokens.map(t => tokLink(c.file, t)).join(' · ') : '—'}`);
    lines.push(`- Вложенные компоненты: ${c.uses.length ? c.uses.map(u => byId.get(u) ? compLink(c.file, byId.get(u)) : `${u} (не найден)`).join(' · ') : '—'}`);
    const ub = (usedBy.get(c.id) || []).sort((a, b) => a.id.localeCompare(b.id));
    lines.push(`- Используется в компонентах: ${ub.length ? ub.map(x => compLink(c.file, x)).join(' · ') : '—'}`);
    if (c.fm.level === 'internal' && byId.get(c.fm.owner)) lines.push(`- Владелец: ${compLink(c.file, byId.get(c.fm.owner))}`);
    if (c.fm.status === 'deprecated' && byId.get(c.fm.replaced_by)) lines.push(`- Замена: ${compLink(c.file, byId.get(c.fm.replaced_by))}`);
    lines.push(`- Центр: [${path.basename(hub || 'центр')}](${enc(relLink(c.file, path.basename(hub || ''), root))})`);
    put(c.file, 'links', lines.join('\n'));
  }

  // гайды токенов: «используется в компонентах» (только tokens/*.md; файлы в корне не трогаем)
  for (const f of ds.tokenFiles.filter(f => f.endsWith('.md') && posix(path.relative(root, f)).startsWith('tokens/'))) {
    const names = [...new Set(tokenNamesFromMd(read(f)))];
    if (!names.length) continue;
    const t = ['| Токен | Компоненты |', '|---|---|'];
    for (const n of names) {
      const users = new Map();
      for (const [k, cs] of tokenUsers) if (k === n || (k.endsWith('/*') && n.startsWith(k.slice(0, -1)))) cs.forEach(c => users.set(c.id, c));
      const list = [...users.values()].sort((a, b) => a.id.localeCompare(b.id)).map(c => compLink(f, c));
      t.push(`| ${n} | ${list.length ? list.join(' · ') : 'не используется'} |`);
    }
    put(f, 'token-usage', t.join('\n'));
  }
  return out;
}

const DEFAULT_HEAD = {
  registry: '# Реестр компонентов\n\nСобирает `ds_docs.mjs build` из шапок `components/*.md`. Руками не править: правь файл компонента и запусти build.\n\n',
  links: '\n## Связи (собирает скрипт)\n\n',
  'token-usage': '\n## Используется в компонентах (собирает скрипт)\n\n',
};

function staleCheck(ds, exp) {
  for (const [file, blocks] of exp) {
    if (!fs.existsSync(file)) continue;
    const have = genBlocks(read(file));
    for (const [name, body] of Object.entries(blocks)) {
      if (!(name in have)) ds.E('missing-block', ds.rel(file), `нет блока <!--gen:${name}--> — запусти build`);
      else if (have[name] !== body.trim()) ds.E('stale-block', ds.rel(file), `блок <!--gen:${name}--> устарел — запусти build`);
    }
  }
}

function write(ds, exp) {
  const changed = [];
  for (const [file, blocks] of exp) {
    let text = fs.existsSync(file) ? read(file) : ''; // новый файл: вводный текст добавит вставка блока ниже, один раз
    const before = text;
    for (const [name, body] of Object.entries(blocks)) {
      const r = replaceGen(text, name, body);
      if (r != null) text = r;
      else if (DEFAULT_HEAD[name]) text = (text ? text.replace(/\n*$/, '\n') : '') + DEFAULT_HEAD[name] + `<!--gen:${name}-->\n${body}\n<!--/gen-->\n`;
      else ds.W('missing-block', ds.rel(file), `нет метки <!--gen:${name}-->, блок не вставлен (добавь метку в центр)`);
    }
    if (text !== before) { fs.writeFileSync(file, text, 'utf8'); changed.push(ds.rel(file)); }
  }
  return changed;
}

// ---------- вывод ----------
function report(ds) {
  const fmt = x => `- [${x.code}] ${x.file}: ${x.msg}`;
  if (ds.errors.length) { console.log(`ОШИБКИ (${ds.errors.length}):`); ds.errors.forEach(x => console.log(fmt(x))); }
  if (ds.warnings.length) { console.log(`ПРЕДУПРЕЖДЕНИЯ (${ds.warnings.length}):`); ds.warnings.forEach(x => console.log(fmt(x))); }
}

function runCheck(root, quiet = false) {
  const ds = load(root);
  const byId = validate(ds);
  if (ds.errors.some(e => STRUCTURAL.has(e.code))) ds.W('stale-skipped', '.', 'устаревшие блоки не сверены: сначала исправь структурные ошибки');
  else staleCheck(ds, expected(ds, byId));
  if (!quiet) { report(ds); console.log(ds.errors.length ? `НЕ ПРОЙДЕНО: ${ds.root}` : `ПРОЙДЕНО: ${ds.root} (компонентов ${ds.comps.length}, токенов ${ds.tokens.size})`); }
  return ds;
}

function runBuild(root) {
  const ds = load(root);
  const byId = validate(ds);
  const struct = ds.errors.filter(e => STRUCTURAL.has(e.code));
  if (struct.length) { report(ds); console.log('СБОРКА ОСТАНОВЛЕНА: структурные ошибки, файлы не менялись'); return 1; }
  const changed = write(ds, expected(ds, byId));
  console.log(changed.length ? `Обновлено файлов: ${changed.length}\n` + changed.map(f => '- ' + f).join('\n') : 'Изменений нет');
  const after = runCheck(root, true);
  if (after.errors.length) { report(after); console.log(`Файлы собраны, но check: ошибок ${after.errors.length}`); }
  return 0;
}

// sig: свести вывод 05-signature.js в figma/signatures.json; ключ = id компонента.
// Ключ входа не совпал с id — ищется компонент по узлу (figmaId ↔ figma_node), затем по имени (name ↔ figma_name).
// Семейство однотипных (библиотека иконок) — один файл components/<id>.md; сигнатуры членов — ключ <id>/<член>:
// ключ уже вида <id>/<член> принимается; иначе имя «<figma_name семейства> / <член>» даёт ключ <id>/<член>.
// Служебный компонент страницы (имя «.DS / …» или «.meta …», шапка секции) — пропуск без ошибки: файла у него нет.
// Не нашёлся — в отчёт «без файла компонента», в файл не пишется. Код 1: разные fileKey (файл не пишется) или есть не сведённые.
function runSig(root, inputs, dry) {
  const ds = load(root);
  const byId = validate(ds);
  const byNode = new Map(), byName = new Map();
  for (const c of ds.comps) {
    if (!empty(c.fm.figma_node)) byNode.set(String(c.fm.figma_node), c.id);
    if (!empty(c.fm.figma_name)) byName.set(String(c.fm.figma_name), c.id);
  }
  const sigFile = path.join(root, 'figma', 'signatures.json');
  const base = fs.existsSync(sigFile) ? JSON.parse(read(sigFile)) : {};
  const SERVICE = /^\.(DS|meta)\b/i;
  const sets = {}, renamed = [], unresolved = [], updated = [], service = [];
  const fileKeys = new Set(base.fileKey ? [base.fileKey] : []);
  let date = base.date || '';
  const family = ds.comps.filter(c => !empty(c.fm.figma_name)).map(c => [String(c.fm.figma_name) + ' / ', c.id]);
  const member = (k, sg) => {
    if (k.includes('/') && byId.has(k.split('/')[0])) return k;
    const nm = sg && sg.name ? String(sg.name) : '';
    const fam = family.find(([pre]) => nm.startsWith(pre));
    return fam ? fam[1] + '/' + nm.slice(fam[0].length).trim().replace(/\s*\/\s*/g, '/') : null;
  };
  const add = (k, sg, src) => {
    const id = byId.has(k) ? k : (sg && sg.figmaId && byNode.get(String(sg.figmaId))) || (sg && sg.name && byName.get(String(sg.name))) || member(k, sg) || null;
    if (!id && sg && SERVICE.test(String(sg.name || ''))) { service.push(`${k} «${sg.name}»`); return; }
    if (!id) { unresolved.push(`${k} — узел ${(sg && sg.figmaId) || '?'} «${(sg && sg.name) || ''}» (${src})`); return; }
    if (id !== k) renamed.push(`${k} → ${id}`);
    if (sets[id] && src !== 'signatures.json') updated.push(id);
    sets[id] = sg;
  };
  for (const [k, sg] of Object.entries(base.sets || {})) add(k, sg, 'signatures.json');
  for (const f of inputs) {
    const j = JSON.parse(read(f));
    if (j.fileKey) fileKeys.add(j.fileKey);
    if (j.date && j.date > date) date = j.date;
    for (const [k, sg] of Object.entries(j.sets || {})) add(k, sg, path.basename(f));
  }
  if (fileKeys.size > 1) { console.log('ОСТАНОВЛЕНО: во входах разные fileKey — ' + [...fileKeys].join(', ') + '; файл не писался'); return 1; }
  const out = { tool: 'ds-test:signature', date, fileKey: [...fileKeys][0] || null,
    note: 'Собирает ds_docs.mjs sig из вывода 05-signature.js; ключ = id компонента (имя файла components/<id>.md). Руками не править.',
    sets: Object.fromEntries(Object.keys(sets).sort().map(k => [k, sets[k]])) };
  if (!dry) { fs.mkdirSync(path.dirname(sigFile), { recursive: true }); fs.writeFileSync(sigFile, JSON.stringify(out, null, 1) + '\n', 'utf8'); }
  console.log(`${dry ? 'ПРОБА (файл не записан)' : 'Записано'}: ${ds.rel(sigFile)} — сигнатур ${Object.keys(out.sets).length}` +
    (renamed.length ? `\nКлюч исправлен (${renamed.length}):\n` + renamed.map(r => '- ' + r).join('\n') : '') +
    (service.length ? `\nСлужебные, пропущены (${service.length}): ${service.join(', ')}` : '') +
    (updated.length ? `\nОбновлено из входа (${updated.length}): ${[...new Set(updated)].join(', ')}` : '') +
    (unresolved.length ? `\nБЕЗ ФАЙЛА КОМПОНЕНТА — не записаны (${unresolved.length}): заведи components/<id>.md (internal — с owner) и запусти sig снова\n` + unresolved.map(r => '- ' + r).join('\n') : ''));
  return unresolved.length ? 1 : 0;
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}

function selftest() {
  const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
  const fails = [];
  const ok = runCheck(path.join(fx, 'ok'), true);
  if (ok.errors.length) fails.push('ok: ' + ok.errors.map(e => e.code).join(', '));
  const need = ['dup-id', 'multi-group', 'broken-link', 'unknown-token'];
  const br = runCheck(path.join(fx, 'broken'), true);
  const got = new Set(br.errors.map(e => e.code));
  for (const n of need) if (!got.has(n)) fails.push('broken: не найдено ' + n);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds_docs-'));
  copyDir(path.join(fx, 'ok'), tmp);
  // ломаем блоки, чтобы build их восстановил
  const reg = path.join(tmp, 'КОМПОНЕНТЫ.md');
  fs.writeFileSync(reg, read(reg).replace(/<!--gen:registry-->[\s\S]*?<!--\/gen-->/, '<!--gen:registry-->\n<!--/gen-->'));
  const silent = console.log; console.log = () => {};
  const code = runBuild(tmp); console.log = silent;
  const after = runCheck(tmp, true);
  if (code !== 0 || after.errors.length) fails.push('build→check на копии ok: ' + after.errors.map(e => e.code).join(', '));
  // реестра нет — build создаёт его с вводным текстом ровно один раз
  fs.rmSync(reg);
  console.log = () => {}; runBuild(tmp); console.log = silent;
  const heads = (read(reg).match(/^# Реестр компонентов/gm) || []).length;
  if (heads !== 1) fails.push('build без реестра: заголовок реестра ' + heads + ' раз(а)');
  if (runCheck(tmp, true).errors.length) fails.push('build без реестра → check с ошибками');
  // similar-name: одно имя на разных платформах без общих — не дубль; с общей платформой — дубль
  const chip = (id, group, plat) => `---\nid: ${id}\nname: Чип\nfigma_name: ${id}\ngroup: ${group}\nlevel: atom\nowner: —\nplatforms: [${plat}]\nfigma_node: —\nstatus: draft\nreplaced_by: —\ncard: none\ntested: —\nupdated: 2026-12-10\ntokens: []\nuses: []\n---\n\n# Чип\n`;
  const simA = path.join(tmp, 'components', 'android_chip.md'), simW = path.join(tmp, 'components', 'web_chip.md');
  fs.writeFileSync(simA, chip('android_chip', 'actions', 'android'));
  fs.writeFileSync(simW, chip('web_chip', 'inputs', 'web'));
  const simOf = () => runCheck(tmp, true).warnings.filter(w => w.code === 'similar-name' && /_chip/.test(w.file + w.msg)).length;
  if (simOf() !== 0) fails.push('similar-name: android_chip и web_chip (платформы не пересекаются) — ложный дубль');
  fs.writeFileSync(simW, chip('web_chip', 'inputs', 'android, web'));
  if (simOf() !== 1) fails.push('similar-name: общая платформа android — дубль не найден');
  // sig: короткий ключ исправляется по узлу, неизвестный — не пишется; check ловит неверный ключ
  fs.rmSync(simA); fs.rmSync(simW);
  const sigIn = path.join(tmp, 'sig_in.json');
  fs.writeFileSync(sigIn, JSON.stringify({ tool: 'ds-test:signature', date: '2026-12-11', fileKey: 'EXAMPLE000', sets: { 'short-badge': { figmaId: '1:13', name: 'Badge', hash: 'y4' }, 'app-text': { figmaId: '9:99', name: '.Text' } } }));
  const sigF = path.join(tmp, 'figma', 'signatures.json');
  const bad = JSON.parse(read(sigF)); bad.sets['short-badge'] = bad.sets.badge; delete bad.sets.badge; fs.writeFileSync(sigF, JSON.stringify(bad));
  if (!runCheck(tmp, true).errors.some(e => e.code === 'signature-key')) fails.push('check: неверный ключ сигнатуры не пойман (signature-key)');
  console.log = () => {}; const sc = runSig(tmp, [sigIn], false); console.log = silent;
  const got2 = JSON.parse(read(sigF)).sets;
  if (sc !== 1 || !got2.badge || got2.badge.hash !== 'y4' || got2['short-badge'] || got2['app-text']) fails.push('sig: ключи не исправлены или не сведённое записано (код ' + sc + ')');
  if (runCheck(tmp, true).errors.length) fails.push('sig → check с ошибками');
  // семейство: badge/<член> принимается как есть и из имени «Badge / <член>»; check не считает лишним
  const famIn = path.join(tmp, 'fam_in.json');
  fs.writeFileSync(famIn, JSON.stringify({ fileKey: 'EXAMPLE000', sets: { 'badge/dot': { figmaId: '5:1', name: 'Badge / dot' }, 'arrow': { figmaId: '5:2', name: 'Badge / arrow left' } } }));
  console.log = () => {}; runSig(tmp, [famIn], false); console.log = silent;
  const fam = JSON.parse(read(sigF)).sets;
  if (!fam['badge/dot'] || !fam['badge/arrow left']) fails.push('sig: члены семейства badge/<член> не приняты');
  if (runCheck(tmp, true).warnings.some(w => w.code === 'signature-extra' && /badge\//.test(w.msg))) fails.push('check: член семейства badge/<член> назван лишним');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails.length ? 'SELFTEST НЕ ПРОЙДЕН\n' + fails.map(f => '- ' + f).join('\n') : `SELFTEST ПРОЙДЕН: ok — 0 ошибок; broken — найдены ${need.join(', ')}; build→check — 0 ошибок; новый реестр — заголовок 1 раз; similar-name — разные платформы не дубль; sig — ключ по узлу, signature-key, семейство <id>/<член>`);
  return fails.length ? 1 : 0;
}

// ---------- CLI ----------
const [cmd, dir] = process.argv.slice(2);
if (cmd === 'selftest') process.exit(selftest());
if (!['check', 'build', 'sig'].includes(cmd) || !dir) {
  console.log('Использование: node ds_docs.mjs check|build <папка DS>  |  sig <папка DS> <signatures_*.json>... [--dry]  |  selftest');
  process.exit(2);
}
const root = path.resolve(dir);
if (!fs.existsSync(root)) { console.log('Нет папки: ' + root); process.exit(2); }
if (cmd === 'sig') {
  const rest = process.argv.slice(4);
  const inputs = rest.filter(a => a !== '--dry').map(a => path.resolve(a));
  const miss = inputs.filter(a => !fs.existsSync(a));
  if (miss.length) { console.log('Нет файла: ' + miss.join(', ')); process.exit(2); }
  process.exit(runSig(root, inputs, rest.includes('--dry')));
}
process.exit(cmd === 'build' ? runBuild(root) : (runCheck(root).errors.length ? 1 : 0));
