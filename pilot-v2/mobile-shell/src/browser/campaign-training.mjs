export function trainingSummary(parent, training, kit, t) {
  if (!training) return;
  kit.add(parent,'strong',t('selectedMasteries'));
  if (!training.selected.length) kit.add(parent,'p',t('none'));
  for (const id of training.selected) {
    const option = training.options.find(option => option.id === id);
    kit.add(parent,'p',t(id) + ' · ' + t(option.mastery));
    kit.add(parent,'p',t(option.mastery + 'Help'));
  }
}
export function trainingFields(form, training, kit, values, t) {
  if (!training) { values.masteries = []; return; }
  values.masteries ??= [...training.selected];
  values.masteries = [...new Set(values.masteries)].filter(id => training.options.some(option => option.id === id));
  const group = kit.add(form,'fieldset');
  kit.add(group,'legend',t('masteries'));
  kit.add(group,'p',t('masteryHelp'));
  const status = kit.add(group,'p'); status.setAttribute('role','status');
  const controls = [];
  const update = () => {
    status.textContent = values.masteries.length + ' / ' + training.limit;
    for (const input of controls) {
      input.disabled = !input.checked && values.masteries.length >= training.limit;
      input.setCustomValidity(values.masteries.length <= training.limit ? '' : t('masteryLimit'));
    }
  };
  for (const option of training.options) {
    const label = kit.add(group,'label','','check');
    const input = kit.add(label,'input');
    input.type = 'checkbox'; input.name = 'masteries'; input.value = option.id;
    input.checked = values.masteries.includes(option.id); controls.push(input);
    kit.add(label,'span',t(option.id) + ' · ' + t(option.mastery));
    kit.add(group,'p',t(option.mastery + 'Help'));
    input.onchange = () => { values.masteries = controls.filter(input => input.checked).map(input => input.value); update(); };
  }
  update();
}
