# Рывок и Уклонение за одним телефоном

Реальный мобильный клиент и распакованный сервер на [16cb3e9](https://github.com/ZoriyAI/Aetherion/commit/16cb3e92a2aad7ef11db32982da242aa1e06ff2b). Четыре вымышленных героя, действия ботов и программные ответы ведущего. Прогоны выполнены в Chrome на размерах 390×844 и 412×915. Интерфейс на двух языках, имена героев и жителей относятся к созданному миру. Физическая проверка за столом и рендер Unreal остаются отдельными этапами.

После действия результат остаётся над панелью управления. Браузер сверял его видимость, повтор команды, устаревшую ревизию и повторный вход. Серверная проверка сравнивала состояние и историю в SQLite до и после перезапуска. Два независимых запуска могут дать разный порядок инициативы.

Одинаковые кадры сохранены один раз. Все наблюдения, включая повторную загрузку, перечислены в [таблице](screens.tsv).

## RU · 390×844

| Этап | Рывок | Уклонение |
|---|---|---|
| До выбора | [![До выбора](png/RU-DASH-choice.png)](png/RU-DASH-choice.png) | [![До выбора](png/RU-DODGE-choice.png)](png/RU-DODGE-choice.png) |
| Сразу после | [![Сразу после](png/RU-DASH-result.png)](png/RU-DASH-result.png) | [![Сразу после](png/RU-DODGE-result.png)](png/RU-DODGE-result.png) |
| После перезапуска сервера | [![После перезапуска сервера](png/RU-DASH-result.png)](png/RU-DASH-result.png) | [![После перезапуска сервера](png/RU-DODGE-result.png)](png/RU-DODGE-result.png) |

### Передача устройства

[![Экран передачи](png/RU-handoff-4.png)](png/RU-handoff-4.png)

## EN · 412×915

| Этап | Рывок | Уклонение |
|---|---|---|
| До выбора | [![До выбора](png/EN-DASH-choice.png)](png/EN-DASH-choice.png) | [![До выбора](png/EN-DODGE-choice.png)](png/EN-DODGE-choice.png) |
| Сразу после | [![Сразу после](png/EN-DASH-result.png)](png/EN-DASH-result.png) | [![Сразу после](png/EN-DODGE-result.png)](png/EN-DODGE-result.png) |
| После перезапуска сервера | [![После перезапуска сервера](png/EN-DASH-result.png)](png/EN-DASH-result.png) | [![После перезапуска сервера](png/EN-DODGE-result.png)](png/EN-DODGE-result.png) |

### Передача устройства

[![Экран передачи](png/EN-handoff-4.png)](png/EN-handoff-4.png)
