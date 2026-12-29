export function featureNames(detail, {client, values, kit, t}) {
  for (const key of client.view.featureOptions ?? []) {
    const label = t(key);
    if (client.view.sheet) {
      const own=client.view.featureNames?.[key];
      kit.add(detail,'p', own && own!==label ? own + ' (' + label + ')' : label);
    } else {
      const wrap = kit.add(detail,'label',t('featureAlias') + ' · ' + label);
      const input = kit.add(wrap,'input');
      input.maxLength = 60;
      input.placeholder = label;
      input.value = values.featureNames?.[key] ?? '';
      input.oninput = () => {
        values.featureNames ??= {};
        if (input.value.trim()) values.featureNames[key] = input.value.trim();
        else delete values.featureNames[key];
      };
    }
  }

}
