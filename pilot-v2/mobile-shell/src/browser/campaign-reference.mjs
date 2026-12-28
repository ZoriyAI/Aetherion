const shape = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === keys;
const text = (value, maximum) => typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
const translation = value => shape(value,'description,name') && text(value.name,120) && text(value.description,1200);

// ADR-0098: only a complete reviewed article can gain an alternate presentation.
function validateRuleAnswer(view) {
  if (!Object.hasOwn(view,'ruleAnswer')) return;
  const {ruleAnswer:pair,answer} = view;
  if (view.phase !== 'PLAY' || !shape(pair,'EN,RU') || !text(pair.RU,600) || !text(pair.EN,600)
    || pair.RU === pair.EN || answer?.kind !== 'ANSWER' || answer.development !== ''
    || ![pair.RU,pair.EN].includes(answer.reply)) throw Error('INVALID_RESPONSE');
}

export function validateReferenceCards(view) {
  validateRuleAnswer(view);
  if (!Object.hasOwn(view,'referenceCards')) return;
  const {referenceCards:cards} = view;
  if (view.phase !== 'PLAY' || !view.sheet || !Array.isArray(cards) || cards.length < 1 || cards.length > 4) {
    throw Error('INVALID_RESPONSE');
  }
  const allowed = new Set(view.selectedSpells ?? []);
  if (view.equippedWeapon) allowed.add(view.equippedWeapon.id);
  if (view.preparedCureWounds === true) allowed.add('spell:cure-wounds');
  if (cards.some(card => !shape(card,'edition,en,id,ru,source,usage') || typeof card.id !== 'string'
    || !/^(weapon|spell):[a-z]+(?:-[a-z]+)*$/.test(card.id) || !allowed.has(card.id)
    || card.source !== 'catalog-v2' || card.edition !== 'srd-2024' || card.usage !== 'ADVISORY'
    || !translation(card.ru) || !translation(card.en))
    || new Set(cards.map(card => card.id)).size !== cards.length) throw Error('INVALID_RESPONSE');
}

export function referenceSheet(parent, view, locale, kit, t) {
  if (!view.referenceCards) return;
  const section = kit.add(parent,'details');
  kit.add(section,'summary',t('referenceCards'));
  kit.add(section,'p',t('referenceHelp'));
  for (const card of view.referenceCards) {
    const translated = locale === 'RU' ? card.ru : card.en;
    const detail = kit.add(section,'details');
    kit.add(detail,'summary',translated.name);
    kit.add(detail,'p',translated.description);
  }
}
