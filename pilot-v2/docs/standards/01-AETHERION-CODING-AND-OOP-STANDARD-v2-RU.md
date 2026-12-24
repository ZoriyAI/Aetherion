# СТАНДАРТ ПРОЕКТИРОВАНИЯ И КОДИРОВАНИЯ AETHERION ПИЛОТ 2.0
**Версия:** 2.0 (Engineering Constitution)
**Назначение:** Единый свод обязательных правил написания ООП-классов, интерфейсов, компонентов, механик D&D 2024, сетевого протокола и клиентского кода. Любой код (написанный человеком или ИИ-агентом Codex), нарушающий этот стандарт, **не допускается к слиянию** и блокируется компилятором и ArchUnit.

---

## 1. Главный принцип: почему проекты превращаются в «кашу» и как мы это запрещаем

Опыт аудита Пилота 1.0 (`116ce07`) показал 4 первопричины деградации кода:
1. Смешение слоёв (механика читает текст кнопок `.label` и ветвится по `locale === 'ru-RU'`).
2. Монолитные файлы (`game.ts` 1 296 строк, `party-combat.ts` 1 042 строки) с 62 `if (classId === ...)` и 61 `if (spellId === ...)`.
3. Дублирование контуров (отдельный бой для соло, отдельный для партии).
4. Мёртвый код (написанные, но не подключённые в runtime `observer.ts` и `canonical_key_aliases`).

**Золотой закон Пилота 2.0:**
> *Если правило можно защитить компилятором или автоматическим тестом ArchUnit — оно НЕ оставляется «на совесть разработчика».*

---

## 2. Границы модулей (строго однонаправленные зависимости)

Проект состоит из 8 Gradle-модулей. Зависимости разрешены **только сверху вниз**, циклы и «обходные импорты» запрещены ArchUnit.

| Модуль | Ответственность | Разрешено импортировать | СТРОГО ЗАПРЕЩЕНО |
|---|---|---|---|
| `core-domain` | Value Objects (`WeaponId`, `SpellId`, …), `WorldEntity`, `Component`, `DomainEvent`, `LegalAction` | Только Kotlin stdlib | SQLite, Ktor, JSON-сериализаторы UI, `Locale`, `.label`, строки локализации, LLM |
| `core-rules` | Единый `CombatEngine` (solo = party of 1), Effect Engine (28 примитивов), `RuleModifier`, `AiRecipeValidator`, `DeterministicRng` | `core-domain` | `world-skin`, `server-app`, `ai-director`, `Locale`, `Random.Default`, `System.currentTimeMillis()`, чтение `.label` |
| `catalog-store` | Чтение `catalog-v2.sqlite` (SHA-256, `readonly`), `canonical_key_aliases`, `campaign_catalog_pins` + триггер `BEFORE DELETE` | `core-domain`, SQLite JDBC | Прямые мутации правил, бизнес-логика боя |
| `observer-projection` | Проекция состояния мира для конкретного `ActorId` (скрытая магия, опознание, личные алиасы, скрытый HP/DC) | `core-domain` | Возврат сырого `WorldState` или чужих `personal` алиасов |
| `world-skin` | Натягивание «кожи» мира (`DiegeticSkin`: RU/EN названия, описания, `.glb`, звуки) поверх `ObserverView` и `DomainEvent` | `core-domain`, `observer-projection` | Изменение числовых параметров механики (`HP`, `AC`, `DC`, урона, слотов) |
| `ai-director` | Адаптер LLM: нарратив + генерация JSON-рецептов объектов | `core-domain`, `core-rules` (только `AiRecipeValidator`), `observer-projection` | Прямое изменение `WorldState`, обход `AiRecipeValidator`, выдача игроку скрытых данных |
| `server-app` | Ktor REST + WebSocket v2, `turnId` idempotency, `stateVersion` concurrency, буфер `RESUME` | Все модули | Отправка сырого `WorldState` в сокет (сериализатор принимает только `ObserverView`) |
| `arch-tests` | ArchUnit + Golden Parity Suite (79/79) + 6-мировая симуляция | Все модули (только test scope) | Пропуск (`@Disabled`) паритетных тестов без тикета |

---

## 3. Строгая типизация: запрет «сырых примитивов» (Primitive Obsession)

В `core-domain` и `core-rules` **запрещено** использовать голый `String` или `Int` для идентификаторов и игровых величин.

### ПРАВИЛЬНО
```kotlin
@JvmInline value class EntityId(val raw: String)
@JvmInline value class BlueprintId(val raw: String)
@JvmInline value class ActorId(val raw: String)
@JvmInline value class WeaponId(val raw: String)
@JvmInline value class SpellId(val raw: String)
@JvmInline value class CampaignId(val raw: String)
@JvmInline value class TurnId(val raw: String)
@JvmInline value class Feet(val value: Int) { init { require(value >= 0) } }
@JvmInline value class Rounds(val value: Int) { init { require(value >= 0) } }

fun canAttackWith(action: LegalAction, requested: WeaponId): Boolean =
    action.weaponId == requested
```

### ЗАПРЕЩЕНО
```kotlin
// ОШИБКА: можно случайно передать label кнопки вместо weaponId, и компилятор промолчит!
fun canAttackWith(actionLabel: String, weapon: String): Boolean =
    actionLabel.lowercase().contains(weapon.lowercase())
```

---

## 4. Законы ООП: Композиция кубиков вместо глубокого наследования

### 4.1. Жёсткая матрица выбора конструкций Kotlin
| Конструкция | Когда использовать | Когда ЗАПРЕЩЕНО |
|---|---|---|
| `sealed interface` | Закрытые алгебраические семейства (`Component`, `Effect`, `DomainEvent`, `ClientMessage`, `RuleError`), где компилятор обязан проверять исчерпывающий `when` | Для открытых плагинов, которые будут добавляться десятками (для них — обычный `interface`) |
| `interface` | Точки полиморфного расширения (`RuleModifier`, `TurnHook`, `ActionProvider`, `CatalogRepository`) | Никогда не хранить внутри изменяемое состояние |
| `data class` | Неизменяемые (immutable) компоненты, события, команды, снимки состояния (`val` + `List`/`Map` read-only) | Никаких `var`, никаких `MutableList` в полях `data class` |
| `object` | Stateless-валидаторы и синглтон-модификаторы без состояния (`DwarvenToughnessModifier`) | Никогда не хранить в `object` состояние кампании, кэш игроков или текущий ход |
| `open class` / `abstract class` | **ЗАПРЕЩЕНО** для игровых сущностей, предметов, монстров и заклинаний | Разрешено только в крайних случаях инфраструктурного кода (и никогда в `core-domain`) |

### 4.2. Почему нельзя наследовать игровые объекты (`extends`)
Вместо дерева `Item → Weapon → MagicLightWeaponWithKey`:
- Существует **один** класс `WorldEntity(id, blueprintId, components)`.
- Все свойства — это независимые `Component`-кубики.
- Если на обычный меч наложили заклинание *Light*, мы **не меняем класс меча** и не трогаем `Blueprint` в базе — мы возвращаем новую копию экземпляра:
  ```kotlin
  val litSword = swordEntity.withComponent(
      LightEmitterComponent(brightFt = Feet(20), dimFt = Feet(40), expiresAtRound = currentRound + 600)
  )
  ```

### 4.3. Обязательный чеклист создания нового `Component` (кубика)
Перед добавлением нового компонента в `sealed interface Component` проверь все 6 пунктов:
1. **Одна ответственность (SRP)**: компонент описывает ровно одну механическую грань (оружие, свет, контейнер, части/материалы, магия).
2. **Ноль UI-данных**: внутри компонента нет `name`, `label`, `description`, `modelGlb`, `locale`.
3. **Разделение статики и динамики**: динамические свойства сцены (например `ActiveMagicState.ACTIVE`, `equippedBy`, `expiresAtRound`) **запрещено** зашивать в статические шаблоны `Blueprint`.
4. **Инварианты в `init`**: невозможные значения (`diceCount <= 0`, `handsRequired !in 1..2`, `brightFt < 0`) отклоняются прямо в конструкторе `init { require(...) }`.
5. **Поддержка `AiRecipeValidator`**: если кубик разрешён для ИИ-генерации в рантайме, для него прописаны строгие лимиты RAW D&D 2024 в `AiRecipeValidator` и в `contracts/ai-entity-recipe-v2.schema.json`.
6. **Иммутабельность**: все поля `val`, все коллекции неизменяемые.

---

## 5. Лимиты размера кода (запрет новых монолитов)

Чтобы в проекте больше никогда не появился новый `game.ts` на 1 296 строк:
- **1 файл** — не более **250 строк** (исключение: сгенерированные файлы реестра с пометкой `// GENERATED`).
- **1 класс / объект** — не более **120 строк**.
- **1 функция / метод** — не более **35 строк** и цикломатическая сложность ≤ **10**.
- **Глубина вложенности** `if`/`when`/`for` — не более **3 уровней** (используй ранний `return` и декомпозицию).
- Нарушение лимитов отслеживается через **detekt** в CI.

---

## 6. Правила реализации механик D&D 2024 (Data-Driven First)

### 6.1. Алгоритм принятия решения при добавлении новой механики из книги
1. **Шаг 1 (85–90% контента)**: можно ли описать заклинание, монстра, ловушку или предмет через 28 атомарных примитивов **Effect AST** (`contracts/effect-ast-v2.schema.json`) в `catalog-v2.sqlite`?
   - **ДА** → пишем только JSON-данные в базу + тест. **Ноль нового Kotlin-кода!**
2. **Шаг 2 (10–15% уникальных умений)**: механика требует особого триггера/окна (например *Divine Smite*, *Sneak Attack*, *Wild Shape*, *Cunning Strike*, *Metamagic*)?
   - **ДА** → создаём **один изолированный класс**, реализующий `RuleModifier` или `TurnHook` в пакете `ai.aetherion.rules.modifiers.<group>` (например `PaladinDivineSmiteModifier.kt`), регистрируем его в `RuleModifierRegistry` и пишем unit + parity тест.

### 6.2. Что СТРОГО ЗАПРЕЩЕНО в `CombatEngine`
```kotlin
// ЗАПРЕЩЕНО! Так рождается монолит и баги между классами:
if (actor.classId == ClassId("paladin") && hit) { ... }
if (spellId == SpellId("fireball")) { ... }
```
```kotlin
// ПРАВИЛЬНО! Полиморфный конвейер:
val extraEffects = activeModifiers(actor).flatMap { it.onAttackHit(ctx) }
executeEffects(state, baseEffects + extraEffects, rng)
```

---

## 7. Детерминизм, чистота функций и запрет скрытых побочных эффектов

1. **Единый источник случайности**: внутри `core-rules` **запрещено** вызывать `kotlin.random.Random`, `Math.random()`, `UUID.randomUUID()` или `Instant.now()`. Вся случайность и время передаются явно через `DeterministicRng` и `GameClock`. Любой бой обязан воспроизводиться 1-в-1 по `(seed, commands)`.
2. **Чистые переходы состояния**: `CombatEngine.apply(state, command, rng)` не мутирует `state` на месте и не ходит в сеть/БД — он возвращает `TurnResult(newState, domainEvents)`.
3. **Исключения vs доменные ошибки**:
   - Нелегальный ход игрока, промах, нехватка слота или несоответствие `WeaponId` — это **НЕ `Exception`**, а типизированный `sealed interface CommandResult` (`Accepted` / `Rejected(reason: RuleRejection)`).
   - `Exception` бросается только на нарушение целостности БД, несовпадение `SHA-256` каталога или критический баг инварианта.

---

## 8. Слой наблюдателя (`ObserverProjection`) и «кожа» мира (`WorldSkin`)

1. **Запрет утечек данных**: в `server-app` WebSocket-сериализатор имеет сигнатуру `send(view: ObserverView, events: List<ObserverEvent>)`. Попытка передать внутренний `CampaignState` или `WorldEntity` не компилируется.
2. **Жёсткое правило публичных DC**: видимость DC определяется строго по `RollKind` (`RollKind.DEATH_SAVE` и `RollKind.MALNUTRITION_SAVE` всегда `dcVisibility = PUBLIC, dc = 10`), а не по тексту `label`.
3. **Изоляция локализации и сеттинга**: `WorldSkin` берёт готовый `ObserverView` и подставляет `DiegeticSkin` (High Fantasy RU / Hard Sci-Fi EN / Dieselpunk RU). Если удалить `WorldSkin` полностью, вся боевая математика и все 79 тестов `verify:parity` обязаны по-прежнему проходить на 100%.

---

## 9. Работа с базой данных (`catalog-v2.sqlite` и сохранениями)

1. Каталог `catalog-v2.sqlite` открывается **строго `readonly`** после проверки `SHA-256` байтов файла, `PRAGMA foreign_keys = ON`, `PRAGMA query_only = ON`, `PRAGMA trusted_schema = OFF`.
2. Все запросы по устаревшим ключам (`domain:slug`) обязаны проходить через `canonical_key_aliases`:
   - `> 1` цели (`monster:goblin`) → вернуть явное уточнение (`AMBIGUOUS`).
   - `0` целей (`rule:light`) → вернуть `NOT_FOUND` (никогда не подставлять `Bright Light` через FTS!).
3. Таблица `campaign_catalog_pins` обязана иметь триггер `BEFORE DELETE` (`immutable_catalog_pin`).
4. Никаких склеек SQL-строк из пользовательского ввода — только параметризованные `PreparedStatement`.

---

## 10. Правила клиентского кода для браузера и будущего Unreal Engine

1. **Тонкий клиент** передаёт свободное намерение игрока или структурированный выбор. Подсказки `legalActions` не исчерпывают возможности. Цели, допустимость, расходы, броски, КД, Сл, урон и результат проверяет сервер. Применяются ADR-0012 и ADR-0015.
2. **Протокол v2** отложен до сетевого расширения. При включении WS действует `contracts/api-websocket-v2.schema.json` со следующими требованиями.
   - обязательный `protocolVersion: "2.0"`;
   - обязательный UUID `turnId` (идемпотентность при ретраях на мобильном интернете);
   - обязательный `stateVersion` (оптимистичная блокировка);
   - обработка `RESUME(campaignId, actorId, lastEventSeq)` при возврате клиента из фона.
3. **3D-ассеты из Blender**: каждая `.glb` модель ведущего обязана проходить автоматический гейт `verify:keeper` (**10/10 PASS**: 52 ARKit morphs, объёмный профиль, PBR-кожа, отдельные меши полости рта, глаз и волос/бороды).

---

## 11. Автоматические ворота CI (ArchUnit + Detekt + Симуляции)

Ни один коммит (включая PR от Codex) не принимается без прохождения **всех 7 ворот**:
1. **Компиляция + `ktlint` + `detekt`**: 0 предупреждений, соблюдение лимитов размера файлов/классов/методов.
2. **ArchUnit (`ArchitectureGatesTest`)**:
   - `core-domain` и `core-rules` не импортируют `world-skin`, `server-app`, `Locale`, `Random.Default`;
   - в `core-domain` и `core-rules` нет полей/свойств с именем `label`;
   - все `Component` и `DomainEvent` неизменяемы (`val`, без `var`);
   - в `core-domain` нет `open class` игровых сущностей;
   - `server-app` не сериализует `WorldState` напрямую.
3. **Golden Parity Suite**: 79/79 эталонных тест-векторов D&D 2024 PASS.
4. **Live Wiring Gate** (защита от мёртвого кода): в живой симуляции `observerInstancesCreated > 0` и `canonicalAliasResolutions > 0`.
5. **AI Guardrail Gate**: `AiRecipeValidator` принимает легальный рецепт и отклоняет читерский (`99d20`, 3 руки, `ActiveMagic` в шаблоне).
6. **Cross-World Invariance Gate**: 6 классов × 6 миров (включая безмагический дизельпанк и Hard Sci-Fi EN) дают идентичные `HP`/`AC` и одинаковую дельту при мутации 1 факта (`Dwarven Toughness +1 HP`).
7. **Asset & Protocol Gate**: проверка JSON-схем v2 + `verify:keeper` 10/10 PASS.

---

## 12. Короткий блок для вставки в каждый промпт Codex

Скопируй этот блок в начало любой задачи для агента:

> **ОБЯЗАТЕЛЬНЫЙ СТАНДАРТ КОДА (Aetherion 2.0):**
> 1. Следуй `AETHERION-CODING-AND-OOP-STANDARD-v2-RU.md`.
> 2. Никакого `open class` наследования для игровых объектов — только композиция `WorldEntity` + `Component`.
> 3. Никаких сырых `String` для ID и никаких `.label` / `Locale` / `ru-RU` в `core-domain` и `core-rules`.
> 4. Никаких `if (classId == ...)` и `if (spellId == ...)` в `CombatEngine` — сначала Effect AST в БД, для уникальных умений отдельный `RuleModifier`.
> 5. Файл ≤ 250 строк, класс ≤ 120 строк, метод ≤ 35 строк, только `val` и чистые функции с `DeterministicRng`.
> 6. Любой новый модуль должен быть подключён в живой цикл и покрыт RED→GREEN тестом + ArchUnit + кросс-мировой проверкой.
