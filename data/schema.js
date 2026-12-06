/**
 * @fileoverview Schema validator for data/schemes.json.
 */

import { CERTAINTIES, OPERATORS, SCOPES } from '../engine/constants.js';
import { PROFILE_FIELDS } from '../engine/validator.js';

const VALID_SCOPES = Object.freeze(Object.values(SCOPES));
const VALID_OPERATORS = Object.freeze(Object.values(OPERATORS));
const VALID_CERTAINTIES = Object.freeze(Object.values(CERTAINTIES));
const NUMERIC_OPERATORS = new Set([
  OPERATORS.GTE,
  OPERATORS.LTE,
  OPERATORS.GT,
  OPERATORS.LT,
]);

export const VALID_CATEGORIES = Object.freeze([
  'agriculture',
  'health',
  'pension',
  'insurance',
  'welfare',
  'housing',
  'education',
  'disability',
  'livelihood',
  'food_security',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Checks whether a value is a non-null plain object.
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Checks whether a string is a valid https URL.
 * @param {unknown} value
 * @returns {boolean}
 */
function isHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Checks whether a value is a non-empty array of non-empty strings.
 * @param {unknown} arr
 * @returns {boolean}
 */
function isNonEmptyStringArray(arr) {
  return (
    Array.isArray(arr) &&
    arr.length > 0 &&
    arr.every((item) => typeof item === 'string' && item.trim().length > 0)
  );
}

/**
 * Validates the value, operator compatibility, and certainty fields of a leaf rule.
 * @param {Record<string, unknown>} node
 * @param {string} path
 * @param {string[]} errors
 */
function validateLeafRuleValue(node, path, errors) {
  if (node.value === undefined) {
    errors.push(`${path}.value: missing rule value`);
  }
  if (node.op === OPERATORS.IN && !Array.isArray(node.value)) {
    errors.push(`${path}.value: "in" operator requires an array`);
  }
  if (NUMERIC_OPERATORS.has(node.op) && typeof node.value !== 'number') {
    errors.push(`${path}.value: numeric operator requires a number`);
  }
  if (node.certainty !== undefined && !VALID_CERTAINTIES.includes(node.certainty)) {
    errors.push(`${path}.certainty: must be "strict" or "maybe"`);
  }
  if (node.certainty === CERTAINTIES.MAYBE && typeof node.reason !== 'string') {
    errors.push(`${path}.reason: uncertain ("maybe") rules require a reason`);
  }
}

/**
 * Validates a leaf rule node once object and composite branches are handled.
 * @param {Record<string, unknown>} node
 * @param {string} path
 * @param {string[]} errors
 */
function validateLeafRule(node, path, errors) {
  if (!PROFILE_FIELDS.includes(node.field)) {
    errors.push(`${path}.field: unknown field "${String(node.field)}"`);
  }
  if (typeof node.key !== 'string' || !/^[a-z0-9_]+$/.test(node.key)) {
    errors.push(`${path}.key: must be a lowercase snake_case string`);
  }
  if (!VALID_OPERATORS.includes(node.op)) {
    errors.push(`${path}.op: invalid operator "${String(node.op)}"`);
  }
  validateLeafRuleValue(node, path, errors);
}

/**
 * Recursively validates a declarative rule node.
 * @param {unknown} node
 * @param {string} path
 * @param {string[]} errors
 */
function validateRuleNode(node, path, errors) {
  if (!isPlainObject(node)) {
    errors.push(`${path}: rule must be an object`);
    return;
  }

  for (const branchKey of ['anyOf', 'allOf']) {
    if (Array.isArray(node[branchKey])) {
      if (node[branchKey].length === 0) {
        errors.push(`${path}.${branchKey}: must not be empty`);
      }
      node[branchKey].forEach((child, idx) =>
        validateRuleNode(child, `${path}.${branchKey}[${idx}]`, errors)
      );
      return;
    }
  }

  validateLeafRule(node, path, errors);
}

/**
 * Validates the advisory verify_notes array when present on a scheme.
 * @param {unknown} verifyNotes
 * @param {string} prefix
 * @param {string[]} errors
 */
function validateVerifyNotes(verifyNotes, prefix, errors) {
  if (verifyNotes === undefined) {
    return;
  }
  if (!Array.isArray(verifyNotes)) {
    errors.push(`${prefix}.verify_notes: must be an array`);
    return;
  }

  verifyNotes.forEach((note, nIdx) => {
    if (!isPlainObject(note)) {
      errors.push(`${prefix}.verify_notes[${nIdx}]: must be an object`);
      return;
    }
    if (typeof note.key !== 'string' || !/^[a-z0-9_]+$/.test(note.key)) {
      errors.push(
        `${prefix}.verify_notes[${nIdx}].key: must be a lowercase snake_case string`
      );
    }
    if (typeof note.text !== 'string' || !note.text.trim()) {
      errors.push(`${prefix}.verify_notes[${nIdx}].text: must be a non-empty string`);
    }
    if (note.informational !== undefined && typeof note.informational !== 'boolean') {
      errors.push(`${prefix}.verify_notes[${nIdx}].informational: must be a boolean`);
    }
  });
}

/**
 * Validates required non-empty strings and kebab-case scheme id.
 * @param {Record<string, any>} scheme
 * @param {string} prefix
 * @param {string[]} errors
 */
function validateRequiredStrings(scheme, prefix, errors) {
  for (const key of ['id', 'name', 'benefit', 'last_verified']) {
    if (typeof scheme[key] !== 'string' || !scheme[key].trim()) {
      errors.push(`${prefix}.${key}: must be a non-empty string`);
    }
  }
  if (typeof scheme.id === 'string' && !/^[a-z0-9-]+$/.test(scheme.id)) {
    errors.push(`${prefix}.id: must use lowercase kebab-case`);
  }
}

/**
 * Validates required string identifiers, scope, category, and benefit score fields.
 * @param {Record<string, any>} scheme
 * @param {string} prefix
 * @param {string[]} errors
 */
function validateSchemeMetadata(scheme, prefix, errors) {
  validateRequiredStrings(scheme, prefix, errors);
  if (!VALID_SCOPES.includes(scheme.scope)) {
    errors.push(`${prefix}.scope: must be "central" or "state"`);
  }
  if (typeof scheme.state !== 'string' || !scheme.state.trim()) {
    errors.push(`${prefix}.state: must be "all" or a state slug`);
  }
  if (!VALID_CATEGORIES.includes(scheme.category)) {
    errors.push(`${prefix}.category: invalid category "${String(scheme.category)}"`);
  }
  const score = scheme.benefit_score;
  if (typeof score !== 'number' || score < 1 || score > 100) {
    errors.push(`${prefix}.benefit_score: must be a number between 1 and 100`);
  }
}

/**
 * Validates documents, steps, URLs, and verification date fields on a scheme.
 * @param {Record<string, any>} scheme
 * @param {string} prefix
 * @param {string[]} errors
 */
function validateSchemeResources(scheme, prefix, errors) {
  if (!isNonEmptyStringArray(scheme.required_documents)) {
    errors.push(`${prefix}.required_documents: must be a non-empty string array`);
  }
  if (!isNonEmptyStringArray(scheme.application_steps)) {
    errors.push(`${prefix}.application_steps: must be a non-empty string array`);
  }
  if (!isHttpsUrl(scheme.official_url)) {
    errors.push(`${prefix}.official_url: must be a valid https:// URL`);
  }
  if (!isHttpsUrl(scheme.source_url)) {
    errors.push(`${prefix}.source_url: must be a valid https:// URL`);
  }
  const dateValid =
    ISO_DATE_RE.test(scheme.last_verified) &&
    !Number.isNaN(Date.parse(scheme.last_verified));
  if (typeof scheme.last_verified === 'string' && !dateValid) {
    errors.push(`${prefix}.last_verified: must be YYYY-MM-DD`);
  }
}

/**
 * Validates the eligibility rules block and advisory notes on a scheme.
 * @param {Record<string, any>} scheme
 * @param {string} prefix
 * @param {string[]} errors
 */
function validateEligibilityBlock(scheme, prefix, errors) {
  const rules = scheme.eligibility?.rules;
  const hasNotes = Array.isArray(scheme.verify_notes) && scheme.verify_notes.length > 0;
  if (!Array.isArray(rules)) {
    errors.push(`${prefix}.eligibility.rules: must be an array`);
  } else if (rules.length === 0 && !hasNotes) {
    errors.push(
      `${prefix}.eligibility.rules: must contain at least one rule or verify_notes`
    );
  } else {
    rules.forEach((rule, rIdx) =>
      validateRuleNode(rule, `${prefix}.eligibility.rules[${rIdx}]`, errors)
    );
  }
  validateVerifyNotes(scheme.verify_notes, prefix, errors);
}

/**
 * Validates a single scheme object and returns any schema violation messages.
 * @param {unknown} scheme
 * @param {number} index
 * @returns {string[]}
 */
export function validateScheme(scheme, index) {
  const prefix = `schemes[${index}]`;
  if (!isPlainObject(scheme)) {
    return [`${prefix}: scheme must be an object`];
  }

  const errors = [];
  validateSchemeMetadata(scheme, prefix, errors);
  validateEligibilityBlock(scheme, prefix, errors);
  validateSchemeResources(scheme, prefix, errors);
  return errors;
}

/**
 * Validates the complete schemes dataset.
 * @param {unknown} data
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSchemesDataset(data) {
  if (!Array.isArray(data)) {
    return { valid: false, errors: ['Dataset root must be an array'] };
  }

  const errors = [];
  if (data.length < 15) {
    errors.push(`Expected at least 15 schemes, found ${data.length}`);
  }

  const seenIds = new Set();
  data.forEach((scheme, idx) => {
    errors.push(...validateScheme(scheme, idx));
    if (scheme && typeof scheme.id === 'string') {
      if (seenIds.has(scheme.id)) {
        errors.push(`Duplicate scheme id: "${scheme.id}"`);
      }
      seenIds.add(scheme.id);
    }
  });

  return { valid: errors.length === 0, errors };
}
