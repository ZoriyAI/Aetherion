// Cache only the immutable file in this page. Every mount owns its parsed
// geometry, morph weights, textures and renderer, and can dispose them safely.
export function keeperSource(url, fetchAsset = fetch) {
  let request;
  async function read() {
    const response = await fetchAsset(url);
    if (!response.ok) throw new Error('Keeper HTTP ' + response.status);
    return response.arrayBuffer();
  }
  return async (loader, cancelled) => {
    const active = request ??= read();
    try {
      const bytes = await active;
      if (cancelled()) return null;
      return await loader.parseAsync(bytes.slice(0), new URL('./', url).href);
    } catch (error) {
      // An older mount must not discard a newer retry.
      if (active === request) request = undefined;
      throw error;
    }
  };
}
