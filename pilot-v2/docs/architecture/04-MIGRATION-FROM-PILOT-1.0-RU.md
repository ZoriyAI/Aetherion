# 04. МИГРАЦИЯ С ПИЛОТА 1.0 (`116ce07`) НА ПИЛОТ 2.0 БЕЗ ПОТЕРИ НАРАБОТОК

> **Историческая опись.** Pilot 1 заморожен. Рабочая последовательность — [раздел 11 руководства](../TABLETOP-DND-AND-PILOT-2-RU.md). Данные и контрольные векторы проверяются на стороне Pilot 2. Перенос клиентского кода, головы старого пилота и обязательная нативная оболочка исключены.

## Что забираем из Пилота 1.0 (активы, которые уже доказали качество)
1. **`catalog-v2.sqlite` и `registry.json`** (2 282 сущности + 110 эталонных карточек + 85 алиасов `canonical_key_aliases`, p99 `0.125 ms`) — подключаются напрямую в `catalog-store` Kotlin-сервера.
2. **Эталонные тесты `verify:parity` (79/79)** — экспортируются как JSON test vectors и запускаются в `arch-tests` Kotlin-ядра: Пилот 2.0 не считается готовым, пока 79/79 не станут GREEN.
3. **Миграция `campaign_catalog_pins` + триггер `immutable_catalog_pin`** (закрытие CE-08).
4. **Спецификация 3D-ведущего `verify:keeper` (10 гейтов)** и матрица UI-состояний / safe-areas.
5. **Отработанные юридически чистые открытые источники** (SRD 5.2.1 CC-BY-4.0, Open5e v2, Foundry `dnd5e` MIT/CC).

## Что выкидываем навсегда
- Дублирующие монолиты `src/game.ts` (1 296 строк) и `src/party-combat.ts` (1 042 строки).
- Все парсеры UI-кнопок (`.label.split(' · ')`, regex по `'Спасбросок от смерти'`, `/bonus|бонус/.test(action.label)`).
- Мёртвые/неподключённые модули (`packages/rules-engine/encounters.ts`, архив `engine/dnd2024_core_mechanics_v13.v14-original.ts`).

## Первоначальная оценка сроков, снятая с исполнения
- **Фаза 1 (Недели 1–2): Каркас Kotlin + `catalog-store` + `core-domain` + ArchUnit**.
  Поднять Gradle-проект, подключить `catalog-v2.sqlite`, реализовать `WorldEntity`, `Component`-кубики, `ObserverProjection`, `AiRecipeValidator` и зелёные ArchUnit-ворота.
- **Фаза 2 (Недели 3–4): Единый `CombatEngine` + 28 примитивов Effect Engine + Golden Parity 79/79**.
  Перенести базовый бой (solo = party of 1), все 12 классов (база + закрытие 18 пробелов `CLASS_ACTION_SUPPORT_GAPS` через плагины `RuleModifier`), прогнать 79/79 `verify:parity` + 6-мировую симуляцию.
- **Фаза 3 (Неделя 5): Ktor REST + WebSocket v2 + `ws-client-sdk.ts` + Capacitor/Tauri**.
  Перевести текущий 3D-клиент (Three.js + пересобранная голова `gm_elder_head.glb` 10/10 `verify:keeper`) на общий протокол v2 и упаковать в полноэкранное окно Capacitor (iOS/Android) и Tauri (Desktop).
- **Фаза 4 (Неделя 6): Наполнение `entity_parts` / `entity_relations`, Effect AST для всех 339 заклинаний SRD 5.2.1 и релизный прогон**.
