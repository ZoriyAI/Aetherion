"""Authored RU and EN fixtures. Character names and campaign prose belong to the save."""
SCENES = {
    "RU": dict(
        names=("Мира", "Орен"),
        premise="В городе на высоких мостах начинается половодье. Мы хотим помочь тем, кто остался у реки.",
        architect=dict(personRole='Смотритель водомера', secondRole="", thirdRole="",
                       place="Двор водомера", person="Эрн", need="Сверить отметки воды",
                       opening="У водомера лежат мокрые верёвки.", central="Найти лодку", side="Осмотреть мельницу",
                       secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                       pastWitness="OPENING", pastHours="12", pastAccount="Вода поднялась на одну отметку."),
        rest="Отдыхаю один час во дворе, пока здесь безопасно.",
        scenes=(
            ("Сверяю отметки на стене с уровнем воды.", "Вода дошла до нижней ступени.", "Эрн вывесил предупреждение у моста."),
            ("Показываю мельнику безопасный обход.", "Мельник идёт за мной.", "Семья мельника выбралась на высокий берег."),
        ),
        words="Прошу Эрна пропустить вперёд тех, кто остался с детьми.",
        question="Удастся ли уговорить Эрна изменить порядок посадки?",
        success="Эрн пропустил семьи с детьми к лодке.", failure="Эрн сохранил прежнюю очередь на переправу.",
    ),
    "EN": dict(
        names=("Mira", "Oren"),
        premise="Floodwaters are rising in a city of high bridges. We want to help those trapped by the river.",
        architect=dict(personRole='Water gauge keeper', secondRole="", thirdRole="",
                       place="Water gauge yard", person="Ern", need="Check the water marks",
                       opening="Wet ropes lie beside the water gauge.", central="Find a boat", side="Inspect the mill",
                       secondPerson="", secondNeed="", thirdPerson="", thirdNeed="",
                       pastWitness="OPENING", pastHours="12", pastAccount="The river rose by one mark."),
        rest="I rest for one hour while the yard is safe.",
        scenes=(
            ("I compare the marks on the wall to the river level.", "Water laps at the bottom step.", "Ern posted a warning at the bridge."),
            ("I show the miller a safe way around.", "The miller follows me.", "The miller's family reached high ground."),
        ),
        words="I ask Ern to let families with children board first.",
        question="Can I persuade Ern to change the boarding order?",
        success="Ern let the families with children board first.", failure="Ern kept the original boarding order.",
    ),
}
