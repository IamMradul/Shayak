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
 * Deduplicates strings while preserving insertion order.
 * @param {string[]} items
 * @returns {string[]}
 */
function uniqueStrings(items) {
  return [...new Set(items)];
}

/**
 * Evaluates a single leaf rule against a normalized profile.
 * @param {Record<string, unknown>} rule
 * @param {Record<string, unknown>} profile
 * @returns {{ outcome: string, matched: string[], unmet: string[], uncertain: Array<{label: string, reason: string}>, missingFields: string[] }}
 */
function evaluateLeafRule(rule, profile) {
  const actual = profile[rule.field];
  const label = rule.label || describeRule(rule);

  if (actual === null || actual === undefined) {
    return {
      outcome: 'missing',
      matched: [],
      unmet: [],
      uncertain:
        rule.certainty === 'maybe' && rule.reason ? [{ label, reason: rule.reason }] : [],
      missingFields: [rule.field],
    };
  }

  if (rule.certainty === 'maybe') {
    return {
      outcome: 'uncertain',
      matched: [],
      unmet: [],
      uncertain: [{ label, reason: rule.reason || label }],
      missingFields: [],
    };
  }

  const passed = compareValue(actual, rule.op, rule.value);
  if (passed) {
    return {
      outcome: 'matched',
      matched: [label],
      unmet: [],
      uncertain: [],
      missingFields: [],
    };
  }

  return {
    outcome: 'unmet',
    matched: [],
    unmet: [label],
    uncertain: [],
    missingFields: [],
  };
}

/**
 * Evaluates an AND-list (`allOf`) of rule nodes.
 * @param {Array<Record<string, unknown>>} nodes
 * @param {Record<string, unknown>} profile
 */
function evaluateAllOf(nodes, profile) {
  const results = nodes.map((node) => evaluateRuleNode(node, profile));
  const matched = uniqueStrings(results.flatMap((r) => r.matched));
  const unmet = uniqueStrings(results.flatMap((r) => r.unmet));
  const missingFields = uniqueStrings(results.flatMap((r) => r.missingFields));
  const uncertain = results.flatMap((r) => r.uncertain);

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
 */
function evaluateAnyOf(nodes, profile) {
  const results = nodes.map((node) => evaluateRuleNode(node, profile));

  const strictMatches = results.filter((r) => r.outcome === 'matched');
  if (strictMatches.length > 0) {
    return {
      outcome: 'matched',
      matched: uniqueStrings(strictMatches.flatMap((r) => r.matched)),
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
      matched: uniqueStrings(possibleBranches.flatMap((r) => r.matched)),
      unmet: [],
      uncertain: possibleBranches.flatMap((r) => r.uncertain),
      missingFields: uniqueStrings(possibleBranches.flatMap((r) => r.missingFields)),
    };
  }

  return {
    outcome: 'unmet',
    matched: [],
    unmet: uniqueStrings(results.flatMap((r) => r.unmet)),
    uncertain: [],
    missingFields: [],
  };
}

/**
 * Recursively evaluates a declarative rule node.
 * @param {Record<string, unknown>} node
 * @param {Record<string, unknown>} profile
 */
export function evaluateRuleNode(node, profile) {
  if (Array.isArray(node.allOf)) {
    return evaluateAllOf(node.allOf, profile);
  }
  if (Array.isArray(node.anyOf)) {
    return evaluateAnyOf(node.anyOf, profile);
  }
  return evaluateLeafRule(node, profile);
}

/**
 * Builds a Grade 6-8 plain-language explanation for an evaluation outcome.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {{ matched: string[], unmet: string[], uncertain: Array<{label: string, reason: string}>, missingFields: string[] }} details
 * @returns {string}
 */
export function buildExplanation(status, details) {
  if (status === 'eligible') {
    return `You match all checked rules: ${details.matched.join('; ')}.`;
  }

  if (status === 'not_eligible') {
    return `Not a match right now because: ${details.unmet.join('; ')}.`;
  }

  const parts = [];
  if (details.matched.length > 0) {
    parts.push(`You match: ${details.matched.join('; ')}.`);
  }
  if (details.missingFields.length > 0) {
    const names = details.missingFields.map((f) => FIELD_LABELS[f] || f);
    parts.push(`Please provide your ${names.join(', ')} to check full eligibility.`);
  }
  if (details.uncertain.length > 0) {
    parts.push(
      `Needs official verification: ${details.uncertain.map((u) => u.reason).join(' ')}`
    );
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
  const result = evaluateAllOf(scheme.eligibility.rules, profile);

  let status = 'eligible';
  if (result.outcome === 'unmet') {
    status = 'not_eligible';
  } else if (result.outcome === 'missing' || result.outcome === 'uncertain') {
    status = 'maybe';
  }

  const explanation = buildExplanation(status, result);

  return {
    scheme,
    status,
    matchedRules: result.matched,
    unmetRules: result.unmet,
    uncertainRules: result.uncertain,
    missingFields: result.missingFields,
    explanation,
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
