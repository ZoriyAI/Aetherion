# Рост героев за одним телефоном

[Код проверки](https://github.com/ZoriyAI/Aetherion/blob/62cb7dbc2f0a4d83565258fbdf47274b422ee3b6/ops/pilot-2.0/lan/verify-growth.mjs) · [Как работает повышение](https://github.com/ZoriyAI/Aetherion/blob/62cb7dbc2f0a4d83565258fbdf47274b422ee3b6/pilot-v2/docs/adr/ADR-0081-story-advancement.md)

Два героя в одной кампании получают общее основание для повышения. Один берёт фиксированную прибавку, другой бросает свою Кость Хитов. При передаче телефона следующий игрок видит своё решение. После перезапуска открывается сохранённый результат.

Здесь показан действующий мобильный клиент в Chrome через LAN. По 18 контрольных кадров на язык, четыре передачи хода и два перезапуска JVM в каждом прогоне. Сервер и SQLite настоящие. Действия игроков и ответы ведущего заданы тестом. Физический телефон, люди и рендер Unreal в этой проверке не участвовали.

Повторные снимки после перезагрузки и перезапуска показывают, когда экран сохранился без изменений. В таблицах 36 наблюдений, из них 22 уникальных изображения (12 RU и 10 EN). Для совпавших кадров указан путь к одному и тому же PNG.

## RU · 390 × 844

[Скачать ZIP](Aetherion-Pilot2-dev20-Growth-RU.zip) · [Все 18 наблюдений](RU/observations.tsv) · [Контрольные суммы](RU/SHA256SUMS.txt)

### От публичного события до выбора

Событие | Решение ведущего | После перезапуска
---|---|---
![public-consequence](RU/png/growth-RU-public-consequence.png) | ![reviewed](RU/png/growth-RU-reviewed.png) | ![earned-p1-restart](RU/png/growth-RU-earned-p1-reload.png)

### Передача телефона и свой результат

Передача | Решение игрока | После перезапуска
---|---|---
![handoff-12](RU/png/growth-RU-handoff-4.png) | ![own-wizard-choice](RU/png/growth-RU-own-wizard-choice.png) | ![earned-p2-restart](RU/png/growth-RU-earned-p2-reload.png)

## EN · 412 × 915

[Скачать ZIP](Aetherion-Pilot2-dev20-Growth-EN.zip) · [Все 18 наблюдений](EN/observations.tsv) · [Контрольные суммы](EN/SHA256SUMS.txt)

### От публичного события до выбора

Событие | Решение ведущего | После перезапуска
---|---|---
![public-consequence](EN/png/growth-EN-public-consequence.png) | ![reviewed](EN/png/growth-EN-reviewed.png) | ![earned-p1-restart](EN/png/growth-EN-earned-p1-roll.png)

### Передача телефона и свой результат

Передача | Решение игрока | После перезапуска
---|---|---
![handoff-12](EN/png/growth-EN-handoff-4.png) | ![own-wizard-choice](EN/png/growth-EN-own-wizard-choice.png) | ![earned-p2-restart](EN/png/growth-EN-earned-p2-fixed.png)
