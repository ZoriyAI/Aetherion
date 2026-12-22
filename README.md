# Aetherion · Голос миров

Русско-английская одиночная настольная RPG в браузере. Игрок вместе с ведущим задаёт мир и героя, выбирает путь по карте, разговаривает, заключает сделки, рискует в бою и возвращается к сохранённой партии. Голос и текст работают через один сервер сессий.

**0.1.0-alpha.1** — предварительная сборка для аудита по Master Kit v14. [Задание проектировщику](docs/REVIEW_PROMPT_RU.md) · [Проверки и открытые вопросы](docs/AUDIT.md) · [240 сценариев](docs/balance-v14.csv).

![Интерфейс игры в браузере](docs/images/play.png)

## Запуск на одном компьютере

Нужны Node.js от 24 с поддержкой запуска TypeScript, npm и браузер с WebGL. Для тестов нужен ещё Python 3. Проверено на Linux. Если для better-sqlite3 нет готовой сборки, потребуется инструментарий сборки нативных модулей Node.js.

```sh
npm ci
npm start
```

Откройте [127.0.0.1:4387](http://127.0.0.1:4387/). Начните новую сессию, заполните карточки во время интервью, подтвердите создание мира и выберите действие в сцене. Если ведущий запросил бросок, дождитесь результата. Обновите вкладку, чтобы проверить восстановление партии. Для отдельного тестового сохранения можно указать переменную `AETHERION_DB`. База по умолчанию находится в `.local/data/aetherion.sqlite`. Сервер слушает только локальный интерфейс. Порт задаёт `PORT`.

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
npm run verify:matrix
npm run smoke
```

Для браузерного прогона задайте `AETHERION_CHROME`, если Chrome расположен вне `/usr/bin/google-chrome`. Скрипт использует отдельную БД и сохраняет отчёт и кадры в `.local/`. Для проверки лица задайте `AETHERION_FACE_PROOF_WAV` с путём к тестовой записи речи и запустите `node scripts/face-proof.mjs`. Для `node scripts/speech-proof.mjs` нужны локальные голосовые сервисы.

Полная проверка исходной поставки требует отдельно полученный от автора и распакованный комплект v14. Укажите каталог, содержащий `engine`, `docs` и `scripts`.

```sh
AETHERION_KIT=/path/to/aetherion_pilot_master_kit_v14 npm run verify:kit
```

## Что проверять в коде

* `engine/` содержит шесть эталонных модулей. `scripts/v14_master_dnd2024_world_physics_sim.py` воспроизводит авторский расчёт.
* `src/server.ts`, `src/session.ts`, `src/game.ts` и `src/store.ts` ведут живую партию. `packages/rules-engine/` реализует дополнительные правила. Достижимость каждого правила из игры проверяется отдельно.
* `web/` содержит интерфейс, Three.js, анимацию лица, физику и воспроизведение костей. В `art/` находятся сценарии Blender. Для игры достаточно двух готовых GLB. Для повторной сборки ведущего нужен исходный портрет, который отдельно не распространяется.
* [Стартовый экран](docs/images/start.png) · [Фракции на узком экране](docs/images/factions.png).

## Источники правил

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/legalcode).

Правила адаптированы для программного исполнения и локализованы. Баланс одиночной игры, генерация мира, экономика и отношения фракций содержат авторские изменения. Проект не является официальным продуктом Wizards of the Coast.
