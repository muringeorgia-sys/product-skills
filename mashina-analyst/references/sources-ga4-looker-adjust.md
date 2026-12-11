# GA4, Looker Studio, Adjust, работа в Comet

Открывай на шагах 2–3, когда нужен один из этих источников. Таблица источников и доступов — в `sources.md`, раздел 1.

## 3. GA4

| Property | ID | Ссылка |
|---|---|---|
| Web | a376793796 p558091129 | `https://analytics.google.com/analytics/web/#/a376793796p558091129/reports/intelligenthome` |
| Mobile (iOS + Android) | a376793796 p515214497 | `https://analytics.google.com/analytics/web/#/a376793796p515214497/reports/intelligenthome` |

- Период через URL: `#/a376793796p<ID>/reports/explorer?params=_u.date00%3DYYYYMMDD%26_u.date01%3DYYYYMMDD%26_u.comparisonOption%3Ddisabled&r=<отчёт>`.
  - страны: `r=user-demographics-detail`;
  - источник/канал: `r=lifecycle-traffic-acquisition-v2`;
  - первый источник: `r=lifecycle-user-acquisition-v2`.
- Текст отчёта читай через `get_page_text` после ~7 с загрузки. Вывод `javascript_tool` обрезается ~1000 знаков и блокируется, если похож на URL/query.
- Аудитория — только Кыргызстан (боты из Сингапура, Китая, Бразилии).
- Данные с середины декабря 2025.
- Explorations и отчёты не сохраняешь.

## 4. Looker Studio (Google Data Studio)

- Отчёт: `https://datastudio.google.com/u/0/reporting/2866833e-f6e3-44da-93b5-14a91d0f4976/page/XjSpF`.
- Перед использованием цифр: открой «Ресурс → Источники данных» (только просмотр) и запиши в `sources-log.md`, откуда отчёт берёт данные.
- Период меняешь только в режиме просмотра. Отчёт не редактируешь.

## 5. Adjust

- **API напрямую** (с 20.10): Report Service API, токен в переменной Windows `ADJUST_API_TOKEN` (User). Токен не печатаешь, в файлы не пишешь.
  ```
  powershell -NoProfile -File ~/.claude/skills/mashina-analyst/scripts/adjust_report.ps1 -period "2026-10-12:2026-10-18" -dimensions "day,os_name" -metrics "installs,sessions,daus" -out tmp/analyst_<дата>/adjust.json
  ```
  - `dimensions`: `app`, `day`, `week`, `month`, `os_name`, `country_code`, `network`, `campaign`, `adgroup`, `creative`.
  - `metrics`: `installs`, `reattributions`, `sessions`, `daus`, `waus`, `maus`, `clicks`, `impressions`, `cost`, события и ретеншн — список в документации Adjust Report Service API. Неизвестное имя → ошибка 400, смотри текст ошибки.
  - Фильтры через `-extra`: `&os_name__in=ios`, `&country_code__in=kg`.
  - `daus` за период — среднее в день, не сумма.
  - Токен отозван или неверен (401/403) — скажи PO, ввод нового: `scripts/set_adjust_token.ps1` (скрытое окно).
- Приложение в отчёте: `Mashina.kg` (iOS и Android).
- Браузер suite.adjust.com (сессия PO, доступ подтверждён 08.12.2026) — если API недоступен или нужен вид готового дашборда, только чтение: `https://suite.adjust.com/datascape/custom-dashboard-list`.
- Даёт: установки, переустановки, сессии, атрибуция по сетям и кампаниям, ретеншн D1/D7/D30, события приложения.
- Установки ≠ пользователи GA4. Сравниваешь тренды.
- iOS: часть установок через SKAN / AdAttributionKit — данные приходят с задержкой до 3 дней, последние дни неполные.
- Ничего не создаёшь и не меняешь: дашборды, трекеры, события, коллбэки.

## 6. Работа в Comet

1. `tabs_context_mcp` → новая вкладка `tabs_create_mcp`. Чужие вкладки пользователя не трогаешь.
2. Не нажимаешь кнопки, которые сохраняют, удаляют, делятся или вызывают диалоги.
3. Требуется логин, 2FA или капча — стоп, просишь пользователя войти. Пароли и коды не вводишь.
4. Один `javascript_tool` — до 45 с: 3–4 загрузки за вызов.
5. 2–3 неудачные попытки — стоп, пишешь, что не получилось, и спрашиваешь.
6. В конце закрываешь свои вкладки.
