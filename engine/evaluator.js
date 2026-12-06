/**
 * @fileoverview Pure rule-based eligibility evaluator for government schemes.
 */

import { CERTAINTIES, FIELD_LABELS, OPERATORS, OUTCOME, STATUS } from './constants.js';
import { buildExplanation, buildExplanationMessages } from './explanations.js';
import { validateProfile } from './validator.js';

const STATUS_PRIORITY = Object.freeze({
  [OUTCOME.MATCHED]: 3,
  [OUTCOME.UNCERTAIN]: 2,
  [OUTCOME.MISSING]: 1,
  [OUTCOME.UNMET]: 0,
});

const RULE_FORMATTERS = Object.freeze({
  [OPERATORS.EQ]: (f, v) => `${f} is ${String(v)}`,
  [OPERATORS.NEQ]: (f, v) => `${f} is not ${String(v)}`,
  [OPERATORS.IN]: (f, v) => `${f} is ${Array.isArray(v) ? v.join(' or ') : String(v)}`,
  [OPERATORS.GTE]: (f, v) => `${f} is at least ${v}`,
  [OPERATORS.LTE]: (f, v) => `${f} is at most ${v}`,
  [OPERATORS.GT]: (f, v) => `${f} is above ${v}`,
  [OPERATORS.LT]: (f, v) => `${f} is under ${v}`,
});

const COMPARATORS = Object.freeze({
  [OPERATORS.EQ]: (a, b) => a === b,
  [OPERATORS.NEQ]: (a, b) => a !== b,
  [OPERATORS.IN]: (a, b) => Array.isArray(b) && b.includes(a),
  [OPERATORS.GTE]: (a, b) => typeof a === 'number' && a >= b,
  [OPERATORS.LTE]: (a, b) => typeof a === 'number' && a <= b,
  [OPERATORS.GT]: (a, b) => typeof a === 'number' && a > b,
  [OPERATORS.LT]: (a, b) => typeof a === 'number' && a < b,
});

/**
 * Formats a rule into a plain-language phrase when no custom label is provided.
 * @param {{ field: string, op: string, value: unknown }} rule
 * @returns {string}
 */
function describeRule(rule) {
  const fieldName = FIELD_LABELS[rule.field] || rule.field;
  const formatter = RULE_FORMATTERS[rule.op];
  return formatter ? formatter(fieldName, rule.value) : `${fieldName} rule`;
}

/**
 * Compares a single field value against a declarative operator.
 * @param {unknown} actual
 * @param {string} op
 * @param {unknown} expected
 * @returns {boolean}
 */
function compareValue(actual, op, expected) {
  const fn = COMPARATORS[op];
  return fn ? fn(actual, expected) : false;
}

/**
 * Deduplicates items by a key selector while preserving insertion order.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => string} getKey
 * @returns {T[]}
 */
function uniqueBy(items, getKey) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const k = getKey(item);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(item);
    }
  }
  return out;
}

/**
 * Creates a normalized rule evaluation result object.
 * @param {'matched'|'unmet'|'uncertain'|'missing'} outcome
 * @param {Partial<{ matched: Array<unknown>, unmet: Array<unknown>, uncertain: Array<unknown>, missingFields: string[] }>} [fields]
 */
function createOutcome(outcome, fields = {}) {
  return {
    outcome,
    matched: fields.matched || [],
    unmet: fields.unmet || [],
    uncertain: fields.uncertain || [],
    missingFields: fields.missingFields || [],
  };
}

/**
 * Merges deduplicated detail collections across an array of branch outcomes.
 * @param {Array<ReturnType<typeof createOutcome>>} results
 */
function mergeOutcomeFields(results) {
  return {
    matched: uniqueBy(
      results.flatMap((r) => r.matched),
      (item) => item.key || item.text
    ),
    unmet: uniqueBy(
      results.flatMap((r) => r.unmet),
      (item) => item.key || item.text
    ),
    missingFields: uniqueBy(
      results.flatMap((r) => r.missingFields),
      (item) => item
    ),
    uncertain: uniqueBy(
      results.flatMap((r) => r.uncertain),
      (item) => item.reasonKey || item.reason
    ),
  };
}

/**
 * Builds a missing-field outcome when the profile lacks a rule's target field.
 * @param {Record<string, unknown>} rule
 * @param {string} label
 * @param {string} labelKey
 * @param {string} reasonKey
 */
function evaluateMissingRule(rule, label, labelKey, reasonKey) {
  const isMaybeWithReason = rule.certainty === CERTAINTIES.MAYBE && Boolean(rule.reason);
  const uncertain = isMaybeWithReason
    ? [{ label, labelKey, reason: String(rule.reason), reasonKey }]
    : [];
  return createOutcome(OUTCOME.MISSING, {
    uncertain,
    missingFields: [String(rule.field)],
  });
}

/**
 * Resolves localized key/label metadata for a leaf rule.
 * @param {Record<string, unknown>} rule
 * @param {string} schemeId
 */
function resolveRuleMetadata(rule, schemeId) {
  const label = String(rule.label || describeRule(rule));
  const ruleKey = rule.key ? `schemes.${schemeId}.rules.${rule.key}` : '';
  const labelKey = ruleKey ? `${ruleKey}.label` : '';
  const isMaybe = rule.certainty === CERTAINTIES.MAYBE;
  const reasonKey = ruleKey && isMaybe ? `${ruleKey}.reason` : '';
  return { label, labelKey, isMaybe, reasonKey };
}

/**
 * Evaluates a single leaf rule against a normalized profile.
 * @param {Record<string, unknown>} rule
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateLeafRule(rule, profile, schemeId) {
  const actual = profile[rule.field];
  const { label, labelKey, isMaybe, reasonKey } = resolveRuleMetadata(rule, schemeId);

  if (actual === null || actual === undefined) {
    return evaluateMissingRule(rule, label, labelKey, reasonKey);
  }
  if (!compareValue(actual, rule.op, rule.value)) {
    return createOutcome(OUTCOME.UNMET, { unmet: [{ text: label, key: labelKey }] });
  }
  if (isMaybe) {
    return createOutcome(OUTCOME.UNCERTAIN, {
      uncertain: [
        {
          label,
          labelKey,
          reason: String(rule.reason || label),
          reasonKey: reasonKey || labelKey,
        },
      ],
    });
  }
  return createOutcome(OUTCOME.MATCHED, { matched: [{ text: label, key: labelKey }] });
}

/**
 * Evaluates an AND-list (`allOf`) of rule nodes.
 * @param {Array<Record<string, unknown>>} nodes
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateAllOf(nodes, profile, schemeId) {
  const merged = mergeOutcomeFields(
    nodes.map((node) => evaluateRuleNode(node, profile, schemeId))
  );

  let outcome = OUTCOME.MATCHED;
  if (merged.unmet.length > 0) {
    outcome = OUTCOME.UNMET;
  } else if (merged.missingFields.length > 0) {
    outcome = OUTCOME.MISSING;
  } else if (merged.uncertain.length > 0) {
    outcome = OUTCOME.UNCERTAIN;
  }

  return createOutcome(outcome, merged);
}

/**
 * Evaluates an OR-list (`anyOf`) of rule nodes.
 * @param {Array<Record<string, unknown>>} nodes
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateAnyOf(nodes, profile, schemeId) {
  const results = nodes.map((node) => evaluateRuleNode(node, profile, schemeId));
  const strictMatches = results.filter((r) => r.outcome === OUTCOME.MATCHED);
  if (strictMatches.length > 0) {
    return createOutcome(OUTCOME.MATCHED, {
      matched: mergeOutcomeFields(strictMatches).matched,
    });
  }

  const best = results
    .slice()
    .sort((a, b) => STATUS_PRIORITY[b.outcome] - STATUS_PRIORITY[a.outcome])[0];

  if (best && (best.outcome === OUTCOME.UNCERTAIN || best.outcome === OUTCOME.MISSING)) {
    const possible = mergeOutcomeFields(
      results.filter((r) => r.outcome !== OUTCOME.UNMET)
    );
    return createOutcome(best.outcome, {
      matched: possible.matched,
      uncertain: possible.uncertain,
      missingFields: possible.missingFields,
    });
  }

  return createOutcome(OUTCOME.UNMET, { unmet: mergeOutcomeFields(results).unmet });
}

/**
 * Recursively evaluates a declarative rule node.
 * @param {Record<string, unknown>} node
 * @param {Record<string, unknown>} profile
 * @param {string} [schemeId]
 */
function evaluateRuleNode(node, profile, schemeId = '') {
  if (Array.isArray(node.allOf)) {
    return evaluateAllOf(node.allOf, profile, schemeId);
  }
  if (Array.isArray(node.anyOf)) {
    return evaluateAnyOf(node.anyOf, profile, schemeId);
  }
  return evaluateLeafRule(node, profile, schemeId);
}

/**
 * Normalizes a scheme's advisory verification notes with i18n keys.
 * @param {Record<string, any>} scheme
 */
function normalizeVerifyNotes(scheme) {
  if (!Array.isArray(scheme.verify_notes)) {
    return [];
  }
  return scheme.verify_notes.map((note) => ({
    key: note.key,
    text: note.text,
    informational: Boolean(note.informational),
    i18nKey: `schemes.${scheme.id}.verify_notes.${note.key}`,
  }));
}

/**
 * Resolves the top-level eligibility status from rule outcomes and unresolved advisory notes.
 * @param {'matched'|'unmet'|'uncertain'|'missing'} outcome
 * @param {Array<{ informational: boolean }>} unresolvedVerifyNotes
 * @returns {'eligible'|'maybe'|'not_eligible'}
 */
function resolveEligibilityStatus(outcome, unresolvedVerifyNotes) {
  if (outcome === OUTCOME.UNMET) {
    return STATUS.NOT_ELIGIBLE;
  }
  if (
    outcome === OUTCOME.MISSING ||
    outcome === OUTCOME.UNCERTAIN ||
    unresolvedVerifyNotes.length > 0
  ) {
    return STATUS.MAYBE;
  }
  return STATUS.ELIGIBLE;
}

/**
 * Evaluates one scheme against a normalized citizen profile.
 * @param {Record<string, any>} scheme
 * @param {Record<string, unknown>} profile
 * @returns {Record<string, any>}
 */
export function evaluateScheme(scheme, profile) {
  const result = evaluateAllOf(scheme.eligibility.rules, profile, scheme.id);
  const verifyNotes = normalizeVerifyNotes(scheme);
  const unresolvedVerifyNotes = verifyNotes.filter((note) => !note.informational);
  const status = resolveEligibilityStatus(result.outcome, unresolvedVerifyNotes);
  const detailsWithNotes = { ...result, unresolvedVerifyNotes };

  return {
    scheme,
    status,
    matchedRules: result.matched.map((m) => m.text),
    matchedRuleKeys: result.matched.map((m) => m.key),
    unmetRules: result.unmet.map((u) => u.text),
    unmetRuleKeys: result.unmet.map((u) => u.key),
    uncertainRules: result.uncertain,
    missingFields: result.missingFields,
    verifyNotes,
    explanationMessages: buildExplanationMessages(status, detailsWithNotes),
    explanation: buildExplanation(status, detailsWithNotes),
  };
}

/**
 * Validates raw profile input and evaluates all schemes.
 * @param {Array<Record<string, any>>} schemes
 * @param {Record<string, unknown>} rawProfile
 * @returns {{ valid: boolean, errors: Record<string, string>, profile: Record<string, unknown>, results: Array<Record<string, any>> }}
 */
export function evaluateAllSchemes(schemes, rawProfile) {
  const validation = validateProfile(rawProfile);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.errors,
      profile: {},
      results: [],
    };
  }

  const results = schemes.map((scheme) => evaluateScheme(scheme, validation.profile));
  return {
    valid: true,
    errors: {},
    profile: validation.profile,
    results,
  };
}
