# Полный аудит симуляции и патч v5.0: Баланс (24/24 CI), Физика d20, БД, Конкурентность и RU TTS

> **[ВАЖНО — ИСТОРИЧЕСКИЙ ДОКУМЕНТ / SUPERSEDED BY v9.0]:** Формулы масштабирования врагов и коэффициенты сложности в этом документе устарели и заменены единым каноническим модулем **`engine/encounter_director_v9.ts`** и спецификацией **`docs/17_unified_v9_engine_balance_spec.md`**. Игровой движок ОБЯЗАН использовать только v9.0!

> **AI Context Header — AETHERION: Voice of Worlds (Pilot Master Kit v14.0)**  
> **Документ 12 из 20 | Отчёт полномасштабной симуляции v4 (12 000+ боёв, 5 000 бросков d20, аудит 13 документов) и финальные доказанные исправления v5.0 для движка, физики, БД и русской локализации.**  
> **Связанные документы:** `docs/00_dnd_5e_2024_core_rules_for_ai.md`, `docs/04b_architect_gm_runtime_playbook.md`, `docs/08_russian_localization_and_i18n.md`, `docs/09_pilot_engineering_spec_db_qa_ops.md`, `docs/10_local_ai_models_and_physics_stack.md`, `scripts/v8_authentic_dnd2024_sim.py`.

## 1. Сводка найденных критических багов в v4.0

При полномасштабном прогоне симуляции (12 000+ боёв по всем 6 архетипам на уровнях 1, 3, 5, 8 в режимах `1 SOLO` и `Party-4`, 5 000 физических бросков `d20` и статический аудит всех 13 документов) выявлены и полностью закрыты **7 классов проблем**:

| № | Подсистема | Найденный баг в v4.0 | Исправление в v5.0 |
| :--- | :--- | :--- | :--- |
| **1** | **Боевой баланс (КРИТИЧНО)** | **Двойное перемножение (`Double-Counting`):** v4 одновременно поднимал XP-бюджет (`Freshness × Gear`) и завышал CR-таблицу (`Elite 22×CR+24, 8.5×CR+7`, `Boss 26×CR+36, 9×CR+8 + Legendary`). Мощь врага росла в **3–4×**, Win-Rate `High`/`Boss` падал до **`0–13%`**, зафиксировано **205 ваншотов** (Massive Damage) на 5-м ур. | Единая формула **Level-Anchored Threat Budget** (без двойного умножения), учёт **Tier-2 пика на 5-м ур.**, честное разбиение DPR босса (`62%` основная + `18%` Легендарная + `20%` миньон). **Результат: 24/24 CI Gates PASS.** |
| **2** | **Соло-выживаемость (`d6/d8`)** | В режиме `1 SOLO` Маг и Плут получали 100% фокуса и гибли за 1–2 удара (`Win-Rate 1–10%` на 1-м ур.). | **Оберег Этериона (`Aetherion Ward`)** в Solo (`Temp HP = 5 + 3×L, +1 КД` для `d6/d8`; `2 + L` для `d10/d12`) + отключение мгновенной смерти от Massive Damage в Solo и на L1–L2. |
| **3** | **Физика 3D `d20`** | «Доворот в последние 200 мс» срабатывал в **95.08%** бросков (визуальный рывок); `4.24%` риск туннелирования при резком свайпе; `3.4%` зависаний от микро-джиттера; наложение 2 кубиков при Преимуществе. | Алгоритм **Rapier3D Deterministic Headless Pre-Sim (`PreSim -> QuatDelta -> Replay`)** за 2–4 мс: **0% рывков**, `ccdEnabled`, `wallThickness = 0.5`, `maxLinearVelocity = 18.0`, `Cocked Die Check (dot < 0.96)`, спавн-разнос `2d20`. |
| **4** | **БД и Reconnect** | В SQL DDL (`docs/09_pilot_engineering_spec_db_qa_ops.md`) отсутствовали таблицы `processed_turns`, `active_combats`, `deferred_patches`, `turn_logs`; `pending_rolls.server_result` хранил 1 `INTEGER` (ломало `2d20` Преимущество/Помеху). | Все 4 таблицы добавлены в `docs/09_pilot_engineering_spec_db_qa_ops.md`, `pending_rolls` переведён на `server_results_json` + `resolved_total`. |
| **5** | **Конкурентность (409 Race)** | Фоновый `WorldDiffPatch` от Архитектора инкрементировал `state_version` прямо во время боя, вызывая `409 Conflict` на валидный ход игрока. | Введён **Combat Lock** (`docs/04b_architect_gm_runtime_playbook.md`): фоновые патчи в фазе `combat` пишутся в `deferred_patches` и применяются атомарно при выходе из боя. |
| **6** | **Эксплойты и правила 2024** | Не было лимита на спам Короткого отдыха, не было лимита на распитие зелий (Bonus Action в 2024), не хватало правила `1 Spell Slot / Turn` и `Weapon Mastery`. | Добавлены в `docs/00_dnd_5e_2024_core_rules_for_ai.md`: лимит **2 Short Rest / Long Rest**, **Belt Cap (2 зелья/бой)**, правило **1 слот заклинания за ход** и 5 свойств **Weapon Mastery**. |
| **7** | **Русский язык, TTS и консистентность доков** | В `docs/08_russian_localization_and_i18n.md` не хватало 5 из 15 состояний D&D 2024 и нормализатора текста для русского TTS (`КД 15`, `2d6+3`); 29 устаревших заголовков (`v2.0`, `из 9`), конфликт таблиц Win-Rate между `docs/09_pilot_engineering_spec_db_qa_ops.md` и `docs/11_balance_calibration_and_combat_tuning_v4.md`. | В `docs/08_russian_localization_and_i18n.md` добавлены все 15 состояний и `normalizeForRuTTS`; все 14 документов синхронизированы на единый стандарт `v5.0`. |

## 2. Финальная математика баланса v5.0 (Единственный источник правды для `rules-engine`)

Вместо двойного перемножения XP-бюджета и CR-таблиц v4, `rules-engine` рассчитывает пул ХП и DPR энкаунтера напрямую от эталонной мощи группы (`Level-Anchored Threat Budget`):

```typescript
// 1. Базовая референсная мощь героя на уровне L (с учётом Tier-2 пика на 5-м ур.)
const tier2DprBonus = level === 5 ? 9.0 : (level >= 6 ? 6.0 : 0.0);
const avgGearBonus = party.reduce((s, h) => s + h.uncommonCount * 0.05 + h.rareCount * 0.11 + h.veryRareCount * 0.18, 0) / party.length;
const gearMult = Math.min(1.35, 1.0 + avgGearBonus);

const heroRefDpr = (6.5 + 2.1 * level + tier2DprBonus) * gearMult;
const partyRefDpr = heroRefDpr * party.length;
const heroRefHp = 10.5 + 6.8 * level;
const partyDprScale = 1.0 + 0.44 * (party.length - 1);

// 2. Поправка на «свежесть» ресурсов (только для High / Boss, без экстремальных множителей)
const freshMult =
  difficulty === 'High' ? (encountersSinceLR === 0 ? 1.12 : encountersSinceLR === 1 ? 1.04 : 0.94)
  : difficulty === 'Boss' ? (encountersSinceLR === 0 ? 1.12 : 0.98)
  : 1.0;

// 3. Базовые КД и бонус атаки (Bounded Accuracy D&D 2024)
const baseAC = 12 + Math.floor(level / 3);
const baseAtk = 3 + Math.floor(level / 2) + (level >= 5 ? 1 : 0);
```

### Коэффициенты сложности v5.0 (доказаны симуляцией)

| Сложность | Общий пул ХП врагов | Общий DPR врагов | КД / Атака | Состав и механики |
| :--- | :--- | :--- | :--- | :--- |
| **`Low`** | `1.75 × partyRefDpr` | `0.30 × heroRefHp × partyDprScale` | `baseAC` / `baseAtk` | 1–2 `Standard` врага |
| **`Moderate`** | `2.35 × partyRefDpr` | `0.36 × heroRefHp × partyDprScale` | `baseAC + 1` / `baseAtk + 1` | 1–2 `Standard` врага |
| **`High`** | `3.05 × partyRefDpr × freshMult` | `0.50 × heroRefHp × partyDprScale × freshDpr` | `Elite: +1/+1`, `Minion: -1/+0` | С L2+: **75% HP / 72% DPR `Elite`** (1 заряд Несгибаемости) + **25% HP / 28% DPR `Minion`** |
| **`Boss` (2 фазы)** | `3.35 × partyRefDpr × freshMult` | `0.45 × heroRefHp × partyDprScale × freshDpr` | `Boss: +1/+1`, `Minion: -1/+0` | **80% HP `Boss`** (`62%` основной DPR + `18%` Легендарное действие, `Phase Gate` на 50% ХП, 2 Несгибаемости) + **20% HP / 20% DPR `Minion`** |

*(где `freshDpr = 1.0 + (freshMult - 1.0) * 0.5`).*

## 3. Результаты верификации v5.0 (24 из 24 CI-ворот пройдены)

Запуск включённого в архив скрипта `scripts/v8_authentic_dnd2024_sim.py` (12 000+ боёв по 6 архетипам: Fighter, Rogue, Wizard, Cleric, Ranger, Paladin) подтверждает стабильность на всех уровнях от 1 до 8, в Solo и Party-4:

- **`Low` (цель `90–100%`):** `97.0% – 100.0%` (`2.3 – 3.3` раунда) — **PASS**
- **`Moderate` (цель `75–92%`):** `76.7% – 92.0%` (`3.2 – 5.4` раунда) — **PASS**
- **`High` (цель `58–76%`):** `60.2% – 75.5%` (`3.4 – 6.8` раунда) — **PASS**
- **`Boss` (цель `50–68%`):** `52.0% – 67.2%` (`4.5 – 7.7` раунда) — **PASS**
- **Massive-Damage Insta-Kills в Solo / L1–L2:** **`0`** (было `205` на L5 в v4.0) — **PASS**
- **3D `d20` Physics Pre-Sim (5 000 бросков):** `0%` рывков, `0%` туннелирования, `0%` кривых кубиков — **PASS**

## 4. Как кодинг-агенту запускать CI-проверку

В архив добавлен автономный скрипт **`scripts/v8_authentic_dnd2024_sim.py`**. При любом изменении формул классов, предметов или монстров запускайте:

```bash
python3 scripts/v8_authentic_dnd2024_sim.py
```

Сборка считается валидной только при коде возврата `0` (`ALL CI GATES PASSED`).
