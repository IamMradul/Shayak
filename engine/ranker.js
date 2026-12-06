/**
 * @fileoverview Pure ranking and filtering helpers for evaluated schemes.
 */

const STATUS_RANK = Object.freeze({
  eligible: 3,
  maybe: 2,
  not_eligible: 1,
});

/**
 * Ranks evaluated scheme results by:
 * 1. Eligibility status (`eligible` > `maybe` > `not_eligible`)
 * 2. State-specific match before central schemes when user state matches
 * 3. Higher `benefit_score`
 * 4. Alphabetical scheme name (deterministic tie-breaker)
 *
 * @param {Array<Record<string, any>>} results
 * @param {string|null|undefined} userState
 * @returns {Array<Record<string, any>>}
 */
export function rankResults(results, userState = null) {
  return results.slice().sort((a, b) => {
    const statusDiff = (STATUS_RANK[b.status] || 0) - (STATUS_RANK[a.status] || 0);
    if (statusDiff !== 0) {
      return statusDiff;
    }

    const aStateBonus = userState && a.scheme.state === userState ? 1 : 0;
    const bStateBonus = userState && b.scheme.state === userState ? 1 : 0;
    if (bStateBonus !== aStateBonus) {
      return bStateBonus - aStateBonus;
    }

    const benefitDiff = (b.scheme.benefit_score || 0) - (a.scheme.benefit_score || 0);
    if (benefitDiff !== 0) {
      return benefitDiff;
    }

    return a.scheme.name.localeCompare(b.scheme.name);
  });
}

/**
 * Filters ranked scheme results by status, scope, and category.
 * @param {Array<Record<string, any>>} results
 * @param {{ status?: string, scope?: string, category?: string }} filters
 * @returns {Array<Record<string, any>>}
 */
export function filterResults(results, filters = {}) {
  const { status = 'all', scope = 'all', category = 'all' } = filters;

  return results.filter((item) => {
    if (status !== 'all' && item.status !== status) {
      return false;
    }
    if (scope !== 'all' && item.scheme.scope !== scope) {
      return false;
    }
    if (category !== 'all' && item.scheme.category !== category) {
      return false;
    }
    return true;
  });
}
