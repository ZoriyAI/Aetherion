# Полное ядро D&D 2024 (PHB + DMG + MM 2025): 7 Кубиков, Пошаговый Ход, Конвейер Урона, Внезапные События и Статблоки (Исправленная редакция v10.0)

> **AI Context Header — AETHERION: Voice of Worlds (Pilot Master Kit v14.0 — Errata Sync)**  
> **Документ 15 из 20 | Исчерпывающая без упрощений спецификация механик D&D 2024 (SRD 5.2) с точным порядком округления урона (`Order of Application`), правилами `Temp HP + Concentration`, `1 Spell Slot per Turn`, `Reactions` на своём ходу, `Bloodied` и эталонной TS-реализацией конвейера урона.**  
> **Связанные файлы:** `engine/encounter_director_v10.ts`, `scripts/v14_master_dnd2024_world_physics_sim.py`, `docs/00_dnd_5e_2024_core_rules_for_ai.md`, `docs/14_dnd_2024_complete_world_objects_skills_environments_and_live_gm_face.md`, `docs/16_strict_dnd2024_anti_simplification_contract.md`, `docs/17_unified_v9_engine_balance_spec.md`.

## 0. Список исправлений аудита D&D 2024 (что поправлено относительно v8/v9)

| № | Узел правил | Что было неточно в v8/v9 | Точное правило PHB 2024 (исправлено ниже) |
| :--- | :--- | :--- | :--- |
| **1** | **Одновременные `Resistance` + `Vulnerability`** | В `docs/15` было написано «ИЛИ», в `docs/16` порядок был перевёрнут (`Vulnerability -> Resistance`) | Строго последовательно: **плоские модификаторы -> `Resistance` (`Math.floor(dmg / 2)`) -> `Vulnerability` (`dmg * 2`)**. На нечётном уроне итог на `1` меньше (пример PHB 2024: `28 - 5 = 23 -> 11 -> 22`) |
| **2** | **`Temp HP` и `Concentration Save`** | Неоднозначная формулировка могла считать `DC` только от потери реальных HP | Потеря `Temp HP` **считается получением урона**: `Concentration DC` считается от **полного урона после шага 5 (`finalDmg`)**, даже если `Temp HP` поглотили удар целиком |
| **3** | **Правила `Temp HP` (PHB 2024)** | Не указаны длительность и поведение при `0 HP` | `Temp HP` не складываются (выбираешь старые или новые), **не выводят из `0 HP / Unconscious`** и держатся до исчерпания или Long Rest |
| **4** | **`1 Spell Slot per Turn` (PHB 2024)** | Было «не более 1 слота за свой ход» без уточнения про Реакции, Жезлы и `Action Surge` | Лимит действует на **любой ход** (вкл. Реакции на своём ходу, но НЕ на чужом), **НЕ ограничивает** каст без ячейки (кантрипы, жезлы, свитки, фиты), а `Action Surge (2024)` явно запрещает действие `Magic` |
| **5** | **`Reactions` на своём ходу** | Было написано «вне своего хода» | Реакцию **можно** потратить на своём ходу (например, `Shield` против атаки по возможности или `Feather Fall` при падении в свой ход) |
| **6** | **`Bloodied` и урон при `0 HP`** | Не был вынесен маркер `Bloodied` и порог Instant Death при уже нулевых HP | `Bloodied` = `hp <= Math.floor(maxHp / 2)`; урон по цели на `0 HP` даёт `1` провал Death Save (`2` при крите в `5 ft`), сбрасывает `Stable`, а при `finalDmg >= maxHp` убивает мгновенно |
| **7** | **Устаревшие ссылки в документе** | Остались ссылки на `v8.0`, `v8_authentic_dnd2024_sim.py` и `51/51 CI` | Синхронизировано с `v9.0/v10.0`, `engine/encounter_director_v10.ts` и `scripts/v14_master_dnd2024_world_physics_sim.py` (`240` сценариев) |

## 1. Полная система 7 полиэдральных кубиков (`d4, d6, d8, d10, d12, d20, d100`)

Никаких скрытых «усреднений» — каждое событие в AETHERION завязано на честный серверный бросок (`node:crypto.randomInt`) конкретных полиэдральных костей:

| Кубик | Где используется в правилах D&D 2024 | Пример записи в `pending_rolls` |
| :--- | :--- | :--- |
| **`d20`** | Все **D20 Tests**: броски атаки, проверки характеристик/навыков, спасброски, Инициатива, Death Saves, проверка разрушения жезла (`=1`), Wild Magic trigger (`=1`) | `1d20+5`, `2d20kh1+5` (Преим.), `2d20kl1+5` (Помеха) |
| **`d4`** | Кинжал, праща, `Burning` (`1d4 Fire`), `Bless` / `Guidance`, `Healing Word` (**2024: `2d4 + Mod`**), `Potion of Healing` (`2d4+2`), `Magic Missile` (`1d4+1`), выход из `Stable` (`1d4` часов) | `2d4+2`, `1d4` |
| **`d6`** | Короткий меч, лук, `Sneak Attack` (`Xd6`), `Fireball` (`8d6`), урон от падения (`1d6/10ft`), **Recharge монстров (`1d6`: 5–6)**, кость хитов Wizard/Sorcerer | `8d6`, `1d6` (Recharge) |
| **`d8`** | Длинный меч, рапира, длинный лук, `Cure Wounds` (**2024: `2d8 + Mod`**), `Divine Smite` (`2d8` + `1d8/слот`), кость хитов Cleric/Rogue/Bard/Druid/Monk/Warlock | `2d8+3`, `1d8+4` |
| **`d10`** | Алебарда, тяжёлый арбалет, `Eldritch Blast` (`1d10`), `Fire Bolt`, `Nuisance/Deadly Traps` (`1d10–4d10`), кость хитов Fighter/Paladin/Ranger | `1d10+4`, `2d10` |
| **`d12`** | Секира (`Greataxe`), копьё, мушкет, `Poison Spray`, кость хитов `Barbarian` | `1d12+4` |
| **`d100`** | Таблица `Wild Magic Surge`, случайные встречи/осложнения, таблицы кладов `DMG 2024`, редкие безделушки (`Trinkets`) | `1d100` |

## 2. Пошаговый цикл хода в бою (`Combat Turn State Machine` — 1 раунд = 6 сек)

Серверный `combat-engine` строго исполняет 7 фаз каждого хода:

1. **Инициатива и Внезапность (перед Раундом 1):**
   - `Passive Perception` защитников сравнивается со `Stealth` атакующих. Застигнутый врасплох получает **Помеху на Инициативу** (в 2024 ход НЕ пропускается). Существо с состоянием `Invisible` при старте боя получает **Преимущество на Инициативу**.
   - Инициатива = `1d20 + DEX mod` (+ `Alert` = `+PB`). При ничьей: игроки между собой выбирают порядок сами; монстры — ГМ.
2. **Начало хода (`Start-of-Turn`):**
   - Сброс `Reaction` существа (1 реакция на раунд обновляется именно в начале твоего хода).
   - Если `HP === 0`, `Unconscious` и НЕ `Stable` -> бросок **Death Save (`1d20`)**: `>= 10` успех (3 = `Stable`, сбрасывает счётчики; без лечения приходит в себя с `1 HP` через `1d4` часов), `<= 9` провал (3 = смерть), `Nat 20` = мгновенно `+1 HP` и пробуждение, `Nat 1` = **2 провала**.
   - `Recharge` у монстров (`1d6`: при `5–6` способность перезаряжена).
   - Тик периодического урона (`Burning`: `1d4 Fire`), регенерации и аур (`Temp HP` на Tier 2).
3. **Перемещение (`Split Movement`):**
   - Можно дробить до, между и после атак (`Speed`, обычно `30 ft`).
   - Встать из `Prone` = **половина `Speed`**. `Difficult Terrain` / `Climb` / `Swim` / `Crawl` = `2 ft` за `1 ft`.
   - `Long Jump` = `STR score` футов (с разбега `10 ft`), `High Jump` = `3 + STR mod` футов.
   - Телепортация и принудительный сдвиг (`Push`, `Thunderwave`) **НЕ провоцируют** `Opportunity Attack`.
4. **Основное действие (`1 Action` — все 12 действий PHB 2024):**
   - `Attack` (включая `Extra Attack`, `Weapon Mastery`, `Unarmed Strike -> Damage / Grapple / Shove`), `Magic` (заклинания, жезлы, магические умения), `Dash` (`+Speed`), `Disengage` (без провоцирования атак), `Dodge` (Помеха на атаки по тебе + Преимущество на `DEX Save`), `Help` (Преимущество союзнику), `Hide` (**PHB 2024:** `Stealth DC 15` -> состояние `Invisible`, спадает при атаке/нанесении урона/обнаружении), `Influence`, `Ready` (задаёт триггер + тратит `Reaction`; **Readied Spell требует `Concentration` и тратит слот, даже если триггер не сработал!**), `Search`, `Study`, `Utilize`.
   - **Важно (PHB 2024):** `Action Surge` Воина даёт дополнительное действие, **кроме действия `Magic`**.
5. **Бонусное действие (`1 Bonus Action`) и Свободное взаимодействие (`1 Free Object Interaction`):**
   - Строго 1 Бонусное действие за ход (`Healing Word`, `Potion of Healing`, `Divine Smite`, `Hunter's Mark`, `Rage`, `Second Wind`, `Cunning Action`, `Wild Shape`, атака вторым `Light`-оружием).
   - 1 свободное взаимодействие с объектом (открыть дверь, потянуть рычаг) + по правилам 2024 можно достать или убрать оружие в рамках **каждой** атаки.
   - **Правило 1 ячейки заклинания за ход (`One Spell with a Spell Slot per Turn` — PHB 2024):** на протяжении **одного хода** (своего или чужого) существо может потратить **не более 1 ячейки заклинания (spell slot)** — это относится и к Реакции, применённой в свой ход (например, нельзя потратить слот на `Fireball` и в этот же свой ход потратить слот на `Shield` или `Counterspell`, но можно применить `Shield`/`Counterspell` в чужой ход). Заклинания **без траты ячейки** (кантрипы, ритуалы, жезлы/посохи/свитки, бесплатные касты от черт/видов) под этот лимит **НЕ подпадают**.
6. **Реакции (`1 Reaction` за раунд — на чужом ИЛИ на своём ходу):**
   - `Opportunity Attack` (враг покидает досягаемость `5/10 ft` без `Disengage`).
   - `Shield` (`+5 AC` до начала твоего следующего хода), `Absorb Elements`, `Feather Fall`, `Deflect Attacks` (Monk).
   - **`Counterspell` (PHB 2024):** цель проходит **`CON Save`** против `Spell Save DC`; при провале заклинание срывается и действие тратится, **но ячейка заклинания цели НЕ сгорает!**
7. **Конец хода (`End-of-Turn`):**
   - Повторные спасброски для снятия состояний (`Frightened`, `Paralyzed`, `Hold Person`, `Poisoned`), запуск `Legendary Actions` босса.

## 3. Точный 6-шаговый конвейер урона (`Order of Application` — PHB 2024) и 13 типов урона

Все **13 типов урона D&D 2024**: `Acid`, `Bludgeoning`, `Cold`, `Fire`, `Force`, `Lightning`, `Necrotic`, `Piercing`, `Poison`, `Psychic`, `Radiant`, `Slashing`, `Thunder`.

### Жёсткий порядок модификаторов (PHB 2024, глава 1 — НИКОГДА не менять местами!)
1. **Шаг 1 — Бросок костей урона:** при Критическом попадании (`Nat 20`) или авто-крите (удар в `5 ft` по `Paralyzed`/`Unconscious`) **удваиваются ТОЛЬКО кости урона** (оружие + `Sneak Attack` + `Divine Smite` + `Hunter's Mark`), плоские модификаторы (`+STR/+DEX/+Magic`) НЕ удваиваются.
2. **Шаг 2 — Порог урона объекта (`Damage Threshold`):** если цель — объект с `damageThreshold > 0` и `rawDamage < damageThreshold` -> `finalDamage = 0`.
3. **Шаг 3 — Иммунитет (`Immunity`):** если у цели `Immunity` к типу урона -> `finalDamage = 0` (перекрывает любые сопротивления и уязвимости).
4. **Шаг 4 — Плоские модификаторы и Save-for-Half (`Adjustments`):** сначала применяются все вычитания/прибавки (`Heavy Armor Master`, `Deflect Attacks`, аура `-5`, заклинание `Resistance -1d4`) и деление от успешного спасброска (`Save-for-Half`: `Math.floor(dmg / 2)`, `Evasion`: `0`). Результат зажимается снизу в `0`.
5. **Шаг 5 — `Resistance` СТРОГО ПЕРЕД `Vulnerability` (PHB 2024):**
   - Несколько источников одного `Resistance` считаются как **один**; несколько `Vulnerability` — как **один**.
   - **Сначала `Resistance`:** `dmg = Math.floor(dmg / 2)` (округление вниз!).
   - **Затем `Vulnerability`:** `dmg = dmg * 2`.
   - *Следствие на нечётных числах:* при одновременных `Resistance` и `Vulnerability` нечётный урон **уменьшается на 1** (`1 -> 0`, `3 -> 2`, `7 -> 6`, `23 -> 22`), чётный не меняется (`10 -> 10`).
6. **Шаг 6 — Применение `finalDamage` к `Temp HP`, `HP`, `Concentration`, `Bloodied` и `Death Saves`:**
   - `Temp HP` поглощают урон первыми, остаток идёт в `HP`. `Temp HP` не складываются и **не** поднимают из `0 HP`.
   - **Концентрация (`Concentration`):** если `finalDamage > 0` (даже если весь урон поглотили `Temp HP`!), цель проходит `CON Save` с `DC = Math.min(30, Math.max(10, Math.floor(finalDamage / 2)))`.
   - **`Bloodied`:** маркер активен при `hp > 0 && hp <= Math.floor(maxHp / 2)`.
   - **Урон по цели уже на `0 HP` (`Unconscious`):** сбрасывает `Stable`; даёт `1` провал Death Save (`2` провала при крите в `5 ft`); если `finalDamage >= maxHp` -> мгновенная смерть (`Instant Death`).
   - **Падение до `0 HP`:** если `overflow >= maxHp` -> `Instant Death / Massive Damage` (в AETHERION отключена в `Solo` и на `L1–L2` для защиты от несправедливых ваншотов).

### Эталонная TypeScript-реализация для `rules-engine`

```typescript
export interface DamagePipelineInput {
  rawDamage: number;
  damageThreshold?: number;
  immune?: boolean;
  flatReduction?: number;        // Heavy Armor Master, Deflect Attacks, aura -5
  saveForHalfSucceeded?: boolean;
  evasion?: boolean;
  resistant?: boolean;
  vulnerable?: boolean;
}

export function resolveFinalDamage2024(input: DamagePipelineInput): number {
  let dmg = Math.max(0, Math.floor(input.rawDamage));

  // Шаг 2: Damage Threshold (объекты)
  if (input.damageThreshold && input.damageThreshold > 0 && dmg < input.damageThreshold) {
    return 0;
  }

  // Шаг 3: Immunity
  if (input.immune) return 0;

  // Шаг 4: Плоские модификаторы и Save-for-Half (ДО Resistance и Vulnerability!)
  if (input.flatReduction && input.flatReduction > 0) {
    dmg = Math.max(0, dmg - input.flatReduction);
  }
  if (input.saveForHalfSucceeded) {
    dmg = input.evasion ? 0 : Math.floor(dmg / 2);
  } else if (input.evasion) {
    // Evasion при провале DEX Save: половина урона
    dmg = Math.floor(dmg / 2);
  }

  // Шаг 5: СТРОГО Resistance (round down) -> затем Vulnerability (x2)
  if (input.resistant) dmg = Math.floor(dmg / 2);
  if (input.vulnerable) dmg = dmg * 2;

  return dmg;
}

export function getConcentrationDC2024(finalDamage: number): number | null {
  if (finalDamage <= 0) return null; // Полностью обнулённый урон (Immunity / Threshold / Evasion) не рвёт концентрацию
  return Math.min(30, Math.max(10, Math.floor(finalDamage / 2)));
}
```

### Контрольная таблица юнит-тестов (обязательны в CI движка)

| Сценарий | Вход | Ожидаемый `finalDamage` | Ожидаемый `Concentration DC` |
| :--- | :--- | :--- | :--- |
| **PHB 2024 эталон (нечётный)** | `raw=28, flat=5, res=true, vuln=true` | **`22`** (`28-5=23 -> floor(23/2)=11 -> 11*2=22`) | **`11`** |
| **Нечётный минимум (`1`)** | `raw=1, res=true, vuln=true` | **`0`** (`floor(1/2)=0 -> 0*2=0`) | **`null`** (урон = 0) |
| **Нечётный (`3`, `7`, `15`)** | `raw=7, res=true, vuln=true` | **`6`** (`floor(7/2)=3 -> 3*2=6`) | **`10`** |
| **Чётный (`10`)** | `raw=10, res=true, vuln=true` | **`10`** (`floor(10/2)=5 -> 5*2=10`) | **`10`** |
| **Удар полностью в `Temp HP`** | `raw=30`, у цели `Temp HP=35` | **`30`** (`Temp HP: 35->5`, `HP` не тронуты) | **`15`** (`floor(30/2)=15`, НЕ `null`!) |
| **Потолок Концентрации** | `raw=74` | **`74`** | **`30`** (cap `DC 30`, НЕ `37`!) |
| **Объект с `Damage Threshold`** | `raw=14, threshold=15` | **`0`** | **`null`** |

## 4. Все 6 форм AoE (`PHB 2024`) и Характеристики персонажа

- **6 геометрических форм AoE:** `Cone` (Конус), `Cube` (Куб), `Cylinder` (Цилиндр), **`Emanation`** (Эманация — движется вместе с источником, ключевое слово 2024 для Аур и `Spirit Guardians`), `Line` (Линия), `Sphere` (Сфера).
- **Save-for-Half и `Evasion`:** заклинания области (`Fireball 8d6 DEX Save`) наносят полный урон при провале и `Math.floor(dmg / 2)` при успехе; `Evasion` (Rogue/Monk L7) даёт `0` урона при успехе и половину при провале.
- **Генерация 6 характеристик (`STR, DEX, CON, INT, WIS, CHA`):** `Standard Array` (`15, 14, 13, 12, 10, 8`), `27-Point Buy` (`8..15`), либо честный бросок `4d6kh3` × 6. Модификатор = `Math.floor((score - 10) / 2)`. Грузоподъёмность = `STR × 15 lb` (толкать/тащить = `STR × 30 lb`). `ASI / General Feat` на уровнях `4, 8, 12, 16` и **`Epic Boon` на 19-м уровне**.

## 5. Движок Внезапных Событий (`SuddenEventsEngine`) и Полный статблок монстров (`MM 2025`)

Чтобы бои и исследование ощущались как живая настолка, движок поддерживает **6 типов внезапных событий**, привязанных к кубикам:
1. **Засада (`Ambush / Surprise`):** `Enemy Stealth` vs `Passive Perception` -> Помеха на Инициативу.
2. **Действия Логова (`Lair Actions`):** срабатывают в раунде на **Инициативе 20** (проигрывая ничьи) — обвал сталактитов, разряд плазмы, волна холода (`DEX/CON Save-for-Half`).
3. **Легендарные действия и Сопротивление (`Legendary Actions & Resistance`):** босс действует в конце чужого хода (`1–3` раза/раунд) и может `1–3` раза/день превратить провал спасброска в успех (`Legendary Resistance`).
4. **Ловушка в движении (`Mid-Movement Trap`):** шаг в зону триггера -> мгновенная проверка `Passive Perception` -> `DEX/CON Save` и прерывание движения.
5. **Всплеск Дикой Магии / Перегрузка Эфира (`Wild Magic Surge`):** при `1d20 = 1` после каста в нестабильной зоне -> бросок `1d100` по сеттинг-таблице эффектов.
6. **Подкрепление и Эскалация Часов Угроз:** заполнение сегмента `Threat Clock` на раунде `3+` вызывает подкрепление или сдвиг среды.

**Полный статблок монстров (`IMonsterStatblock`):** все **14 типов существ** (`Aberration, Beast, Celestial, Construct, Dragon, Elemental, Fey, Fiend, Giant, Humanoid, Monstrosity, Ooze, Plant, Undead`), размеры `Tiny..Gargantuan`, скорости `Walk / Climb / Fly / Swim / Burrow`, `Multiattack`, `Recharge 5–6`, `Pack Tactics`, `Magic Resistance` (Преимущество на спасброски от магии), `Undead Fortitude`, `Regeneration`.

## 6. Синхронизация с каноническим движком (`engine/encounter_director_v10.ts` и `scripts/v14_master_dnd2024_world_physics_sim.py`)

Все расчёты сложности и баланса в пилоте идут строго через единый модуль **`engine/encounter_director_v10.ts`** (см. `docs/17_unified_v9_engine_balance_spec.md`) и проверяются 240-сценарным симулятором **`scripts/v14_master_dnd2024_world_physics_sim.py`** (`230/240` = `95.8%` по всей матрице, `48/48` = `100%` по `Party4`, `4/4` `Duo2`, `6/6` `Wand+Aura`, `0` ваншотов на `L1–L2`).
