# Источники данных Mashina.kg

Обновлено: 2026-10-20. Новое о источнике (страница, отчёт, ловушка) — допиши в раздел 7 с датой.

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

### Дашборды (созданы после 12.05.2026)

| ID | Дашборд | Для чего |
|---|---|---|
| 83 | Неуспешные пополнения | Пополнения «не завершена»,<br>что было после |
| 78 | Декомпозиция выручки | Платящие, ретеншн, MPAU,<br>выручка на дилера |
| 77 | Структура объявлений | Активные объявления (EOD) |
| 73 | Var | Не изучен |
| 72 | Email Users Only | Не изучен |
| 70 | Push Campaign Analytics | Эффект пушей |
| 65 | Leasing Applications | Лиды лизинга по партнёрам |
| 64 | CreditCalc | Воронка калькулятора кредита |
| 62 | Mobile GA | DAU по платформам (438) |
| 61 | Claim Service | Парсер Lalafo (549) |
| 56 | Transactions By User_Id | Транзакции пользователя |
| 54 | Churned Payers | Отток платящих |
| 53 | Deposits Revenue | Пополнения (536) |
| 52 | Ad Promo Revenue | Выручка промо |
| 50 | DQ Listings Promotion | Сверка промо (качество данных) |
| 49 | Supply | Новые объявления (348),<br>регистрации (430) |
| 48 | MRR | Выручка (326), по линиям (364) |
| 45 | Reports Revenue | Отчёты VIN (303) |
| 47 | Recently Deactivated Dealers | Ушедшие дилеры |
| 46 | Credit Calc - dev | Тестовый, не использовать |
| 37 | Regions, Repair Part | Регионы, запчасти |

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
- Перед использованием цифр: открой «Ресурс → Источники данных» (только просмотр) и запиши в раздел 7, откуда отчёт берёт данные.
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
- Datascape (браузер) — только если нужен вид готового дашборда: `https://suite.adjust.com/datascape/custom-dashboard-list`.
- Даёт: установки, переустановки, сессии, атрибуция по сетям и кампаниям, ретеншн D1/D7/D30, события приложения.
- Установки ≠ пользователи GA4. Сравниваешь тренды.
- iOS: часть установок через SKAN / AdAttributionKit — данные приходят с задержкой до 3 дней, последние дни неполные.
- Ничего не создаёшь и не меняешь: дашборды, трекеры, события, коллбэки.

## 5а. Таблица плана и финотчёт

- Таблица: «План, прогноз и факт — декабрь 2025–декабрь 2026», `https://docs.google.com/spreadsheets/d/1ADr8aO0f29ahNJMJw4MM8HosWw6Ka8XIBjAv7snAS4k/edit?gid=8237089`, лист `Sheet1` (gid 8237089).
- Колонки: на каждый месяц «План | Прогноз | Факт». Октябрь 2026 = V | W | X, ноябрь = Y | Z | AA, декабрь = AB | AC | AD. Перед записью сверь шапку (строки 1–2): колонки могли сдвинуться.
- `A1` — подпись даты факта: «Факт <месяца>: 01–ДД.ММ.ГГГГ».
- Чтение и запись — MCP `google-sheets`: `rows-get` (range, render FORMULA — увидеть формулы), `values-batch-update` (USER_ENTERED). Запас — Comet: `fetch(.../export?format=tsv&gid=8237089)` и ввод через name box.

### Финотчёт → таблица (строки блока «Mashina»)

| Строка финотчёта | Строка таблицы |
|---|---|
| Промо | 5 Промо |
| Бизнес аккаунты | 6 Бизнес-тарифы |
| Публикации | 7 Платные публикации |
| Отчеты | 8 Отчёты по авто |
| Разница CashIn/CashOut | 9 CashIn/CashOut (минус) |
| Кредиты MBANK | 10 Кредиты |
| Лизинг | 11 Лизинг («-» = 0) |
| Страхование | 12 Страхование |
| Mashina (итого) | 4 — формула, не пишешь |

- Пишешь только числа в «Факт» и «Прогноз» строк 5–12 текущего месяца и дату в `A1`.
- Не трогаешь: строку 4 (сумма 10–12 + 13), строку 13 (сумма 5–9), «План» строк 5–7 (формула: план делится по долям факта), остальной «План», строки 15+ (это Redash).
- MHouse, MBazar, спецпроекты, баннерная реклама — не Mashina, в таблицу не вносишь.
- Проверка после записи: строка 4 «Факт» = итог «Mashina / Факт» финотчёта; «Прогноз» — ± 1 сом (округление); «План» строк 5–7 совпал с финотчётом. Не совпало — ищешь ошибку ввода.
- Ввод в Comet (только если MCP не работает): name box (`A1`-поле слева от строки формул) → адрес → Enter → числа через `\n` по столбцу. Текст в `A1` — через F2 + Ctrl+A, иначе первые буквы теряются.

## 5б. Пуши: таблица маркетинга → Redash 70

- Таблица: «Дайджест для маркетинга <месяц> 2026», `https://docs.google.com/spreadsheets/d/1RRj9n7_cSKi0i_sUVxyBRkcJGWKR6yUJhnJjcd5AETQ/edit?gid=1938788924`, лист «Пуши Mashina» (gid 1938788924). Только чтение.
  - Шапка в строке 3: № | Дата | Заголовок | Текст | Источник выручки | Аудитория | Отправили | campaign_id.
  - Берёшь строки с «Отправили» = TRUE. В одной ячейке может быть несколько id: «71, 72».
  - Файл — на месяц. Новый месяц — спроси PO ссылку, если в названии другой месяц.
  - Чтение — MCP `google-sheets` `rows-get`, лист `'Пуши Mashina'!A3:H40`. Запас — Comet, `export?format=tsv`.
- Статистика: дашборд 70 «Mashina - Push Campaign Analytics», ds 6, витрина `marts.fct_push_campaign_conversions` (строка = получатель). Все запросы с параметром `campaign_id` (список).

| Запрос | Что даёт |
|---|---|
| 524 | Сводка по каждой кампании, окно 7 дней:<br>получатели, открыли, создали объявление,<br>потратили, выручка 7d |
| 538 / 522 / 539 | Итог по выбранным, окна 1d / 7d / total,<br>плюс пополнения |
| 531 | Выручка по категориям: Промо, Листинг,<br>Подписка, Отчёты, Plus, Прочее |
| 521 | Воронка total: пуш → открытие → объявление →<br>трата → пополнение |
| 545 / 546 / 547 | Мини-воронки 7d: объявление / трата / пополнение |
| 525, 526, 527 | Медиана часов до действия, бакеты времени |
| 528 | Платформа открытия |
| 626 | Список campaign_id для фильтра |

- Запуск: `powershell -NoProfile -File ~/.claude/skills/mashina-analyst/scripts/redash_run.ps1 -qid 524 -param campaign_id -values "82,83,84" -out tmp/analyst_<дата>/q524.json`.
- Ловушки:
  - Фильтр принимает только id из кэша запроса 626. Id нет в кэше → ошибка «incompatible with their definitions». Обнови 626 сам (разрешено PO 20.10): `redash_run.ps1 -qid 626`. После обновления id всё равно нет → его нет в витрине (тест < 10 получателей или не отправлен); напиши PO.
  - Витрина пересчитывается в 06:00 по Бишкеку: пуш, отправленный сегодня, появится завтра. Окно 7d полное только через 7 дней после отправки — помечай «окно не закрыто».
  - Кампании с < 10 получателями (тесты) в список не попадают.
  - `revenue_7d` — все траты получателей за 7 дней, а не прирост от пуша. Контрольной группы нет. Эффект пуша называешь «выручка получателей», не «выручка от пуша». Для сравнения бери конверсию в трату между кампаниями одной аудитории.
  - Ступени воронки независимы: каждая считается от получателей.
  - Ad-hoc SELECT через API с ключом даёт 500 — используй сохранённые запросы.

## 6. Работа в Comet

1. `tabs_context_mcp` → новая вкладка `tabs_create_mcp`. Чужие вкладки пользователя не трогаешь.
2. Не нажимаешь кнопки, которые сохраняют, удаляют, делятся или вызывают диалоги.
3. Требуется логин, 2FA или капча — стоп, просишь пользователя войти. Пароли и коды не вводишь.
4. Один `javascript_tool` — до 45 с: 3–4 загрузки за вызов.
5. 2–3 неудачные попытки — стоп, пишешь, что не получилось, и спрашиваешь.
6. В конце закрываешь свои вкладки.

## 7. Что узнал в работе

Формат: `- ГГГГ-ММ-ДД, источник: факт.`

- 2026-10-20, Looker Studio: структура ещё не изучена. При первом заходе опиши страницы, метрики и источники данных.
- 2026-10-20, Adjust API: тест 12–18.10 — установки 74 639 (iOS 38 688, Android 35 951), сессии 308 569, DAU в среднем 28 284. Дашборды Datascape не изучены.
- 2026-10-20, Пуши: в кэше 626 на 19.10 есть 56–85, нет 71 и 86. После Refresh 20.10 появился 86; 71 нет в витрине. Запрос 524 по 72–85 работает. Пример: 82 (Exclusive, 945 получателей) — трата 11,9%, 340 098 ⃀ за 7d; 84 (кэшбэк 22%, 133 523) — 0,8%, 718 607 ⃀.
- 2026-10-20, Redash API: ad-hoc `POST /api/query_results` с ключом даёт 500. Сохранённые запросы работают.
- 2026-10-20, Google Sheets MCP: токен истекал (invalid_grant) — приложение OAuth в режиме Testing, Google отзывает вход через 7 дней. 20.10 вход обновлён, обе таблицы читаются. Снова `invalid_grant` → скажи PO: нужен перелогин (старый `~/.mcp-z/tokens.json` убрать, перезапустить сервер, PO открывает ссылку входа). Пока — Comet. Внесён финотчёт на 18.10.2026: факт 5 429 683, прогноз 9 724 170, план 9 349 996.
- 2026-10-20, Redash ad-hoc: обход 500 — запуск `fetch('/api/query_results')` во вкладке Redash в Comet возвращает только id результата; сам результат скачивается через API с ключом `GET /api/query_results/<id>` (PowerShell). Тяжёлые запросы Trino запускать без `await` (фоновая функция пишет id в `window`), иначе вкладка зависает через 45 с. На открытом дашборде 77 ad-hoc встают в очередь за его виджетами — открывать лёгкую страницу.
- 2026-10-20, Таблица плана: строки 15–28 октября не обновлены с 11.10; W15 = 11 054 344, W17 = 1 418, W39 = −5 600 477 — похоже на сломанные формулы. Планы MPAU/ARPPU/MDAU/ARPDU пересчитаны 13.10 и расходятся с целями WBR в `build_monthly_wbr_slides.cjs`.
- 2026-10-20, Redash 598 (дашборд 65): партнёры лизинга — MK Leasing, Экспресс Лизинг; с недели 12–18.10 появился источник «Экспресс Лизинг - credit_reject».
- 2026-10-20, Дашборд 77: список дилеров (`mbank.public.dealers`) меняется задним числом — деление на дилеров и частников за прошлые даты пересчитывается; `approx_percentile` для медианы возраста нестабилен, брать точную медиану.
- 2026-10-20, Кредиты: в `marts.fct_credit_sessions` с октября нет типа `credit` — заявки MBANK идут как `murabah` (запросы 454 и 457 пустые, брать 325 и 456). Витрина хранит `user_pseudo_id`, а не `user_id` — с регистрациями не связать.
- 2026-10-20, Пуши: в `fct_push_campaign_conversions` нет статуса доставки (есть `sent_at`, `has_device`) и нет целевых действий кредит/лизинг/ОСАГО; в витрине есть `phone` и `profile_name` — не выбирать. 531 считает окно total, а не 7d.
- 2026-10-20, Comet: группу вкладок дважды закрыли извне посреди работы. Ad-hoc запускать так, чтобы JS сразу вернул `job id`, а ждать результат через API (`/api/jobs/<id>`, ключ работает).
- 2026-10-20, Adjust: аккаунт в организации OJSC «Mbank», в Datascape только шаблоны по всем приложениям; для Mashina нужен свой дашборд — без согласия PO не создавать.
- 2026-10-26, Redash API: ad-hoc `POST /api/query_results` с ключом работает, если тело — ASCII (кириллицу экранировать `\uXXXX`) и слать через `Invoke-WebRequest`; 500 давала отправка байтов UTF-8. Из Git Bash аргументы `/api/...` в PowerShell портятся — `MSYS_NO_PATHCONV=1`. Сессия Redash в Comet 26.10 была разлогинена. Хелпер: `tmp/analyst_2026-10-26_scripts/adhoc.ps1`.
- 2026-10-26, Кредит ds 12: причина отказа — `applications.comment` (почти 100% отказов) и `reject_reason` (код, с 06.2026, ~48%); 28% отказов — «stop_factor: Отказ банка» без расшифровки. Логи статусов (`application_status_updated`, `status_updated_from_webhook`) ссылаются на `applications.id::text`, а не на `application_id`. Параметры авто — `event_data.request.car_data` события `application_created`. `customers.mashina_user_id` почти пуст (50 из 43 305). Статус `given` ≠ выдача: комментарий «Заявка проверена и одобрена» у 1 108, «Заявка выдана» у 267. В `comment` бывают ФИО сотрудников банка — не выбирать сырым.
- 2026-10-26, Redash: дашборд 85 «Отказы МБанка — автофинансирование» (запросы 666–676). API не подставляет значения параметров по умолчанию: для POST /api/queries/<id>/results передавать параметры явно. Кириллическое имя дашборда даёт slug «-» — адресовать по id.
- 2026-10-26, Redash 326 (дашборд 48): с `period=month` и `date_from`/`date_to` даёт платящих (`mpau`) за любой диапазон; шире 619 на 1–22 чел. (траты вне 4 услуг). `rev_dealer_sub`, `rev_listings`, `rev_reports` на 25.10 = финотчёт до сома; `rev_promo` пустой (промо уходит в `rev_other`). Промо по диапазону — 364 (совпал с финотчётом).
- 2026-10-26, Redash 618/619/622: только помесячно и до момента запуска, без `date_to` — факт на конец прошлого дня без ad-hoc не получить; 536 даёт пополнения по дням (= 618 по сумме), но не уникальных за период.
- 2026-10-26, Redash 524/538: `revenue_7d_kgs` и `revenue_1d` = `spend_amount_total` (траты за всё время) у конвертировавшихся в окне — растут после закрытия окна (72: 1 710 852 на 20.10 → 2 009 469 на 26.10). Дат отправки в сохранённых запросах нет.
- 2026-10-26, Пуши: после Refresh 626 появились 87–90 (отправлены 20–25.10), в листе «Пуши Mashina» не отмечены; у пуша 21.10 указан id 86 (это пуш 19.10).
- 2026-10-26, Adjust: установки Mashina.kg с недели 05–11.10 (раньше 0–1) — SDK с ~08.10; когорты 08–18.10 смешивают обновления и новые установки, ретеншн по ним с промо не сравнивать.
- 2026-10-26, GA4 API: `GA4_SA_KEY_FILE` не задан — `ga4_report.mjs` не работает, нужен `scripts/set_ga4_key.ps1`.
- 2026-10-26, ClickHouse ds 6: есть `raw.transactions` (копия транзакций, `created_at` DateTime64 Asia/Bishkek; 4 услуги за 1–25.10 = финотчёт +0,3%) — траты получателей пуша за 7 дней считаются джойном с `fct_push_campaign_conversions` по `user_id` и `sent_at`. `raw.events` содержит `user_id` (= `default.pg_users_ext.id`, только залогиненные события) — удержание когорт регистрации. Даты пушей — `min/max(sent_at)` витрины; 87: 20–22.10, 88: 21.10, 89: 22–24.10, 90: 23.10.
- 2026-10-26, Когорты промо MBank: в день регистрации в приложении залогинены 9,1% новичков 15–18.10 против 33,0% у 11–14.10 — большинство регистраций промо в приложение Mashina не заходят.
- 2026-10-26, Финотчёт на 25.10: план промо/БА/публикаций/отчётов вырос до 8 118 554 при том же итоге 9 349 996 — по разнице план CashIn/CashOut ≈ −1 786 081 (на скрине не указан). Факт 7 580 301, прогноз 9 791 813, план 9 349 996.
- 2026-10-29, Кредитный потенциал MBANK: событий фичи в raw.events нет, таблицы потенциала в credit/mbank нет. Привязки MBank ID — `mbank.public.user_event_logs` (`mbank_profile_link` = из профиля, `mbank_oauth_link` = вход через MBank ID; meta пустой), первые привязки — `min(created_at)` в `mbank_id_tokens`. Задание промо «MBank ID» — `mbank_promo_events.code='mashina_MbankIdAuthorization'`, массово с 14–15.10. `credit.applications.created_at` — UTC (+6 ч для Бишкека). С 06.10 у ~60% заявок `customers.mbank_id` не совпадает с `mbank.users.mbank_id` (до 06.10 — 100%): связка заявки с пользователем ненадёжна. raw.events — только ANDROID и IOS.
- 2026-11-05, Промо ds 11: с 15.10 есть `type='bonus_spend'` — промо, оплаченное бонусным балансом (promotion_key exclusive/vip/top/up/instagram); в выручку по правилу финотчёта не входит; 19.10–01.11 по 110–150 тыс./нед. `promotion_tariff.meta`: tariff_key, duration, purchase.period_days, purchase.format_id (Instagram); платформы и способа оплаты нет. 25.08 `topup` provider promo = 341 943 × 200 + 64 862 × 500; 30.09 `promo_bonus` 500 × 38 905, отмена 12.10. С 29.06 ~25% покупок промо по 40–55% базовой цены. С 02.11 Instagram «Stories + Пост» за 190 вместо 990 на легковых. Промо по правилу 621 за июнь–сентябрь и 1–30.10 = финотчёт до сома. Google Sheets MCP снова `invalid_grant` (05.11) — читал через Comet TSV. Скрипты: `03_scripts/stable/promo_growth_dashboard/`.
- 2026-11-06, Промо до 12.05 (ds 11): `product_purchase` с meta.source = ads_promotion, вид — promotion_key / product_id (1 VIP, 2 цвет, 3 Авто UP, 4 Срочно, 9 TOP, 11 Instagram Промо, 19 Instagram Пост, 22 Премиум, 34 стикеры); срока нет. Янв–май = финотчёт до сома. Объявления старого стека есть в Trino `catalog_service.public.listings` только у 45–61% покупок. `marts.fct_new_listings` до 12.05 из mysql и включает запчасти (март 46,7 тыс.) — сравнивать только легковые.
- 2026-11-10, ОСАГО (ds 19 Trino, дашборд 89, запросы 702–706): `ext_banks.public.insurance_applications` (product='osago') — платформы и точки входа нет; заявки НСК/Алма создаются только на шаге оплаты (статуса quoted нет), у aggregator — на расчёте. Оплаты 01.10–10.11: 11 (8 лицевой счёт до 21.10, 3 strahovanie.kg), кэшбэк-транзакций `osago_cashback` тоже 11 — сверка. 27 заявок aggregator в pending_payment. В `request_payload` и в тексте ошибок Trino — телефон и ПИН: не делать cast/explode всего JSON, брать только ключи и агрегаты. В raw.events событий ОСАГО нет. Финотчёт (таблица плана, строка 12): страхование сентябрь 3 547 при 0 оплат ОСАГО в Redash — не объяснено.
- 2026-11-10, Доступы: Jira MCP в субагенте нет — Jira через Comet, `fetch('/rest/api/3/search/jql')` и вывод в `document.body` + `get_page_text` (обход обрезки javascript_tool). GA4 в Comet попросил повторный вход. Google Sheets MCP снова `invalid_grant` — таблицы через Comet TSV. Лист «Пуши Mashina» (октябрь) не заполнен после 21.10; в витрине пушей `campaign_name` = «campaign_<id>», тем нет. matplotlib нет — PNG через `node_modules/sharp` из SVG.
- 2026-11-11, Пуши ds 14 (Postgres): `push_audiences` (SQL аудиторий 1–8 в поле query; 9–14 — файлы source_url; 15 credit, 16–17 gateway без SQL), `push_audience_snapshots`, `push_campaigns` (total_recipients = токены, sent_count/failed_count), `push_campaign_recipients` (status sent/failed, platform, error; fsm_token не выбирать), `user_devices` (device_type, is_active, fsm_token, last_seen_at, device_model, device_version; app_language и notifications_enabled пустые), `user_notifications_settings.notification_marketing`. Рассылка 96 «Все пользователи»: 395 718 токенов / 351 718 польз. → sent 155 443 польз. (44%); 181 355 токенов — `SenderId mismatch` (старый Firebase). Аудитории с фильтром 30 дней — 95–97% принято. Поля «паузы» нет. Регион пользователя — только атрибут объявления (catalog_service attribute 51 «Регион», 50 «Город»).
- 2026-11-11, GA4 mobile (m-advertise-mob): фильтр отчёта в URL — `_r..dataFilters=[{"type":1,"fieldName":"country","evaluationType":1,"expressionList":["Kyrgyzstan"],...}]` (+ fieldName platform), измерение — `_r.explorerCard..seldim=["country","age"]` (имена: age, gender, region, language, platform, brandingInterest; newVsReturning и userAgeBracket не работают). Смена `location.hash` из JS перерисовывает отчёт, 3 отчёта за вызов по 11 с. В 90-дневном окне в property есть веб (до ~окт.) — фильтровать платформу. Регион по IP: 97% «Bishkek City». `notification_receive/open/dismiss/foreground` есть в GA4, нет в raw.events и без campaign_id. raw.events — только 16 событий, но с geo/device JSON; DAU сходится с GA4 ±2%.
- 2026-11-11, Язык пользователя: `mbank.public.users.language` = 'ru' у всех (1 303 320), `user_devices.app_language` пуст. Язык устройства есть в raw.events: `JSONExtractString(device,'language')` (zh-cn, zh-hans-cn…); `raw.events.user_id` = `mbank.public.users.id` (565 из 565 zh-id нашлись в `user_profiles` project 1). В raw.events нет событий поиска и контакта; `listing_create_started`/`listing_submitted` — с сентября 2026; WEB в raw.events только с октября. Время вовлечённости: `extract(event_params, '"key":"engagement_time_msec","value":\{[^}]*?"int_value":"?([0-9]+)')`. Trino: иероглифы — `regexp_like(x, '[\x{3400}-\x{4DBF}\x{4E00}-\x{9FFF}\x{F900}-\x{FAFF}]')` работает.
- 2026-11-11, GA4 web 558091129: данные только с 01.10.2026; веб за август–сентябрь — в 515214497 с фильтром platform=web. Фильтр языка в URL: `fieldName:"language"`, значение 'Chinese'. Язык Chinese на вебе — 98–99% Китай, боты (9–20 с вовлечённости). Отчёт событий `r=top-events`, листание — кнопка `button[aria-label="Next Page"]`. Определения key events в двух property разные — не сравнивать.
- 2026-11-11, Экспортёры из Китая: 83 активных дилера с телефоном +86 / WeChat / China в названии, 39% выручки «Подписка дилера» за авг–окт; отчёт `S08_22.10-11.11/Китаеязычные-пользователи_данные_2026-11-11.md`. Сумма 4 услуг за сентябрь по `ext_banks.public.transactions` = 6 669 675 (как в правиле финотчёта).
- 2026-11-13, Тарифы дилеров ds 19: `mbank.public.dealer_subscriptions` (dealer_id → `dealers.id`, plan_start, plan_end, status active/expired/pending, amount, duration в мес., is_trial, meta) — активный платный тариф за прошлые месяцы выводится надёжно: плательщики `subscription/dealer_subscription` попадают в периоды подписок с amount>0 в 99–100% (авг–ноя). Бесплатные (amount=0, meta migration, апр–май 2026) — отдельно. Meta транзакции подписки содержит plan_start/plan_end/product_id. `dealers.status=true` на 13.11 — 367 дилеров; из 143 плательщиков подписки в августе в нём только 77. `bonus_spend` в окт–ноя на 97–99% — дилеры с тарифом. ds 19 и ds 11 по 4 услугам авг–ноя совпали до сома и до штуки. Google Sheets MCP снова `invalid_grant` (13.11). SQL: `tmp/biz_private_share/`.
- 2026-11-18, MGame (ds 19): `dedup_key` задания PromotionPackageActivate = `default:PromotionPackageActivate:<user_id>:<неделя>` — одно на пользователя в неделю, не на объявление (883 из 883). Объявление — `additional_data.listing_slug` = `transactions.meta.slug`; событие приходит за ~4 с до транзакции `promotion_tariff`/`bonus_spend` с той же суммой (871 из 883). Пополнение — `additional_data.payment_transaction` = `transactions.payment_transaction` (853 из 855). Подарочные деньги на основном балансе: `topup` provider `promo` 25.08 (406 805 польз., 100,8 млн), `promo_bonus` 500 × 38 905 30.09 (отмена 12.10), Apple Pay 100 с 11.11 — их траты попадают в 621 (~145–265 тыс. ⃀/нед. в сентябре–ноябре). Выплат MBank за задания в mbank/ext_banks нет. Отчёт `S09_12.11-25.11/MGame-эффект-на-выручку_2026-11-18.md`.
- 2026-11-25, Кредит ds 12: в `applications` есть `request_rate`, `mbank_credit_product_id` (23 = ПВ 0–10%, 26 = ПВ 10–30%, 27 = ПВ 30%+, 55/56 = Chevrolet с 09/12.11), `product_code` (первые буквы марки, CH-… — лендинг Chevrolet). Ставки подняты 30.09 ~12:08 UTC: 17→18 / 15→17 / 15→16%. Ошибки отправки в банк — `application_logs.event_type='mbank_submission_error'` без success (окт. 102, ноя. 567); сбой 07.11 07:00 – 09.11 05:00 UTC: заявок 0. Ловушка SQL: фильтр `not (status='rejected' and (reject_reason='test' or …))` выкидывает отказы с NULL reject_reason — нужен coalesce (base85 корректен). Выдачи приходят пачками по будням ~03:00 UTC. Отчёт `S09_12.11-25.11/Падение-выручки-кредитов-MBANK_2026-11-25.md`.
- 2026-11-25, Пополнения: в транзакциях (ds 11) у пополнений пустой `meta`, платформы нет. Онлайн-каналы (через экран приложения и сайт) — `card_payment`/`terminal_payment` с `provider_key` mbank, odengi, paybox; `topup` akb/optima/nur/asisnur/umai/onoi и megapay — по номеру лицевого счёта, мимо экрана (контрольная группа). Готовые суммы экрана в приложении (17.11): 150, 300, 500, 1 000, 2 000, 5 000, 7 000, 10 000, 15 000. raw.events: приложение на Flutter, `screen_view` (с 07.10) без имени экрана — экран пополнения не виден; версии приложения нет. `default.pg_users_ext.mbank_id` пуст у всех регистраций с 12.10; регистрации за последнюю неделю догружаются с опозданием. Отчёт `S09_12.11-25.11/Кнопка-пополнения-и-конверсия_2026-11-25.md`.
- 2026-11-25, GA4 в ClickHouse ds 6: `raw.ga4_events` (product mashina/house/bazar, platform, `app_info` с версией приложения: `JSONExtractString(app_info,'version')`; app с 01.09, mashina web с 15.10) — полнее `raw.events`. Время `event_timestamp` совпадает с `raw.transactions.created_at` через `toUnixTimestamp64Milli`. Пополнение в приложении Mashina не размечено (cashin_* — 2 теста 20.10); единственный вход на экран — `promo_bottomsheet_action` с action=top_up, type=insufficient_funds. Сайт: `page_view` `/profile/balance`, `balance_topup_started` (срабатывает до page_view, это клик входа), `balance_top_up_method_select`, `balance_top_up_success`; с 28.10 `report_insufficient_balance_shown` → `balance_topup_clicked` → `balance_topup_screen_viewed`. В House есть полная воронка `balance_view` → `balance_topup_*`.
