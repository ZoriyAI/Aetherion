# Aetherion · Голос миров

Aetherion создаётся для друзей, которым хочется сыграть в настольную D&D, но не удалось найти ведущего. Ведущий должен описывать обстановку, выслушивать свободные заявки, уточнять намерения, применять правила и возвращать игрокам право выбора. У каждого за столом должен быть собственный герой и возможность вовремя вмешаться.

**[v0.1.0-alpha.6](https://github.com/ZoriyAI/Aetherion/releases/tag/v0.1.0-alpha.6) · предварительный выпуск для независимого аудита.** Условия допуска к личной партии пока не выполнены. Проверяем пилот на одном ПК и iPhone в домашней сети Wi-Fi. Все игровые решения, голос и база остаются на ПК.

Играть можно в браузерном клиенте. Сервер ведёт стол на 1–4 места, хранит состояние и обрабатывает подтверждения и реакции. Проект [Unreal Engine](unreal/README-RU.md) пока проверяет нативную локализацию. У него ещё нет игрового интерфейса, подключённого стола или собранной версии для iPhone.

[Что изменилось](docs/RELEASE-alpha6-RU.md) · [Выгрузка для аудита](docs/srd-review/README-RU.md) · [Проверка источников](docs/SRD-REVIEWED-SOURCES-RU.md) · [Справочник и импорт 2024](docs/SRD-IMPORT-RU.md) · [Матрица расхождений](docs/TABLETOP-BLUEPRINT-REVIEW-RU.md) · [Проверка по книгам](docs/ARCHITECT-FULL-TABLE-REVIEW-RU.md) · [Обзор клиента](docs/UE-TABLE-REVIEW-RU.md) · [Сеть для телефона](docs/PHONE-LAN-RU.md) · [Предыдущий выпуск](docs/RELEASE-alpha4-RU.md)

### Что изменилось после ревью 0253413

- Правки русского и английского интерфейсов вносятся в [единый каталог](locales/canonical/ui.json). Команда `npm run sync:locales` обновляет браузер и String Tables Unreal. `npm run verify:locales` проверяет совпадение файлов и использование ключей.
- [Подключение iPhone](docs/PHONE-LAN-RU.md) поддерживает один процесс игры с локальным входом для ПК и защищённым HTTPS/WSS для домашней сети. Имена героев, реплики и личные сообщения остаются данными партии.
- [Экспорт из Blender](docs/KEEPER-EXPORT-RU.md) и [проверка модели](docs/KEEPER-QA-RU.md) готовятся к замене фронтального рельефа. `npm run verify:keeper` сейчас завершается ошибкой. Для полноценной головы остаются открыты шесть критериев.

Условие перехода к следующему этапу закреплено в [правилах проекта](AGENTS.md). Пилот ещё требует проверки всей партии по D&D 2024, визуальной приёмки и проверки на устройстве.

## Запуск на одном компьютере

Нужны Node.js от 24 с поддержкой запуска TypeScript, npm и браузер с WebGL. Для тестов нужен ещё Python 3. Проверено на Linux. Если для better-sqlite3 нет готовой сборки, потребуется инструментарий сборки нативных модулей Node.js.

```sh
npm ci
npm start
```

1. Откройте [общий экран](http://127.0.0.1:4387/shared.html) на компьютере, где запустили сервер. Выберите число игроков и профиль правил, опишите мир, затем по очереди подтвердите героев.
2. Удерживайте свою кнопку, пока говорите, или введите текст. Однозначная заявка выполняется сразу. Если ведущий просит уточнение, проверьте, как он понял действие. Если персонаж должен ответить на действие врага, выберите реакцию или откажитесь.
3. Для отдельных мест откройте [комнату](http://127.0.0.1:4387/table.html) в нескольких профилях браузера. Для одиночной игры и старых сохранений откройте [главную страницу](http://127.0.0.1:4387/).

База по умолчанию находится в `.local/data/aetherion.sqlite`. Браузер хранит данные возврата к своему месту. Адрес `127.0.0.1` доступен только на том же компьютере.

### Ведущий и речь

Без весов моделей можно пройти текстовую ветку со встроенным сценарием. Это отдельный режим, который не подтверждает работу ИИ. Для локальной модели с совместимым API задайте адрес и идентификатор загруженной модели перед запуском. На машине разработчика использована следующая конфигурация.

```sh
export AETHERION_LLM_URL=http://127.0.0.1:8080/v1
export AETHERION_LLM_MODEL=qwen4-local
export AETHERION_LLM_TIMEOUT_MS=35000
export AETHERION_SPEECH_URL=http://127.0.0.1:18388
npm start
```

Для голосового режима нужен отдельный процесс `node scripts/speech-start.mjs`. Он читает `.local/voice-runtime.json` или файл из `AETHERION_SPEECH_CONFIG`. Укажите локальные пути к доверенным моделям Silero и Whisper, а также к Python с PyTorch, NumPy и openai-whisper. Пример для CPU приведён ниже. Веса, записи голоса и история партий в репозиторий не входят.

```json
{
  "python": "/opt/voice/bin/python",
  "ttsRu": "/opt/models/ru.pt",
  "ttsEn": "/opt/models/en.pt",
  "stt": "/opt/models/small.pt",
  "port": 18388,
  "threads": 4,
  "sttDevice": "cpu"
}
```

Проверьте `/health` и `/audio/status`, затем прослушайте ответ и убедитесь, что после перезагрузки восстановилась та же сцена. Не открывайте локальный сервер в интернет.

## Проверки

```sh
npm run check
npm run verify:rules
npm test
npm run verify:parity
npm run verify:public
npm run verify:table
npm run verify:shared-browser
npm run smoke
npm run verify:world
npm run verify:mobile-combat
```

`npm run verify:table` проверяет вход, отдельные WebSocket-подключения и общий экран с 1–4 местами. `npm run verify:balance:strict` запускает длительный прогон строгого одиночного боя. Для голосовой проверки общего экрана включите локальный сервис и выполните `AETHERION_SHARED_VOICE_LIVE=1 npm run verify:shared-browser`.

Для браузерного прогона задайте `AETHERION_CHROME`, если Chrome расположен вне `/usr/bin/google-chrome`. Скрипт использует отдельную БД и сохраняет отчёт и кадры в `.local/`. Для проверки лица задайте `AETHERION_FACE_PROOF_WAV` с путём к тестовой записи речи и запустите `node scripts/face-proof.mjs`. Для `node scripts/speech-proof.mjs` нужны локальные голосовые сервисы.

Команды выше работают без закрытых комплектов автора. Для проверки исходных манифестов и авторской симуляции укажите оба распакованных комплекта.

```sh
AETHERION_KIT=/path/to/aetherion_pilot_master_kit_v15 AETHERION_KIT_V16=/path/to/aetherion_pilot_master_kit_v16 npm run verify:kit
```

## Что проверять в коде

* `src/table-store.ts` управляет комнатами, `src/shared-device.ts` использует оркестратор v16, `src/table-scene.ts` ведёт сцену, `src/party-combat.ts` управляет инициативой и реакциями.
* [Изменения v15](docs/RELEASE-v15-RU.md) и [баланс alpha.2](docs/balance-v15-live.md) сохранены для сравнения. Исторические команды `npm run verify:matrix` и `npm run verify:kit:v14` относятся к v14.
* `src/server.ts`, `src/session.ts`, `src/game.ts` и `src/store.ts` ведут живую партию. `packages/rules-engine/` реализует дополнительные правила. Достижимость каждого правила из игры проверяется отдельно.
* `web/` содержит интерфейс, Three.js, анимацию лица, физику и воспроизведение костей. В `art/` находятся сценарии Blender. Клиент загружает три GLB для головы ведущего, корпуса d20 и каменной арены. Для повторной сборки ведущего нужен исходный портрет, который отдельно не распространяется.
* [Мобильный бой](docs/images/class-combat-v15.png) · [Отчёт об alpha.1](docs/AUDIT.md) · [Матрица v14](docs/balance-v14.csv).

## Источники правил

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/legalcode).

Правила адаптированы для программного исполнения и локализованы. Баланс одиночной игры, генерация мира, экономика и отношения фракций содержат авторские изменения. Проект не является официальным продуктом Wizards of the Coast.
