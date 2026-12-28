import { installStreamHealth } from './stream-health.mjs';

// Localize the streaming controls. Game UI is rendered and localized in Unreal.
const language = navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
document.documentElement.lang = language;
if (language === 'ru') {
  const labels = new Map([
    ['Click to start', 'Подключить стол'],
    ['Click to play', 'Начать воспроизведение'],
    ['Click to restart', 'Подключить снова'],
  ]);
  const translate = () => {
    for (const id of ['connectButton', 'playButton', 'disconnectButton']) {
      const element = document.getElementById(id);
      if (!element) continue;
      const label = labels.get(element.textContent.trim());
      if (label) element.textContent = label;
    }
  };
  window.addEventListener('load', () => {
    translate();
    new MutationObserver(translate).observe(document.body, { childList: true, subtree: true });
  });
}

installStreamHealth({ document, window, language });
