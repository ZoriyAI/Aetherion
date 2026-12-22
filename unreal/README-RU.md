# Нативная локализация Aetherion для Unreal Engine

Это отдельный минимальный проект интеграции и проверки локализации. Он не переносит Web-игру, не содержит нового интерфейса, игровых механик или сетевого клиента. Движок остаётся внешним; проверенная установленная версия — UE 5.9.0, CL 61469031.

`AetherionLocalization` — runtime-модуль с CSV String Tables и Blueprint API. `AetherionLocalizationEditor` содержит только нативный проверочный commandlet. Для интеграции в другой UE-клиент перенесите runtime-модуль, его зависимость в Target/Build.cs, CSV, скомпилированные ресурсы и настройки локализации. Проверочный editor-модуль в игровой пакет не включается.

## Источники и владение текстом

Редактируйте [locales/canonical/ui.json](../locales/canonical/ui.json) в корне репозитория. После изменений выполняйте `npm run sync:locales`, затем `npm run verify:locales`. Поле `nativeUse` объясняет назначение ключа, если он нужен только нативному клиенту. На текущем срезе в каталоге 825 ключей. В CSV попадают ещё 19 служебных форм для счётчиков и точного нуля.

Сгенерированный статический текст находится в четырёх `Content/Localization/Tables/ST_UI_*.csv`: Common, Lobby, Combat, SharedPhone. Они регистрируются через `LOCTABLE_FROMFILE_GAME`, собираются штатным GatherTextFromSource и доступны по ID `ST_UI_Common`, `ST_UI_Lobby`, `ST_UI_Combat`, `ST_UI_SharedPhone`. Это CSV-регистрация; `.uasset` String Table и пути `/Game/...ST_UI_*` не создавались и не подменяют эти ID.

Нативная культура — `en-US`, перевод — `ru-RU`. Проверенные русские переводы находятся в `Content/Localization/Translations.ru-RU.json`; runner переносит их в экспортированные движком `.po`, затем импортирует штатным commandlet. Каталог включает 25 CSV-ключей и один C++ `LOCTEXT` ошибки связи. Используются полные IETF-коды, без параллельных копий переводов `ru`/`en`.

Сгенерированные имена героев, классов мира и реплики остаются собственностью сервера. Именованные параметры передаются как culture-invariant `FText`; смена культуры не переводит и не меняет их. Новый запрос к серверу должен получить `GetActiveBackendLocale()` через сетевого владельца, подписанного на `OnCultureChanged`. Сам модуль не выполняет сетевых запросов и не переписывает уже полученный журнал.

## API для Blueprint и C++

`UAetherionUiLibrary` предоставляет:

- `UiText(TableId, Key)` — локализованный `FText` из зарегистрированной CSV-таблицы.
- `BuildTurnBanner(PlayerName, HeroName, DiegeticClassName)` — именованный шаблон очереди хода.
- `FormatSpellSlots(Count)` — настоящие ICU one/few/many формы.
- `FormatSeatPrompt(SeatIndex)` и `FormatPrivateCurtain(PlayerName)`.
- `GetNetworkUnavailable()` читает `ST_UI_Common/NetworkUnavailable`.
- `FormatUiCount(TableId, Key, Count, AdditionalArguments)` принимает число, включая дробные значения. Для фраз готовности передавайте числовой `Total` отдельно. `FormatMovementAvailable(0)` выбирает самостоятельное сообщение без числа.

`UAetherionLocaleSubsystem` доступен как GameInstance Subsystem. `SetLanguage(CultureCode, SaveToConfig)` принимает только `ru-RU` и `en-US`, переключает культуру и публикует Blueprint multicast `OnCultureChanged`. Для тестов используется `SaveToConfig=false`; игра может явно сохранять пользовательский выбор.

У `FormatSpellSlots` аргумент `Count` остаётся целым `FFormatArgumentValue`: предварительное преобразование в `FText::AsNumber` лишает plural modifier числовой семантики. Форма отображения остаётся частью `FText::Format`, а не конкатенацией в production API.

## Воспроизводимая сборка и проверка

Укажите корень уже установленного движка и **новый** каталог receipts. Скрипт не скачивает зависимости и ничего не удаляет:

```sh
python3 unreal/Scripts/localize.py \
  --engine /path/to/Unreal \
  --receipts "$PWD/.local/alpha4/ue-new-run" \
  --build
```

`--build` собирает `AetherionEditor Linux Development` штатным UnrealBuildTool с `-NoEngineChanges`, `-NoHotReloadFromIDE` и тремя параллельными действиями. При уже собранных модулях его можно опустить. Сборочные и пользовательские файлы остаются в локальных `Binaries`, `Intermediate`, `Saved` и исключены из Git вложенным `.gitignore`.

Runner выполняет настоящий движок с `-NullRHI -unattended -nop4 -nosplash -nosound`:

1. `-run=GatherText -config=.../Game_Gather.ini` — собирает C++ LOCTEXT и CSV-макросы, создаёт manifest/archive, экспортирует `.po`.
2. Переносит проверенный перевод в `.po`, сохраняя namespace/key/source.
3. `Game_Import.ini` — импортирует `.po`.
4. `Game_Compile.ini` — создаёт настоящие `Game.locres` обеих культур и `Game.locmeta`.
5. `-run=AetherionLocalizationProbe -culture=ru-RU`, затем `en-US` и отдельно `-LEET`.

Нативный probe проверяет чтение скомпилированного `.locres`, named placeholders, неизменность server-owned имён, plural для 0/1/2/4/5/11/21, Blueprint reflection и смену языка у уже удерживаемого `FText`. Editor commandlet сначала выбирает доступную культуру движка (`en-US` может стать `en`), поэтому probe отдельно сохраняет `editorStartupCulture` и применяет запрошенный `-culture` через нативный `SetCurrentCulture`. Ресурсы загружаются явно через `UpdateFromLocalizationResource`, поскольку это не игровой runtime/PIE. Поэтому эти receipts не доказывают автоматическую загрузку localization paths в упакованной игре.

`-LEET` не следует считать универсальной возможностью Shipping. В проверенной ветке парсер находится в `TextLocalizationManager.cpp` под `#if ENABLE_LOC_TESTING`; реальная работоспособность устанавливается отдельным commandlet receipt с культурой `LEET` и преобразованным статическим текстом. Псевдолокаль не передаётся backend API.

В проверенном редакторе UE 5.9.0 псевдолокализация меняет `|plural` на `|plur@l`. Для `-LEET` используйте `FormatUiCount` и производные методы. Они выбирают целое предложение через правила исходной культуры и передают его в String Table. Для RU/EN сохраняются штатные числовые аргументы и история форматирования `FText`. После смены языка уже созданный текст с числом 21 изменился с `21 slots` на `21 ячейка`.

Из девяти счётчиков и 13 значений, включая 1,5, образуются 117 сравнений на каждую культуру. Команда дополнительно выполняет `-LEET -RawPluralGate`. В UE 5.9.0 вызов исходной грамматики вернул код 1 с `pass=false`. В этом случае общий результат равен `pass_with_engine_limitation` только при успешном прикладном API и отдельных проверках обеих рабочих культур. Проверьте `summary.json`, `LEET.json` и `LEET-raw.json` вместе.

## Упаковка и честные границы

`DefaultGame.ini` включает `LocalizationPaths`, культуры `ru`, `ru-RU`, `en`, `en-US`, `InternationalizationPreset=All` и UFS staging CSV-каталога. Это конфигурация подготовки упаковки, а не receipt собранного `.pak`.

UMG/Slate-виджеты, input, шрифты и их кириллический fallback, отображение длинных строк, реальная сеть и cook/package не создавались и не проверялись. Без отдельного cook/package и readback содержимого пакета нельзя заявлять приёмку Shipping/Android/iOS. Для будущего UI используйте `FText`, named Format Text и шрифты с кириллицей; динамический текст должен прийти от сервера в выбранной локали.

В `architecture.cue` сохранён контракт модулей/культур. Исполняемый `cue` отсутствовал в PATH этой проверки; `cue vet/export` не заявляется выполненным. Реальную структуру C++/Build.cs/.uproject проверяет выполненная нативная сборка.

Точные результаты текущего запуска и ограничения сохраняются в проектном `.local/alpha4/ue*` checkpoint и `summary.json`; наличие файлов или успешная сборка сами по себе не являются приёмкой игры.
