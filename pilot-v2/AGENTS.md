## Памятка для восстановления контекста

**Прототипы Pilot 2.** Конкретный объект, заклинание, предмет или умение задаётся данными каталога и ссылками на проверенные компоненты. Запрещены отдельные исполнители под именованный объект, копии по числу игроков и выбор механики по названию. Код реализует типы, композицию, общие правила, ограничения и разрешение эффектов. Идентификаторы протокола и сохранений остаются на границе. Название, описание и образ применения принадлежат конкретному созданному миру. Проверяйте одну механику в двух оформлениях и отказ при неполном составе до расхода ресурса.

**Обновление пилота.** Следуйте [решению владельца](../docs/project-memory/CURRENT-RU.md). Не добавляйте старый путь исполнения или подстановку отсутствующих полей ради одноразовых тестовых партий. При несовместимом формате начинайте с пустого каталога партий и главного меню. Сохраните служебные базы, заполненные прототипы и рабочие настройки. Запускайте `verification/check-service-data.py` на распакованном сервере. Если содержимое каталога меняется намеренно, обновите проверенные манифесты и отдельно проверьте наполнение. До упаковки проверьте наличие полного номера версии в обоих файлах передачи командой `python3 -B ../scripts/project-memory.py --release-check "$TAG"`.

Прочитайте [памятку проекта](../docs/project-memory/START-RU.md) и [текущее состояние](../docs/project-memory/CURRENT-RU.md). При выпуске обновите [журнал](../docs/project-memory/RELEASES-RU.md) и индекс исходников.

# Aetherion Pilot 2.0

**Точность расчётов важнее небольшой задержки.** Сначала проверьте книжное правило, граничные значения, повторное исполнение и воспроизводимость сохранений. Сравнивайте готовые математические библиотеки на одинаковых входах, включая равные оптимумы и переполнение. При равном результате выбирайте по измеренным затратам. Не сокращайте вычисления ценой изменения исхода, скрытого пропуска хода или повторного броска. Долгое ожидание показывайте игроку, а зависание внешнего сервиса обрабатывайте отдельно.

**Обязательное правило для каждого агента Pilot 2.** Обнаружили необработанный сбой в новом или существующем коде — сразу добавьте обработку, безопасный журнал причины и регрессионный тест. Любая операция должна завершиться успехом, отменой или явным восстановимым отказом. Проверьте постоянную ошибку, освобождение ресурсов, отсутствие дублей и утечки данных. Обязательны [§7.1 стандарта](docs/standards/01-AETHERION-CODING-AND-OOP-STANDARD-v2-RU.md) и применимые ADR. Передайте правило каждому исполнителю вместе с заданием. Ведите журнал по уровням INFO, WARN и ERROR. Указывайте стадию, причину и исход восстановления.

Область объектной архитектуры — всё поведение Pilot 2, включая новые подсистемы, инструменты и клиент.
Примеры из задач не ограничивают область. Сначала находите действующего владельца правила.
Изменение состояния требует разрешённой причины, восстановления или проверенной проекции результата.
Для каждого нового входа добавляйте отрицательную проверку обхода. Отдельно фиксируйте, что гарантируют
типы, что проверяет сборка и где ещё необходим контроль во время исполнения.

Каждая новая игра независима. Предыдущие миры, их отпечатки и история даже того же браузера
недоступны Архитектору, ГМ, Jev и NPC. Вариативность создаётся внутри нового запроса.
Сравнивать независимые миры разрешено после генерации только изолированному тесту.
Одинаковый замысел не идентифицирует черновик. Возврат к игре не запускает генерацию заново.

## Единый владелец правила для каждого объекта

Применяйте [§4.4 стандарта](docs/standards/01-AETHERION-CODING-AND-OOP-STANDARD-v2-RU.md) и [ADR-0128](docs/adr/ADR-0128-rule-ownership.md) к любой механике, включая NPC, классы, предметы, умения, заклинания, мир, события и прогрессию. До изменения укажите источник свойства, исполнителя правила и всех потребителей. Второй расчёт, неявная выдача способностей, утечка изменений между экземплярами или расхождение восстановления блокируют слияние. Для каждого добавленного владельца правила расширьте автоматические проверки. Запускайте `./gradlew :arch-tests:test check`. Сохраняйте прежние партии.

## Исполняемые прототипы и каталоги подсистем

Применяйте [ADR-0143](docs/adr/ADR-0143-database-spell-prototypes.md) ко всему действующему и будущему коду. Конкретные прототипы запрещено встраивать в исполняемый Kotlin, включая enum, singleton, списки и ветвления по именованному объекту. Исполняемые профили поступают из проверенной базы; Kotlin реализует типы, общие компоненты, композицию, ограничения и разрешение. Стабильные ключи протокола и прежних сохранений допустимы на границе, но не выбирают механику. Запрещены встроенный резервный каталог и расход ресурса при неполном составе. Имя, описание и описание применения принадлежат объекту его конкретной кампании и сохраняются вместе с её историей. Проекция экземпляров кампании и общая библиотека прототипов имеют разных владельцев данных; не превращайте проекцию во второй источник механики и не переносите тексты или историю одной игры в другую.

Внутри модулей группируйте исходники по подсистеме и ответственности: общие прототипы отдельно от хранения и истории экземпляров, доступ героя отдельно от исполнения боя. Тесты размещайте в соответствующих каталогах подсистем внутри `src/test`. Не наращивайте плоский каталог и не создавайте копии механизма или новый модуль ради группировки файлов. Сохраняйте существующие Kotlin packages, границы модулей, контракты и совместимость сохранений, если отдельное изменение не обосновано и не разрешено. Перед перемещением сверяйте живые вызовы, документацию и архитектурные проверки.

## Обязательный KDoc и поиск общего механизма

Следуйте [§4.5 стандарта](docs/standards/01-AETHERION-CODING-AND-OOP-STANDARD-v2-RU.md): новый и изменённый Kotlin документируйте в исходниках, сохраняя язык модуля. Руководство по навигации ведите на русском. KDoc классов, контрактов и нетривиальных функций объясняет владельца правила, инварианты, причины решения, цену и ограничения; ссылки ведут к базовому контракту, основным реализациям, точкам расширения и потребителям. Отличайте наследование от композиции и делегирования. До добавления найдите существующий механизм и его живые вызовы, затем расширяйте единственного владельца. В одном изменении обновляйте код, KDoc и проверки базового контракта с затронутыми производными реализациями или компонентами. Запрещены документация-заглушка, второй расчёт и две действующие версии правила. Команда генерации — `./gradlew kdoc`; подтверждайте её выполнение и навигацию по результату отдельно от корректности механики и приёмки продукта.

## Решения за столом и выпуск

Для каждого доступного миру типа отделяйте имя, описание и описание применения от механики. Подстановка в текст допустима только по ключу подтверждённого события. Включайте в проверку два мира с различной подачей и одинаковым результатом действия. Все сценарии Jev подключайте через единый JevAdvisor с общей проверкой ответа и резервным путём к ведущему. Новая ситуация задаёт только допуск, факты, вопросы и трактовку.

Поставляйте новый игровой стол с Jev, включённым по умолчанию. При наличии
игрового ключа должны работать тактика NPC, переговоры и прямые обращения.
Сохраняйте явный выбор владельца отключить советника целиком или по направлениям.
Проверяйте запуск из архива с ключом, без ключа и с общим выключателем.
Ключи и пользовательские профили в Git и архивы не включайте.

При каждом изменении поведения Архитектора, ведущего или NPC проверьте, есть
ли несколько разумных вариантов с разными последствиями. Оцените пользу Jev
на паре сцен, где меняется значимый факт. Сравните с выключенной моделью.
Дайте ей только относящиеся к выбору факты и допустимые варианты. Укажите
в отчёте выпуска, где получили и применили совет, где воздержались и почему.
Включённая настройка сама по себе не доказывает вызов или пользу. При таймауте
игра продолжается. Модель не выбирает за человека, не бросает кости и не меняет
состояние игры. Сюжет, имена и состав партии нельзя назначать по шаблону или месту.

После значимых исправлений сохраните проверенный код в Git и опубликуйте
версию в GitHub с неизменным тегом, комплектом запуска без секретов, результатами
и ограничениями. Сверьте удалённый коммит и хеши файлов. Отдельно фиксируйте
версию на домашнем столе. Выпуск не заменяет развёртывание или приёмку людьми.

## Start here for every Pilot 2 task

Read [the living tabletop guide](docs/TABLETOP-DND-AND-PILOT-2-RU.md) and
[ADR-0015](docs/adr/ADR-0015-one-phone.md) first. Check the actual branch, book
section and campaign facts. Revisit sections 3, 4, 8 and 11–13 before proposing
a change. On a conflict, the latest owner instruction takes precedence.
The older migration schedule, archived reviews, earlier mockups and drafts
cannot override the current purpose, delivery or order of work.

One shared phone, one direct browser link, 1–4 people, no installation, room,
PIN, QR or multi-device setup. Defer networking across devices. Keep Pilot 1 frozen.
The group chooses what to play. The player who starts the game describes the setting and opening
situation. Each player chooses their own character, class and actions.
The World Architect develops their premise. A metaclass changes the fiction,
names and descriptions of a class and its abilities, preserving stable IDs,
progression, costs, triggers, timing and effects. No label-driven mechanics.

Only the AI GM runs the world under the book rules, accepts unforeseen intentions,
gives room to every player, adjudicates checks and consequences and remembers
them beyond any model context. Ordinary world responses differ from a rules
Reaction. Distinguish explicit rules, GM discretion and unsolved cases.
Kotlin owns mechanics and state. Fixtures belong in tests. No mandatory party,
opening scene, enemy, quest, combat, menu-only choices or preselected outcome.
Prove a new world, an unanticipated choice, and consequences after reload.
Update the guide, affected decisions and entry points together after changes.

Start from the independent pilot-2.0/kotlin-core line based on 116ce079be2aedc2cca8c642ad6b49aa767470f3.
Use isolated pilot-2.0/ branches for each change. Preserve Pilot 1.0, main and review/ue-table-v16. Never force-push.
Read the four engineering standards in docs/standards before editing. Follow the current order in section 11 of the guide.
Require an ADR before adding modules, components, effect primitives or protocol fields. Test the real wiring.
Keep IDs, quantities and conditions typed. No text-driven rule decisions, implicit substitutions or secret projections.
Do not use a green component check as evidence of later-stage acceptance. Merge only after the applicable gates pass.
For every release require three cumulative full audits against the books, including replay from a fresh checkout.
Return independently usable ZIPs, each at most 15,000,000 bytes.

For code, enforce MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC and Unicode-3.0.
CC-BY-4.0 is for content only. Package complete third-party notices with distributions.
Only the world-skin Icu4jMessageFormatterAdapter may import ICU4J. Client code uses intl-messageformat
through its adapter. Run the shared MessageFormatterPort contract on both platforms.

## Owner scope after dev.2

Develop and release Pilot 2 only. Freeze Pilot 1, including its maintenance branches.
Treat prior Pilot 1 reports as historical evidence. Do not edit, deploy or request
new patches for Pilot 1. Keep approved reference art and data separate from legacy code.
The item preview is separate from the shared-phone campaign. Verify gameplay through the campaign client.
The dev.1 roadmap is historical. Consult ../docs/pilot-2.0/README.md for current instructions.
Check current implementation before applying old tasks or audit patches.

## Owner decision for Pilot 2 · 2026-12-24

Hearth & Ink (concept A) is the base art direction for 1440x900 and 1920x1080 desktop,
390x844 and 412x915 mobile browser compositions. Concept B is deferred until after release of the base.
Follow docs/adr/ADR-0010-hearth-and-ink.md and the nine pinned reference packs.
No legacy Pilot 1 assets, relabeled operational tools or unapproved screen designs.
Distinguish the item preview, the browser game and future UE rendering. Ask the architect
for explicit rulings and missing screen references before inventing any layout.
Current handoff limit is 15,000,000 bytes per independently verifiable ZIP.


## Owner correction · Wi-Fi entry

Archive 02 and 03/08 assets specify the entry preview only. For the home
Wi-Fi table use one direct link. No QR, PIN, invitations or manual login steps.
This supersedes earlier entry mockups, including any scan and code actions in 07.
Keep saves per browser and guest projections separate. Do not block entry on the 3D GM.

## Owner correction · Browser delivery

Use one local link to load the Pilot 2 client directly in the phone browser.
No iOS or Android companion build, app handoff, install, mandatory shortcut,
scan, access code or manual sign-in. This replaces native delivery in packs 07–10.
Preserve the approved artwork, observer privacy, Kotlin authority and live RU/EN.
A browser may reserve its own controls. Never gate entry on fullscreen support.

## Mobile reference update · dev.3

Use the four approved Hearth & Ink scene layers and their registered hit areas.
Ink belongs on parchment and labels on the actual drawer plates. No dark mobile
panel overlays, raw address blocks, arrow lists, modal over the guest parcel,
or baked text. Reserve safe areas once on #app. The link still opens in the browser.

## Owner decision · reference handoff for each Pilot 2 prerelease

Before inventing any new interaction, gameplay presentation or mobile/desktop
layout, ask the architect in a complete, copyable Russian brief pinned to the
published Pilot 2 source and checksums. Record missing states and unresolved
mechanical choices. Request illustrated RU/EN frames, clean layers, geometry,
interaction and accessibility specifications in independent verified ZIPs.
Only implement approved compositions. Separate protocol proofs from playable
screens and distinguish reference layers from real 3D runtime evidence.

For each cycle the owner relays the architect brief and returns descriptions
and archives. Verify the returned evidence and patches against this branch,
fix the rule owner, run the release gates, then publish the next Pilot 2
prerelease and a new full three-pass brief. No independent simplifications.

## Owner correction · who runs the game

A human describes the world at the start and plays their hero. Only the AI Architect develops the premise and only the AI GM plays the world and NPCs. No player, developer or operator can serve as a human GM in a game, enter the outcome, or hand-author a mandatory route. The group may clarify the premise, decline ideas and confirm its own decisions. Kotlin validates and persists effects. Diagnostic replay inputs stay separate from gameplay. If AI is unavailable, preserve the save, explain the interruption and allow retry. Never substitute a human referee or a scripted answer.
The person who starts the campaign supplies the world premise for every party size, 1–4 on the same phone. Other seats never have to design the world. The AI Architect and AI GM create and develop places, people, conflicts, quests and opportunities. These remain optional. The starter has no special powers over the other heroes.

## Delivery and development guidance

Use the repository skill router in the root AGENTS.md for Pilot 2.
The direct link loads our mobile-shell client. Keep request ordering, operation
identity, revision conflicts, recovery and phone handoff under client control.
One phone serves the table. Never require a second device or a human GM.
Model selection and credentials belong to the server. An explicitly configured
cluster gateway can replace local inference. Retrieve episodes only from the
current observer's journal projection. Similarity cannot establish facts.

## Owner decision · creation from the table's premise

Treat named settings and characters in examples as test inputs only. Never route a
campaign through a list of prepared worlds, classes, scenes or outcomes. Identify
the requested source tradition and medium, with literary originals taking
precedence over adaptations unless the table chooses a different version.
Check the specific era, locality, peoples and exclusions. For an original setting
seek practical analogues and preserve the players' own laws. If a named work is
unresolved, ask for clarification before using a different source. Show actual
research stages and distinguish evidence from proposed creative details.
Carry the accepted setting and character identities through save, resume and both
AI contexts. Keep D&D class identities, labels and executable rules distinct.

## First-time table acceptance

Verify onboarding from a blank screen with only visible player-facing cues.
Knowing the protocol, field names or a hidden scroll target must not be needed.
All twelve rules classes must be easy to find in every world, including common
player synonyms. Show what each option does, its strength, tradeoff and what
the player's choice affects. Keep the phone frame stable during touch input.
Record where an uninstructed participant gets stuck separately from an automated
path that already knows the steps. See ADR-0109.

Treat a player-authored premise, an empty one-touch proposal and a co-authored
expansion as equal routes into the same world-first Architect. Preserve the
player's text and source selections, let the group change or reject any
proposal before committing, and test variation beyond names. Explain local
identities, the actual effect and limits before every consequential choice.
See [ADR-0115](docs/adr/ADR-0115-world-ideas.md).

## Owner milestone and campaign continuity

Use [the dev.21 criteria](docs/TABLETOP-DND-AND-PILOT-2-RU.md#dev21) throughout dev.18–21.
Dev.21 is the final pilot before beta, followed by release. Verify complete free campaigns
with 1, 2, 3 and 4 people sharing one phone, a live AI Architect and a live AI GM.
Check pause and resume at decisions and across evenings without a human GM or manual repair.
Beta requires all agreed D&D 2024 mechanics in play. Keep gaps explicit and fix them
before promoting the build. Keep automated, live-model and human evidence separate.
During each release, use the research assistant plus available local and cluster helpers.
Use the local model and Robot-System workers first for independent scenario design,
test inputs and bounded reviews. Reserve the shared Codex quota for integration,
decisions and verification. Avoid duplicate fan-out. Give helpers only the context
they need and keep credentials out of tasks. Verify the returned work against the
game or its tests before accepting it. Track dispatch, receipt and verification separately.
Check primary published rules and first-person player and GM accounts independently of Gemini.
Turn findings into reproducible tests in a real campaign. Keep human acceptance separate.
A model suggestion, a catalog row and a green isolated test cannot establish tabletop fidelity.

Follow [ADR-0046](docs/adr/ADR-0046-campaign-history.md). Persist the entire accepted
session from world creation, causal changes and object origins. Use third normal form,
automatic integer keys, stable game/session identities, explicit foreign keys, dictionaries,
creation and modification times and an independent world clock. Preserve role visibility.
The players must be able to pause and resume without explaining the game to either AI.
Keep generated objects inside their game. Defer export and shared-library ingestion until
the owner requests them after actual play.

Use [ADR-0047](docs/adr/ADR-0047-catalog-selection.md) for all catalog domains.
Build selection from checked dictionaries, typed ranges and stable enum code mappings.
Use names and translations for presentation only. An unknown fact stays unknown under
negation. Filter an observer's permitted facts before matching, ranking or counting.
After matching by identity, resolve presentation with the language dictionary and
the prototype/language key. Never guess a fallback or infer mechanics from a label.
Validate every required type-specific field of AI proposals before persistence.
Reject missing, null, blank, unknown or conflicting mandatory data atomically.
Do not create placeholder rows for absent optional objects. Run affected tests
immediately after a change and check the full architecture before publication.
On invalid Architect drafts, regenerate once with a safe validation code and
revalidate from scratch. Keep attempt diagnostics private, separate from
committed history and free of prompts, player text, model outputs and secrets.
