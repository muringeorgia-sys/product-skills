// ds-test:screen
// 09-screen-check.js · экран из компонентов DS (прототип или макет) · только чтение.
// Запускать на первом собранном экране до тиражирования; рядом — эталон (релизный экран) для сравнения.
// Ловит: отвязанные от экземпляра кадры (detachedInfo), ручные копии компонентов (кадр с именем компонента DS,
// но не экземпляр), локальные экземпляры вместо библиотечных, заливки без переменной и текст без стиля вне экземпляров.
// ok=false → не тиражировать: сначала заменить detached / manualCopies / newLocal на экземпляры DS.
const SCREEN_IDS = [''];
const REF_ID = '';  // эталонный экран; '' — локальные экземпляры только предупреждением
const DS_NAME_RE = /topbar|top bar|header|navbar|nav bar|tab ?bar|bottom ?bar|button|кнопк|card|карточк|chip|badge|tag|input|field|toggle|switch|checkbox|radio|tabs?\b|segment|banner|toast|snackbar|modal|sheet|dialog|list ?item|cell/i;
// DS_NAME_RE — подставь имена компонентов DS продукта (из реестра КОМПОНЕНТЫ.md)

async function scan(id) {
  const root = await figma.getNodeByIdAsync(id);
  if (!root) return { id, error: 'узел не найден' };
  let pg = root; while (pg.type !== 'PAGE') pg = pg.parent;
  if (figma.currentPage !== pg) await figma.setCurrentPageAsync(pg); // экраны и эталон держи на одной странице
  const r = { id, name: root.name, instances: { library: 0, local: 0 }, localNames: new Set(), detached: [], manualCopies: [], unboundFill: 0, textNoStyle: 0, dsUsed: new Set() };
  const inInstance = n => { for (let p = n.parent; p && p !== root; p = p.parent) if (p.type === 'INSTANCE') return true; return false; };
  for (const n of root.findAll(() => true)) {
    if (n.visible === false) continue;
    const nested = inInstance(n);
    if (n.type === 'INSTANCE') {
      if (nested) continue;
      const mc = await n.getMainComponentAsync();
      if (!mc) { r.instances.local++; continue; }
      const set = mc.parent && mc.parent.type === 'COMPONENT_SET' ? mc.parent.name : mc.name;
      if (mc.remote) { r.instances.library++; r.dsUsed.add(set); } else { r.instances.local++; r.localNames.add(set); }
      continue;
    }
    if (nested) continue;
    if ((n.type === 'FRAME' || n.type === 'GROUP') && n.detachedInfo) r.detached.push(n.name + ' (' + n.id + ')');
    else if ((n.type === 'FRAME' || n.type === 'GROUP') && DS_NAME_RE.test(n.name) && n.children && n.children.length) r.manualCopies.push(n.name + ' (' + n.id + ')');
    if (Array.isArray(n.fills) && n.type !== 'VECTOR' && n.type !== 'BOOLEAN_OPERATION')
      for (const p of n.fills) if (p.type === 'SOLID' && p.visible !== false && !(p.boundVariables && p.boundVariables.color)) { r.unboundFill++; break; }
    if (n.type === 'TEXT' && !n.textStyleId) r.textNoStyle++;
  }
  const lim = a => a.slice(0, 5);
  return { id: r.id, name: r.name, instances: r.instances, dsUsed: [...r.dsUsed].slice(0, 15), localComponents: [...r.localNames].slice(0, 5),
    detached: { n: r.detached.length, ex: lim(r.detached) }, manualCopies: { n: r.manualCopies.length, ex: lim(r.manualCopies) },
    unboundFill: r.unboundFill, textNoStyle: r.textNoStyle };
}
const screens = []; for (const id of SCREEN_IDS) if (id) screens.push(await scan(id));
const ref = REF_ID ? await scan(REF_ID) : null;
const refLocal = new Set(ref && !ref.error ? ref.localComponents : []);
for (const s of screens) if (!s.error) s.newLocal = s.localComponents.filter(n => !refLocal.has(n));
const bad = s => s.error || s.detached.n > 0 || s.manualCopies.n > 0 || (ref && s.newLocal.length > 0);
const ok = screens.length > 0 && !screens.some(bad);
const warn = !ref && screens.some(s => !s.error && s.instances.local > 0) ? 'локальные экземпляры без эталона: передай REF_ID для сверки' : '';
return { tool: 'ds-test:screen', ok, warn, screens, ref, note: 'unboundFill и textNoStyle сверь с эталоном: у релизных экранов они тоже бывают' };
