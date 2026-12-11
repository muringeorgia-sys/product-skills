// ds-test:cleanup
// 07-cleanup.js · после слоя «поведение» · ЗАПИСЬ (удаляет только кадры своего запуска 07-behaviour.js).
// Что делает: на тестовой странице удаляет кадры верхнего уровня с меткой запуска RUN_ID
// (имя __TEST_<RUN_ID>_* или pluginData ds-test-run = RUN_ID). Кадры других запусков и чужие узлы остаются (список kept).
// Страницу, созданную 07 (имя начинается с __TEST), удаляет, только если на ней ничего не осталось.
// RUN_ID = '*' — удалить все __TEST_* на странице: только когда параллельных исполнителей точно нет.
const TEST_PAGE_ID = ''; // page.id из ответа 07-behaviour.js
const RUN_ID = '';       // runId из ответа 07-behaviour.js

if (!RUN_ID) return { tool: 'ds-test:cleanup', error: 'задай RUN_ID из ответа 07-behaviour.js (или "*" — удалить все __TEST_*)' };
const page = TEST_PAGE_ID ? await figma.getNodeByIdAsync(TEST_PAGE_ID) : null;
if (!page || page.type !== 'PAGE') return { tool: 'ds-test:cleanup', error: 'TEST_PAGE_ID не страница: ' + TEST_PAGE_ID };
await figma.setCurrentPageAsync(page);
const mine = n => RUN_ID === '*' ? /^__TEST/.test(n.name)
  : n.name.startsWith('__TEST_' + RUN_ID + '_') || (typeof n.getSharedPluginData === 'function' && n.getSharedPluginData('dstest', 'run') === RUN_ID);
const removed = [];
for (const n of [...page.children]) if (mine(n)) { removed.push(n.id); n.remove(); }
const kept = page.children.map(n => n.name + ' (' + n.id + ')');
const strayLeft = page.findAll(n => mine(n)).length; // вложенные кадры этого запуска
let pageRemoved = false;
if (/^__TEST/.test(page.name) && page.children.length === 0 && figma.root.children.length > 1) {
  const other = figma.root.children.find(p => p !== page);
  await figma.setCurrentPageAsync(other);
  page.remove(); pageRemoved = true;
}
return { tool: 'ds-test:cleanup', runId: RUN_ID, removedNodeIds: removed, pageRemoved, kept: kept.slice(0, 10), strayLeft, ok: removed.length > 0 && strayLeft === 0 };
