// Independent of the campaign module graph. The native reload link works even without JS.
try {
  if (localStorage.getItem('p2locale') === 'EN') {
    document.documentElement.lang = 'en';
    for (const label of document.querySelectorAll('#lang [lang], #campaign-boot [lang], #campaign-reload [lang]')) {
      label.hidden = label.lang !== 'en';
    }
  }
} catch { /* Storage unavailable: keep the Russian markup, as in startCampaign. */ }
