# 01. ЯДРО ПИЛОТА 2.0 НА KOTLIN (JVM 21): ENTITY / COMPONENT / BLUEPRINT

## 1. Почему Композиция ООП-кубиков, а не глубокое наследование (`extends`)
В D&D 2024 сущности постоянно комбинируют независимые свойства:
- Посох может одновременно быть **оружием**, **источником света**, **магической фокусировкой** и **контейнером**.
- Обычный длинный меч в бою может временно получить заклинание *Light* или *Magic Weapon*, а потом потерять его в *Antimagic Field*.
- Плащ имеет составные части (`outer_layer: wool`, `lining: silk`, `clasp: silver`) и скрытую магическую ауру.

Глубокое наследование (`extends`) в Java/Kotlin не допускает множественного наследования классов и взрывается комбинаторным числом подклассов. Поэтому в Пилоте 2.0 используется **строгое ООП через композицию типизированных интерфейсов и компонентов**:

```
WorldEntity (скелет: EntityId, BlueprintId?, GridPos, Visibility)
 ├── components: Map<KClass<out Component>, Component>
 │    ├── WeaponComponent (1d8 Slashing, Sap, Versatile)
 │    ├── EquippableComponent (slot = MainHand, hands = 1)
 │    ├── LightEmitterComponent (brightFt = 20, dimFt = 40, expiresAtRound)
 │    ├── MaterialPartsComponent (outer, lining, clasp)
 │    ├── MagicStateComponent (nature, activeEffect, suppressed)
 │    ├── ContainerComponent (capacityLb, contents)
 │    └── ActionProvider / RuleModifier (полиморфные умения/ауры/черты)
 └── skin: DiegeticSkin (название RU/EN, описание, 3D .glb, звук — ТОЛЬКО В СЛОЕ ОТОБРАЖЕНИЯ!)
```

## 2. Структура Gradle-модулей (строго однонаправленные зависимости)
```
aetherion-pilot-2/
├── core-domain/          # Value classes (WeaponId, SpellId, EntityId), Components, WorldEntity, DomainEvent
│                         # ЗАПРЕТ: ни одной зависимости от SQLite, Ktor, LLM, локализации или UI!
├── core-rules/           # Единый боевой движок (solo = party of 1), Effect Engine (28 примитивов),
│                         # TurnPipeline, RuleModifier, AiRecipeValidator, DeterministicRng
├── catalog-store/        # Чтение catalog-v2.sqlite (immutable + SHA-256 + canonical_key_aliases),
│                         # сохранение кампаний с campaign_catalog_pins + BEFORE DELETE триггер
├── observer-projection/  # Слой наблюдателя (ObserverProjection): что видит конкретный actorId
│                         # (скрытая магия, опознание Identify, личные алиасы, скрытый HP/DC)
├── world-skin/           # DiegeticSkin: натягивание «кожи» мира (Fantasy / Sci-Fi / Dieselpunk, RU/EN)
│                         # поверх уже посчитанных DomainEvents и ObserverView
├── ai-director/          # Адаптер локальной/облачной LLM: нарратив + генерация JSON-рецептов объектов
│                         # (всегда проходит через AiRecipeValidator и никогда не правит HP/AC/DC напрямую)
├── server-app/           # Ktor REST + WebSocket v2 сервер, сессии, idempotency turnId, stateVersion
└── arch-tests/           # ArchUnit + Golden Parity Suite (79+ эталонных тестов D&D 2024)
```

## 3. Единый боевой движок (конец дублирования `game.ts` / `party-combat.ts`)
- В Пилоте 2.0 существует **ровно один** класс `CombatEngine`.
- Соло-кампания — это `CombatSession` с `partyActors.size == 1`.
- Любое действие в бою проходит единый детерминированный конвейер:
  `Command → Authorize(legalActions) → CollectModifiers(all Components/Features) → ExecuteEffectAst(DeterministicRng) → EmitDomainEvents → Persist(stateVersion+1) → ProjectForEachObserver(ObserverProjection + WorldSkin)`.

## 4. Запреты уровня компилятора и ArchUnit
1. **Никаких `String` вместо ID в механике**: только `@JvmInline value class WeaponId`, `SpellId`, `EntityId`, `ActorId`, `CampaignId`, `BlueprintId`.
2. **Никакого чтения `.label` в ядре**: в `core-domain` и `core-rules` поля `label` вообще не существует!
3. **Никаких `ru-RU` / `en-US` строк в `core-rules`**: ядро возвращает `RollKind.DEATH_SAVE`, `ActionEconomy.BONUS`, `DamageType.SLASHING`. Текст появляется только в `world-skin`.
