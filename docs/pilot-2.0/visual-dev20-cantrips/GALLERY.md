# Aetherion Pilot 2.0 · боевые заговоры · рабочая ветка dev.20

[Игровой код 466e63e](https://github.com/ZoriyAI/Aetherion/tree/466e63ede41921bb14b1488280d76ac8f44ff0cb) · [Указатель всех 30 наблюдений](screens.tsv) · [Основная галерея dev.19.1](https://github.com/ZoriyAI/Aetherion/blob/bcb26c9b3a75602961ba18daa9511a951fe30138/docs/pilot-2.0/visual-dev19-1/GALLERY.md)

Кадры показывают действующий мобильный клиент в Chrome. Это исходный материал для художников и проектирования интерфейса Blender и Unreal. Рабочая ветка пока не выпущена. Проверка физического телефона, живого ИИ и партии с людьми сюда не входит.

## Сервер и клиент

Шесть отдельных партий на вымышленных данных. Каждая прошла через браузер, HTTP, Kotlin и SQLite с программно заданными ответами рассказчика. Движок разрешал бой и бросал кости. Русский и английский прогоны независимы, поэтому их результаты могут отличаться. Имена героев и жителей относятся к содержанию мира и сохраняют исходный язык.

24 наблюдения дают 18 уникальных PNG. В каждой партии кадр после перезапуска сервера побайтно совпадает с кадром после перезагрузки страницы. В таблице сохранены обе строки и SHA-256. Расход ячеек во всех шести случаях равен нулю.

| Заговор | Язык | Исход | Кости на экране | Урон |
|---|---|---|---|---|
| sacred-flame | RU | спасбросок провален | 2, 6 | 6 |
| sacred-flame | EN | спасбросок успешен | 14 | 0 |
| eldritch-blast | RU | попадание | 13, 5, 1 | 1 |
| eldritch-blast | EN | попадание | 10, 8, 3 | 3 |
| poison-spray | RU | промах | 19, 3 | 0 |
| poison-spray | EN | попадание | 15, 6, 7 | 7 |

### sacred-flame

| Состояние | Русский · 390 × 844 | English · 412 × 915 |
|---|---|---|
| Выбор цели | [![Выбор цели RU](png/sacred-flame-RU-choice.png)](png/sacred-flame-RU-choice.png) | [![Выбор цели EN](png/sacred-flame-EN-choice.png)](png/sacred-flame-EN-choice.png) |
| Результат | [![Результат RU](png/sacred-flame-RU-result.png)](png/sacred-flame-RU-result.png) | [![Результат EN](png/sacred-flame-EN-result.png)](png/sacred-flame-EN-result.png) |
| Восстановление страницы и повторный вход после перезапуска сервера | [![Восстановление страницы и повторный вход после перезапуска сервера RU](png/sacred-flame-RU-reload.png)](png/sacred-flame-RU-reload.png) | [![Восстановление страницы и повторный вход после перезапуска сервера EN](png/sacred-flame-EN-reload.png)](png/sacred-flame-EN-reload.png) |

### eldritch-blast

| Состояние | Русский · 390 × 844 | English · 412 × 915 |
|---|---|---|
| Выбор цели | [![Выбор цели RU](png/eldritch-blast-RU-choice.png)](png/eldritch-blast-RU-choice.png) | [![Выбор цели EN](png/eldritch-blast-EN-choice.png)](png/eldritch-blast-EN-choice.png) |
| Результат | [![Результат RU](png/eldritch-blast-RU-result.png)](png/eldritch-blast-RU-result.png) | [![Результат EN](png/eldritch-blast-EN-result.png)](png/eldritch-blast-EN-result.png) |
| Восстановление страницы и повторный вход после перезапуска сервера | [![Восстановление страницы и повторный вход после перезапуска сервера RU](png/eldritch-blast-RU-reload.png)](png/eldritch-blast-RU-reload.png) | [![Восстановление страницы и повторный вход после перезапуска сервера EN](png/eldritch-blast-EN-reload.png)](png/eldritch-blast-EN-reload.png) |

### poison-spray

| Состояние | Русский · 390 × 844 | English · 412 × 915 |
|---|---|---|
| Выбор цели | [![Выбор цели RU](png/poison-spray-RU-choice.png)](png/poison-spray-RU-choice.png) | [![Выбор цели EN](png/poison-spray-EN-choice.png)](png/poison-spray-EN-choice.png) |
| Результат | [![Результат RU](png/poison-spray-RU-result.png)](png/poison-spray-RU-result.png) | [![Результат EN](png/poison-spray-EN-result.png)](png/poison-spray-EN-result.png) |
| Восстановление страницы и повторный вход после перезапуска сервера | [![Восстановление страницы и повторный вход после перезапуска сервера RU](png/poison-spray-RU-reload.png)](png/poison-spray-RU-reload.png) | [![Восстановление страницы и повторный вход после перезапуска сервера EN](png/poison-spray-EN-reload.png)](png/poison-spray-EN-reload.png) |

## Контрольные состояния клиента

Отдельные шесть кадров из 18 тестов отображения на имитации ответов API. У обоих языков размер 412 × 915. Они показывают вёрстку редких исходов. По ним нельзя судить о расчётах сервера.

| Спасбросок цели | Русский | English |
|---|---|---|
| Провал | [![Провал RU](png/RU-failed.png)](png/RU-failed.png) | [![Провал EN](png/EN-failed.png)](png/EN-failed.png) |
| Успех | [![Успех RU](png/RU-succeeded.png)](png/RU-succeeded.png) | [![Успех EN](png/EN-succeeded.png)](png/EN-succeeded.png) |
| Автоматический провал | [![Автоматический провал RU](png/RU-automatic.png)](png/RU-automatic.png) | [![Автоматический провал EN](png/EN-automatic.png)](png/EN-automatic.png) |

## Как повторить

В игровом срезе из ссылки выше откройте [verify-cantrips.mjs](https://github.com/ZoriyAI/Aetherion/blob/466e63ede41921bb14b1488280d76ac8f44ff0cb/ops/pilot-2.0/lan/verify-cantrips.mjs) и [тесты клиента](https://github.com/ZoriyAI/Aetherion/blob/466e63ede41921bb14b1488280d76ac8f44ff0cb/pilot-v2/mobile-shell/test/campaign-cantrips.test.mjs). Используйте изолированную тестовую кампанию. Новый прогон может изменить значения бросков. Сравнивайте видимые исходы с квитанцией этой же партии и повторным открытием её сохранения.

Для проверки файлов распакуйте ZIP в отдельную папку и выполните в ней `sha256sum -c SHA256SUMS.txt`. Каждая строка screens.tsv ссылается на исходный PNG без ретуши.
