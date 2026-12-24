# Проверка подписей сцен 06 и 07

Из pilot-v2 выполните команды в окружении с Node 24, установленными Playwright и движками Chromium и WebKit.

```sh
python3 -B verification/dev4-visual.py
(cd client-i18n && npm ci --ignore-scripts && npm run check)
node verification/hearth/mobile.mjs /path/to/new/output
```

При отдельной установке Playwright задайте PLAYWRIGHT_MODULE как абсолютный путь
к playwright или playwright-core, а CHROMIUM_PATH и WEBKIT_PATH как пути к запускаемым файлам.
Тест без сети загружает чистые JPG из docs/references/dev4, подставляет переводы
через клиентский адаптер ICU, переключает язык касанием и проверяет границы
и перекрытия текста. На каждом движке получается 16 PNG. Это проверка графической
композиции с числами и именем из эталона. Она не открывает доступ к партии,
не проверяет PTT и не отправляет игровые команды.

Для проверки живой книги предметов запустите на отдельном порту сервер из
ops/pilot-2.0/lan с пустым AETHERION_PREVIEW_HOME. Задайте PILOT_SHOTS,
затем передайте URL сервера с завершающим слешем по очереди verify-drawer.cjs,
verify-mobile.cjs и verify-browser.cjs из того же каталога через node.
Проверки создают учебные сохранения. Не указывайте домашний экземпляр.
