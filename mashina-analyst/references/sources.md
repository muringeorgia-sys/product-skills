# Источники данных Mashina.kg

Обновлено: 2026-10-20. Новое о источнике (страница, отчёт, ловушка) — допиши в `sources-log.md` с датой.

## 1. Сводка

| Источник | Что даёт | Как заходить |
|---|---|---|
| Redash | Выручка, платящие,<br>объявления, кредит,<br>лизинг, пополнения | API, ключ в env<br>Запас: Comet |
| GA4 web | Аудитория сайта,<br>воронки, источники | Comet |
| GA4 mobile | Аудитория iOS и Android,<br>события приложения | Comet |
| Looker Studio | Готовые отчёты<br>поверх GA4 и таблиц | Comet |
| Adjust | Установки, атрибуция,<br>рекламные сети, ретеншн | API, токен в env<br>Запас: Comet |
| Финотчёт | Выручка — главный источник | Скриншот от PO |
| Таблица плана | План, прогноз, факт<br>по месяцам 12.2025–12.2026 | MCP google-sheets<br>Запас: Comet |
| Таблица маркетинга | Пуши месяца: дата, тема,<br>линия выручки, campaign_id | MCP google-sheets,<br>только чтение |

Comet = браузер пользователя через расширение Claude in Chrome (инструменты `mcp__claude-in-chrome__*`). Пользователь залогинен только там. Встроенный браузер bb и облачные коннекторы не используешь.


## Какой файл открыть

| Режим / шаг | Файл | Открывай, когда |
|---|---|---|
| Любой запуск | этот файл и `lore.md` | всегда |
| Вопрос по дашборду Redash, поиск готового запроса | `sources-redash-dashboards.md` | шаг 2, перед ad-hoc SELECT |
| GA4, Looker Studio, Adjust, работа в Comet | `sources-ga4-looker-adjust.md` | шаги 2–3, когда нужен один из трёх источников или браузер |
| Режим «Финотчёт → таблица плана» | `sources-plan-table.md` | перед записью в таблицу |
| Режим «Пуши» | `sources-pushes.md` | перед запросами 524–626 |
| Ловушка или история по теме (кредит, промо, ОСАГО, пополнения, GA4 в ClickHouse, Adjust, когорты) | `sources-log.md` | `grep` по ключевому слову, целиком не читать; новое — дописать туда |
| Инсайт, значимость данных, где ты в цепочке | `lore-extra.md` | шаг 5 и сдача |

## 2. Redash

- Адрес: `http://92.204.189.31:8082`. Список дашбордов Mashina: `/dashboards?order=-created_at&q=mashina`.
- **API напрямую** (ключ в переменной Windows `REDASH_API_KEY`, уровень User; ключ не печатаешь, в файлы не пишешь):
  ```
  powershell.exe -NoProfile -Command '$k=[Environment]::GetEnvironmentVariable("REDASH_API_KEY","User"); Invoke-RestMethod -Uri "http://92.204.189.31:8082/api/queries/326" -Headers @{Authorization="Key $k"}'
  ```
  - Через bash + curl ключ не вытаскиваешь — только PowerShell.
  - Кириллица в выводе PowerShell ломается: пиши результат в файл `tmp/` через `ConvertTo-Json | Out-File -Encoding utf8` и читай Read.
- Запуск запроса: `POST /api/queries/<id>/results` с `{parameters, max_age: 0}` → job → `GET /api/jobs/<id>` (status 3 = готово) → `GET /api/query_results/<result_id>`.
- Ad-hoc SELECT без сохранения: `POST /api/query_results` с `{data_source_id, query, max_age: 0, parameters: {}}`. Только SELECT. С API-ключом даёт 500 (20.10) — делай через `fetch` с вкладки Redash в Comet.
- Запас без API: `fetch` с вкладки Redash в Comet (та же схема).

### Правила

- Только дашборды, созданные **с 12.05.2026**. Запрос, который живёт только на старом дашборде, не используешь.
- Активные объявления — **только дашборд 77**. Счётчик на главной сайта и запросы 268/271 не используешь.
- Выручка — по правилу `_БАЗА/Правило_Расчёт-выручки-как-в-финотчёте.md`. `balance` и `osago` — не оплаты.
- Комиссии банка за кредит в транзакциях нет — только в финотчёте.

(Таблица дашбордов — в `sources-redash-dashboards.md`.)

### Источники данных (data_source_id)

| ID | Что |
|---|---|
| 1 | ClickHouse `raw.events` |
| 6 | ClickHouse marts: `fct_gmv_daily`, `fct_listings_all`,<br>`fct_new_listings`, `raw.pg_listing_deactivations` |
| 11 | Транзакции |
| 12 | Кредит: `applications`, `leads`, `credit_terms` |
| 13 | Каталог: `listing_daily_stats`, `favorites`,<br>`saved_search`, `offers`, `complaints` |
| 14 | Postgres: `users`, `listing_logs` |
| 19 | Trino: catalog_service, ext_banks, claim,<br>chat, credit, mbank |

Ловушки: `chat.public.messages` без ответов продавцов; `listing_logs` «approved» только на ~6% созданных (остальные автопубликация); `default.pg_user_contacts_ext` содержит телефон и email — эти колонки не выбираешь.
