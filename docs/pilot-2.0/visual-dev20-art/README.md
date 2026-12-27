# Очаг и Чернила · рабочий срез Pilot 2

[Исходный код](https://github.com/ZoriyAI/Aetherion/tree/3b07865678b81c6782f4032aaccc4f499f0c15f3) · [Все размеры и SHA-256](screens.tsv) · [Базовая галерея](../visual-dev19-1/README.md) · [Задание художникам](../visual-dev19-1/GEMINI-AAA-RU.md)

Ниже показаны 22 снимка клиента, лист материалов и рендер Blender. Игровые кадры получены в Chrome. Это промежуточный срез dev.20, до приёмки на физическом телефоне. Нажатие на изображение открывает оригинал.

## Передача телефона · закрытое письмо

Клиент с изолированным API прошёл 18 сценариев. На закрытом экране разрешены номер следующего места, смена языка и явное открытие. Решение по реакции, имя персонажа, личная реплика и сведения о прошлом ходе остаются за печатью. Поворот экрана и смена языка не должны открывать содержимое.

### RU · 320×568, 390×844 и 412×915

<a href="png/RU-sealed-320x568.png"><img src="png/RU-sealed-320x568.png" width="229" alt="RU-sealed-320x568"></a> <a href="png/RU-sealed-390x844.png"><img src="png/RU-sealed-390x844.png" width="229" alt="RU-sealed-390x844"></a> <a href="png/RU-sealed-412x915.png"><img src="png/RU-sealed-412x915.png" width="229" alt="RU-sealed-412x915"></a>


<a href="png/RU-sealed-844x390.png"><img src="png/RU-sealed-844x390.png" width="353" alt="RU-sealed-844x390"></a> <a href="png/RU-sealed-1440x900.png"><img src="png/RU-sealed-1440x900.png" width="353" alt="RU-sealed-1440x900"></a>


### EN · 320×568, 390×844 и 412×915

<a href="png/EN-sealed-320x568.png"><img src="png/EN-sealed-320x568.png" width="229" alt="EN-sealed-320x568"></a> <a href="png/EN-sealed-390x844.png"><img src="png/EN-sealed-390x844.png" width="229" alt="EN-sealed-390x844"></a> <a href="png/EN-sealed-412x915.png"><img src="png/EN-sealed-412x915.png" width="229" alt="EN-sealed-412x915"></a>


<a href="png/EN-sealed-844x390.png"><img src="png/EN-sealed-844x390.png" width="353" alt="EN-sealed-844x390"></a> <a href="png/EN-sealed-1440x900.png"><img src="png/EN-sealed-1440x900.png" width="353" alt="EN-sealed-1440x900"></a>

## Заклинания и второй запуск

Шесть отдельных прогонов провели игрока через создание мира и героя, бой, применение заговора, перезагрузку и повторное открытие сохранения. В работе участвовали настоящий клиент, HTTP, JVM и SQLite. Ведущий и игрок использовали тестовый сценарий. Броски выполнил движок. Раскладка исправлена относительно старой галереи. Название, цель и расход показаны текстом. В каждой тройке слева направо идут Священное пламя, Потусторонний разряд и Ядовитые брызги.

### RU · выбор

<a href="png/sacred-flame-RU-choice.png"><img src="png/sacred-flame-RU-choice.png" width="236" alt="sacred-flame-RU-choice"></a> <a href="png/eldritch-blast-RU-choice.png"><img src="png/eldritch-blast-RU-choice.png" width="236" alt="eldritch-blast-RU-choice"></a> <a href="png/poison-spray-RU-choice.png"><img src="png/poison-spray-RU-choice.png" width="236" alt="poison-spray-RU-choice"></a>


### RU · после перезапуска

<a href="png/sacred-flame-RU-restart.png"><img src="png/sacred-flame-RU-restart.png" width="236" alt="sacred-flame-RU-restart"></a> <a href="png/eldritch-blast-RU-restart.png"><img src="png/eldritch-blast-RU-restart.png" width="236" alt="eldritch-blast-RU-restart"></a> <a href="png/poison-spray-RU-restart.png"><img src="png/poison-spray-RU-restart.png" width="236" alt="poison-spray-RU-restart"></a>


### EN · выбор

<a href="png/sacred-flame-EN-choice.png"><img src="png/sacred-flame-EN-choice.png" width="236" alt="sacred-flame-EN-choice"></a> <a href="png/eldritch-blast-EN-choice.png"><img src="png/eldritch-blast-EN-choice.png" width="236" alt="eldritch-blast-EN-choice"></a> <a href="png/poison-spray-EN-choice.png"><img src="png/poison-spray-EN-choice.png" width="236" alt="poison-spray-EN-choice"></a>


### EN · после перезапуска

<a href="png/sacred-flame-EN-restart.png"><img src="png/sacred-flame-EN-restart.png" width="236" alt="sacred-flame-EN-restart"></a> <a href="png/eldritch-blast-EN-restart.png"><img src="png/eldritch-blast-EN-restart.png" width="236" alt="eldritch-blast-EN-restart"></a> <a href="png/poison-spray-EN-restart.png"><img src="png/poison-spray-EN-restart.png" width="236" alt="poison-spray-EN-restart"></a>

## Локальная генерация

43 задания ComfyUI на одной RTX 5090 дали 21 прозрачный элемент и горизонтальный фон. Выбранные семь PNG вошли в текущий клиент. Портретный фон письма предоставил владелец отдельно. Для него не использовалась генерация.

<a href="png/workshop.png"><img src="png/workshop.png" width="800" alt="workshop"></a>

## Blender и Unreal

Четыре варианта объёмной кнопки прошли [повторный импорт в Blender](qa/roundtrip-v2.json). Каждый содержит 22 сетки и 10 164 треугольника. На поверхностях кнопок нет текста.

<a href="png/blender.png"><img src="png/blender.png" width="800" alt="blender"></a>

Для Unreal проверена отдельная кнопка UMG с PNG-пластиной. Это другой ресурс. Нативные проверки [EN](qa/ue-en-US.json) и [RU](qa/ue-ru-RU.json) удерживают текст при смене языка, проверяют стоимость и цель, доступность во время ожидания и четыре состояния кисти. Из 467 пар строк и одного формата получилось 1 404 сравнения на каждую стартовую культуру. [Результат сборки](qa/ue-results.json) сохраняет ограничение прямого теста множественного числа LEET. Поддерживаемый API прошёл. NullRHI не проверяет отрисовку, импорт GLB, сенсорный ввод и передачу картинки на телефон.

## Что осталось в референсах

[Разбор первого комплекта](qa/COVERAGE-AUDIT-RU.md) · [Результаты](qa/coverage-results.json) · [Валидатор](qa/validate_coverage.py)

В первом комплекте 48 из 158 зон были ниже собственного порога 44 px. Встречается переключатель языка 54×34 на телефоне. Привязка 153 строк к 24 группам не подтверждает каждое состояние. В примере локализации всего 7 русских контекстов на 28 ключей. Отдельно требуется проверить выход из ожидания при сохраняющемся запрете команды.

Во втором комплекте 24 художественных экрана и 4 атласа. Вертикальные композиции отсутствуют для 01–04, 07, 09, 11, 12, 15, 18–22 и 24. Атласы задают художественное направление. Нужны отдельные слои, геометрия, все локали, взаимодействия и проверки на реальном устройстве.

## Самостоятельные ZIP снимков

- [Aetherion-Pilot2-HearthInk-dev20-07-Handoff](Aetherion-Pilot2-HearthInk-dev20-07-Handoff.zip) · 5 996 884 байт
- [Aetherion-Pilot2-HearthInk-dev20-08-Spells](Aetherion-Pilot2-HearthInk-dev20-08-Spells.zip) · 2 926 770 байт
- [Aetherion-Pilot2-HearthInk-dev20-09-Restart](Aetherion-Pilot2-HearthInk-dev20-09-Restart.zip) · 3 001 428 байт
