# Aetherion Pilot 2.0 · v2.0.0-dev.8

[Выпуск](https://github.com/ZoriyAI/Aetherion/releases/tag/v2.0.0-dev.8) · [Задание для Грока](GROK-REVIEW-dev.8-RU.md) · [Разбор глав 01–35](dev8/REVIEW-RU.md) · [Изменения](https://github.com/ZoriyAI/Aetherion/compare/v2.0.0-dev.7...v2.0.0-dev.8)

Предварительный выпуск для проверки двух частей партии. В браузере телефона по-прежнему доступны четыре учебных предмета. Новые проверки запускаются из консоли на компьютере. Играть полную кампанию с ИИ-ГМ через этот интерфейс пока нельзя.

## Что проверять

- **Вопрос и действие.** У вопроса нет последствий договорённости. Подтверждённое обещание видит его автор, встречу помнит свидетель, отсутствующий участник не узнаёт о ней автоматически. В отдельной ветви тот же вопрос может стать решением. Повтор команды с тем же содержимым не удваивает обязательство.
- **Свобода отказа.** Черновик проверяет также содержание отвергнутого предложения после нормализации пробелов и регистра. Для производной идеи проверяются переданные ссылки на основания. Пересказ иными словами без происхождения нуждается в дополнительной проверке.
- **Провоцированная атака.** Путь по пятифутовым клеткам приостанавливается перед выходом из досягаемости. Отказ сохраняет реакцию. Принятие расходует её даже при промахе. Урон может остановить дальнейшее движение. Внешнее отталкивание и телепортация пропускают это окно. Движение от эффекта с затратой собственной реакции проверяется отдельно. Хранятся исходные данные, решения и результаты бросков для воспроизведения.
- **Состояния.** Учтены источник очарования, цель атаки при захвате и различие между недееспособностью и запретом двигаться. Правила и ограничения описаны в [ADR-0018](../../pilot-v2/docs/adr/ADR-0018-decisions-and-passage.md).

## Как повторить

После сборки или восстановления из частей распакуйте server-app-2.0.0-dev.zip в отдельную папку и перейдите в неё до уровня bin, data и examples. Нужна Java 21. Используйте новую папку для каждой пробы.

~~~bash
set -e
RUN=$(mktemp -d)
passage() {
    bash bin/server-app --passage data/catalog-v2.sqlite "$RUN/passages" "$@"
}
passage walk start examples/passage.json
passage walk read
passage walk decide 0 guard DECLINE
passage attack start examples/passage.json
passage attack decide 0 guard ACCEPT
passage attack read
~~~

Вызовы start и read до решения должны показать одну паузу. У повторного чтения после принятия должен остаться тот же результат атаки. Две пробы имеют разные идентификаторы и не обязаны получить одинаковые грани.

~~~bash
scene() {
    bash bin/server-app --situation data/catalog-v2.sqlite "$RUN/situations" "$@"
}
scene table create examples/situation.json
scene table exchange 0 p1 examples/question.json
scene table fork 0 branch
scene branch exchange 0 p1 examples/agreement.json
scene branch exchange 0 p1 examples/agreement.json
scene branch recall clerk
scene branch recall p2
scene table recall p1
~~~

Автор p1 видит одно обещание в branch. У clerk есть только событие. Отсутствовавший p2 и исходная table его не получают. Данные о свидетелях и разрешённом исходе предоставляет доверенная сторона. Движок не выводит их автоматически из фразы. Для маршрута расстановка и разрешённые варианты атак также заданы заранее. Формат сохраняет отдельную пробу, а для произвольной партии ещё требуется общее сохранение.

Для проверки из исходников запустите в pilot-v2 команду `./gradlew --no-daemon test check :server-app:distZip`, затем `bash verification/check-distribution.sh`. Дополнительные проверки перечислены в [процессе сборки](../../.github/workflows/pilot-2.yml).

## Что остаётся за столом

Дать 1–4 людям возможность создать собственный мир и героев, заявить действие свободно, увидеть законное прерывание, передать телефон реагирующему и вернуться к исходному участнику. Проверить вечер без боя и два отличающихся продолжения на следующий день. До независимой проверки F1, C1, A1, R1, S1, M1 и E1 основа геймдизайна остаётся открытой.

## Запуск с GitHub Release на новом компьютере

На ПК нужны Linux с bash и flock, Java 21, Node 24, Python 3 и unzip. Скачайте в пустую папку шесть ZIP, assemble.py, RECONSTRUCTED-SHA256.txt и SHA256SUMS.txt. Укажите имя действующего сетевого интерфейса ПК вместо wlo1. Ничего устанавливать на телефон не требуется.

~~~bash
set -e
sha256sum -c --ignore-missing SHA256SUMS.txt
unzip -q Aetherion-Pilot2-dev.8-visual.zip -d visual
(cd visual && sha256sum -c SHA256SUMS.txt)
python3 assemble.py
sha256sum -c RECONSTRUCTED-SHA256.txt
unzip -q Aetherion-Pilot2-dev.8-audit.zip -d source
unzip -q Aetherion-Pilot2-dev.8-scenes.zip -d scenes
(cd source && sha256sum -c SHA256SUMS.txt)
(cd scenes && sha256sum -c SHA256SUMS.txt)
cp -a visual/pilot-v2/docs/references source/pilot-v2/docs/
cp -a scenes/ops/pilot-2.0/lan/art/. source/ops/pilot-2.0/lan/art/
bash source/ops/pilot-2.0/lan/run.sh "$PWD/server-app-2.0.0-dev.zip" wlo1 "$(cut -d' ' -f1 RECONSTRUCTED-SHA256.txt)"
~~~

Сервер выводит обычную прямую ссылку. По умолчанию он слушает порт 18080 только на выбранном интерфейсе. Проверка GET /health возвращает версию v2.0.0-dev.8 и режим item-preview. Для остановки ручного запуска используйте Ctrl+C. Если сервер уже работает, достаточно открыть ссылку. Второй экземпляр на этом порту не нужен.

Используйте доверенную домашнюю сеть. Не публикуйте порт в интернете. Проверки браузера проводите с отдельным AETHERION_PREVIEW_HOME. Подробности в [инструкции запуска](../../ops/pilot-2.0/lan/README.md).
