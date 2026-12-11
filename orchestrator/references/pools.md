# Пулы, пороги и замены

Решения PO 08.12.2026: исполнитель по умолчанию — Claude Ultra; Codex Personal — независимое ревью и перелив; Codex Enterprise и Claude API — узкие роли и страховка; параллельно до 8 исполнителей.
Основание: `04_outputs/final/Оркестрация-под-Ultra_2026-12-08.md` (проект Mashina.kg). Машинный источник — `config.json → pools, chains, forecast`; при расхождении верен `config.json`.

Claude Ultra — провайдер bb `claude-code`. Темп недели = прошедшие часы недельного окна / 168 × 100.

## Пороги

| Пул | Профиль | 5 ч | Неделя |
|---|---|---|---|
| Claude Ultra | `orchestrator` (корень) | < 90% | < 95% |
| Claude Ultra | `worker` (исполнитель, ревью, арена) | < 75% с учётом прогноза волны | ≤ min(темп + 15 п.п., 90%) |
| Claude Ultra | `fable` (корень на Fable) | < 90% | < 95%; неделя Fable ≤ min(темп + 15 п.п., 95%) |
| Codex Personal | `review` (ревью, корень-замена) | < 90% | ≤ min(темп + 20 п.п., 95%) |
| Codex Personal | `worker` (перелив) | < 70% | ≤ min(темп, 95%) |
| Codex Enterprise | — | остаток нормы дня с переносом > 0 (норма 17,7 млн токенов ≈ 5 $/день) | — |
| Claude API | — | окно «Месяц» < 80% бюджета Usage 4 и остаток нормы дня с переносом > 0 (80 $ / дней месяца, в декабре ≈ 2,58 $) | — |

Шаг цепочки без `profile` берёт `worker`. Разовый прогон Claude API по ОК PO — исключение в Usage 4 (`claudeApiNormExceptions`, README плагина). Opus API в `hard` и `claudeOpus` — до 15 $ на тикет без вопроса PO, в пределах бюджета.

## Цепочки

Первый доступный шаг слева направо. Формат: пул · модель · уровень · профиль.

| Роль | Когда | 1 | 2 | 3 |
|---|---|---|---|---|
| `orchestrator` | корень | Ultra · Opus 5.5 · medium · orchestrator | Personal · gpt-6.2-sol · high · review, через handoff (только при недельном лимите Ultra; при 5 ч — короткие ответы и ждать сброса) | Claude API · Sonnet · medium, мост до 1 ч |
| `orchestratorMax` | корень: стратегия, задача по кругу | Ultra · Fable 5.2 · medium · fable | Ultra · Opus 5.5 · high · orchestrator | — |
| `code` | код, скрипты, панели bb | Ultra · Sonnet 5.5 · medium | Personal · gpt-6.1-sol · medium | Enterprise · gpt-6.1-sol · medium |
| `hard` | сложный код, архитектура | Ultra · Opus 5.5 · high | Personal · gpt-6.2-sol · high | Claude API · Opus · high, до 15 $ |
| `text` | тексты по брифу, правки по списку | Ultra · Sonnet 5.5 · high | Personal · gpt-6.1-sol · high | — |
| `routine` | рутина по шаблону | Ultra · Sonnet 5.5 · low | Personal · Luna · low | Enterprise · Luna · low |
| `bulk` | пачка 5+ однотипных тикетов | Ultra · Sonnet 5.5 · low | Enterprise · Luna · low | Personal · Luna · low |
| `claude` | Figma, Claude in Chrome, Agent tool, скиллы только Claude | Ultra · Sonnet 5.5 · medium | Claude API · Sonnet · medium (задачи с MCP — только после проверки T06 providers) | — |
| `claudeOpus` | PRD, `mashina-mode`, UX-тексты, решения | Ultra · Opus 5.5 · high | Claude API · Opus · high, до 15 $ | — |
| `pngCheck` | проверка PNG | Ultra · Haiku 5.5 · low | Claude API · Haiku · low | — |
| `review` | ревью, исполнял Claude | Personal · gpt-6.2-sol · high · review | Ultra · Opus 5.5 · high, новый тред | — |
| `reviewCodex` | ревью, исполнял Codex | Ultra · Opus 5.5 · high | Personal · gpt-6.2-sol · high · review | — |
| `reviewPrd` | ревью PRD, круги 1–5 | Personal · gpt-6.2-sol · xhigh · review | Ultra · Opus 5.5 · xhigh | — |
| `reviewOverflow` | ревью PRD, круги 6–10 | Enterprise · gpt-6.2-sol · xhigh | Ultra · Opus 5.5 · xhigh | — |
| `arena` | арена | Ultra · Opus 5.5 · xhigh | — | — |

Fable — только в `orchestratorMax`: для исполнителей и ревью вес Fable в окне не замерен.

## Прогноз волны: `pick.mjs plan`

`node pick.mjs plan <роль>:<число> [<роль>:<число> ...] [--json] [--usage-file f] [--now ISO]`

- Тикеты размещаются по порядку аргументов: каждому — первый шаг цепочки, где «5 ч сейчас + уже размещённое в волне + этот тикет» остаётся ниже порога 5 ч профиля; при известной ёмкости недели — то же для недели.
- Доля тикета = норма / ёмкость × 100. Норма — `capacity.json → norms[роль][провайдер].median`, иначе `config.json → forecast.defaultNorm`; ёмкость — `capacity.json → pools`, иначе `forecast.capacity`. Ориентир: тред Claude ≈ 2,4 млн eq, 1 п.п. окна Ultra ≈ 1,0–1,1 млн eq (точнее — `capacity.json`).
- Пулы без окна 5 ч (Enterprise, Claude API) — обычная проверка, без прогноза.
- Размещается не больше `maxParallelWorkers` (8), остальные — `deferred`, следующей волной.
- `--json`: `tickets`, `waiting`, `deferred`, `pools`, `warnings`, `line`. Код выхода: 0 — размещён хотя бы один тикет; 2 — ни одного; 1 — ошибка аргументов.
- `warnings` с устаревшей калибровкой (`capacity.json` старше 48 ч) — `node "$HOME/.claude/skills/orchestrator/scripts/calibrate.mjs"`, затем `plan` ещё раз.

## Сбой чтения Usage 4

Снимок — `~/.claude/hooks/orchestrator/state/usage-last.json`, его пишет `pick.mjs` после каждого удачного чтения.

| Пул | Данные Usage 4 | Что делает `pick.mjs` |
|---|---|---|
| Любой | таймаут или нет окон; снимок ≤ 15 мин | берёт снимок, в `reason` — «снимок N мин» |
| Claude Ultra | старше 15 мин (`stale` или старый снимок), но ≤ 3 ч | оценка по логам `~/.claude/projects`: процент из данных + расход eq после них / ёмкость. Сброс 5 ч прошёл — окна цепочкой: новое окно начинается с первой записи логов после сброса и длится 5 ч, закончилось — следующее с первой записи после его конца; занятость = расход с начала текущего окна / ёмкость, записей после сброса нет — 0%; `resetsAt` — конец текущего окна по оценке. В `reason` — «оценка по логам: 12% + 3,4 п.п. за 26 мин», в `line` — «(оценка)», в `warnings` — «Usage 4 не обновляется N мин». Ёмкость неизвестна — процент как есть |
| Claude Ultra | старше 3 ч, но ≤ 24 ч (`forecast.staleMaxAgeMin` = 1440) | та же оценка, пул открыт; в `reason` и `warnings` — «проверь вход Claude в bb»: PO одной строкой (bb перестал читать лимиты после обновления входа) |
| Claude Ultra | старше 24 ч | пул закрыт: «данные Usage 4 устарели (N мин): проверь вход Claude в bb» — PO одной строкой |
| Остальные | старше 15 мин | пул закрыт, «ждать»: повтори через минуту, затем сообщи PO |

Оценка по логам видит только расход этого ПК: claude.ai, телефон и другие ПК в неё не попадают — реальная занятость может быть выше. Порог исполнителя 75% оставляет запас; при оценке не планируй волну впритык к порогу.

## События

| Событие | Действие |
|---|---|
| Ultra 5 ч ≥ 75% или неделя > min(темп + 15 п.п., 90%) | Исполнители, ревью, арена — следующий шаг цепочки роли (перелив в Personal или страховка API); корень работает до своих порогов |
| Ultra 5 ч ≥ 90% | Корень — короткие ответы; сброс < 60 мин — ждать; иначе Claude-тикеты в 10–18 → Claude API по цепочке, с MCP — ждут; Codex продолжает |
| Ultra неделя ≥ 95% | Корень → Personal через handoff; `claudeOpus` и `hard` → Claude API до 15 $/тикет без вопроса PO; остальное ждёт |
| Fable: неделя Fable выше порога | `orchestratorMax` берёт Ultra · Opus 5.5 · high |
| Personal 5 ч ≥ 90% или неделя > min(темп + 20 п.п., 95%) | `review` и `reviewPrd` → Ultra · Opus в новом треде; перелив закрыт |
| Personal 5 ч ≥ 70% или неделя > темп | Перелив исполнителей закрыт, ревью продолжает; тикеты — следующий шаг цепочки или ждут сброса Ultra |
| Enterprise: норма дня исчерпана | `bulk`, `routine`, `code` — следующий шаг или ждут; `reviewOverflow` → Ultra · Opus; перерасход — только с ОК PO |
| Claude API: норма дня исчерпана | Ждать или разовый прогон по ОК PO: исключение в Usage 4 |
| Claude API ≥ 80 $/месяц | Только аварии; при 100 $ Claude-тикеты ждут Ultra |
| Сабтред упал на лимите | Не возобновлять; `st respawn <тред> --route <роль> --prompt-file <промпт со ссылкой на прогресс>` — сам вызывает `pick.mjs` с `--skip <provider>` упавшего треда |
| Claude-тред или субагент упал с «reached your specified API usage limits» | Это не окно 5 ч, а лимит расходов аккаунта: в Usage 4 его нет, дате в ошибке не верить. Не перезапускать по кругу; `node "$HOME/.claude/skills/orchestrator/scripts/pick.mjs" block claude-code --minutes 60 --reason "лимит расходов аккаунта"` (состояние — `state/blocked.json`); тикеты — дальше по цепочке (Codex Personal); PO — одна строка с текстом ошибки; через час один пробный запуск, успех — `pick.mjs unblock claude-code` |
| Всё занято | В `plan.md`: «ждёт лимита» + время сброса в формате «08.12 (вт) в 15:10»; PO — одна строка; ревью и арена — правила SKILL.md, раздел 3–4 |
