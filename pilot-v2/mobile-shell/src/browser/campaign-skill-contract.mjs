// Shared sheet proficiency rules used by creation and advancement choices.
export const backgroundSkills = {ACOLYTE:['INSIGHT','RELIGION'],CRIMINAL:['SLEIGHT_OF_HAND','STEALTH'],
  SAGE:['ARCANA','HISTORY'],SOLDIER:['ATHLETICS','INTIMIDATION']};
export const proficientSkillsFor = values => [...new Set([...(values?.classSkills ?? []),...(backgroundSkills[values?.background] ?? [])])];
export const scholarSkills = ['ARCANA','HISTORY','INVESTIGATION','MEDICINE','NATURE','RELIGION'];
export const scholarOptionsFor = sheet => proficientSkillsFor(sheet).filter(skill => scholarSkills.includes(skill));

// SRD 5.2.1 Skills table. The world book and Architect share these RU/EN
// explanations. They describe possible checks and never grant a proficiency.
export const skillUses = {
  ATHLETICS:['Карабкаться, плыть и преодолевать препятствия силой.','Climb, swim and overcome physical obstacles with strength.'],
  ACROBATICS:['Сохранять равновесие и выполнять ловкие движения.','Keep your balance and perform agile movements.'],
  SLEIGHT_OF_HAND:['Незаметно действовать руками, прятать или подбирать небольшой предмет.','Use subtle hand movements to conceal or take a small object.'],
  STEALTH:['Скрывать себя и двигаться незаметно.','Conceal yourself and move without being noticed.'],
  ARCANA:['Вспоминать знания о магии, заклинаниях и иных планах.','Recall knowledge of magic, spells and other planes.'],
  HISTORY:['Вспоминать события прошлого, народы и традиции.','Recall past events, peoples and traditions.'],
  INVESTIGATION:['Разбирать улики и делать выводы о том, как что-то устроено.','Examine clues and deduce how something works.'],
  NATURE:['Вспоминать знания о растениях, животных, погоде и природных явлениях.','Recall knowledge of plants, animals, weather and natural phenomena.'],
  RELIGION:['Вспоминать знания о верованиях, обрядах и священных символах.','Recall knowledge of beliefs, rituals and sacred symbols.'],
  ANIMAL_HANDLING:['Успокаивать животных и понимать их поведение.','Calm animals and understand their behavior.'],
  INSIGHT:['Замечать намерения и настроение по поведению собеседника. Не читает мысли.','Judge intentions and mood from someone’s behavior. It does not read minds.'],
  MEDICINE:['Оценивать раны и болезнь, оказывать помощь. Само владение навыком не восстанавливает хиты.','Assess wounds and illness and give aid. Skill proficiency alone does not restore Hit Points.'],
  PERCEPTION:['Замечать звуки, следы присутствия и другие легко упускаемые детали.','Notice sounds, signs of a presence and easily missed details.'],
  SURVIVAL:['Идти по следам, ориентироваться и выживать в дикой местности.','Track, navigate and survive in the wilderness.'],
  DECEPTION:['Вводить в заблуждение словами и поведением.','Mislead through words and behavior.'],
  INTIMIDATION:['Влиять угрозой или устрашающим поведением.','Influence through threats or intimidating behavior.'],
  PERFORMANCE:['Развлекать публику музыкой, рассказом или другим выступлением.','Entertain through music, storytelling or another performance.'],
  PERSUASION:['Договариваться и убеждать доброжелательной речью. Не управляет чужим выбором.','Negotiate and persuade through friendly speech. It does not control someone’s choices.'],
};
