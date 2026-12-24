// The server projects the neutral object first. Reject a richer response before rendering.
function exactly(value, keys) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function validateGuestItem(input) {
  if (!exactly(input, ['stateVersion', 'labels']) || !Number.isSafeInteger(input.stateVersion)
      || input.stateVersion < 1 || !exactly(input.labels, ['RU', 'EN'])) {
    throw Error('INVALID_GUEST_PROJECTION');
  }
  for (const label of Object.values(input.labels)) {
    if (!exactly(label, ['name', 'description']) || typeof label.name !== 'string'
        || typeof label.description !== 'string') throw Error('INVALID_GUEST_PROJECTION');
  }
  return input;
}
