import assert from 'node:assert/strict';

/** Verify the actual recommendation payload and its player-visible explanation. */
export function combatAdvice(actions) {
  const recommendations = actions.filter(action => action.suggested === true);
  assert.equal(recommendations.length, 1, 'Combat exposes one unambiguous recommendation');
  const [advice] = recommendations;
  assert.equal(typeof advice.recommendation?.reason, 'string', 'Combat exposes a structured tactical reason');
  const reason = advice.recommendation.reason;
  assert.ok(reason.trim().length > 0, 'Combat exposes a nonempty tactical reason');
  assert.ok(advice.detail?.includes(reason), 'Combat includes the actual tactical reason in player-facing advice');
  return advice;
}
