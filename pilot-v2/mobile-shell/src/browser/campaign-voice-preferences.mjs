const variants=new Set(['first','second']);
const key=locale=>'p2voice-'+locale;

// Only a preset identifier is saved. Audio, transcripts and microphone data are not.
export function voicePreferences(host) {
  const selected={RU:'first',EN:'first'};
  for (const locale of Object.keys(selected)) {
    try {
      const stored=host.localStorage?.getItem(key(locale));
      if (variants.has(stored)) selected[locale]=stored;
    } catch { /* The selection remains available in memory when storage is blocked. */ }
  }
  return {
    auto:false,
    variant:locale=>selected[locale]??'first',
    choose(locale,value) {
      if (!Object.hasOwn(selected,locale) || !variants.has(value)) return;
      selected[locale]=value;
      try { host.localStorage?.setItem(key(locale),value); }
      catch { /* Optional browser preference; playback does not require storage. */ }
    },
  };
}
