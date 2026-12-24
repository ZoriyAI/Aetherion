# 02. ДВИЖОК АТОМАРНЫХ ЭФФЕКТОВ D&D 2024 (DATA-DRIVEN EFFECT ENGINE)

## Почему это разрывает замкнутый круг переноса книг
В Пилоте 1.0 под каждое заклинание и класс писались ручные `if (spellId === 'fireball')` (61 ветвление по заклинаниям и 62 по классам). В D&D 2024 PHB / SRD 5.2.1 более **339 заклинаний**, **331 монстр**, **12 классов** и сотни предметов, но почти все они выражаются через **28 атомарных механических примитивов**.

## 28 примитивов Effect AST (`sealed interface Effect`)
1. **Проверки и броски**: `AttackRoll`, `SavingThrow`, `AbilityCheck`, `ContestedCheck`, `DeathSave`.
2. **Урон и лечение**: `DealDamage` (с типом урона, половиной при спасброске, критом), `Heal`, `GrantTempHp`, `ModifyMaxHp`.
3. **Состояния и длительность**: `ApplyCondition` (все 15 условий D&D 2024), `RemoveCondition`, `StartConcentration`, `BreakConcentration`, `AttachTemporaryComponent` (например, *Light* вешает `LightEmitterComponent` на меч на 600 раундов!).
4. **Пространство и перемещение**: `AreaTemplate` (`Sphere`, `Cone`, `Cube`, `Line`, `Cylinder`), `MoveActor`, `ForcedMovement` (Push/Pull), `ApplyTerrainHazard`, `CheckCoverAndLineOfSight`.
5. **Экономика и ресурсы**: `SpendResource` (Action/Bonus/Reaction/SpellSlot/Focus/Rage/ChannelDivinity), `RestoreResource` (Short/Long Rest, Arcane Recovery).
6. **Модификаторы и реакции**: `RegisterModifier` (`Advantage`, `Disadvantage`, `FlatBonus`, `DiceBonus` вроде *Bless*/*Bardic Inspiration*, `Resistance`, `Immunity`, `Vulnerability`), `OpenReactionWindow` (*Shield*, *Counterspell*, *Deflect Attacks*, *Opportunity Attack*).
7. **Сущности и мир**: `SpawnEntityFromBlueprint` (призывы, Wild Shape, фамильяры), `TransformEntity`, `MutateMagicState` (*Detect Magic*, *Dispel Magic*, *Antimagic Field*), `RevealObserverKnowledge` (*Identify*, *Search*, *Study*).

## Как добавляется контент из книг в Пилоте 2.0
- **85–90% заклинаний, монстров и предметов** (например, *Fireball*, *Guiding Bolt*, *Healing Word*, *Spirit Guardians*, *Hold Person*, *Light*, *Magic Missile*) описываются **чистым JSON Effect AST в `catalog-v2.sqlite`**, валидируемым схемой `contracts/effect-ast-v2.schema.json`. Ни строчки нового Kotlin-кода не требуется!
- **Оставшиеся 10–15% уникальных классовых механик** (например, *Paladin Divine Smite*, *Rogue Cunning Strike*, *Sorcerer Metamagic*, *Druid Wild Shape*) реализуются как маленькие изолированные плагины `RuleModifier` / `TurnHook` (30–60 строк на умение), которые регистрируются в реестре и **не правят** код ядра боя.
