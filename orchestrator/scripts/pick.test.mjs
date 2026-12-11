import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, readdirSync, rmSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pick, plan, loadUsage, formatReset, estimateFromLogs, normValue, setBlock, clearBlock, loadBlocks } from './pick.mjs';
// Тесты не ходят в живой Usage 4 и не пишут в настоящую папку состояния: CLI только с --usage-file, loadUsage — с read и stateDir.
const fixture = name => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'));
const fixturePath = name => fileURLToPath(new URL(`fixtures/${name}.json`, import.meta.url));
const config = () => JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const now = Date.parse('2026-12-06T13:00:00Z');
const options = { now };
const now8 = Date.parse('2026-12-08T07:20:00Z'); // ultra-2026-12-08: темп недели Claude 54,96%, Personal 54,07%
const o8 = { now: now8 };
const provider = (u,id) => u.providers.find(p=>p.id===id);
const window = (u,id,kind) => provider(u,id).windows.find(w=>w.kind===kind);
const cli = (...args) => spawnSync(process.execPath,[fileURLToPath(new URL('./pick.mjs',import.meta.url)),...args],{encoding:'utf8'});
const tmpRoot = mkdtempSync(join(tmpdir(), 'pick-test-'));
process.on('exit', () => { try { rmSync(tmpRoot, { recursive: true, force: true }); } catch {} });
const tmpState = () => mkdtempSync(join(tmpRoot, 's-'));
const iso = ms => new Date(ms).toISOString();
const failRead = () => { throw new Error('ETIMEDOUT: таймаут bb plugin rpc'); };

// ---------- старые случаи под новые цепочки ----------
test('Claude 5 ч 95%: оркестратор переходит на Personal review',()=>{
 const r=pick('orchestrator',fixture('max-five-hour'),options);assert.equal(r.provider,'acp-codex-personal');assert.equal(r.profile,'review');assert.match(r.reason,/95%/);
});
test('Claude неделя 97%: оркестратор переходит на Personal, Fable 0% не подменяет неделю',()=>{
 const r=pick('orchestrator',fixture('max-weekly'),options);assert.equal(r.provider,'acp-codex-personal');assert.match(r.reason,/97%/);
});
test('Claude 5 ч 95%: code переходит на Personal worker',()=>{
 const r=pick('code',fixture('max-five-hour'),options);assert.equal(r.provider,'acp-codex-personal');assert.equal(r.profile,'worker');assert.equal(r.model,'gpt-6.1-sol');
});
test('Claude и Personal исчерпаны, Enterprise overdrawn: code ждёт, hard уходит на Claude API с лимитом',()=>{
 const r=pick('code',fixture('enterprise-overdrawn'),options);assert.equal(r.waiting,true);assert.match(r.reasons.join(' '),/overdrawn/);
 const h=pick('hard',fixture('enterprise-overdrawn'),options);assert.equal(h.provider,'acp-claude-api');assert.equal(h.model,'opus');assert.equal(h.maxUsdPerTicket,15);
});
test('сохранённый реальный Usage 4 06.12: code на Claude Ultra sonnet',()=>{
 const u=fixture('usage-real-2026-12-06');const r=pick('code',u,{now:Date.parse(u.at)});assert.equal(r.provider,'claude-code');assert.equal(r.model,'claude-sonnet-5-5');assert.equal(r.reasoning,'medium');assert.equal(r.profile,'worker');
});
test('нет данных: ждать, процент не заменяется нулём',()=>{
 const u=fixture('max-five-hour');delete window(u,'acp-codex-personal','five-hour').usedPercent;provider(u,'acp-claude-api').windows[0].usedPercent=80;
 const r=pick('review',u,options);assert.equal(r.waiting,true);assert.match(r.reasons[0],/нет окна/);assert.ok(r.nextReset);
 assert.equal(pick('code',{providers:[]},options).nextReset,null);
});
test('недельный темп 50%: Claude worker до 65%, Personal worker до 50%',()=>{
 const u=fixture('personal-five-hour');window(u,'acp-codex-personal','five-hour').usedPercent=0;
 window(u,'claude-code','weekly').usedPercent=65;assert.equal(pick('code',u,options).provider,'claude-code');
 window(u,'claude-code','weekly').usedPercent=65.01;window(u,'acp-codex-personal','weekly').usedPercent=50;
 assert.equal(pick('code',u,options).provider,'acp-codex-personal');
 window(u,'acp-codex-personal','weekly').usedPercent=50.01;assert.equal(pick('code',u,options).provider,'codex');
});
test('точные пороги: 75 Claude worker, 70 Personal worker, 80 месяц API закрывают пул; день не ограничен',()=>{
 const u=fixture('personal-five-hour');window(u,'claude-code','five-hour').usedPercent=75;window(u,'acp-codex-personal','five-hour').usedPercent=70;
 assert.equal(pick('code',u,options).provider,'codex');
 const api=provider(u,'acp-claude-api');api.windows[0].usedPercent=80;assert.equal(pick('pngCheck',u,options).waiting,true);
 api.windows[0].usedPercent=0;api.windows[1].usedPercent=10;assert.equal(pick('pngCheck',u,options).provider,'acp-claude-api');
});
test('выключенный пул и некорректный resetsAt недоступны',()=>{
 const u=fixture('max-five-hour');provider(u,'acp-codex-personal').enabled=false;assert.equal(pick('code',u,options).provider,'codex');
 provider(u,'acp-codex-personal').enabled=true;window(u,'acp-codex-personal','weekly').resetsAt='bad';assert.equal(pick('code',u,options).provider,'codex');
});
test('--skip и waiting CLI: JSON, код 2, ближайший сброс',()=>{
 const r=cli('code','--json','--usage-file',fixturePath('enterprise-overdrawn'),'--skip','acp-claude-api','--now',iso(now));assert.equal(r.status,2);const j=JSON.parse(r.stdout);assert.equal(j.waiting,true);assert.equal(j.nextReset,'2026-12-06T18:00:00.000Z');
 const selected=pick('code',fixture('personal-five-hour'),{now,skip:['claude-code']});assert.equal(selected.provider,'codex');
});
test('конфиг: routes = первый шаг цепочки, 8 параллельно, пул API не тронут',()=>{
 const c=config();assert.ok(c.routes);
 for(const [role,route] of Object.entries(c.routes)) for(const k of ['provider','model','reasoning','profile']) assert.equal(route[k],c.chains[role][0][k],`${role}.${k}`);
 for(const role of Object.keys(c.chains)) assert.ok(c.routes[role],`routes.${role}`);
 assert.equal(c.maxParallelWorkers,8);
 assert.deepEqual(c.pools['acp-claude-api'],{monthLt:80,dayLt:100,requireNotOverdrawn:true,_note:c.pools['acp-claude-api']._note});
 assert.equal(c.reviewOverflow.provider,'codex');assert.equal(c.reviewOverflow.maxRounds,5);
 for(const role of ['code','text','routine','bulk','review','reviewPrd','arena']) assert.ok(!c.chains[role].some(s=>s.provider==='acp-claude-api'),role);
 for(const [role,chain] of Object.entries(c.chains)) for(const s of chain) if(c.pools[s.provider]?.profiles) assert.ok(c.pools[s.provider].profiles[s.profile||'worker'],`${role}: профиль ${s.profile}`);
});
test('конец недели: Personal и Claude worker 96–100% закрыты за 12 ч до сброса',()=>{
 for(const percent of [96,97,98,99,100]) {
  const u=fixture('personal-five-hour');
  for(const id of ['claude-code','acp-codex-personal']) {
   window(u,id,'five-hour').usedPercent=0;window(u,id,'weekly').usedPercent=percent;window(u,id,'weekly').resetsAt=iso(now+12*3600000);
  }
  assert.equal(pick('code',u,options).provider,'codex',`weekly ${percent}%`);
 }
});
test('потолки включительны: Claude worker 90%, Personal worker 95%; orchestrator до 95%',()=>{
 const u=fixture('personal-five-hour');
 for(const id of ['claude-code','acp-codex-personal']) { window(u,id,'five-hour').usedPercent=0;window(u,id,'weekly').resetsAt=iso(now+2*3600000); }
 window(u,'claude-code','weekly').usedPercent=90;assert.equal(pick('code',u,options).provider,'claude-code');
 window(u,'claude-code','weekly').usedPercent=90.01;window(u,'acp-codex-personal','weekly').usedPercent=95;
 assert.equal(pick('code',u,options).provider,'acp-codex-personal');
 window(u,'acp-codex-personal','weekly').usedPercent=95.01;assert.equal(pick('code',u,options).provider,'codex');
 window(u,'claude-code','weekly').usedPercent=94.99;assert.equal(pick('orchestrator',u,options).provider,'claude-code');
 window(u,'claude-code','weekly').usedPercent=95;assert.notEqual(pick('orchestrator',u,options).provider,'claude-code');
});
test('nextReset: открытые окна не влияют, учитывается только блокирующая неделя',()=>{
 const u=fixture('max-weekly');window(u,'claude-code','five-hour').resetsAt=iso(now+2*3600000);
 const weekly=window(u,'claude-code','weekly').resetsAt;
 const r=pick('orchestrator',u,{now,skip:['acp-codex-personal','acp-claude-api']});
 assert.equal(r.waiting,true);assert.equal(r.nextReset,iso(Date.parse(weekly)));
});
test('nextReset: минимальный из блокирующих сбросов, включая пять часов',()=>{
 const u=fixture('max-weekly');window(u,'claude-code','five-hour').usedPercent=95;window(u,'claude-code','five-hour').resetsAt=iso(now+2*3600000);
 const r=pick('orchestrator',u,{now,skip:['acp-codex-personal','acp-claude-api']});
 assert.equal(r.nextReset,iso(now+2*3600000));
});
test('CLI --now: дата процесса не влияет на fixtures; неверный ISO отклонён',()=>{
 const r=cli('orchestrator','--json','--usage-file',fixturePath('max-weekly'),'--skip','acp-codex-personal,acp-claude-api','--now',iso(now));
 assert.equal(r.status,2);assert.equal(JSON.parse(r.stdout).nextReset,iso(Date.parse(fixture('max-weekly').providers[0].windows[1].resetsAt)));
 assert.equal(cli('code','--now','bad').status,1);
});
test('UTF-8: comment и notes без вопросительных знаков',()=>{
 const raw=readFileSync(new URL('../config.json',import.meta.url),'utf8');const c=JSON.parse(raw);
 assert.ok(!raw.includes('?'));assert.match(c._comment,/пороги доступности/);assert.match(c._comment,/pick.mjs/);
 assert.equal(c.chains.orchestrator[1].note,'Новый тред через handoff; только при недельном лимите Ultra (≥ 95%); при 5-часовом — короткие ответы и ждать сброса');
 assert.equal(c.routes.arena.use,'арена против ревьюера');assert.ok(!/\bMax\b/.test(c._comment));
 assert.equal(c.chains.orchestrator[2].note,'Мост до 1 часа');
 assert.equal(c.chains.claude[1].note,'Задачи с MCP только после проверки T06 providers');
 assert.match(c.reviewOverflow.use,/Круги 6–10/);
 assert.equal(c.chains.review[0].reasoning,'high');
});
for (const [role, effort] of [['review','high'],['reviewPrd','xhigh']]) {
 test(`${role}: Personal review и Claude worker сохраняют ${effort}`,()=>{
  const a=pick(role,fixture('max-five-hour'),options);assert.equal(a.provider,'acp-codex-personal');assert.equal(a.reasoning,effort);assert.equal(a.profile,'review');
  const b=pick(role,fixture('personal-five-hour'),options);assert.equal(b.provider,'claude-code');assert.equal(b.reasoning,effort);assert.equal(b.profile,'worker');
  const c=config();assert.deepEqual(c.reviewRounds,{prd:5,default:2});assert.equal(c.maxReviewRounds,5);
  const r=cli(role,'--json','--usage-file',fixturePath('max-five-hour'),'--now',iso(now));assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).reasoning,effort);
 });
}

// ---------- новые пороги и профили (spec 1–2) ----------
test('Claude worker: 5 ч 74% доступен, 75% — переход на Personal',()=>{
 const u=fixture('ultra-2026-12-08');
 window(u,'claude-code','five-hour').usedPercent=74;assert.equal(pick('code',u,o8).provider,'claude-code');
 window(u,'claude-code','five-hour').usedPercent=75;const r=pick('code',u,o8);assert.equal(r.provider,'acp-codex-personal');assert.match(r.reason,/75% ≥ 75\.00%/);
});
test('Personal при одной неделе 60%: worker закрыт (темп 54%), review открыт (темп + 20)',()=>{
 const u=fixture('ultra-2026-12-08');window(u,'claude-code','five-hour').usedPercent=95;window(u,'acp-codex-personal','weekly').usedPercent=60;
 const code=pick('code',u,o8);assert.equal(code.provider,'codex');assert.match(code.reason,/acp-codex-personal: неделя \/ темп: 60% > 54\.07%/);
 const review=pick('review',u,o8);assert.equal(review.provider,'acp-codex-personal');assert.equal(review.profile,'review');
});
test('профиль fable: окно Fable по темпу + 15; нет окна Fable или перерасход — Opus',()=>{
 const u=fixture('ultra-2026-12-08');
 let r=pick('orchestratorMax',u,o8);assert.equal(r.model,'claude-fable-5-2');assert.equal(r.profile,'fable');assert.match(r.reason,/Fable неделя/);
 const fable=provider(u,'claude-code').windows.find(w=>/fable/i.test(w.label));
 fable.usedPercent=69.9;assert.equal(pick('orchestratorMax',u,o8).model,'claude-fable-5-2');
 fable.usedPercent=70;r=pick('orchestratorMax',u,o8);assert.equal(r.model,'claude-opus-5-5');assert.equal(r.profile,'orchestrator');assert.match(r.reason,/Fable неделя \/ темп: 70% > 69\.96%/);
 provider(u,'claude-code').windows=provider(u,'claude-code').windows.filter(w=>w!==fable);
 assert.equal(pick('orchestratorMax',u,o8).model,'claude-opus-5-5');
 window(u,'claude-code','five-hour').usedPercent=90;assert.equal(pick('orchestratorMax',u,o8).waiting,true);
});
test('reviewCodex: Claude Opus первым, при упоре — Personal review',()=>{
 const u=fixture('ultra-2026-12-08');
 let r=pick('reviewCodex',u,o8);assert.equal(r.provider,'claude-code');assert.equal(r.model,'claude-opus-5-5');assert.equal(r.reasoning,'high');
 window(u,'claude-code','five-hour').usedPercent=80;r=pick('reviewCodex',u,o8);assert.equal(r.provider,'acp-codex-personal');assert.equal(r.profile,'review');
 assert.equal(pick('review',fixture('ultra-2026-12-08'),o8).provider,'acp-codex-personal');
});

// ---------- прогноз волны (spec 3) ----------
test('plan: тикет переходит на второй пул, когда прогноз 5 ч превышает порог',()=>{
 const u=fixture('ultra-2026-12-08');window(u,'claude-code','five-hour').usedPercent=70; // доля Claude 2,4 / 106 = 2,26%
 const r=plan([{role:'code',count:3}],u,o8);
 assert.deepEqual(r.tickets.map(t=>t.provider),['claude-code','claude-code','acp-codex-personal']);
 assert.equal(r.tickets[0].addPercent,2.3);assert.equal(r.tickets[2].addPercent,7);assert.equal(r.tickets[2].profile,'worker');
 assert.equal(r.pools['claude-code'].fiveHourAfter,74.5);assert.equal(r.pools['claude-code'].weeklyAfter,null);
 assert.equal(r.pools['acp-codex-personal'].fiveHourAfter,17);assert.equal(r.pools['acp-codex-personal'].weeklyAfter,21.1);
 assert.equal(r.pools['claude-code'].resetsAt,'08.12 (вт) в 15:10');
 assert.match(r.line,/^Прогноз волны: Claude Ultra 5 ч 70% → 75%, неделя 2% \(ёмкость недели неизвестна\); Codex Personal 5 ч 10% → 17%, неделя 20% → 21%; API 0 \$$/);
});
test('plan: нормы и ёмкость из capacity.json; points 0 — значение по умолчанию; старый замер — предупреждение',()=>{
 const u=fixture('ultra-2026-12-08');
 const capacity={updatedAt:'2026-12-01T00:00:00Z',pools:{'claude-code':{unit:'eq',fiveHour:{value:50000000,points:3,min:0,max:0},weekly:{value:500000000,points:2,min:0,max:0},fableWeekly:null},
  'acp-codex-personal':{unit:'tokens',fiveHour:{value:0,points:0,min:0,max:0},weekly:null}},norms:{code:{'claude-code':{median:5000000,n:4}}}};
 const r=plan([{role:'code',count:1},{role:'text',count:1}],u,{...o8,capacity});
 assert.equal(r.tickets[0].addPercent,10);   // 5 млн / 50 млн
 assert.equal(r.tickets[1].addPercent,4.8);  // норма по умолчанию 2,4 млн / 50 млн
 assert.equal(r.pools['claude-code'].weeklyAfter,3.5); // 2 + (5 + 2,4) / 500 × 100
 assert.ok(r.warnings.some(w=>/старше 48 ч/.test(w)));assert.ok(r.warnings.some(w=>/до смены тарифа/.test(w)));
});
test('plan: девятый тикет уходит в deferred (CLI, код 0)',()=>{
 const r=cli('plan','code:9','--json','--usage-file',fixturePath('ultra-2026-12-08'),'--now',iso(now8));
 assert.equal(r.status,0,r.stderr);const j=JSON.parse(r.stdout);
 assert.equal(j.tickets.length,8);assert.deepEqual(j.deferred,[{n:9,role:'code'}]);assert.deepEqual(j.waiting,[]);
 assert.deepEqual(Object.keys(j.tickets[0]).sort(),['addPercent','model','n','normSource','profile','provider','reasoning','role']);
 assert.equal(j.tickets[0].normSource,'default');
 assert.match(j.line,/отложено 1/);
});
test('plan: ни одного тикета — код 2, сброс в формате Бишкека; ошибка аргументов — код 1',()=>{
 const r=cli('plan','code:2','--json','--usage-file',fixturePath('enterprise-overdrawn'),'--now',iso(now));
 assert.equal(r.status,2);const j=JSON.parse(r.stdout);assert.equal(j.tickets.length,0);assert.equal(j.waiting.length,2);assert.equal(j.waiting[0].nextReset,'07.12 (пн) в 00:00');
 assert.equal(cli('plan','nope:2','--usage-file',fixturePath('ultra-2026-12-08')).status,1);
 assert.equal(cli('plan','code:0','--usage-file',fixturePath('ultra-2026-12-08')).status,1);
 assert.equal(cli('plan','--json').status,1);
});
test('plan: тикеты на Claude API показывают потолок расхода в line',()=>{
 const u=fixture('enterprise-overdrawn');
 const r=plan([{role:'hard',count:2}],u,options);assert.equal(r.tickets.length,2);assert.equal(r.tickets[0].profile,null);assert.equal(r.tickets[0].addPercent,null);
 assert.match(r.line,/API до 30 \$ \(тикетов 2\)/);
});
test('formatReset: Asia/Bishkek, день недели',()=>{
 assert.equal(formatReset('2026-12-08T09:10:00Z'),'08.12 (вт) в 15:10');
 assert.equal(formatReset('2026-12-31T18:00:00Z'),'01.01 (пт) в 00:00');
 assert.equal(formatReset('bad'),null);
});

// ---------- надёжное чтение (spec 4) ----------
function writeSnapshot(dir, savedAt, u = fixture('ultra-2026-12-08')) {
 writeFileSync(join(dir,'usage-last.json'),JSON.stringify({savedAt:iso(savedAt),at:u.at,providers:u.providers.map(({id,enabled,stale,dataAt,windows})=>({id,enabled,stale:stale===true,dataAt:dataAt??iso(savedAt),windows}))}));
}
test('чтение упало, снимок 5 мин: выбор по снимку, в reason «снимок 5 мин»',()=>{
 const dir=tmpState();writeSnapshot(dir,now8-5*60000);
 const {usage,notes}=loadUsage({now:now8,stateDir:dir,read:failRead});
 assert.match(notes[0],/снимок 5 мин/);
 const r=pick('code',usage,o8);assert.equal(r.provider,'claude-code');assert.match(r.reason,/снимок 5 мин/);
});
test('чтение упало, снимок 16 мин: остальные пулы закрыты, Claude Ultra — по оценке логов; снимок 1441 мин — ошибка',()=>{
 const dir=tmpState();writeSnapshot(dir,now8-16*60000);
 const {usage,notes}=loadUsage({now:now8,stateDir:dir,read:failRead});
 assert.match(notes[0],/снимок 16 мин старше 15 мин, Claude Ultra — по снимку и логам/);
 const est=estimateFromLogs(usage,{now:now8,claudeRoot:tmpState()});
 const r=pick('review',est,o8);assert.equal(r.provider,'claude-code');assert.match(r.reason,/acp-codex-personal: снимок 16 мин старше 15 мин/);assert.ok(r.reason.includes('оценка по логам: 12,5% + 0 п.п. за 16 мин'),r.reason);
 const mid=tmpState();writeSnapshot(mid,now8-181*60000); // 3 ч 1 мин: Claude Ultra ещё по снимку и логам
 assert.match(loadUsage({now:now8,stateDir:mid,read:failRead}).notes[0],/снимок 181 мин старше 15 мин, Claude Ultra — по снимку и логам/);
 const old=tmpState();writeSnapshot(old,now8-1441*60000);
 assert.throws(()=>loadUsage({now:now8,stateDir:old,read:failRead}),/Usage 4 недоступен: ETIMEDOUT.*снимок 1441 мин старше 15 мин/);
 assert.throws(()=>loadUsage({now:now8,stateDir:tmpState(),read:()=>'не JSON'}),/снимка нет/);
});
test('пустые windows у Personal и свежий снимок: Personal из снимка, снимок не затирается',()=>{
 const dir=tmpState();writeSnapshot(dir,now8-3*60000);
 const live=fixture('personal-empty-windows-2026-12-08');
 const {usage,notes}=loadUsage({now:now8,stateDir:dir,read:()=>live});
 assert.match(notes.join(' '),/acp-codex-personal: нет окон в ответе Usage 4, снимок 3 мин/);
 const r=pick('review',usage,o8);assert.equal(r.provider,'acp-codex-personal');assert.match(r.reason,/снимок 3 мин/);
 const saved=JSON.parse(readFileSync(join(dir,'usage-last.json'),'utf8'));
 assert.equal(saved.savedAt,iso(now8));assert.equal(provider(saved,'acp-codex-personal').windows.length,2);
 for(const p of saved.providers) assert.deepEqual(Object.keys(p).sort(),['dataAt','enabled','id','stale','windows']);
 // Через 20 минут перенесённые данные Personal устарели — пул снова недоступен.
 const later=loadUsage({now:now8+20*60000,stateDir:dir,read:()=>live});
 assert.equal(pick('review',later.usage,{now:now8+20*60000}).provider,'claude-code');
});
test('пустые windows без снимка: Personal недоступен как раньше',()=>{
 const {usage}=loadUsage({now:now8,stateDir:tmpState(),read:()=>fixture('personal-empty-windows-2026-12-08')});
 const r=pick('review',usage,o8);assert.equal(r.provider,'claude-code');assert.match(r.reason,/acp-codex-personal: .*нет окна/);
});
test('stale: true — dataAt 6 мин принимается, 20 мин — нет',()=>{
 const u=fixture('ultra-2026-12-08');const p=provider(u,'claude-code');p.stale=true;
 p.dataAt=iso(now8-6*60000);let r=pick('code',u,o8);assert.equal(r.provider,'claude-code');assert.match(r.reason,/данные 6 мин/);
 p.dataAt=iso(now8-20*60000);r=pick('code',u,o8);assert.equal(r.provider,'acp-codex-personal');assert.match(r.reason,/claude-code: данные Usage 4 устарели \(20 мин\)/);
});
test('журнал usage-log.jsonl: не чаще раза в 10 минут, хранит 30 дней, без имён',()=>{
 const dir=tmpState();const live=fixture('usage-real-2026-12-06');const file=join(dir,'usage-log.jsonl');
 writeFileSync(file,JSON.stringify({at:iso(now8-31*86400000),providers:{}})+'\n');
 loadUsage({now:now8,stateDir:dir,read:()=>live});
 loadUsage({now:now8+5*60000,stateDir:dir,read:()=>live});
 let lines=readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l));
 assert.equal(lines.length,1);assert.equal(lines[0].at,iso(now8));
 assert.deepEqual(Object.keys(lines[0].providers['claude-code'][0]).sort(),['kind','label','resetsAt','usedPercent']);
 assert.ok(!readFileSync(file,'utf8').includes('Codex Personal · Plus'));
 loadUsage({now:now8+11*60000,stateDir:dir,read:()=>live});
 lines=readFileSync(file,'utf8').trim().split('\n');assert.equal(lines.length,2);
});
test('журнал usage-log.jsonl: 9 мин 59 с — не пишет, 10 мин — пишет; 29 дней хранит, 31 день удаляет',()=>{
 const dir=tmpState();const live=fixture('usage-real-2026-12-06');const file=join(dir,'usage-log.jsonl');
 writeFileSync(file,[now8-31*86400000,now8-29*86400000,now8-10*60000+1000].map(t=>JSON.stringify({at:iso(t),providers:{}})).join('\n')+'\n');
 loadUsage({now:now8,stateDir:dir,read:()=>live});
 let ats=readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l).at);
 assert.equal(ats.length,3,'запись через 9 мин 59 с пропущена, файл не тронут');assert.equal(ats[0],iso(now8-31*86400000));
 loadUsage({now:now8+1000,stateDir:dir,read:()=>live}); // ровно 10 мин после последней строки
 ats=readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l).at);
 assert.deepEqual(ats,[iso(now8-29*86400000),iso(now8-10*60000+1000),iso(now8+1000)]);
});
test('--usage-file не читает и не пишет файлы состояния; ошибка записи не роняет выбор',()=>{
 const dir=tmpState();writeSnapshot(dir,now8-1*60000,fixture('max-five-hour'));
 const before=readFileSync(join(dir,'usage-last.json'),'utf8');
 const {usage}=loadUsage({usageFile:fixturePath('ultra-2026-12-08'),now:now8,stateDir:dir,read:failRead});
 assert.equal(pick('code',usage,o8).provider,'claude-code');
 assert.equal(readFileSync(join(dir,'usage-last.json'),'utf8'),before);assert.deepEqual(readdirSync(dir),['usage-last.json']);
 const missing=join(dir,'нет-такой-папки');
 const r=loadUsage({now:now8,stateDir:missing,read:()=>fixture('ultra-2026-12-08')});
 assert.equal(pick('code',r.usage,o8).provider,'claude-code');assert.ok(!existsSync(missing));
});

// ---------- оценка Claude Ultra по логам (доработка 08.12) ----------
// Искусственный лог Claude: input_tokens × вес модели = eq (opus 1, sonnet 0,6).
function claudeLogs(rows) {
 const root=tmpState();const dir=join(root,'C--proj');mkdirSync(dir);const file=join(dir,'s.jsonl');
 writeFileSync(file,rows.map(([t,model,input],i)=>JSON.stringify({type:'assistant',timestamp:iso(t),requestId:'req'+i,message:{id:'msg'+i,model,usage:{input_tokens:input,output_tokens:0}}})).join('\n')+'\n');
 utimesSync(file,new Date(now8),new Date(now8));
 return root;
}
const staleUltra = (dataAtMin, fiveHourResetsAt) => {
 const u=fixture('ultra-2026-12-08');const p=provider(u,'claude-code');p.stale=true;p.dataAt=iso(now8-dataAtMin*60000);
 if(fiveHourResetsAt!==undefined) window(u,'claude-code','five-hour').resetsAt=iso(fiveHourResetsAt);
 return u;
};
test('данные Claude 26 мин и расход в логах: пул открыт, 5 ч вырос на расход / ёмкость',()=>{
 const root=claudeLogs([[now8-40*60000,'claude-opus-5-5',10600000],[now8-20*60000,'claude-opus-5-5',5300000],[now8-10*60000,'claude-sonnet-5-5',1000000]]);
 const u=estimateFromLogs(staleUltra(26),{now:now8,claudeRoot:root}); // 12% → 12,5 (середина целого процента) + (5,3 + 0,6) млн / 106 млн = 5,57 п.п.; запись до dataAt не считается
 assert.equal(window(u,'claude-code','five-hour').usedPercent,18.07);assert.equal(window(u,'claude-code','weekly').usedPercent,2);
 const r=pick('code',u,o8);assert.equal(r.provider,'claude-code');assert.ok(r.reason.includes('оценка по логам: 12,5% + 5,6 п.п. за 26 мин; 5 ч: 18.07% < 75.00%'),r.reason);
 const cap={updatedAt:iso(now8),pools:{'claude-code':{unit:'eq',fiveHour:null,weekly:{value:590000000,points:1,min:0,max:0},fableWeekly:null}}};
 const w=estimateFromLogs(staleUltra(26),{now:now8,claudeRoot:root,capacity:cap});
 assert.equal(window(w,'claude-code','weekly').usedPercent,3.5);assert.equal(window(w,'claude-code','five-hour').usedPercent,18.07);
 const big=estimateFromLogs(staleUltra(26),{now:now8,claudeRoot:claudeLogs([[now8-5*60000,'claude-opus-5-5',70000000]])});
 assert.equal(pick('code',big,o8).provider,'acp-codex-personal');
});
test('сброс 5 ч прошёл: оценка только от расхода после сброса',()=>{
 const root=claudeLogs([[now8-30*60000,'claude-opus-5-5',5300000],[now8-5*60000,'claude-opus-5-5',2120000]]);
 const u=estimateFromLogs(staleUltra(60,now8-10*60000),{now:now8,claudeRoot:root});
 // новое окно — с первой записи после сброса (now−5 мин), конец через 5 ч
 assert.equal(window(u,'claude-code','five-hour').usedPercent,2);assert.equal(window(u,'claude-code','five-hour').resetsAt,iso(now8-5*60000+5*3600000));
 const r=pick('code',u,o8);assert.equal(r.provider,'claude-code');assert.ok(r.reason.includes('сброс 5 ч прошёл, окно с 13:15: 0% + 2 п.п. за 5 мин'),r.reason);
 // после сброса записей нет — 0%, конца окна нет
 const none=estimateFromLogs(staleUltra(60,now8-3*60000),{now:now8,claudeRoot:root});
 assert.equal(window(none,'claude-code','five-hour').usedPercent,0);assert.equal(window(none,'claude-code','five-hour').resetsAt,null);
 assert.ok(provider(none,'claude-code').estimate.text.includes('после него расхода в логах нет: 0%'));
});
test('окно 5 ч цепочкой: несколько окон после сброса, считается только текущее',()=>{
 // сброс 11 ч назад; записи: −10 ч (окно 1: −10…−5 ч), −4 ч 30 мин (окно 2: −4:30…+0:30 — текущее), −1 ч
 const reset=now8-11*3600000;
 const root=claudeLogs([[reset-30*60000,'claude-opus-5-5',50000000],[now8-10*3600000,'claude-opus-5-5',30000000],[now8-6*3600000,'claude-opus-5-5',20000000],
  [now8-270*60000,'claude-opus-5-5',5300000],[now8-60*60000,'claude-opus-5-5',5300000]]);
 const u=estimateFromLogs(staleUltra(12*60,reset),{now:now8,claudeRoot:root});
 const w=window(u,'claude-code','five-hour');
 assert.equal(w.usedPercent,10);assert.equal(w.resetsAt,iso(now8-270*60000+5*3600000)); // (5,3 + 5,3) / 106
 assert.equal(provider(u,'claude-code').estimate.login,true);
});
test('данные Claude 181 мин: пул открыт, в reason и warnings «проверь вход Claude в bb»; старше 1440 мин — закрыт',()=>{
 const root=claudeLogs([[now8-5*60000,'claude-opus-5-5',1060000]]);
 const u=estimateFromLogs(staleUltra(181),{now:now8,claudeRoot:root});
 const r=pick('code',u,o8);assert.equal(r.provider,'claude-code');assert.ok(r.reason.includes('данным 181 мин — проверь вход Claude в bb'),r.reason);
 const p=plan([{role:'code',count:1}],u,o8);assert.equal(p.tickets[0].provider,'claude-code');
 assert.ok(p.warnings.includes('Claude Ultra: данным Usage 4 181 мин — проверь вход Claude в bb'),p.warnings.join(' | '));
 const short=estimateFromLogs(staleUltra(179),{now:now8,claudeRoot:root});
 assert.ok(!pick('code',short,o8).reason.includes('проверь вход'));assert.ok(!plan([{role:'code',count:1}],short,o8).warnings.some(x=>/проверь вход/.test(x)));
 const old=estimateFromLogs(staleUltra(1441),{now:now8,claudeRoot:root});
 assert.equal(provider(old,'claude-code').estimate,undefined);
 const c=pick('code',old,o8);assert.equal(c.provider,'acp-codex-personal');assert.ok(c.reason.includes('claude-code: данные Usage 4 устарели (1441 мин): проверь вход Claude в bb'),c.reason);
 const fresh=staleUltra(10);assert.equal(estimateFromLogs(fresh,{now:now8,claudeRoot:root}),fresh);
});
test('plan: норма role → model → default, normSource в тикете',()=>{
 const u=fixture('ultra-2026-12-08');
 const capacity={updatedAt:iso(now8),pools:{},norms:{hard:{'claude-code':{median:5300000,n:5}}},
  normsByModel:{'claude-code':{sonnet:{median:1060000,n:3}},'acp-codex-personal':{'gpt-6.2-sol':{median:4300000,n:3}}}};
 const r=plan([{role:'hard',count:1},{role:'code',count:1},{role:'pngCheck',count:1},{role:'review',count:1}],u,{...o8,capacity});
 assert.deepEqual(r.tickets.map(t=>[t.role,t.normSource,t.addPercent]),[['hard','role',5],['code','model',1],['pngCheck','default',2.3],['review','model',10]]);
 assert.equal(normValue(null,'code','codex','gpt-6.1-sol').source,null);
});
// ---------- ручная блокировка пула (п. 9) ----------
test('блокировка: действует, истекла, unblock, битый файл; --usage-file без --state-dir её не читает',()=>{
 const dir=tmpState();const u=fixture('ultra-2026-12-08');
 setBlock(dir,'claude-code',{minutes:60,reason:'лимит расходов аккаунта',now:now8});
 const blocked={...u,blocked:loadBlocks(dir)};
 let r=pick('code',blocked,o8);assert.equal(r.provider,'acp-codex-personal');
 assert.ok(r.reason.includes('claude-code: заблокирован до 08.12 (вт) в 14:20: лимит расходов аккаунта'),r.reason);
 const w=pick('reviewCodex',{...blocked,providers:blocked.providers.map(p=>p.id==='acp-codex-personal'?{...p,enabled:false}:p)},o8);
 assert.equal(w.waiting,true);assert.equal(w.nextReset,iso(now8+3600000));
 assert.equal(plan([{role:'code',count:1}],blocked,o8).tickets[0].provider,'acp-codex-personal');
 assert.equal(pick('code',blocked,{now:now8+61*60000}).provider,'claude-code'); // истекла
 clearBlock(dir,'claude-code');assert.deepEqual(loadBlocks(dir),{});
 assert.equal(pick('code',{...u,blocked:loadBlocks(dir)},o8).provider,'claude-code');
 writeFileSync(join(dir,'blocked.json'),'{битый');assert.deepEqual(loadBlocks(dir),{});
 // CLI: block / unblock в --state-dir; --usage-file без --state-dir блок не видит
 let c=cli('block','claude-code','--minutes','30','--reason','тест','--state-dir',dir,'--now',iso(now8));assert.equal(c.status,0,c.stderr);
 assert.equal(JSON.parse(c.stdout).until,iso(now8+30*60000));
 assert.equal(JSON.parse(cli('code','--json','--usage-file',fixturePath('ultra-2026-12-08'),'--now',iso(now8)).stdout).provider,'claude-code');
 c=cli('code','--json','--usage-file',fixturePath('ultra-2026-12-08'),'--state-dir',dir,'--now',iso(now8));assert.equal(JSON.parse(c.stdout).provider,'acp-codex-personal');
 c=cli('unblock','claude-code','--state-dir',dir);assert.equal(c.status,0);assert.equal(JSON.parse(c.stdout).wasBlocked,true);
 assert.equal(JSON.parse(cli('code','--json','--usage-file',fixturePath('ultra-2026-12-08'),'--state-dir',dir,'--now',iso(now8)).stdout).provider,'claude-code');
 assert.equal(cli('block','nope','--state-dir',dir).status,1);assert.equal(cli('block','claude-code','--minutes','0','--state-dir',dir).status,1);
});
// ---------- tick.mjs (п. 5) ----------
test('tick.mjs: успех — без вывода, код 0; калибровка только при старом capacity.json; сбой — строка в stderr, код 1',()=>{
 const dir=tmpState();const calls=join(dir,'calls.log');
 const fake=(name,code)=>{const f=join(dir,name);writeFileSync(f,`import{appendFileSync}from'node:fs';appendFileSync(${JSON.stringify(calls)},'${name}\\n');process.exit(${code});`);return f;};
 const tick=(env)=>spawnSync(process.execPath,[fileURLToPath(new URL('./tick.mjs',import.meta.url))],{encoding:'utf8',cwd:tmpdir(),env:{...process.env,TICK_STATE_DIR:dir,...env}});
 const log=()=>existsSync(calls)?readFileSync(calls,'utf8').trim().split('\n'):[];
 let r=tick({TICK_PICK:fake('pick.mjs',2),TICK_CALIBRATE:fake('cal.mjs',0)});
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout+r.stderr,'');assert.deepEqual(log(),['pick.mjs','cal.mjs']); // нет capacity.json → калибровка
 writeFileSync(join(dir,'capacity.json'),'{}');rmSync(calls);
 r=tick({TICK_PICK:fake('pick.mjs',0),TICK_CALIBRATE:fake('cal.mjs',0)});assert.equal(r.status,0);assert.deepEqual(log(),['pick.mjs']); // свежий — без калибровки
 const old=new Date(Date.now()-21*3600000);utimesSync(join(dir,'capacity.json'),old,old);rmSync(calls);
 r=tick({TICK_PICK:fake('pick.mjs',0),TICK_CALIBRATE:fake('cal.mjs',1)});
 assert.equal(r.status,1);assert.equal(r.stdout,'');assert.equal(r.stderr.trim().split('\n').length,1);assert.match(r.stderr,/калибровка/);
 r=tick({TICK_PICK:fake('pick.mjs',1),TICK_CALIBRATE:fake('cal.mjs',0)});assert.equal(r.status,1);assert.match(r.stderr,/pick\.mjs/);
});
test('plan с оценкой: предупреждение и пометка «(оценка)» в line',()=>{
 const u=estimateFromLogs(staleUltra(26),{now:now8,claudeRoot:claudeLogs([[now8-20*60000,'claude-opus-5-5',5300000]])});
 const r=plan([{role:'code',count:2}],u,o8);assert.equal(r.tickets[0].provider,'claude-code');
 assert.ok(r.warnings.includes('Claude Ultra: Usage 4 не обновляется 26 мин, занятость оценена по логам; расход вне этого ПК не учтён'));
 assert.ok(r.line.includes('Claude Ultra 5 ч 18% → 22% (оценка), неделя 2%'),r.line);
 const line=plan([{role:'review',count:1}],u,o8).line;assert.ok(line.includes('Claude Ultra 5 ч 18% (оценка), без изменений'),line);
});
test('ревью r1 п. 4: расход позже now не считается',()=>{
 const root=claudeLogs([[now8-20*60000,'claude-opus-5-5',5300000],[now8+10*60000,'claude-opus-5-5',53000000]]);
 const u=estimateFromLogs(staleUltra(26),{now:now8,claudeRoot:root});
 assert.equal(window(u,'claude-code','five-hour').usedPercent,17.5); // 12,5 + 5; запись через 10 мин после now не учтена
});
test('ревью r1 п. 2: ёмкость из калибровки меньше чем по 3 точкам не выше значения по умолчанию',()=>{
 const u=fixture('ultra-2026-12-08');
 const cap=(value,points)=>({updatedAt:iso(now8),pools:{'claude-code':{unit:'eq',fiveHour:{value,points,min:value,max:value},weekly:null,fableWeekly:null}}});
 assert.equal(plan([{role:'code',count:1}],u,{...o8,capacity:cap(113900000,1)}).tickets[0].addPercent,2.3); // min(113,9; 106) = 106 млн
 assert.equal(plan([{role:'code',count:1}],u,{...o8,capacity:cap(120000000,3)}).tickets[0].addPercent,2);  // 3 точки — калибровка
 assert.equal(plan([{role:'code',count:1}],u,{...o8,capacity:cap(80000000,1)}).tickets[0].addPercent,3);   // меньше умолчания — калибровка
});
test('ревью r1 п. 4: CLI с --usage-file не читает логи без --claude-root',()=>{
 const dir=tmpState();const f=join(dir,'stale.json');writeFileSync(f,JSON.stringify(staleUltra(26)));
 const root=claudeLogs([[now8-20*60000,'claude-opus-5-5',5300000]]);
 let r=cli('code','--json','--usage-file',f,'--now',iso(now8));
 assert.equal(r.status,0);let j=JSON.parse(r.stdout);assert.equal(j.provider,'acp-codex-personal');assert.match(j.reason,/claude-code: данные Usage 4 устарели \(26 мин\)/);
 r=cli('code','--json','--usage-file',f,'--claude-root',root,'--now',iso(now8));
 assert.equal(r.status,0,r.stderr);j=JSON.parse(r.stdout);assert.equal(j.provider,'claude-code');assert.ok(j.reason.includes('оценка по логам: 12,5% + 5 п.п. за 26 мин'),j.reason);
 r=cli('plan','code:1','--json','--usage-file',f,'--claude-root',root,'--now',iso(now8));
 assert.equal(r.status,0,r.stderr);assert.ok(JSON.parse(r.stdout).line.includes('(оценка)'));
});
