> **AI Context Header — AETHERION: Voice of Worlds (Pilot Master Kit v14.0)**  
> **Документ 3 из 20 | ООП-архитектура скелета: WorldEntity, IEffectShard, WorldTaxonomy, ClassBuilder, WorldHydrator (TS -> Kotlin)**  
> **Связанные референсы:** `assets/01_character_and_branding/02_gm_4way_setting_morph_sheet.jpg`, `assets/02_ui_screens/S2_session_zero_world_creation.jpg`  
> **Точка входа проекта:** см. `README.md` и `manifest.json` в корне архива.

# ООП-архитектура «Скелета мира» и система метаморфозы (Гидратация из осколков)

Документ формулирует объектно-ориентированную архитектуру ядра игры (на TypeScript для Node.js MVP с прямым переносом 1-в-1 на Kotlin), при которой **математика и логика мира не зависят от жанра**, а **Хранитель мира (Архитектор)** собирает любой сеттинг (фэнтези, киберпанк, постапокалипсис, космооперу), классы, заклинания, скиллы, монстров и предметы из заранее сбалансированных программных «осколков».

## 1. Главный принцип: Композиция из осколков вместо глубокого наследования

Если строить классы игры через классическое глубокое наследование (`Actor -> Mage -> FireMage -> CyberNetrunner`), архитектура сломается на первом же нестандартном запросе игрока — невозможно заранее написать код под все миры.

Вместо этого ядро строится на **трёх китах ООП + компонентной композиции**:
1. **Тонкая базовая иерархия сущностей (`WorldEntity` -> `Actor` / `Item` / `Ability` / `MapNode`):** отвечает за жизненный цикл, ID, сохранение в БД и общие методы.
2. **Атомарные «Осколки» механики (паттерны *Strategy* + *Composite*):** ~15–20 строго сбалансированных программных блоков (`DamageShard`, `ConditionShard`, `ZoneMoveShard`, `SummonShard` и т. д.), из которых как из LEGO собирается **любой** скилл, заклинание, талант класса или способность босса.
3. **Слой Метаморфозы (`WorldTaxonomy` + `ThemeSkin`):** отдельный объект-обёртка, который хранит названия, описания, типы урона, валюту, ресурсы, звуки и визуальные теги конкретного мира. Движок считает математику по `Shards`, а ИИ-ГМ и UI показывают игроку `ThemeSkin`.

## 2. Иерархия базовых ООП-классов мира

| Базовый класс | Наследники | Ключевые свойства и методы |
| :--- | :--- | :--- |
| **`WorldEntity` (abstract)** | Все объекты игры | `id`, `mechanicalTemplateId`, `tags[]`, `skin: ThemeSkin`, `serialize()` |
| **`Actor` (abstract)** | `PlayerCharacter`, `NPC`, `Monster` | `stats`, `hp`, `ac`, `zone`, `resources`, `conditions`, `exhaustion`, `abilities[]`, `takeDamage()`, `rollD20()` |
| **`PlayerCharacter`** | — | `level`, `archetypeId`, `classInstance`, `equipmentSlots`, `deathSaves`, `heroicInspiration`, `levelUp()` |
| **`NPC`** | — | `attitudeScore (-100..100)`, `goal`, `fear`, `willing/hesitant/unwilling`, `voiceProfileId`, `evaluateInfluence()` |
| **`Monster`** | `BossMonster` | `cr`, `role (striker/tank/controller)`, `lootTableId`, `bossPhases[]` (смена поведения на 50% ХП) |
| **`Ability`** | Заклинания, техно-скиллы, приёмы | `actionCost`, `resourceCost`, `rangeZone`, `concentration`, `shards: IEffectShard[]`, `execute(caster, targets, ctx)` |
| **`Item`** | Оружие, броня, расходники, безделушки | `rarity`, `slot`, `passiveModifiers[]`, `activeAbility?`, `charges`, `curseShard?`, `isTrinket` |
| **`InteractiveObject`** | Двери, сундуки, консоли, люстры | `material`, `ac`, `hp`, `damageThreshold`, `vulnerabilities[]`, `receiveDamage()` |
| **`MapNode`** | Узлы граф-карты | `connections[]`, `lighting`, `pois: PointOfInterest[]`, `encounterTableId`, `discovered` |
| **`Faction`** | Фракции и культы мира | `reputationScore`, `allies[]`, `rivals[]`, `threatClocks: ThreatClock[]` |

## 3. Система «Осколков» (`IEffectShard`) — конструктор скиллов и магии

Любое заклинание, кибер-имплант, боевой приём или проклятие предмета собирается Архитектором из **1–3 атомарных осколков**, каждый из которых имеет свою **цену в очках мощности (`powerCost`)**:

| Осколок (Shard) | Параметры в коде | Пример в Фэнтези | Пример в Техно / Киберпанке |
| :--- | :--- | :--- | :--- |
| **`DamageShard`** | `dice`, `damageKey`, `targetMode (single/aoe)`, `saveStat?` | Огненный шар (`3d6 fire`, AoE, спас DEX) | ЭМИ-граната (`3d6 emp`, AoE, спас DEX) |
| **`HealShard`** | `dice`, `isTempHp`, `cleanseCondition?` | Слово исцеления (`1d8 + mod`) | Нано-инъектор (`1d8 + mod`) |
| **`ConditionShard`** | `condition`, `saveStat`, `durationRounds` | Паралич (`Paralyzed`, спас WIS) | Взлом моторики (`Paralyzed`, спас WIS) |
| **`ZoneMoveShard`** | `direction (push/pull/blink)`, `zonesCount` | Туманный шаг (прыжок в зону `Far`) | Реактивный рывок / Телепорт-маяк |
| **`StatBuffShard`** | `stat/ac/attack`, `delta`, `advantageOn?`, `concentration` | Щит веры (`+2 AC`, концентрация) | Энергополе (`+2 AC`, концентрация) |
| **`SummonShard`** | `crBudget`, `durationRounds`, `controlAction` | Призыв духа волка | Запуск боевого дрона-гончей |
| **`UtilityShard`** | `verb (unlock/scan/disguise/light)`, `bonus` | Стук / Свет / Маскировка | Авто-дешифратор / Термосканер / Голо-плащ |
| **`DrawbackShard`** | `trigger (onNat1/onCast)`, `exhaustion/selfDmg/noise` | Проклятие клинка (Истощение при `Nat 1`) | Перегрев реактора (урон себе при `Nat 1`) |

**Почему это не ломает баланс:** Архитектор не может выдать скиллу 1-го уровня `10d10` урона и `Stunned` на 5 ходов. Каждый уровень скилла имеет строгий **бюджет мощности (`TierPowerBudget`)**: например, скилл 1-го тира стоит максимум `10` очков (`DamageShard 2d6` = 6 очков + `ZoneMoveShard push` = 4 очка). Если Архитектор превысил бюджет — `BalanceValidator` отклоняет рецепт или автоматически масштабирует кости.

## 4. Слой метаморфозы: `WorldTaxonomy` и `ThemeSkin`

Перед генерацией объектов Хранитель мира создаёт единый **Словарь мира (`WorldTaxonomy`)**, который задаёт правила «перекрашивания» всех терминов движка:

```typescript
export interface WorldTaxonomy {
  settingName: string;          // "Неоновый Пепел" / "Королевства Руин"
  genre: string;                // "cyberpunk" | "high_fantasy" | "post_apoc" | ...
  currencyName: string;         // "Кредиты" | "Золотые" | "Патроны"
  resourceNames: {
    arcaneOrTech: string;       // "RAM-слоты" | "Ячейки маны" | "Заряд батареи"
    staminaOrKi: string;        // "Адреналин" | "Выносливость" | "Концентрация"
  };
  damageTypeMap: Record<BaseDamageType, { name: string; vfx: string }>;
  // Пример: base "fire" -> { name: "Плазма", vfx: "plasma_burn" }
  //         base "necrotic" -> { name: "Радиация", vfx: "rad_glow" }
  restFlavor: {
    shortRest: string;          // "Охлаждение имплантов" | "Привал у костра"
    longRest: string;           // "Сон в безопасной капсуле" | "Ночёвка в лагере"
  };
  gmVisualPreset: {
    accessoryMesh: "hood" | "cyber_visor" | "hologram_crown" | "none";
    ambientColorHex: string;
  };
}

export interface ThemeSkin {
  displayName: string;          // Локализованное название в этом мире
  shortDescription: string;     // 1–2 предложения для UI-карточки
  narrationCue: string;         // Подсказка для ИИ-ГМ, как это описывать
  vfxTag: string;               // Тег эффекта для Three.js
  sfxTag: string;               // Тег звука для Web Audio
}
```

## 5. Конструктор классов (`ClassArchetype` + Динамический `ClassBuilder`)

В скелете зашито **6 сбалансированных архетипов (`ArchetypeBlueprint`)** — они определяют только математическую кривую роста:

| Архетип-скелет | Кость ХП | Главные статы | Ресурс | Роль в бою |
| :--- | :--- | :--- | :--- | :--- |
| **`ARCH_VANGUARD`** | `d12` | STR / CON | Стойкость / Заряды | Танк, контроль ближней зоны, защита |
| **`ARCH_STRIKER`** | `d10` | STR или DEX | Выносливость | Высокий ближний урон, 2-я атака на 5-м ур. |
| **`ARCH_MARKSMAN`** | `d8` | DEX / WIS | Боезапас / Фокус | Дальнобойный урон из зоны `Far`, криты |
| **`ARCH_CASTER`** | `d6` | INT или CHA | Мана / RAM-слоты | AoE-урон, контроль поля боя, сильный скачок на 5-м ур. |
| **`ARCH_SUPPORT`** | `d8` | WIS / CHA | Мана / Заряды | Лечение, баффы, снятие состояний |
| **`ARCH_SPECIALIST`** | `d8` | DEX / INT | Хитрость / Гаджеты | Скрытность, взлом POI, бонус к навыкам |

### Как рождается класс игрока (в том числе кастомный)

1. Игрок на Сессии 0 говорит: *«Хочу играть за техно-шамана с боевым псом-дроном»*.
2. Хранитель мира выбирает ближайший скелет (`ARCH_CASTER` или `ARCH_SUPPORT`), применяет `WorldTaxonomy` и вызывает `ClassBuilder`:
   - Назначает название и `ThemeSkin` (*«Техно-шаман»*).
   - Собирает стартовый набор способностей (2 базовых «кантрипа» + 2 ресурсных скилла 1-го уровня + 1 пассивный талант `SummonShard` для дрона) из реестра осколков в рамках лимита очков 1-го уровня.
   - Привязывает план прокачки до 5-го уровня (`levelUpMilestones`: на 2-м — апгрейд дрона, на 3-м — подкласс, на 5-м — скачок тира).
3. Движок валидирует сумму очков и создаёт экземпляр `PlayerCharacter`.

## 6. Базовый TypeScript-каркас (готов для Node.js и переноса на Kotlin)

Ниже — минимальный архитектурный каркас, показывающий, как `Ability`, `IEffectShard` и `WorldHydrator` работают вместе без единого `if (world === 'fantasy')` в коде движка:

```typescript
export type ActionCost = 'action' | 'bonus' | 'reaction' | 'free';
export type RangeZone = 'engaged' | 'near' | 'far';
export type BaseDamageType = 'physical' | 'fire' | 'cold' | 'lightning' | 'acid' | 'necrotic' | 'psychic';

export interface ExecutionContext {
  worldTaxonomy: WorldTaxonomy;
  diceRoller: IDiceRoller;
  eventBus: IEventBus;
}

export interface ShardResult {
  summary: string;
  hpDelta?: number;
  appliedCondition?: string;
  movedToZone?: RangeZone;
}

// 1. Интерфейс атомарного осколка (Strategy)
export interface IEffectShard {
  readonly shardType: string;
  readonly powerCost: number;
  apply(caster: Actor, target: Actor, ctx: ExecutionContext): ShardResult;
}

// 2. Универсальная способность (и заклинание, и техно-скилл, и приём)
export class Ability {
  constructor(
    public readonly id: string,
    public readonly actionCost: ActionCost,
    public readonly resourceCost: number,
    public readonly rangeZone: RangeZone,
    public readonly requiresConcentration: boolean,
    public readonly shards: IEffectShard[],
    public readonly skin: ThemeSkin
  ) {}

  execute(caster: Actor, targets: Actor[], ctx: ExecutionContext): ShardResult[] {
    caster.spendAction(this.actionCost);
    caster.spendResource(this.resourceCost);
    const results: ShardResult[] = [];
    for (const target of targets) {
      for (const shard of this.shards) {
        results.push(shard.apply(caster, target, ctx));
      }
    }
    return results;
  }
}

// 3. Фабрика-гидратор: превращает JSON-рецепт от Архитектора в ООП-объекты
export class WorldHydrator {
  constructor(
    private shardRegistry: Map<string, (params: any) => IEffectShard>,
    private validator: BalanceValidator
  ) {}

  hydrateAbility(recipe: AbilityRecipeJSON, tier: number): Ability {
    const shards = recipe.shards.map((s) => {
      const factory = this.shardRegistry.get(s.shardType);
      if (!factory) throw new Error(`Unknown shard: ${s.shardType}`);
      return factory(s.params);
    });

    // Жёсткая проверка бюджета мощности до создания объекта
    this.validator.assertAbilityBudget(shards, tier, recipe.resourceCost);

    return new Ability(
      recipe.id,
      recipe.actionCost,
      recipe.resourceCost,
      recipe.rangeZone,
      recipe.requiresConcentration,
      shards,
      recipe.skin
    );
  }
}
```

## 7. Перенос 1-в-1 на Kotlin (Android / Ktor в v2)

Вся эта ООП-структура спроектирована так, чтобы при переходе с Node.js (TypeScript) на **Kotlin** не пришлось менять логику:
- `WorldEntity`, `Actor` -> `abstract class` в Kotlin.
- `IEffectShard` -> `sealed interface EffectShard` с конкретными `data class DamageShard`, `ConditionShard`, `ZoneMoveShard` (идеальная сериализация через `kotlinx.serialization`).
- `WorldTaxonomy`, `ThemeSkin`, рецепты JSON -> `data class` с `@Serializable`.
- `WorldHydrator` и `BalanceValidator` -> чистые сервисные классы без привязки к платформе (их можно даже вынести в общий Kotlin Multiplatform модуль).

## 8. Итоговый конвейер метаморфозы (от идеи игрока к живому коду)

1. **Код движка** знает только про `Actor`, `Ability`, `Item`, `MapNode`, `ArchetypeBlueprint` и 15–20 классов `IEffectShard`.
2. **Архитектор (Хранитель мира)** получает на вход бриф игрока + JSON-каталог доступных `shardType` и их цен (`powerCost`) + формулы CR.
3. **Архитектор** возвращает `WorldTaxonomy` + массив рецептов (классы, скиллы, монстры, предметы, карта, НПС, акты).
4. **`WorldHydrator`** прогоняет рецепты через `BalanceValidator`, собирает из `shardRegistry` настоящие исполняемые ООП-объекты и сохраняет готовый мир в `WorldState`.
5. **ИИ-ГМ** запускает игру — и любая механика (от кибер-взлома до огненного меча и падающей люстры) работает точно, предсказуемо и без единого костыля под конкретный жанр.
## 8. Расширение OOP-скелета v6.0: 12 классов D&D 2024, Мета-Классы, Физика Мира, Жезлы и Ауры

Скелет мира в v6.0 расширен четырьмя обязательными интерфейсами (полная спецификация и таблицы — в `docs/13_dnd_2024_classes_magic_items_auras_and_world_physics.md`):

1. **`IClassChassis` (12 базовых классов D&D 2024):** `barbarian`, `bard`, `cleric`, `druid`, `fighter`, `monk`, `paladin`, `ranger`, `rogue`, `sorcerer`, `warlock`, `wizard` с подклассом строго на 3-м уровне и поддержкой мультиклассирования (`stat >= 13`).
2. **`IMetaClassComposer`:** позволяет Архитектору собирать сеттинг-специфичные **Мета-Классы** (`BaseChassis + SubclassShard + SettingPhysicsTag`) под строгим контролем `BalanceValidator`.
3. **`IWorldPhysicsProfile`:** глобальный слой физики мира (гравитация `gravityG`, режим магии/технологий, переименование типов урона и топлива ресурсов, детерминированные стихийные комбо `Cold+Wet`, `Lightning+Metal`, `Fire+Oil`, `Zero-G Push`, `EMP/Anti-Magic`).
4. **`IChargedSpellItem` & `IAuraEmitter`:** модульные интерфейсы для магических предметов с зарядами (жезлы/посохи/эмиттеры, например *Wand of Frost Bolts* с `d20=1` проверкой последнего заряда) и предметов с положительными/негативными аурами (с жёстким `Attunement Cap = 3`, запретом дубликатов и анти-стакингом аур `+2 AC / +3 Saves`).
