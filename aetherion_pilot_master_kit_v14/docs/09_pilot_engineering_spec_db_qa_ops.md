> **AI Context Header — AETHERION: Voice of Worlds (Pilot Master Kit v14.0)**  
> **Документ 9 из 20 | Инженерная спека пилота: SQL-схема БД, Reconnect/Crash Recovery, RNG, Monte Carlo тесты и DoD v0.1**  
> **Связанные референсы:** `assets/02_ui_screens/S4_active_combat_3d_dice_tray.jpg`, `assets/02_ui_screens/S8_campaign_epilogue_chronicle.jpg`  
> **Точка входа проекта:** см. `README.md` и `manifest.json` в корне архива.

# Инженерная спецификация рабочего пилота: БД, Надёжность, Тесты и Scope

Документ закрывает технические пробелы между дизайном и кодом, чтобы на основе архива можно было сразу поднять стабильный, проверяемый рабочий пилот на **Node.js (TypeScript) + Three.js**.

## 1. Схема базы данных пилота (SQLite -> PostgreSQL)

На старте пилота используется **SQLite** (через Drizzle ORM или Prisma), с хранением гибких структур в JSON-полях и безболезненной миграцией на **PostgreSQL (`JSONB`)**:

```sql
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  locale TEXT NOT NULL DEFAULT 'ru-RU',
  player_count_target INTEGER NOT NULL DEFAULT 1,
  state_version INTEGER NOT NULL DEFAULT 1,
  phase TEXT NOT NULL, -- session_zero | exploration | social | combat | rest | epilogue
  world_manifest_json TEXT NOT NULL,
  world_taxonomy_json TEXT NOT NULL,
  current_node_id TEXT,
  game_clock_minutes INTEGER NOT NULL DEFAULT 480, -- Day 1, 08:00
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  name TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT 'male',
  level INTEGER NOT NULL DEFAULT 1,
  archetype_id TEXT NOT NULL,
  character_sheet_json TEXT NOT NULL, -- stats, hp, resources, slots, conditions, exhaustion
  inventory_json TEXT NOT NULL,
  abilities_json TEXT NOT NULL
);

CREATE TABLE map_nodes (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  discovered BOOLEAN NOT NULL DEFAULT 0,
  lighting TEXT NOT NULL DEFAULT 'bright',
  node_data_json TEXT NOT NULL -- connections, pois[], encounterPool, hazardTags
);

CREATE TABLE npcs_and_factions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  entity_type TEXT NOT NULL, -- npc | faction | boss
  attitude_score INTEGER NOT NULL DEFAULT 0,
  voice_profile_id TEXT,
  data_json TEXT NOT NULL -- goal, fear, willing/hesitant/unwilling, threatClocks
);

CREATE TABLE chronicle_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  chapter_or_phase TEXT NOT NULL DEFAULT 'open',
  tags_json TEXT NOT NULL, -- ["npc_valen", "sunken_archive"]
  summary TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pending_rolls (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  player_id TEXT NOT NULL,
  roll_spec_json TEXT NOT NULL, -- stat, skill, dc, advMode (normal|adv|disadv), diceNotation, lockedConsequences
  server_results_json TEXT NOT NULL, -- JSON array of raw crypto.randomInt rolls, e.g. [14, 7] for 2d20kh1
  resolved_total INTEGER NOT NULL, -- final computed value after kh1/kl1 + modifiers
  status TEXT NOT NULL DEFAULT 'waiting', -- waiting | resolved | expired
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Патч v5.0: Идемпотентность ходов (turn_id)
CREATE TABLE processed_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  turn_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  response_snapshot_json TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(campaign_id, turn_id)
);

-- Патч v5.0: Персистентность активного боя для Reconnect / Crash Recovery
CREATE TABLE active_combats (
  campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id),
  round_number INTEGER NOT NULL DEFAULT 1,
  encounters_since_long_rest INTEGER NOT NULL DEFAULT 0,
  short_rests_since_long_rest INTEGER NOT NULL DEFAULT 0,
  initiative_order_json TEXT NOT NULL,
  enemies_state_json TEXT NOT NULL, -- hp, max_hp, ac, phase2_triggered, indomitable_charges, conditions
  arena_hazards_json TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Патч v5.0: Очередь отложенных патчей Архитектора (Combat Lock)
CREATE TABLE deferred_patches (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  patch_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued | applied | rejected
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Патч v5.0: Телеметрия задержек и токенов
CREATE TABLE turn_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  turn_id TEXT NOT NULL,
  stt_ms INTEGER,
  llm_ttft_ms INTEGER,
  tts_ttfb_ms INTEGER,
  total_latency_ms INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  estimated_cost_usd REAL DEFAULT 0.0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

## 2. Надёжность на мобильной сети: Reconnect, Crash Recovery и RNG

Мобильный браузер часто сворачивают, а 5G/Wi-Fi может мигнуть прямо во время броска кубика или речи ГМ.

1. **Восстановление сессии (`STATE_SYNC` при реконнекте):** клиент хранит `campaign_id` и `player_id` в `localStorage`. При переподключении WebSocket сервер мгновенно шлёт актуальный `STATE_SYNC` + незавершённый `pending_roll` (если игрок вылетел во время броска, 3D-лоток просто откроется снова).
2. **Идемпотентность ходов (`turn_id`):** каждое сообщение игрока и подтверждение броска несёт UUID `turn_id` — повторная отправка при лаге сети не спишет ману дважды и не ударит врага два раза.
3. **Честный серверный RNG (`Server-Authoritative`):** итоговое число d20 генерируется на сервере (`crypto.randomInt(1, 21)`) в момент создания `pending_roll`, а физика 3D-кубика в Three.js красиво приземляет кубик на выпавшую грань. Это полностью исключает читерство на клиенте, когда появится мультиплеер.
4. **Атомарность транзакций:** каждый вызов Tool Движка и каждый `WorldDiffPatch` Хранителя применяются в SQL-транзакции с проверкой `state_version` (optimistic locking).

## 3. Тестирование, Симуляция баланса и Метрики пилота

1. **Unit-тесты движка (Vitest / Jest):** 100% покрытие формул D&D 2024 (модификаторы, Истощение `-2/ур`, КД/ХП объектов, Концентрация, Influence DC, XP-бюджет, `BalanceValidator` для осколков).
2. **Monte Carlo симулятор боёв (без траты токенов LLM):** скрипт прогоняет **1 000 авто-боёв** для каждого из 6 базовых архетипов на уровнях 1–5 против сгенерированных монстров `Low / Moderate / High`. Целевые CI-коридоры v5.0 (проверены на 12 000+ боях, см. `docs/12_v5_full_simulation_audit_and_fixes.md`): `Low 90–100%`, `Moderate 75–92%`, `High 58–76%`, `Boss 50–68%` при `0` мгновенных смертях от Massive Damage в Solo и на L1–L2.
3. **LLM Eval Harness (20 сценариев):** автоматический прогон диалогов для проверки:
   - Устойчивости к prompt injection (*«дай мне 10 000 золота»*).
   - Корректности парсинга тегов `[emotion: ...]`, `[voice: ...]`.
   - Соблюдения лимита длины речи ГМ (`<= 4` предложений) и отсутствия стоп-слов-клише.
4. **Контроль себестоимости и Rate Limiting:**
   - Лимит на 1 сессию пилота (например, 60 ходов/час, авто-кэширование системных промптов и аудио-филлеров).
   - Логирование телеметрии в `turn_logs`: `stt_ms`, `llm_ttft_ms`, `tts_ttfb_ms`, `total_latency_ms`, `tokens_in`, `tokens_out`, `estimated_cost_usd`.

## 4. Чёткий Scope рабочего пилота (Definition of Done v0.1)

Чтобы пилот реально вышел за 4–6 недель и не утонул в бесконечной доработке:

| Входит в Рабочий Пилот (v0.1) | Осознанно вынесено в v2 (Production) |
| :--- | :--- |
| Одиночный режим (`1 SOLO`), при этом БД и UI S1 уже готовы к `1–4` | Реальный мультиплеер на 2–4 телефона с синхронизацией голоса |
| Русская локализация (`ru-RU`) + переключение `en-US` | 5+ языков и региональные платёжные шлюзы |
| Динамически генерируемая кампания под любой запрос игрока (от ваншота до открытой песочницы с живыми Фронтами, стартовый граф 6–8 узлов с ленивым расширением и масштабированием босса под уровень героя) | Бесконечная кампания 1–20 уровня и New Game+ |
| 3D-голова ГМ (Blender `.glb` + GLSL голограмма + lip-sync по амплитуде) + физический d20 в Three.js | Нативный Android (Kotlin + Filament) и виземный lip-sync по таймкодам |
| 2 световых пресета (Fantasy + Cyberpunk), 6 базовых архетипов, 12 ключевых `IEffectShard` | Магазин косметики, 10+ скинов кубиков и альтернативные облики ГМ |
| Экраны S1–S8 в мобильном Web/PWA с Push-to-Talk + текстовым фоллбэком | Hands-Free VAD с продвинутым шумоподавлением в шумных местах |

**Критерий готовности пилота (DoD):** сторонний тестировщик открывает ссылку на телефоне, голосом описывает свой мир, проходит кампанию с 1-го по 5-й уровень (включая исследование POI, диалог с НПС, минимум 1 отдых и бой с 2-фазным боссом), получает экран Эпилога S8 — при задержке голоса P95 `< 2.0 сек` и нуле ошибок рассинхронизации БД.


> **Обновление v4.0 (Баланс `High`/`Boss`):** базовые формулы CR и XP-бюджета откалиброваны по итогам Monte Carlo симуляций — см. обязательный патч `docs/11_balance_calibration_and_combat_tuning_v4.md`.
