// Регрессии T09 без модели. Все временные файлы и отчёты - внутри черновика.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const tools = path.resolve(__dirname, '../scripts/prd_tools.js');
const dups = require('../scripts/prd_dups.js');
const out = path.resolve(__dirname, '../../t09-checks');
fs.mkdirSync(out, { recursive: true });
const base = (goal = '**Цель:** исправить подпись; прогноза нет') =>
  Array.from({ length: 6 }, (_, i) => `## ${i + 1}. ${i === 1 ? 'Контекст' : 'Раздел'}\n\n${i === 1 ? goal : ''}`).join('\n\n');
const run = (file, name) => {
  const r = spawnSync(process.execPath, [tools, 'check', file, 'lite'], { encoding: 'utf8' });
  fs.writeFileSync(path.join(out, name + '.checks.txt'), r.stdout + r.stderr);
  assert.ok(r.status === 0 || r.status === 1, r.stderr || String(r.error));
  assert.equal(r.stderr, '');
  return r;
};
let count = 0;
function fixture(name, text, expected, absent = []) {
  const file = path.join(out, name + '.md');
  fs.writeFileSync(file, text);
  const r = run(file, name);
  assert.equal(r.status, 0, r.stdout);
  for (const s of expected) assert.ok(r.stdout.includes(s), s);
  for (const s of absent) assert.ok(!r.stdout.includes(s), s);
  count++;
}
fixture('clean', base(), [], ['R1:', 'R10:']);
fixture('missing-goal', base(''), ['R10:']);
fixture('goal-in-wrong-section', base('').replace('## 1. Раздел', '## 1. Раздел\n\n**Цель:** результат'), ['R10:']);
for (const local of ['C:\\work\\file.md', 'C:/work/file.md', '/Users/oleg/file.md', '~/file.md', '04_outputs/final/a.md', 'tmp/a.md', 'src/chat/MultiSend.tsx', '../src/chat/MultiSend.tsx', 'src\\chat\\MultiSend.tsx']) {
  fixture('path-' + count, base() + '\n' + local, ['R1: локальный путь']);
}
fixture('header', '# Фича\n\n**Дата:** 2026-12-04 · **Статус:** Draft\n**Материалы:** tmp/a.md\n**Основа:** исходный PRD\n\n' + base() + '\n## Журнал изменений\n- Правка',
  ['R1: служебная строка шапки', 'R1: локальный путь', 'R1: строка «Основа»', 'R1: журнал изменений']);
fixture('sources', base() + '\nИсточник: [данные](https://example.org/reports/data.csv), 04.12.2026.\nПравило: [PRODUCT-663](https://example.org/browse/PRODUCT-663).', [], ['R1:', 'R10:']);
const diagram = '![Схема процесса](.excalidraw/flow.png)';
fixture('diagram-section4', base().replace('## 4. Раздел', `## 4. Раздел\n${diagram}`), [], ['R1:']);
fixture('diagram-other-section', base() + '\n' + diagram, ['R1: локальный путь']);
fixture('diagram-with-path', base().replace('## 4. Раздел', `## 4. Раздел\n${diagram} src/chat/MultiSend.tsx`), ['R1: локальный путь']);
const ui = 'Отправить сообщение выбранным продавцам сейчас';
const withUi = base().replace('## 3. Раздел', `## 3. Раздел\n\nКнопка «${ui}».`).replace('## 6. Раздел', `## 6. Раздел\n\nКнопка «${ui}».`) + `\n## Приложение. Текст\n| Элемент | Текст |\n|---|---|\n| Кнопка | ${ui} |`;
assert.equal(dups.analyze(withUi).between.length, 0);
const repeated = 'Сверка прав доступа перед отправкой заявки';
const html = { screens: [{ id: 'form', points: [repeated] }] };
const repeatedPrd = base().replace('## 3. Раздел', `## 3. Раздел\n«${repeated}».`);
const appendix = (element, text) => `\n## Приложение. Текст\n| Элемент | Состояние | Текст |\n|---|---|---|\n| ${element} | Обычно | ${text} |`;
assert.equal(dups.analyze(repeatedPrd, html).html.length, 1);
assert.equal(dups.analyze(repeatedPrd + appendix(repeated, 'Отправить'), html).html.length, 1);
assert.equal(dups.analyze(repeatedPrd + appendix('Кнопка', repeated), html).html.length, 0);
assert.equal(dups.analyze(repeatedPrd + appendix('Кнопка', `${repeated} сейчас`), html).html.length, 1);
count += 4;
const misleadingRow = `\n## Приложение. Текст\n| Элемент | Текст |\n|---|---|\n| Текст | Заявка отправлена |\n| ${repeated} | Отправить |`;
assert.equal(dups.analyze(repeatedPrd + misleadingRow, html).html.length, 1);
const noSeparator = `\n## Приложение. Текст\n| Элемент | Текст |\n| Кнопка | ${repeated} |`;
assert.equal(dups.analyze(repeatedPrd + noSeparator, html).html.length, 1);
count += 2;
const rule = 'Система сохраняет выбранные объявления после повторного открытия формы';
assert.ok(dups.analyze(base().replace('## 3. Раздел', `## 3. Раздел\n${rule}`).replace('## 6. Раздел', `## 6. Раздел\n${rule}`)).between.length > 0);
count += 2;
const seeded = run(path.join(__dirname, 'seeded/multisend_seeded.md'), 'seeded');
assert.ok(seeded.stdout.split('\n').some((line) => line.includes('R1: локальный путь, строка 26:') && line.includes('src/chat/MultiSend.tsx')));
const real = run(path.resolve('tmp/critic_backtest/in/promo50/PRD.md'), 'real-promo50');
assert.ok(real.stdout.includes('R1: строка «Основа»'));
count += 2;
console.log(`T09: ${count} проверок, ошибок 0; отчёты: ${out}`);
