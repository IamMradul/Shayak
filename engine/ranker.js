/**
 * @fileoverview Pure ranking and filtering helpers for evaluated schemes.
 */

import { FILTER_ALL, STATUS } from './constants.js';

const STATUS_RANK = Object.freeze({
  [STATUS.ELIGIBLE]: 3,
  [STATUS.MAYBE]: 2,
  [STATUS.NOT_ELIGIBLE]: 1,
});

/**
 * Computes numeric tie-breaking state priority for sorting.
 * @param {Record<string, any>} item
 * @param {string|null|undefined} userState
 * @returns {number}
 */
function getStateBonus(item, userState) {
  return Boolean(userState) && item.scheme.state === userState ? 1 : 0;
}

/**
 * Compares two evaluated schemes according to Sahayak ranking priority.
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @param {string|null|undefined} userState
 * @returns {number}
 */
function compareEvaluatedSchemes(a, b, userState) {
  const statusDiff = (STATUS_RANK[b.status] || 0) - (STATUS_RANK[a.status] || 0);
  if (statusDiff !== 0) {
    return statusDiff;
  }
  const stateDiff = getStateBonus(b, userState) - getStateBonus(a, userState);
  if (stateDiff !== 0) {
    return stateDiff;
  }
  const benefitDiff = (b.scheme.benefit_score || 0) - (a.scheme.benefit_score || 0);
  return benefitDiff !== 0 ? benefitDiff : a.scheme.name.localeCompare(b.scheme.name);
}

/**
 * Ranks evaluated scheme results by status, user state relevance, benefit_score, and name.
 * @param {Array<Record<string, any>>} results
 * @param {string|null|undefined} userState
 * @returns {Array<Record<string, any>>}
 */
export function rankResults(results, userState = null) {
  return results.slice().sort((a, b) => compareEvaluatedSchemes(a, b, userState));
}

/**
 * Checks whether a single evaluated scheme passes status, scope, and category filters.
 * @param {Record<string, any>} item
 * @param {{ status: string, scope: string, category: string }} filters
 * @returns {boolean}
 */
function matchesFilters(item, { status, scope, category }) {
  const statusOk = status === FILTER_ALL || item.status === status;
  const scopeOk = scope === FILTER_ALL || item.scheme.scope === scope;
  const categoryOk = category === FILTER_ALL || item.scheme.category === category;
  return statusOk && scopeOk && categoryOk;
}

/**
 * Filters ranked scheme results by status, scope, and category.
 * @param {Array<Record<string, any>>} results
 * @param {{ status?: string, scope?: string, category?: string }} [filters]
 * @returns {Array<Record<string, any>>}
 */
export function filterResults(results, filters = {}) {
  const normalized = {
    status: filters.status || FILTER_ALL,
    scope: filters.scope || FILTER_ALL,
    category: filters.category || FILTER_ALL,
  };
  return results.filter((item) => matchesFilters(item, normalized));
}
