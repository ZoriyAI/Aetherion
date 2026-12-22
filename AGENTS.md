# ЖЁСТКИЙ КОНТРАКТ РЕАЛИЗАЦИИ ПИЛОТА: ЗАПРЕТ НА УПРОЩЕНИЯ И ОТСЕБЯТИНУ (D&D 2024 FIDELITY CONTRACT)

> **Статус документа:** ОБЯЗАТЕЛЬНЫЙ ИНЖЕНЕРНЫЙ ЗАКОН (P0 BLOCKER)  
> **Проект:** AETHERION: Voice of Worlds (*Этерион: Голос Миров*) — Pilot Master Kit v14.0  
> **Назначение:** Этот файл является жёстким системным контрактом для любого ИИ-агента и разработчика (Cursor, Claude Code, Gemini, Windsurf, Copilot, Codex), реализующего пилот. Поместите его в корень репозитория (как `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `.cursorrules`) и в `docs/16_strict_dnd2024_anti_simplification_contract.md`.  
> **Единственный источник истины:** Официальные правила **Dungeons & Dragons 2024 (PHB 2024 + DMG 2024 + MM 2025 + SRD 5.2)** и спецификации `docs/00`–`docs/18` из архива `aetherion_pilot_master_kit_v10.zip`.

## Условие перехода к следующему этапу

Пока владелец не принял полноценную игровую партию, работаем над пилотом. Тестовый контур объединяет компьютер ведущего и iPhone в одной домашней сети Wi-Fi. Компьютер обслуживает правила, SQLite, речь и модель. Развёртывание на внешнем хосте откладывается.

Для приёмки нужны проверяемые результаты прохождения от создания мира до завершения партии за столом для одного и нескольких игроков. Отдельно проверяются соблюдение D&D 2024 в игровых действиях, русский и английский интерфейсы и голос, соответствие утверждённому визуалу Master Kit v16 и качество объёмного живого ведущего. Физический телефон и приёмку владельца фиксировать отдельно от автоматических проверок. Нерешённый вопрос исследования или неоднозначность спецификации сразу формулировать для архитектора с привязкой к коду в Git. Проверять полученный ZIP по исходникам и воспроизведению.

## 1. Нулевая терпимость к упрощениям (Zero-Simplification Mandate)

Любой агент, пишущий код пилота AETHERION, **ОБЯЗАН** реализовывать механику, математику, боевую систему, магию, предметы, физику мира и живой интерфейс **максимально точно по правилам D&D 2024**.

**КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО:**
- Упрощать правила D&D 2024 под предлогом «для MVP хватит», «так проще написать», «чтобы ускорить разработку» или «игроки не заметят».
- Придумывать собственные аркадные/доморощенные формулы урона, попадания, лечения, инициативы, классов или прогрессии вместо правил PHB/DMG/MM 2024–2025.
- Перекладывать математику, броски кубиков, проверку попаданий, списание слотов или расчёт HP на LLM (ГМа или Архитектора).
- Вырезать подсистемы, прописанные в `docs/00`–`docs/18`, заменять их заглушками (`TODO`, `stub`, `mock`, `simplified`) или «тихо» опускать краевые случаи.

Если реализация какого-либо правила D&D 2024 кажется сложной — **реализуй её полностью, модульно и по спецификации**, либо остановись и запроси уточнение у владельца проекта. Самовольное упрощение приравнивается к критическому багу и немедленному отказу приёмки.

## 2. Двенадцать «Красных линий» (P0 — немедленный брак сборки)

Нарушение **любого** из 12 пунктов ниже автоматически делает сборку/PR невалидной:

### RL-01. Никаких фейковых, усреднённых или захардкоженных кубиков
- Серверный движок (`rules-engine`) обязан использовать криптографически честный генератор (`node:crypto.randomInt`) для **всех 7 полиэдральных костей**: `d4, d6, d8, d10, d12, d20, d100`.
- Запрещено использовать `Math.random()`, заменять броски урона средними числами (`avg`) или позволять LLM самой придумывать выпавшие числа.
- 3D-бросок `d20` на клиенте (`@dimforge/rapier3d-compat`) обязан работать через детерминированный **Headless Pre-Sim**, гарантируя 100% совпадение грани кубика с серверным `server_results_json` без визуального «перещёлкивания».

### RL-02. Никакого урезанного или аркадного боевого цикла
- Запрещено сводить бой к кнопкам «Атака / Защита / Скилл».
- Обязателен полный **7-фазный пошаговый цикл хода D&D 2024**: `Initiative & Surprise -> Start of Turn -> Split Movement -> 12 Core Actions / Bonus Action / Free Object Interaction -> Reactions -> End of Turn`.
- Обязателен точный **6-шаговый конвейер урона** для всех **13 типов урона**:
  1. Проверка попадания (`1d20 + Mod + PB` vs `AC`; Nat 20 = авто-попадание и крит, Nat 1 = авто-промах).
  2. Бросок костей урона (**Крит удваивает ТОЛЬКО кости урона**, плоские модификаторы НЕ удваиваются).
  3. Порядок модификаторов: `Immunity (0)` -> `Плоские снижения / Save-for-Half` -> `Resistance (Math.floor(dmg / 2))` -> `Vulnerability (×2)` (PHB 2024: на нечётном уроне `23 -> 11 -> 22`!).
  4. Поглощение `Temporary HP` (не суммируются, берётся большее значение).
  5. Вычитание из текущих `HP` + проверка **Instant Death / Massive Damage** (`overflow >= maxHP`).
  6. Триггер **Concentration Save** (`CON Save DC = Math.min(30, Math.max(10, Math.floor(dmg / 2)))`) и **Death Saves** при `0 HP` (3 успеха / 3 провала, Nat 1 = 2 провала, Nat 20 = подъём с `1 HP`).

### RL-03. Никакого вырезания классов, подклассов, Weapon Masteries, навыков и состояний
- Запрещено сводить персонажей к «Воину, Магу и Вору» или выдумывать 3–4 упрощённые характеристики.
- Обязательны все **6 характеристик** (`STR, DEX, CON, INT, WIS, CHA`), генерация через `Standard Array (15,14,13,12,10,8)` / `27-Point Buy` / `4d6kh3`, `ASI / General Feat` (`L4, L8, L12, L16`) и `Epic Boon (L19)`.
- Обязательны все **12 базовых классов D&D 2024** (подклассы на 3-м уровне, мультиклассирование, 3-слойные мета-классы под сеттинг), все **8 Weapon Masteries** (`Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex`), все **18 навыков** + синергия с инструментами и все **15 состояний D&D 2024** (включая 2024 `Exhaustion`: `-2` к D20 Tests и `-5 ft` скорости за уровень; `Hide DC 15 -> Invisible`; 2024 `Grapple/Shove` через `Unarmed Strike` + `STR/DEX Save`).

### RL-04. Никакой самодельной магии и старых формул 2014 года
- Строго правила **D&D 2024**:
  - `Cure Wounds = 2d8 + Spellcasting Mod`, `Healing Word = 2d4 + Spellcasting Mod` (НЕ старые `1d8/1d4` из 2014!).
  - `Potion of Healing = 2d4 + 2` как **Bonus Action**.
  - `Counterspell (2024)`: цель делает `CON Save`; при провале заклинание рассеивается и тратится действие, **но ячейка заклинания цели НЕ сгорает**.
  - Правило **одной траты ячейки заклинания за ход** (1 leveled spell slot per turn).
  - Все **6 геометрических форм AoE**: `Cone, Cube, Cylinder, Emanation, Line, Sphere` + `Save-for-Half` и `Evasion`.

### RL-05. Никакого вырезания магических предметов, жезлов и аур
- Обязательны все **9 категорий магических предметов**, интерфейс `IChargedSpellItem` (жезлы/посохи с зарядами, восстановлением на рассвете и проверкой `1d20 = 1` на разрушение при трате последнего заряда) и `IAuraEmitter`.
- Строгий лимит настройки (**Attunement Cap = 3**), запрет настройки на два одинаковых предмета и анти-стакинг аур (`макс. +2 AC / +3 Saves`, пер-ходовый Temp HP только для Rare/Tier 2 `L5+`).

### RL-06. Никаких захардкоженных «3 актов» и линейных сценариев
- Кампания в AETHERION формируется динамически под каждый мир и сеттинг через **World Fronts**, **Threat Clocks**, расширяемый граф локаций `MapNode` и профиль физики мира `IWorldPhysicsProfile`.
- Любая попытка захардкодить фиксированный сюжет из 3 актов или статичный список квестов — немедленный брак.

### RL-07. Никакого вырезания внезапных событий и механик монстров
- Обязателен движок `SuddenEventsEngine`: **Засада (`Ambush/Surprise`)**, **Действия Логова (`Lair Actions` на Инициативе 20)**, **Легендарные действия и Сопротивление (`Legendary Actions / Resistance`)**, **Перезарядка способностей (`Recharge 1d6: 5–6`)**, **Ловушки в движении (`Mid-Movement Traps`)** и **Дикая Магия (`Wild Magic Surge 1d100`)**.
- Статблок монстров (`IMonsterStatblock`) обязан поддерживать все **14 типов существ** (`MM 2025`), размеры `Tiny..Gargantuan`, скорости `Walk/Climb/Fly/Swim/Burrow`, `Multiattack`, `Pack Tactics`, `Magic Resistance`, `Undead Fortitude`, `Regeneration`.

### RL-08. Живое, анимированное, говорящее 3D-лицо ГМа (P0 Blocker)
- Голографическое лицо старого Мастера (`gm_elder_head.glb` в Three.js) **ОБЯЗАНО быть живым и анимированным**: Web Audio `AnalyserNode` (`fftSize = 256`, `85–255 Hz`) + 16 ARKit blendshapes (эмоции глаз/бровей первыми, липсинк поверх с задержкой `< 50 ms` на `60 FPS`), состояния `Idle / Listening / Thinking / Speaking / Dice-Tracking` и прохождение `Anti-Static QA Gate`.
- Подмена на статичный PNG, пульсирующую иконку, застывший меш или 2D-картинку — немедленный отказ приёмки.

### RL-09. Жёсткое разделение: LLM повествует, сервер считает
- LLM (ГМ и Архитектор) **НИКОГДА** не меняет HP, слоты, инвентарь, координаты, AC, DC или статусы напрямую текстом.
- Вся логика, валидация ходов, идемпотентность (`processed_turns`), блокировка боя (`active_combats`), отложенные патчи (`deferred_patches`) и хранение скрытых бросков при реконнекте (`server_results_json`) выполняются исключительно детерминированным кодом на Node.js + SQLite (`better-sqlite3` + `drizzle-orm`).

### RL-10. Никакого игнорирования объектов мира, укрытий и среды
- Объекты мира (`IWorldObject`: двери, колонны, консоли, сундуки) обязаны иметь `AC`, `HP`, `Damage Threshold` (игнорируют урон ниже порога) и иммунитет к Poison/Psychic.
- Обязательны укрытия (`Half +2`, `Three-Quarters +5`, `Total`), освещение/зрение (`Bright/Dim/Darkness`, `Darkvision/Blindsight/Truesight`), опасные среды (`Extreme Cold/Heat`, `Frigid Water`, `Slippery Ice`, `Strong Wind`, `Burning 1d4 Fire`) и правила падения (`1d6/10 ft`, `Falling into Water DC 15`).

### RL-11. Запрет на заглушки, моки и «упрощу пока так» в продакшн-коде
- В коде `rules-engine`, `combat`, `spells`, `items`, `world-physics` и `gm-avatar` запрещены комментарии и конструкции вида `// TODO`, `// simplified for MVP`, `// placeholder`, `return 0; // fix later`, `throw new Error("Not implemented")`.
- Нельзя «тихо» глотать ошибки правил или подставлять дефолтные числа вместо расчёта по формуле D&D 2024.

### RL-12. Строгая русская локализация и нормализация TTS
- Весь интерфейс, карточки, логи, все 15 состояний и озвучка (`normalizeForRuTTS`) обязаны использовать выверенную русскую терминологию из `docs/08_russian_localization_and_i18n.md`, без корявого машинного перевода и «сломанных» ударений/англицизмов в голосе ГМа.

## 3. Таблица запрещённых отговорок ИИ-агента

Если в процессе генерации кода агент ловит себя на любой из мыслей в левой колонке, он **обязан остановиться** и выполнить действие из правой колонки:

| Запрещённая отговорка агента | Обязательное действие вместо упрощения |
| :--- | :--- |
| «Для пилота хватит 3–4 классов, остальные добавим потом» | Реализовать единую дата-драйвен схему для всех 12 классов D&D 2024 + слой мета-классов из `docs/13` |
| «Пусть LLM сама решает, попал игрок или нет — так быстрее» | Строго запрещено. Все D20 Tests, AC, DC, Преимущество/Помеха считаются только в `rules-engine` |
| «Заменим броски `2d8+3` на среднее значение `12` для простоты» | Использовать парсер нотации костей и реальные броски `crypto.randomInt` для всех `d4..d100` |
| «Реакции, Opportunity Attacks и Concentration сложные — пропустим в v1» | Реализовать полноценное окно Реакций, `Counterspell (2024)` и авто-триггер `Concentration Save` |
| «Сделаем сначала статичный портрет ГМа, а 3D-анимацию потом» | P0-блокер: сразу собирать Three.js `gm_elder_head.glb` с ARKit blendshapes и `AnalyserNode` липсинком |
| «Сделаем простую линейную историю на 3 акта для теста» | Запрещено. Реализовать генерацию `World Fronts`, `Threat Clocks` и графа `MapNode` через Архитектора |
| «Упростим урон: просто вычтем число из HP без типов и сопротивлений» | Реализовать полный 6-шаговый конвейер урона, 13 типов, `Vulnerability/Resistance/Immunity` и `Temp HP` |
| «Внезапные события и Lair Actions не обязательны в пилоте» | Реализовать `SuddenEventsEngine` (`Lair Actions Init 20`, `Recharge d6`, `Surprise`, `Traps`, `Wild Magic d100`) |

## 4. Протокол действий при неясности или пограничном правиле

Если при написании кода возникает спорный момент в механике D&D 2024, агент действует строго в таком порядке:
1. Проверить точный ответ в спецификациях проекта (`docs/00`–`docs/18`).
2. Если деталь не расписана до последней строчки — применить **дословное правило D&D 2024 (PHB 2024 / DMG 2024 / MM 2025 / SRD 5.2)**.
3. Если правило допускает архитектурную развилку — **остановиться и спросить владельца проекта**, перечислив варианты по D&D 2024, а НЕ придумывать «свою удобную механику» молча.

## 5. Автоматические ворота приёмки (Definition of Done)

Ни один этап пилота не считается завершённым, пока не выполнены **все 5 проверок**:
1. **Симулятор баланса и правил:** `python3 scripts/v14_master_dnd2024_world_physics_sim.py` завершается с кодом `0` (**240-Scenario + 16 Rule Gates CI PASS**).
2. **Аудит детерминизма и реконнекта:** повторный `turn_id` не тратит ресурсы дважды, устаревший ход отклоняется, обрыв связи сохраняет скрытый бросок в `server_results_json`.
3. **Anti-Static GM Face Gate:** автоматический тест подтверждает ненулевую дельту весов ARKit blendshapes во время речи (`jawOpen / mouth*`) и в `Idle` (моргание + микродвижения головы).
4. **Zero-Stub Grep Gate:** в директориях `rules-engine/`, `combat/`, `spells/`, `items/` отсутствуют `TODO`, `FIXME`, `simplified`, `Math.random` и хардкод средних значений урона.
5. **Юнит-тесты D&D 2024:** покрыты Криты (удвоение только костей), `Cure Wounds 2d8` / `Healing Word 2d4`, `Counterspell (2024 CON Save без траты слота)`, `Hide DC 15 -> Invisible`, `Exhaustion 2024`, `Attunement Cap = 3`, `Object Damage Threshold`, `Lair Actions Init 20` и `Death Saves`.

## 6. Готовый блок для вставки в системный промпт ИИ-разработчика

Скопируйте этот блок в `CLAUDE.md`, `GEMINI.md`, `.cursorrules` или в системные инструкции вашего кодинг-агента:

```text
STRICT D&D 2024 IMPLEMENTATION CONTRACT (ZERO SIMPLIFICATION):
You are implementing AETHERION: Voice of Worlds strictly according to official D&D 2024 (PHB 2024, DMG 2024, MM 2025, SRD 5.2) and Pilot Master Kit v14.0 (docs/00 through docs/16).
1. NEVER simplify, approximate, omit, or invent custom RPG mechanics "for MVP" or "because it is easier to code".
2. ALL math, all 7 polyhedral dice (d4..d100 via crypto.randomInt), 7-phase combat turns, 6-step damage pipeline (13 damage types, crit doubles dice only), Reactions, Counterspell 2024, Concentration (max DC 30), Death Saves, 12 classes + 8 Weapon Masteries + 18 skills + 15 conditions, 9 magic item types + Attunement Cap 3 + Auras, World Objects (Damage Threshold), Environments, and SuddenEventsEngine (Lair Actions Init 20, Legendary Actions, Recharge d6, Wild Magic d100) MUST run deterministically on the server rules-engine.
3. The LLM ONLY narrates and outputs structured intents/blueprints; it NEVER rolls dice or mutates HP/slots/state directly.
4. NEVER hardcode a 3-act campaign; always use dynamic World Fronts, Threat Clocks, and MapNode graphs.
5. P0 BLOCKER: The 3D holographic GM face (gm_elder_head.glb) MUST be live, animated, and lip-synced via Three.js + Web Audio AnalyserNode + 16 ARKit blendshapes — NEVER static.
6. Zero TODO/stub/Math.random/average-damage shortcuts in core engine code. If a D&D 2024 edge case is ambiguous, consult docs/00-15 or ask the user instead of inventing a shortcut.
```
