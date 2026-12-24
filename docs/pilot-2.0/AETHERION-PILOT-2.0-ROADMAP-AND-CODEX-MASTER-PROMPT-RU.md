# Aetherion Pilot 2.0 — Анализ кодовой базы, дорожная карта и Мастер-Промпт для Codex (Этапы 1.5–4)

- **Базовый коммит Pilot 2.0:** `b8dcd4e0322efe320bf10e43f905435c84d60f6c` (`v2.0.0-dev.1`, ветка `pilot-2.0/stage-1-domain-and-arch`)
- **Проверенный Pilot 1.0 (для справки):** `710c5414d6afbfac7fb31b49d54ee10985c82773` (`review/ue-table-v16`)
- **Архив независимого тройного аудита:** `Aetherion-Both-Pilots-b8dcd4e-Triple-Audit-RU.zip` (SHA-256: `e67294d342df4029c22089ab2c17a189eff62fcb44ad2c301738c77cce35f9e5`)

## 1. Аудит текущего состояния: не увёл ли Codex проект «в траву»?

**Вердикт:** фундамент `pilot-v2` архитектурно чистый и **не уведён в траву**.
- 8 изолированных Gradle-модулей (`core-domain`, `core-rules`, `catalog-store`, `observer-projection`, `world-skin`, `ai-director`, `server-app`, `arch-tests`), строгие `ktlint`, `detekt` и `22` архитектурных гейта (`arch-tests`) реально удерживают границы слоёв.
- Все 16 замечаний первого аудита (`P2-01a..P2-12`) и регрессия `SaveSchema.kt` из `20040d9` закрыты честно.

**3 реальных перекоса, остановленные аудитом перед стартом Этапа 2:**
1. **`DEV1-P2-01` (HIGH — исправлено патчами `patches/pilot2/0001..0002`):** `ReviewedItemComponentPolicy.kt` + `item-capability-grants.json` разрешали свет 20/40 фт только для `weapon:club` и отклоняли любые не-светящиеся кастомные предметы с `baseBlueprintId = null` (например, обычный ключ или мешочек). После патчей все `235/235` JVM-тестов, `46/46` TS-тестов и `check-distribution.sh` (в обоих режимах) проходят чисто.
2. **`DEV1-P2-02` (HIGH — исправить на Этапе 1.5):** `StateInvariantChecker.kt:50` и `AiRecipeValidator.kt:103` запрещают экипировать любое не-`Light` одноручное оружие в `OFF_HAND`. По D&D 2024 RAW (PHB 2024, стр. 203 *Dual Wielder*, стр. 213 *Light*) держать одноручное оружие в другой руке можно — свойство `Light` ограничивает только бонусную дополнительную атаку.
3. **`DEV1-P2-03` (HIGH — исправить на Этапе 1.5):** в `catalog-v2.sqlite` у `339/339` заклинаний `mech_spells.range_text = NULL` (ключ `range` потерян на этапе импорта в `reviewed_records.mechanics_json`), у `331/331` монстров `mech_monsters.hover = NULL`, а `entity_parts` и `entity_relations` содержат `0` строк.

## 2. Чего не хватает до полноценного играбельного Пилота 2.0 с клиентом

На коммите `b8dcd4e` реализован только фундамент Этапа 1:
- `server-app/Main.kt` — консольная утилита на 30 строк для проверки одного предмета и изоляции `p1`/`p2`.
- `core-rules` — только 5 файлов (`AiRecipeValidator`, `RollDifficulty`, `RuleModifier`, `StateInvariantChecker`, `TableEngine`).
- `client-i18n` — только TypeScript-библиотека форматирования ICU (`46` тестов), браузерного клиента в `pilot-v2` ещё нет.

Для полноценной настольной D&D 2024 с физикой мира, механиками объектов, ИИ-Архитектором, ИИ-ГМ и чистым клиентом необходимо последовательно построить 4 блока:
- **Этап 1.5:** закрытие долгов фундамента (`0001..0002`, `OFF_HAND` RAW, re-ETL `range_text`/`hover` из SRD 5.2.1, тест миграции v1 -> v2).
- **Этап 2:** полный движок правил D&D 2024, заклинания, 3D-физика мира и разрушаемые/интерактивные объекты (`core-domain` + `core-rules`).
- **Этап 3:** `LlmPort` (ИИ-Архитектор мира + ИИ-ГМ строго через `EngineEventLog`) и сетевой Ktor HTTP + WebSocket сервер (`ai-director` + `server-app`).
- **Этап 4:** полноценный браузерный клиент `pilot-v2/client-web` (React + TypeScript + Vite поверх `client-i18n`) и запуск одной командой `pilot-v2/run-pilot.sh`.

## 3. Мастер-Промпт для агента-кодера Codex

Ниже — готовое ТЗ, которое можно передать Codex напрямую.

```markdown
Ты — ведущий инженер и разработчик Aetherion Pilot 2.0 (Kotlin/JVM + TypeScript).
Работай в новой ветке `pilot-2.0/playable-vertical-slice` от коммита `b8dcd4e0322efe320bf10e43f905435c84d60f6c` (или продолжи `pilot-2.0/stage-1-domain-and-arch`, сохраняя чистую историю по этапам).

ГЛАВНАЯ ЦЕЛЬ:
Довести Pilot 2.0 до полноценного, безбагового, играбельного вертикального среза настольной D&D 2024 с настоящим браузерным клиентом (`client-web`), сетевым сервером (`server-app`), полным физическим и боевым движком (`core-domain` / `core-rules`), ИИ-Архитектором мира и ИИ-ГМ (`ai-director`).
Владелец должен запустить проект одной командой, открыть браузер, создать произвольный мир и персонажа по D&D 2024 и реально играть соло или вчетвером с друзьями как за живым настольным столом.

ЖЁСТКИЕ ЗАПРЕТЫ (нарушение любого пункта = провал приёмки):
1. НЕ ослаблять существующие тесты, `arch-tests`, `ktlint`, `detekt` или проверки контрольных сумм SHA-256.
2. НЕ хардкодить названия миров, сцен, квестов или предметов (`weapon:club` и т.п.) в `core-domain`, `core-rules`, `observer-projection` или `server-app`. Все механики обязаны работать одинаково в любом мире (фэнтези, киберпанк, подводный мир, орбитальная станция, пустыня, небесный архипелаг).
3. НЕ выдумывать отсутствующие числа SRD 5.2.1. Все недостающие поля каталога извлекаются исключительно из канонического источника SRD 5.2.1 в `docs/srd-review/`.
4. НЕ давать ИИ-ГМ права напрямую менять HP, слоты, инвентарь, позиции, свет, состояния или результаты бросков. ИИ генерирует только типизированный `ActionProposal` / `WorldBlueprint`, а исполняет и валидирует ТОЛЬКО `core-rules`.
5. НЕ переносить из Pilot 1.0 legacy TypeScript-боёвку, 3D-ассет `web/assets/gm_elder_head.glb` (провален `verify:keeper` 4/10) или тесты, завязанные на регулярки по локализованному тексту UI (`scripts/smoke.mjs:200`).
6. Никаких заглушек, неработающих кнопок, фиктивных формул или `TODO` в пользовательском интерфейсе.

СТРОГИЙ ПОРЯДОК ВЫПОЛНЕНИЯ (после каждого этапа — полная приёмка и отдельный зелёный коммит):

### ЭТАП 1.5 — Закрытие долгов фундамента (обязательно до кода боёвки)
1. Примени патчи аудита из `patches/pilot2/`:
   - `0001-generalize-reviewed-item-component-policy.patch` (убирает жёсткий whitelist `weapon:club`, разрешает немагический свет 20/40 фт на любом проверенном `weapon:*` и немагические `KeyComponent`/`ContainerComponent` при `baseBlueprintId = null`, сохраняя запрет на `ConsumableComponent` и свет > 20/40 фт).
   - `0002-add-dev1-regression-and-six-world-tests.patch` (регрессионные тесты и инвариантность на 6 мирах).
2. Исправь `DEV1-P2-02` (D&D 2024 RAW для `OFF_HAND`):
   - В `StateInvariantChecker.kt` и `AiRecipeValidator.kt` разреши экипировать любое одноручное оружие (`handsRequired == 1`) в слот `OFF_HAND`.
   - Проверку свойства `Light` (и исключения фита `Dual Wielder`) вынеси строго в правило бонусной дополнительной атаки в Этапе 2.
   - Обнови `EquipmentIdentityAndSlotsTest` с явной ссылкой на PHB 2024 p. 203 & p. 213.
3. Исправь `DEV1-P2-03` (`catalog-v2.sqlite`):
   - Доизвлеки из канонического SRD 5.2.1 поле `range` для всех 339 заклинаний (`mech_spells.range_text` + структурированные `range_ft`, `area_shape`, `area_size_ft`) и булев флаг `hover` для всех летающих монстров (`mech_monsters.hover`).
   - Пересобери `catalog-v2.sqlite`, обнови `SHA256SUMS` и добавь контрактные тесты в `SqliteCatalogContractTest` на `spell:fireball` (`150 feet`) и `monster:air-elemental` / `monster:ghost` (`hover = true`).
4. Исправь `DEV1-P2-04`:
   - Добавь интеграционный тест миграции реального v1-сейва (`saveSchemaVersion = 1`) в `CampaignSnapshot` v2 с `KeyComponent`, `ContainerComponent` и `weapon:* + light`.
5. Приёмка Этапа 1.5: `./gradlew clean test check :server-app:distZip` (`0` ошибок), `client-i18n` PASS, `check-distribution.sh` (default + `PILOT_PYTHON_UNZIP=1`) PASS, все 4 Python-гейта каталога PASS.

### ЭТАП 2 — Полное ядро правил D&D 2024, физика мира и механики объектов (`core-domain` + `core-rules`)
Реализуй строго по `docs/architecture/01-KOTLIN-CORE-ARCHITECTURE-RU.md` и `02-EFFECT-ENGINE-DND2024-RU.md`:
1. **Детерминированные броски (`DiceRollerPort`):**
   - `d4..d100` с управляемым `seed` для 100% воспроизводимости.
   - Ability Check, все 18 Skill Checks, Saving Throw, Attack Roll, Advantage / Disadvantage (взаимное гашение по RAW), Critical Hit (натуральная 20 — удвоение костей урона), натуральная 1 (автопромах атаки), Proficiency Bonus, Exhaustion (D&D 2024: `-2` к d20-тестам за уровень, `-5 фт` скорости за уровень, смерть на 6 уровне), Heroic Inspiration.
2. **Полный боевой цикл D&D 2024 RAW:**
   - Инициатива, раунды, трекер ходов, экономика действий (`Action`, `Bonus Action`, `Reaction`, `Movement`, `Free Object Interaction`).
   - Все стандартные действия: `Attack` (Melee, Ranged, Thrown, Reach, Versatile, Two-Weapon Fighting / Light, Extra Attack, Unarmed Strike), `Magic`, `Dash`, `Disengage`, `Dodge`, `Help`, `Hide`, `Influence`, `Ready`, `Search`, `Study`, `Utilize`, `Grapple`, `Shove`.
   - Все 8 `Weapon Mastery` (`Cleave`, `Graze`, `Nick`, `Push`, `Sap`, `Slow`, `Topple`, `Vex`).
   - `AC`, `HP`, `Temporary HP`, `Resistance` / `Vulnerability` / `Immunity`, `Death Saving Throws`, `Instant Death` (massive damage), `Opportunity Attacks`, `Cover` (`Half +2`, `Three-Quarters +5`, `Total`).
   - Все 15 состояний D&D 2024 (`Blinded`, `Charmed`, `Deafened`, `Exhaustion`, `Frightened`, `Grappled`, `Incapacitated`, `Invisible`, `Paralyzed`, `Petrified`, `Poisoned`, `Prone`, `Restrained`, `Stunned`, `Unconscious`) с реальным влиянием на броски, скорость и доступные действия.
3. **Заклинания и эффекты:**
   - Подготовленные заклинания, слоты заклинаний, кантрипы, ритуалы, Upcast, `Concentration` с автоматической проверкой CON save `max(10, floor(damage / 2))`.
   - Геометрия областей (`Sphere`, `Cone`, `Cube`, `Line`, `Cylinder`, `Emanation`) на тактической сетке с расчётом всех задетых существ и физических объектов.
4. **Физика мира и механики объектов (универсально для любого мира):**
   - 3D-координаты `(x, y, z)` в футах / клетках `5 фт`, режимы движения (`Walk`, `Fly` + `Hover`, `Swim`, `Climb`, `Burrow`), `Difficult Terrain`, прыжки (`Long Jump` / `High Jump` от STR), падение (`1d6 Bludgeoning` за каждые `10 фт` до `20d6` + `Prone`, кроме `Hover` / `Feather Fall`), дыхание под водой.
   - Свет, темнота и восприятие: динамические `LightEmitterComponent` (`Bright` / `Dim`), `Darkvision`, `Lightly` / `Heavily Obscured`, `Line of Sight` и `Line of Effect` через препятствия.
   - Интерактивные и разрушаемые объекты мира (PHB/DMG 2024 Objects): `AC` по материалу, `HP` по размеру и прочности, `Damage Threshold`, иммунитет объектов к `Poison`/`Psychic`, замки и ключи (`KeyComponent`), открывание/взлом, контейнеры и нагрузка (`ContainerComponent`, Encumbrance), физические свойства материалов из `MaterialPartsComponent` (воспламенение горючих материалов от `Fire`, распространение огня/дыма, тушение водой, разрушение преград открывает проход и `Line of Sight`).
   - `Short Rest` (трата Hit Dice) и `Long Rest` (восстановление HP, слотов, снятие 1 уровня Exhaustion).
5. **Обязательное тестирование Этапа 2:**
   - Юнит- и интеграционные тесты на каждую механику со ссылкой на страницу PHB 2024 / SRD 5.2.1.
   - Сквозные боевые и физические симуляции (минимум 3 полных боя + сценарий разрушения двери, поджога масла, падения с высоты и боя в темноте), прогнанные на **6 разных мирах** с идентичной математикой.

### ЭТАП 3 — ИИ-Архитектор мира, ИИ-ГМ и сетевой сервер (`ai-director` + `server-app`)
1. Добавь `LlmPort` в `ai-director` с реальными адаптерами (OpenAI-compatible / Gemini / локальный Ollama через переменные окружения) + `DeterministicFakeLlmAdapter` для оффлайн-тестов и локального демо без API-ключа.
2. Реализуй **World Architect Pipeline:** по описанию игрока (любой жанр) генерирует валидный `WorldBlueprint` (локации с сеткой, стенами, светом, объектами, NPC, монстрами из каталога с мирным «скином», стартовой завязкой) строго через `AiRecipeValidator` и `CatalogPort`.
3. Реализуй **AI Game Master Pipeline:** принимает свободную заявку игрока на RU/EN -> маппит в типизированную команду движка (или запрашивает уточнение) -> `core-rules` исполняет команду, бросает кости и пишет `EngineEventLog` -> ИИ-ГМ описывает художественный исход строго по `EngineEventLog` и `ObserverView` без утечки чужих секретов.
4. Преврати `server-app` в полноценный **Ktor HTTP + WebSocket сервер** (сохранив CLI-режим для `check-distribution.sh`):
   - REST + WebSocket API: создание/загрузка кампании, комнаты на 1–4 игроков, переключение RU/EN, отправка структурированных действий и свободных заявок, персональный `ObserverView` каждому игроку (строгая изоляция знаний и видимости), автосохранение в SQLite с Flyway-миграциями.

### ЭТАП 4 — Полноценный веб-клиент (`pilot-v2/client-web`)
1. Создай чистый React + TypeScript + Vite клиент в `pilot-v2/client-web`, использующий существующий `client-i18n` (RU/EN без единой захардкоженной строки в компонентах).
2. Реализуй полный игровой интерфейс настольной D&D 2024:
   - **Экран старта:** создание нового мира (выбор жанра или свободный промпт для ИИ-Архитектора), создание персонажа D&D 2024 (вид, класс, предыстория, характеристики, экипировка, заклинания), вход в комнату (соло или до 4 друзей).
   - **Интерактивный игровой стол:** 2D тактическая карта с клетками `5 фт`, отображением `Bright`/`Dim`/`Darkness`, стен и укрытий, интерактивных объектов (двери, сундуки, факелы, лужи масла), токенов игроков и монстров, кликом для перемещения/выбора цели, предпросмотром дистанции и `Line of Sight`.
   - **Лист персонажа и инвентарь:** HP/Temp HP, AC, скорость, слоты экипировки (`MAIN_HAND`, `OFF_HAND`, 2x `FINGER`, броня), вес/контейнеры, заклинания и слоты, активные состояния с описанием эффекта по правилам.
   - **Панель действий и ИИ-ГМ:** кнопки всех легальных действий текущего хода + поле свободной заявки («опиши любое действие») + нарративный лог ГМ.
   - **Прозрачный журнал механик:** раскрываемая формула каждого броска (`d20(14) + STR(+3) + PB(+2) = 19 vs AC 16 -> HIT`, урон, спасброски, физика объектов).
3. Настрой сборку так, чтобы `server-app` раздавал собранный `client-web` по `http://127.0.0.1:8080`, и создай единый скрипт `pilot-v2/run-pilot.sh` (одна команда запускает сервер и открывает готовый клиент).
4. Покрой `client-web` unit-тестами и E2E-проверкой полного цикла: создание мира -> создание персонажа -> взаимодействие с физическим объектом -> полный бой -> сохранение и перезапуск сервера -> проверка изоляции двух игроков.

ФОРМАТ ОТЧЁТА ПОСЛЕ КАЖДОГО ЭТАПА:
1. Список изменённых и созданных модулей/файлов.
2. Точные команды и реальные результаты `./gradlew clean test check`, `client-i18n`, `client-web`, `check-distribution.sh`.
3. Точная инструкция для владельца, как одной командой запустить сервер и открыть клиент в браузере.
```
