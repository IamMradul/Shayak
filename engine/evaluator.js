/**
 * @fileoverview Pure rule-based eligibility evaluator for government schemes.
 */

import { validateProfile } from './validator.js';

const STATUS_PRIORITY = Object.freeze({
  matched: 3,
  uncertain: 2,
  missing: 1,
  unmet: 0,
});

const FIELD_LABELS = Object.freeze({
  age: 'age',
  gender: 'gender',
  state: 'state',
  occupation: 'occupation',
  annual_income: 'annual income',
  social_category: 'social category',
  disability_status: 'disability status',
  student_status: 'student status',
});

/**
 * Formats a rule into a plain-language phrase when no custom label is provided.
 * @param {{ field: string, op: string, value: unknown }} rule
 * @returns {string}
 */
export function describeRule(rule) {
  const fieldName = FIELD_LABELS[rule.field] || rule.field;
  switch (rule.op) {
    case 'eq':
      return `${fieldName} is ${String(rule.value)}`;
    case 'neq':
      return `${fieldName} is not ${String(rule.value)}`;
    case 'in':
      return `${fieldName} is ${Array.isArray(rule.value) ? rule.value.join(' or ') : String(rule.value)}`;
    case 'gte':
      return `${fieldName} is at least ${rule.value}`;
    case 'lte':
      return `${fieldName} is at most ${rule.value}`;
    case 'gt':
      return `${fieldName} is above ${rule.value}`;
    case 'lt':
      return `${fieldName} is under ${rule.value}`;
    default:
      return `${fieldName} rule`;
  }
}

/**
 * Compares a single field value against a declarative operator.
 * @param {unknown} actual
 * @param {string} op
 * @param {unknown} expected
 * @returns {boolean}
 */
function compareValue(actual, op, expected) {
  switch (op) {
    case 'eq':
      return actual === expected;
    case 'neq':
      return actual !== expected;
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'gte':
      return typeof actual === 'number' && actual >= expected;
    case 'lte':
      return typeof actual === 'number' && actual <= expected;
    case 'gt':
      return typeof actual === 'number' && actual > expected;
    case 'lt':
      return typeof actual === 'number' && actual < expected;
    default:
      return false;
  }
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
 * Evaluates a single leaf rule against a normalized profile.
 * @param {Record<string, unknown>} rule
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateLeafRule(rule, profile, schemeId) {
  const actual = profile[rule.field];
  const label = String(rule.label || describeRule(rule));
  const ruleKey = rule.key ? `schemes.${schemeId}.rules.${rule.key}` : '';
  const labelKey = ruleKey ? `${ruleKey}.label` : '';
  const reasonKey = ruleKey && rule.certainty === 'maybe' ? `${ruleKey}.reason` : '';

  if (actual === null || actual === undefined) {
    return {
      outcome: 'missing',
      matched: [],
      unmet: [],
      uncertain:
        rule.certainty === 'maybe' && rule.reason
          ? [{ label, labelKey, reason: String(rule.reason), reasonKey }]
          : [],
      missingFields: [String(rule.field)],
    };
  }

  const passed = compareValue(actual, rule.op, rule.value);
  if (!passed) {
    return {
      outcome: 'unmet',
      matched: [],
      unmet: [{ text: label, key: labelKey }],
      uncertain: [],
      missingFields: [],
    };
  }

  if (rule.certainty === 'maybe') {
    return {
      outcome: 'uncertain',
      matched: [],
      unmet: [],
      uncertain: [
        {
          label,
          labelKey,
          reason: String(rule.reason || label),
          reasonKey: reasonKey || labelKey,
        },
      ],
      missingFields: [],
    };
  }

  return {
    outcome: 'matched',
    matched: [{ text: label, key: labelKey }],
    unmet: [],
    uncertain: [],
    missingFields: [],
  };
}

/**
 * Evaluates an AND-list (`allOf`) of rule nodes.
 * @param {Array<Record<string, unknown>>} nodes
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateAllOf(nodes, profile, schemeId) {
  const results = nodes.map((node) => evaluateRuleNode(node, profile, schemeId));
  const matched = uniqueBy(
    results.flatMap((r) => r.matched),
    (item) => item.key || item.text
  );
  const unmet = uniqueBy(
    results.flatMap((r) => r.unmet),
    (item) => item.key || item.text
  );
  const missingFields = uniqueBy(
    results.flatMap((r) => r.missingFields),
    (item) => item
  );
  const uncertain = uniqueBy(
    results.flatMap((r) => r.uncertain),
    (item) => item.reasonKey || item.reason
  );

  let outcome = 'matched';
  if (unmet.length > 0) {
    outcome = 'unmet';
  } else if (missingFields.length > 0) {
    outcome = 'missing';
  } else if (uncertain.length > 0) {
    outcome = 'uncertain';
  }

  return { outcome, matched, unmet, uncertain, missingFields };
}

/**
 * Evaluates an OR-list (`anyOf`) of rule nodes.
 * @param {Array<Record<string, unknown>>} nodes
 * @param {Record<string, unknown>} profile
 * @param {string} schemeId
 */
function evaluateAnyOf(nodes, profile, schemeId) {
  const results = nodes.map((node) => evaluateRuleNode(node, profile, schemeId));

  const strictMatches = results.filter((r) => r.outcome === 'matched');
  if (strictMatches.length > 0) {
    return {
      outcome: 'matched',
      matched: uniqueBy(
        strictMatches.flatMap((r) => r.matched),
        (item) => item.key || item.text
      ),
      unmet: [],
      uncertain: [],
      missingFields: [],
    };
  }

  const best = results
    .slice()
    .sort((a, b) => STATUS_PRIORITY[b.outcome] - STATUS_PRIORITY[a.outcome])[0];

  if (best && (best.outcome === 'uncertain' || best.outcome === 'missing')) {
    const possibleBranches = results.filter((r) => r.outcome !== 'unmet');
    return {
      outcome: best.outcome,
      matched: uniqueBy(
        possibleBranches.flatMap((r) => r.matched),
        (item) => item.key || item.text
      ),
      unmet: [],
      uncertain: uniqueBy(
        possibleBranches.flatMap((r) => r.uncertain),
        (item) => item.reasonKey || item.reason
      ),
      missingFields: uniqueBy(
        possibleBranches.flatMap((r) => r.missingFields),
        (item) => item
      ),
    };
  }

  return {
    outcome: 'unmet',
    matched: [],
    unmet: uniqueBy(
      results.flatMap((r) => r.unmet),
      (item) => item.key || item.text
    ),
    uncertain: [],
    missingFields: [],
  };
}

/**
 * Recursively evaluates a declarative rule node.
 * @param {Record<string, unknown>} node
 * @param {Record<string, unknown>} profile
 * @param {string} [schemeId]
 */
export function evaluateRuleNode(node, profile, schemeId = '') {
  if (Array.isArray(node.allOf)) {
    return evaluateAllOf(node.allOf, profile, schemeId);
  }
  if (Array.isArray(node.anyOf)) {
    return evaluateAnyOf(node.anyOf, profile, schemeId);
  }
  return evaluateLeafRule(node, profile, schemeId);
}

/**
 * Builds structured explanation descriptors (i18n message keys + params) for the UI.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {{ matched: Array<{text: string, key: string}>, unmet: Array<{text: string, key: string}>, uncertain: Array<{label: string, labelKey: string, reason: string, reasonKey: string}>, missingFields: string[] }} details
 * @returns {Array<{ key: string, params: Record<string, unknown> }>}
 */
export function buildExplanationMessages(status, details) {
  if (status === 'eligible') {
    if (details.matched.length === 0) {
      return [{ key: 'explanation.eligible_open', params: {} }];
    }
    return [
      {
        key: 'explanation.eligible',
        params: {
          ruleKeys: details.matched.map((m) => m.key),
          fallbackRules: details.matched.map((m) => m.text),
        },
      },
    ];
  }

  if (status === 'not_eligible') {
    return [
      {
        key: 'explanation.not_eligible',
        params: {
          ruleKeys: details.unmet.map((u) => u.key),
          fallbackRules: details.unmet.map((u) => u.text),
        },
      },
    ];
  }

  const messages = [];
  if (details.matched.length > 0) {
    messages.push({
      key: 'explanation.maybe_matched',
      params: {
        ruleKeys: details.matched.map((m) => m.key),
        fallbackRules: details.matched.map((m) => m.text),
      },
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
  const verifyReasons = [
    ...details.uncertain.map((u) => ({ key: u.reasonKey, text: u.reason })),
    ...(details.unresolvedVerifyNotes || []).map((n) => ({
      key: n.i18nKey,
      text: n.text,
    })),
  ];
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
 * Builds a plain-English fallback explanation string from structured evaluation details.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {{ matched: Array<{text: string, key: string}>, unmet: Array<{text: string, key: string}>, uncertain: Array<{label: string, reason: string}>, missingFields: string[], unresolvedVerifyNotes?: Array<{text: string}> }} details
 * @returns {string}
 */
export function buildExplanation(status, details) {
  if (status === 'eligible') {
    if (details.matched.length === 0) {
      return 'No age, gender, state, or occupation restriction applies in this check; verify official conditions before applying.';
    }
    return `You match all checked rules: ${details.matched.map((m) => m.text).join('; ')}.`;
  }

  if (status === 'not_eligible') {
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
  const verifyTexts = [
    ...details.uncertain.map((u) => u.reason),
    ...(details.unresolvedVerifyNotes || []).map((n) => n.text),
  ];
  if (verifyTexts.length > 0) {
    parts.push(`Needs official verification: ${verifyTexts.join(' ')}`);
  }
  return parts.join(' ');
}

/**
 * Evaluates one scheme against a normalized citizen profile.
 * @param {Record<string, any>} scheme
 * @param {Record<string, unknown>} profile
 * @returns {Record<string, any>}
 */
export function evaluateScheme(scheme, profile) {
  const result = evaluateAllOf(scheme.eligibility.rules, profile, scheme.id);

  const verifyNotes = Array.isArray(scheme.verify_notes)
    ? scheme.verify_notes.map((note) => ({
        key: note.key,
        text: note.text,
        informational: Boolean(note.informational),
        i18nKey: `schemes.${scheme.id}.verify_notes.${note.key}`,
      }))
    : [];

  const unresolvedVerifyNotes = verifyNotes.filter((note) => !note.informational);

  let status = 'eligible';
  if (result.outcome === 'unmet') {
    status = 'not_eligible';
  } else if (
    result.outcome === 'missing' ||
    result.outcome === 'uncertain' ||
    unresolvedVerifyNotes.length > 0
  ) {
    status = 'maybe';
  }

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
