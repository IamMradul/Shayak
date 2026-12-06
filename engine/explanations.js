/**
 * @fileoverview Structured i18n explanation keys and plain-English explanation builders.
 */

import { FIELD_LABELS, STATUS } from './constants.js';

/**
 * Collects i18n-ready verification reasons from uncertain rules and unresolved verify_notes.
 * @param {{ uncertain: Array<{reason: string, reasonKey: string}>, unresolvedVerifyNotes?: Array<{text: string, i18nKey: string}> }} details
 * @returns {Array<{ key: string, text: string }>}
 */
function collectVerifyReasons(details) {
  return [
    ...details.uncertain.map((u) => ({ key: u.reasonKey, text: u.reason })),
    ...(details.unresolvedVerifyNotes || []).map((n) => ({
      key: n.i18nKey,
      text: n.text,
    })),
  ];
}

/**
 * Builds explanation params for rule arrays.
 * @param {Array<{ key: string, text: string }>} items
 */
function buildRuleParams(items) {
  return {
    ruleKeys: items.map((item) => item.key),
    fallbackRules: items.map((item) => item.text),
  };
}

/**
 * Builds structured "maybe" explanation messages when details remain uncertain or incomplete.
 * @param {{ matched: Array<{text: string, key: string}>, uncertain: Array<{reason: string, reasonKey: string}>, missingFields: string[], unresolvedVerifyNotes?: Array<{text: string, i18nKey: string}> }} details
 */
function buildMaybeMessages(details) {
  const messages = [];
  if (details.matched.length > 0) {
    messages.push({
      key: 'explanation.maybe_matched',
      params: buildRuleParams(details.matched),
    });
  }
  if (details.missingFields.length > 0) {
    messages.push({
      key: 'explanation.maybe_missing',
      params: {
        fieldKeys: details.missingFields.map((f) => `fields.${f}`),
        fallbackFields: details.missingFields.map((f) => FIELD_LABELS[f] || f),
      },
    });
  }
  const verifyReasons = collectVerifyReasons(details);
  if (verifyReasons.length > 0) {
    messages.push({
      key: 'explanation.maybe_verify',
      params: {
        reasonKeys: verifyReasons.map((r) => r.key),
        fallbackReasons: verifyReasons.map((r) => r.text),
      },
    });
  }
  return messages;
}

/**
 * Builds structured explanation descriptors (i18n message keys + params) for the UI.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {{ matched: Array<{text: string, key: string}>, unmet: Array<{text: string, key: string}>, uncertain: Array<{label: string, labelKey: string, reason: string, reasonKey: string}>, missingFields: string[], unresolvedVerifyNotes?: Array<{text: string, i18nKey: string}> }} details
 * @returns {Array<{ key: string, params: Record<string, unknown> }>}
 */
export function buildExplanationMessages(status, details) {
  if (status === STATUS.ELIGIBLE) {
    return details.matched.length === 0
      ? [{ key: 'explanation.eligible_open', params: {} }]
      : [{ key: 'explanation.eligible', params: buildRuleParams(details.matched) }];
  }
  if (status === STATUS.NOT_ELIGIBLE) {
    return [{ key: 'explanation.not_eligible', params: buildRuleParams(details.unmet) }];
  }
  return buildMaybeMessages(details);
}

/**
 * Builds a plain-English fallback explanation string from structured evaluation details.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {{ matched: Array<{text: string, key: string}>, unmet: Array<{text: string, key: string}>, uncertain: Array<{label: string, reason: string, reasonKey: string}>, missingFields: string[], unresolvedVerifyNotes?: Array<{text: string, i18nKey: string}> }} details
 * @returns {string}
 */
export function buildExplanation(status, details) {
  if (status === STATUS.ELIGIBLE) {
    return details.matched.length === 0
      ? 'No age, gender, state, or occupation restriction applies in this check; verify official conditions before applying.'
      : `You match all checked rules: ${details.matched.map((m) => m.text).join('; ')}.`;
  }
  if (status === STATUS.NOT_ELIGIBLE) {
    return `Not a match right now because: ${details.unmet.map((u) => u.text).join('; ')}.`;
  }

  const parts = [];
  if (details.matched.length > 0) {
    parts.push(`You match: ${details.matched.map((m) => m.text).join('; ')}.`);
  }
  if (details.missingFields.length > 0) {
    const names = details.missingFields.map((f) => FIELD_LABELS[f] || f);
    parts.push(`Please provide your ${names.join(', ')} to check full eligibility.`);
  }
  const verifyTexts = collectVerifyReasons(details).map((r) => r.text);
  if (verifyTexts.length > 0) {
    parts.push(`Needs official verification: ${verifyTexts.join(' ')}`);
  }
  return parts.join(' ');
}
