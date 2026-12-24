# СТАНДАРТ РАБОТЫ СО СТОРОННИМИ БИБЛИОТЕКАМИ И АДАПТЕРАМИ AETHERION 2.0
**Версия:** 2.1 (Ports & Adapters / Build-vs-Buy + SPDX License Gate)
**Связь:** Работает в связке с `01-AETHERION-CODING-AND-OOP-STANDARD-v2-RU.md`, `02-AETHERION-ENGINE-EVOLUTION-AND-ANTI-SHORTCUT-STANDARD-RU.md` и `04-AETHERION-GAPS-TELEMETRY-AND-RELEASE-OPS-STANDARD-v2-RU.md`.

---

## 1. Главный закон: «Не пиши велосипеды, но не женись на библиотеке»

1. **Не изобретай велосипед (Reuse First)**: если задача — инфраструктурная (WebSocket, JSON-валидация, SQLite-миграции, локализация ICU, 3D-рендер, аудиопоток, тестирование, логирование, DI), мы **берём зрелую, проверенную библиотеку**, а не пишем самописные парсеры, сокеты или пулы соединений.
2. **Не женись на библиотеке (Ports & Adapters / Anti-Corruption Layer)**: ни одна сторонняя библиотека **не имеет права проникать** в `core-domain` и `core-rules`. Каждая внешняя библиотека прячется за наш собственный `interface` (**Port**) и реализацию (**Adapter**).

**Результат:** мы не тратим месяцы на отладку чужой инфраструктуры и при этом можем в любой момент заменить SQLite на PostgreSQL, OpenAI на локальную Llama/Qwen, ICU4J на другой форматтер, Three.js на Babylon.js или Ktor на другой сервер — **не переписав ни одной строчки правил D&D 2024**.

---

## 2. Матрица «Готовая библиотека vs Свой код» для Aetherion 2.0

### 2.1. Где ОБЯЗАТЕЛЬНО берём готовые библиотеки (через наш Port-интерфейс)

| Область | Рекомендуемая библиотека (лицензия SPDX) | Наш Port-интерфейс (в ядре / приложении) | Зачем не писать самим |
|---|---|---|---|
| **HTTP / WebSocket сервер** | `Ktor Server` (`Apache-2.0`) | `SessionTransportPort` | Готовая асинхронность, корутины, TLS, heartbeat, backpressure |
| **Сериализация JSON / Protobuf** | `kotlinx.serialization` (`Apache-2.0`) | `ProtocolCodecPort` | Compile-time кодогенерация без рефлексии, 100% совместимость с `value class` и `sealed interface` |
| **SQLite + Миграции БД** | `sqlite-jdbc` + `Flyway` или `SQLDelight` (`Apache-2.0`) | `CatalogRepository`, `CampaignStoragePort` | Типобезопасный SQL, транзакции, версионированные миграции без самописных скриптов |
| **Валидация JSON Schema** | `json-schema-validator` (JVM) / `Ajv` (TS) (`Apache-2.0` / `MIT`) | `SchemaValidatorPort` | Строгая проверка `api-websocket-v2` и `ai-entity-recipe-v2` по стандарту Draft 2020-12 |
| **Локализация ICU (RU/EN)** | `com.ibm.icu:icu4j` (`Unicode-3.0`) на JVM / `intl-messageformat` (`BSD-3-Clause`) на TS | `MessageFormatterPort` | Стандартный `ICU MessageFormat` (плюрализация `1 ход / 2 хода / 5 ходов`, род и падежи через `select`) без конкатенации строк |
| **Логирование и трассировка** | `SLF4J + Logback + OpenTelemetry` (`Apache-2.0` / `MIT`) | `TurnAuditPort` | Структурированный JSON-лог, корреляция по `turnId`/`campaignId` |
| **Тесты, Property-Based, Архитектура** | `JUnit 5`, `Kotest Property`, `ArchUnit` (`Apache-2.0`) | — (test scope) | Автопроверка границ модулей и 1 000+ сгенерированных боевых сценариев |
| **Статический анализ** | `detekt` + `ktlint` (`Apache-2.0` / `MIT`) | — (CI gate) | Автоконтроль лимитов размера файлов, классов, методов и вложенности |
| **ИИ / LLM провайдеры** | `LangChain4j` или официальные SDK (`Apache-2.0` / `MIT`) | `NarrativeLlmPort`, `RecipeGeneratorPort` | Смена локальной модели (Ollama/vLLM) на облачную за 1 строку конфига |
| **Голос (STT / TTS)** | `Whisper.cpp` / облачный SDK (`MIT` / `Apache-2.0`) | `SpeechToTextPort`, `TextToSpeechPort` | Не привязываемся к одному голосовому движку |
| **3D-рендер и Blender `.glb`** | `Three.js` или `Babylon.js` (`MIT` / `Apache-2.0`) | `SceneRendererPort` | Готовый PBR, скелеты, 52 ARKit blendshapes, WebGL2/WebGPU |
| **Полноэкранное окно iOS/Android/PC** | `Capacitor` (`MIT`) + `Tauri` (`Apache-2.0` / `MIT`) | `DeviceBridgePort` | Нативный микрофон, fullscreen, safe-area и звук без написания Swift/Android-приложений с нуля |

### 2.2. Что мы ВСЕГДА пишем сами (ядро Aetherion)
- Доменная модель (`core-domain`: `WorldEntity`, `Component`-кубики, `Value Objects`).
- Боевой конвейер и 28 примитивов `Effect AST` (`core-rules`: RAW D&D 2024, `RuleModifier`, `StateInvariantChecker`, `AiRecipeValidator`).
- Слой наблюдателя (`observer-projection`) и диегетическая «кожа» миров (`world-skin`).

---

## 3. Жёсткие правила обвязки библиотек (Anti-Corruption Layer)

### Правило 3.1: В сигнатуре Port-интерфейса — ТОЛЬКО наши доменные типы
Никакие классы сторонних библиотек (`ResultSet`, `WebSocketSession`, `JsonNode`, `HttpResponse`, `com.ibm.icu.text.MessageFormat`, `THREE.Object3D`) не могут появляться в параметрах или возвращаемых типах порта.

**ПРАВИЛЬНО:**
```kotlin
// В core-domain (0 сторонних импортов!)
interface CatalogPort {
    fun findBlueprint(id: BlueprintId): Blueprint?
    fun resolveLegacyAliases(legacyKey: String): AliasResolution
}

// В catalog-store (адаптер вокруг sqlite-jdbc / SQLDelight)
class SqliteCatalogAdapter(private val dbPath: Path) : CatalogPort {
    override fun findBlueprint(id: BlueprintId): Blueprint? {
        // Вся работа с JDBC, ResultSet, PRAGMA скрыта строго внутри этого класса!
    }
}
```

**ЗАПРЕЩЕНО:**
```kotlin
// ОШИБКА: протечка JDBC и чужих типов в домен — при смене БД сломается всё ядро!
interface CatalogPort {
    fun query(sql: String): java.sql.ResultSet
}
```

### Правило 3.2: Перевод чужих исключений на границе адаптера
Адаптер **обязан** перехватывать исключения сторонней библиотеки (`SQLException`, `TimeoutException`, `HttpException`, `IllegalArgumentException` парсера ICU) и переводить их в наши типизированные доменные ошибки (`sealed interface AdapterError`), сохраняя исходную причину (`cause`) для логов.

### Правило 3.3: Контрактный тест на каждый Port (Port Contract Test)
Для каждого порта пишется один общий абстрактный тест-набор (`CatalogPortContractTest`, `CampaignStorageContractTest`, `MessageFormatterPortContractTest`):
- В быстрых unit-тестах он гоняется на `InMemoryFakeAdapter` (миллисекунды).
- В интеграционных тестах **тот же самый тест** гоняется на реальном `SqliteAdapter` / `KtorAdapter` / `Icu4jMessageFormatterAdapter`.
- Для `MessageFormatterPortContractTest` обязательны проверки русской плюрализации (`1 ход / 2 хода / 5 ходов`), `select`-веток для рода/падежа, подстановки параметров и падения теста при отсутствующем ключе в RU или EN словаре.
Если завтра вы замените библиотеку — новый адаптер обязан пройти тот же контрактный тест на 100%.

---

## 4. Ворота приёмки новых зависимостей (Dependency Gate)

Прежде чем добавить любую стороннюю библиотеку в `gradle/libs.versions.toml` или `package.json`, проверь 5 условий:
1. **Юридическая чистота лицензии (SPDX Allowlist + Атрибуция)**:
   - **Разрешённые лицензии для кода**: `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `Unicode-3.0` (пермиссивная OSI-лицензия для `ICU4J`).
   - **Разрешённые лицензии только для данных/контента** (не для кода): `CC-BY-4.0` (например, SRD 5.2.1).
   - **Запрещено**: `GPL`, `AGPL` и любые copyleft-лицензии в серверном и клиентском коде (чтобы не ограничивать коммерческий релиз Aetherion).
   - **Обязательный CI-гейт**: список `allowedLicenses = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Unicode-3.0"]` проверяется автоматически в Gradle/npm CI, а релизная сборка генерирует `THIRD-PARTY-NOTICES.txt` для соблюдения требований атрибуции (`Unicode-3.0`, `MIT`, `Apache-2.0`, `BSD`).
2. **Фиксация версий**: все версии хранятся централизованно в `gradle/libs.versions.toml` (и `package-lock.json` на клиенте). Запрещены плавающие версии (`+`, `latest`, `^` для критических пакетов).
3. **Правило целесообразности**: не тянем библиотеку на 5 МБ ради одной утилиты на 10 строк; и наоборот — не пишем 300 строк самописного парсера, если есть стандартная библиотека на 100 КБ.
4. **Проверка безопасности и активности**: библиотека должна поддерживаться (релизы за последние 12–18 месяцев) и проходить проверку уязвимостей в CI (`dependency-check` / `npm audit --audit-level=high`).
5. **Обязательный адаптер**: библиотека подключается **только** в соответствующий инфраструктурный или презентационный модуль (`catalog-store`, `server-app`, `ai-director`, `world-skin`, `client-shell`), никогда в `core-domain` или `core-rules`.

---

## 5. Автоматический контроль через ArchUnit и правило для Codex

В `ArchitectureGatesTest.kt` добавляется жёсткое правило:
- Модуль `core-domain` имеет право импортировать **только** `kotlin.*`, `java.lang.*`, `ai.aetherion.domain.*`.
- Модуль `core-rules` имеет право импортировать **только** `kotlin.*`, `java.lang.*`, `ai.aetherion.domain.*`, `ai.aetherion.rules.*`.
- Любой импорт `java.sql.*`, `io.ktor.*`, `okhttp3.*`, `org.sqlite.*`, `com.fasterxml.*`, `com.ibm.icu.*` внутри `core-domain` или `core-rules` **немедленно валит сборку**.
- Импорт `com.ibm.icu.*` разрешён **исключительно** внутри адаптера локализации в модуле `world-skin` (за интерфейсом `MessageFormatterPort`).

### Короткий блок для вставки в промпт Codex
> **ПРАВИЛО БИБЛИОТЕК И АДАПТЕРОВ:**
> 1. Не пиши самописную инфраструктуру (HTTP/WS, JSON Schema, SQL-миграции, ICU-локализацию, логирование, 3D-загрузчики) — используй проверенные библиотеки из белого списка SPDX (`MIT`, `Apache-2.0`, `BSD-2/3-Clause`, `ISC`, `Unicode-3.0`) через `libs.versions.toml` и генерируй `THIRD-PARTY-NOTICES.txt`.
> 2. Любую стороннюю библиотеку оборачивай в наш `Port`-интерфейс и `Adapter` в соответствующем модуле (`com.ibm.icu.*` — только в `world-skin`); чужие типы и исключения не должны протекать наружу адаптера.
> 3. На каждый `Port` (включая `MessageFormatterPort`) пиши общий `ContractTest` (для InMemory-фейка и реального адаптера).
