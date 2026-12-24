// A browser feature, never a prerequisite for joining a table. Do not request it
// from page load or a game action. Some iPhone browsers only fullscreen video.
export function bindWindowControls(button, label) {
  const root = document.documentElement;
  const supported = document.fullscreenEnabled && typeof root.requestFullscreen === 'function'
    && typeof document.exitFullscreen === 'function';
  function sync() {
    const expanded = Boolean(document.fullscreenElement);
    button.hidden = !supported;
    button.setAttribute('aria-pressed', String(expanded));
    button.title = label(expanded ? 'ExitFullscreen' : 'Fullscreen');
    button.setAttribute('aria-label', button.title);
  }
  if (supported) {
    document.addEventListener('fullscreenchange', sync);
    button.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await root.requestFullscreen();
      } catch {
        // A webview can expose the API yet refuse it. Never interrupt a session.
        button.hidden = true;
      }
    });
  }
  sync();
  return sync;
}

// Only an invalidation crosses the stream. A snapshot always comes from the
// same-origin server, using this browser's HttpOnly seat.
export function observeTable(refresh) {
  if (typeof EventSource !== 'function') return;
  let stream;
  let connected = false;
  function connect() {
    if (stream || document.hidden) return;
    stream = new EventSource('/changes');
    stream.onmessage = event => { if (event.data === 'change') refresh(); };
    stream.onopen = () => {
      if (connected) refresh();
      connected = true;
    };
  }
  function disconnect() {
    stream?.close();
    stream = undefined;
    connected = false;
  }
  window.addEventListener('pagehide', disconnect);
  window.addEventListener('pageshow', connect);
  document.addEventListener('visibilitychange', () => document.hidden ? disconnect() : connect());
  connect();
}
