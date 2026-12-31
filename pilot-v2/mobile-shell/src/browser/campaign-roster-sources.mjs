export function sourceLink(value) {
  try {
    if (typeof value !== 'string' || !/^https:\/\/(?:ru|en)\.wikipedia\.org\//.test(value)) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && /^(?:ru|en)\.wikipedia\.org$/.test(url.hostname)
      && !url.username && !url.password && !url.port && ['/', '/w/index.php'].includes(url.pathname)
      && /^\d+$/.test(url.searchParams.get('curid') ?? '') && [...url.searchParams.keys()].every(key => key === 'curid') ? url.href : null;
  } catch { return null; }
}

// The live response and a restored draft must obey the same strict public citation shape.
export function validRosterSource(value) {
  return value!==null && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).sort().join(',')==='title,url' &&
    typeof value.title==='string' && value.title.trim().length>0 && value.title.length<=8192 && sourceLink(value.url)!==null;
}
