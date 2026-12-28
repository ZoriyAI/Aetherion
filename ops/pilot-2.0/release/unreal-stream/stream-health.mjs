// Observe actual decoded frames. A connected signalling socket alone does not
// establish that the player is receiving an image.
export function streamHealth({ attached, hidden, lastFrameAt, now, timeout = 12000 }) {
  return attached && !hidden && now - lastFrameAt >= timeout ? 'stalled' : 'normal';
}

export function installStreamHealth({ document, window, language }) {
  const words = language === 'ru'
    ? { stalled: 'Изображение Unreal не поступает. Можно переподключить видеопоток.', retry: 'Переподключить видео' }
    : { stalled: 'Unreal video is not arriving. You can reconnect the stream.', retry: 'Reconnect video' };
  const panel = document.createElement('aside');
  panel.setAttribute('role', 'status');
  panel.setAttribute('aria-live', 'polite');
  panel.style.cssText = 'position:fixed;bottom:max(12px,env(safe-area-inset-bottom));left:12px;right:12px;z-index:2147483647;background:#251910;color:#fff0d0;padding:12px;border:1px solid #ad8050;border-radius:8px;font:16px Georgia,serif;display:none';
  const message = document.createElement('span');
  message.textContent = words.stalled + ' ';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = words.retry;
  retry.style.cssText = 'font:inherit;padding:8px 12px;min-height:44px;cursor:pointer';
  // Reload only the viewer on explicit request. The campaign and Unreal
  // processes continue running on the host.
  retry.addEventListener('click', () => window.location.reload());
  panel.append(message, retry);
  document.body.append(panel);

  let video = null;
  let lastFrameAt = window.performance.now();
  let lastCount = -1;
  let attachedBefore = false;
  let callbackId;
  const frame = (element) => {
    if (element !== video) return;
    lastFrameAt = window.performance.now();
    callbackId = element.requestVideoFrameCallback(() => frame(element));
  };
  const timer = window.setInterval(() => {
    const next = document.querySelector('video');
    if (next !== video) {
      if (video && callbackId !== undefined) video.cancelVideoFrameCallback?.(callbackId);
      video = next;
      callbackId = undefined;
      lastFrameAt = window.performance.now();
      lastCount = -1;
      attachedBefore = false;
      if (video?.requestVideoFrameCallback) {
        const observed = video;
        callbackId = observed.requestVideoFrameCallback(() => frame(observed));
      }
    }
    const attached = Boolean(video && (video.srcObject || video.currentSrc || video.getAttribute('src')));
    const now = window.performance.now();
    if (!attached || document.hidden || !attachedBefore) {
      lastFrameAt = now;
      lastCount = -1;
    } else if (!video.requestVideoFrameCallback) {
      const count = video.getVideoPlaybackQuality?.().totalVideoFrames ?? video.currentTime;
      if (count !== lastCount) { lastCount = count; lastFrameAt = now; }
    }
    attachedBefore = attached;
    panel.style.display = streamHealth({ attached, hidden: document.hidden, lastFrameAt, now }) === 'stalled' ? 'block' : 'none';
  }, 1000);
  return () => {
    window.clearInterval(timer);
    if (video && callbackId !== undefined) video.cancelVideoFrameCallback?.(callbackId);
    panel.remove();
  };
}
