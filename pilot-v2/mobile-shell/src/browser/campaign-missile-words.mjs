const ruCost='1 действие и 1 ячейка выбранного круга. Число стрел равно кругу ячейки + 2.';
const enCost='1 action and 1 spell slot of the chosen level. The number of darts equals the slot level + 2.';
export const missileWords = {
  RU: {
    'spell:magic-missile':'Волшебная стрела', MAGIC_MISSILE:'Волшебная стрела', missileTitle:'Распределение стрел',
    missileHelp:'Выберите круг ячейки и цель каждой стрелы. Можно выбрать одну цель несколько раз. Подтвердите распределение для сотворения заклинания.',
    missileCost:ruCost, 'spell:magic-missileCost':ruCost, MAGIC_MISSILECost:ruCost,
    missileCircle:'Круг ячейки', missileDart:'Стрела', missileSubmit:'Сотворить «Волшебную стрелу»',
    missileChoose:'Выберите значение', missileInvalid:'Такое распределение недоступно.',
  },
  EN: {
    'spell:magic-missile':'Magic Missile', MAGIC_MISSILE:'Magic Missile', missileTitle:'Allocate darts',
    missileHelp:'Choose a slot level and a target for each dart. A target may be selected more than once. Confirm the allocation to cast the spell.',
    missileCost:enCost, 'spell:magic-missileCost':enCost, MAGIC_MISSILECost:enCost,
    missileCircle:'Slot level', missileDart:'Dart', missileSubmit:'Cast Magic Missile',
    missileChoose:'Choose a value', missileInvalid:'This allocation is unavailable.',
  },
};
