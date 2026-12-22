# 21. D&D 2024: Полная физика мира — Прыжки, Тяга, Свет и Зрение, Скрытность, Погода, Климат, Магические Аномалии и Ловушки

> **Версия спецификации:** Pilot Master Kit v14.0  
> **Канон:** PHB 2024 (*Exploration, Jumping, Hide/Invisible, Light & Vision, Climbing/Swimming/Squeezing, Falling into Water, Flying/Hover*) + DMG 2024 (*Environmental Effects, Traps & Damage Severity, Dead/Wild Magic Zones*)  
> **Серверный модуль:** `engine/world_physics_environment_v14.ts`  
> **Назначение:** Финальное закрытие всех физических законов мира D&D 2024 в детерминированном TypeScript-коде перед сборкой пилота.

## 1. Прыжки, Подъём/Тяга и Стоимость движения (`PHB 2024`)
- **Long Jump (`computeJumpDistances2024`):** с разбегом `10 ft` = `STR score` (футов); с места = `floor(STR / 2)`.
- **High Jump:** с разбегом `10 ft` = `max(0, 3 + STR mod)` футов; с места = `floor((3 + STR mod) / 2)`.
- **Push, Drag, or Lift (`computeLiftCapacity2024`):** `STR × 30 lb` (в 2× больше `Carry Capacity = STR × 15 lb`) с модификатором размера (`Tiny ×0.5`, `Small/Medium ×1`, `Large ×2`, `Huge ×4`, `Gargantuan ×8`). При грузе выше `Carry Capacity` скорость ограничена `5 ft`.
- **Суммирование стоимости движения (`computeMovementCostFeet2024`):** каждый фут стоит `+1 ft` за `Difficult Terrain`, `+1 ft` за лазание/плавание без скорости (`Climb/Swim Speed`) и `+1 ft` за протискивание (`Squeezing`, плюс Помеха на атаки и `DEX Saves`, атаки по тебе с Преимуществом).

## 2. Свет, Зрение, Скрытность и Линия Эффекта (`PHB 2024`)
- **Hide Action (`resolveHideAction2024`):** требует `Heavily Obscured`, `Three-Quarters Cover` или `Total Cover` и броска **`DC 15 DEX (Stealth)`** -> даёт состояние **`Invisible`** (`searchDcToFind = stealthRollTotal` для `Search Action` врагов).
- **Зрение (`resolveVision2024`):**
  - `Total Cover` блокирует видимость даже для `Blindsight` и `Truesight` (а также останавливает точку создания AoE на ближней стороне преграды!).
  - `Blindsight` и `Truesight` в радиусе видят сквозь `Darkness` и `Invisible`.
  - `Darkvision` в радиусе переводит `Dim -> Bright` и `Darkness -> Dim` (оттенки серого, `Disadvantage` на зрительные `Perception`).

## 3. Падение в воду и Полёт (`PHB 2024`)
- **Падение в воду (`resolveWaterFallDamage2024`):** падающее существо может потратить **Reaction** и пройти **`DC 15 STR (Athletics)` или `DEX (Acrobatics)`**, чтобы уполовинить урон от падения (`floor(dmg / 2)`).
- **Полёт и `Hover` (`doesFlyerFall2024`):** летящее существо падает, если получает `Prone` или `Speed = 0`, если только не имеет `Hover` или магического полёта.

## 4. Погода, Климат и Магические Аномалии (`DMG 2024`)
- **Extreme Cold (`<= 0°F / -18°C`):** `DC 10 CON Save` каждый час -> `+1 Exhaustion` (`Cold Resistance/Immunity` = автоуспех).
- **Extreme Heat (`>= 100°F / 38°C` без воды):** `CON Save` каждый час с растущим **`DC = 5 + (hour - 1)`** -> `+1 Exhaustion`; Средний/Тяжёлый доспех даёт **Помеху**; `Fire Resistance/Immunity` = автоуспех.
- **Frigid Water (`isFrigidWaterSafe2024`):** безопасно **`CON score` минут**, далее `DC 10 CON Save` каждую минуту -> `+1 Exhaustion`.
- **Thin Ice (`resolveThinIce2024`):** выдерживает `3d10 × 10 lb` на квадрат `10×10 ft`; при превышении веса лёд проламывается в `Frigid Water`.
- **Slippery Ice:** `Difficult Terrain` + `DC 10 DEX Save` при входе/старте хода или `Prone`.
- **Strong Wind & Heavy Precipitation (`resolveWindAndRain2024`):** сильный ветер даёт Помеху дальнобойным атакам, тушит огонь, рассеивает туман и сбивает летящих в конце хода; ливень/метель дают `Lightly Obscured`, Помеху `Perception` и тушат огонь.
- **Dead Magic Zone / Wild Magic Zone (`resolveMagicZone2024`):** `DeadMagic` полностью подавляет магию (`Antimagic Field`); в `WildMagic` трата слота + `d20 = 20` вызывает `Wild Magic Surge`.

## 5. Шкала урона ловушек и опасностей по тирам (`DMG 2024`)
Реализуется через `getTrapSeverityByLevel2024()`:
- **Уровни 1–4:** `Nuisance = 5 (1d10)`, `Deadly = 11 (2d10)`
- **Уровни 5–10:** `Nuisance = 11 (2d10)`, `Deadly = 22 (4d10)`
- **Уровни 11–16:** `Nuisance = 22 (4d10)`, `Deadly = 55 (10d10)`
- **Уровни 17–20:** `Nuisance = 55 (10d10)`, `Deadly = 99 (18d10)`
