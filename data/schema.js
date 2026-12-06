/**
 * @fileoverview Schema validator for data/schemes.json.
 */

import { PROFILE_FIELDS } from '../engine/validator.js';

export const VALID_SCOPES = Object.freeze(['central', 'state']);
export const VALID_OPERATORS = Object.freeze([
  'eq',
  'neq',
  'in',
  'gte',
  'lte',
  'gt',
  'lt',
]);
export const VALID_CERTAINTIES = Object.freeze(['strict', 'maybe']);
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
 * Checks whether a string is a valid https URL.
 * @param {unknown} value
 * @returns {boolean}
 */
function isHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Checks whether a string is a valid non-empty array of strings.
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
 * Recursively validates a declarative rule node.
 * @param {unknown} node
 * @param {string} path
 * @param {string[]} errors
 */
function validateRuleNode(node, path, errors) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    errors.push(`${path}: rule must be an object`);
    return;
  }

  if (Array.isArray(node.anyOf)) {
    if (node.anyOf.length === 0) {
      errors.push(`${path}.anyOf: must not be empty`);
    }
    node.anyOf.forEach((child, idx) =>
      validateRuleNode(child, `${path}.anyOf[${idx}]`, errors)
    );
    return;
  }

  if (Array.isArray(node.allOf)) {
    if (node.allOf.length === 0) {
      errors.push(`${path}.allOf: must not be empty`);
    }
    node.allOf.forEach((child, idx) =>
      validateRuleNode(child, `${path}.allOf[${idx}]`, errors)
    );
    return;
  }

  if (!PROFILE_FIELDS.includes(node.field)) {
    errors.push(`${path}.field: unknown field "${String(node.field)}"`);
  }
  if (typeof node.key !== 'string' || !/^[a-z0-9_]+$/.test(node.key)) {
    errors.push(`${path}.key: must be a lowercase snake_case string`);
  }
  if (!VALID_OPERATORS.includes(node.op)) {
    errors.push(`${path}.op: invalid operator "${String(node.op)}"`);
  }
  if (node.value === undefined) {
    errors.push(`${path}.value: missing rule value`);
  }
  if (node.op === 'in' && !Array.isArray(node.value)) {
    errors.push(`${path}.value: "in" operator requires an array`);
  }
  if (['gte', 'lte', 'gt', 'lt'].includes(node.op) && typeof node.value !== 'number') {
    errors.push(`${path}.value: numeric operator requires a number`);
  }
  if (node.certainty !== undefined && !VALID_CERTAINTIES.includes(node.certainty)) {
    errors.push(`${path}.certainty: must be "strict" or "maybe"`);
  }
  if (node.certainty === 'maybe' && typeof node.reason !== 'string') {
    errors.push(`${path}.reason: uncertain ("maybe") rules require a reason`);
  }
}

/**
 * Validates a single scheme object and returns any schema violation messages.
 * @param {unknown} scheme
 * @param {number} index
 * @returns {string[]}
 */
export function validateScheme(scheme, index) {
  const errors = [];
  const prefix = `schemes[${index}]`;

  if (!scheme || typeof scheme !== 'object' || Array.isArray(scheme)) {
    return [`${prefix}: scheme must be an object`];
  }

  const requiredStrings = ['id', 'name', 'benefit', 'last_verified'];
  for (const key of requiredStrings) {
    if (typeof scheme[key] !== 'string' || !scheme[key].trim()) {
      errors.push(`${prefix}.${key}: must be a non-empty string`);
    }
  }

  if (typeof scheme.id === 'string' && !/^[a-z0-9-]+$/.test(scheme.id)) {
    errors.push(`${prefix}.id: must use lowercase kebab-case`);
  }

  if (!VALID_SCOPES.includes(scheme.scope)) {
    errors.push(`${prefix}.scope: must be "central" or "state"`);
  }
  if (typeof scheme.state !== 'string' || !scheme.state.trim()) {
    errors.push(`${prefix}.state: must be "all" or a state slug`);
  }
  if (!VALID_CATEGORIES.includes(scheme.category)) {
    errors.push(`${prefix}.category: invalid category "${String(scheme.category)}"`);
  }
  if (
    typeof scheme.benefit_score !== 'number' ||
    scheme.benefit_score < 1 ||
    scheme.benefit_score > 100
  ) {
    errors.push(`${prefix}.benefit_score: must be a number between 1 and 100`);
  }

  if (!scheme.eligibility || !Array.isArray(scheme.eligibility.rules)) {
    errors.push(`${prefix}.eligibility.rules: must be an array`);
  } else if (
    scheme.eligibility.rules.length === 0 &&
    (!Array.isArray(scheme.verify_notes) || scheme.verify_notes.length === 0)
  ) {
    errors.push(
      `${prefix}.eligibility.rules: must contain at least one rule or verify_notes`
    );
  } else {
    scheme.eligibility.rules.forEach((rule, rIdx) =>
      validateRuleNode(rule, `${prefix}.eligibility.rules[${rIdx}]`, errors)
    );
  }

  if (scheme.verify_notes !== undefined) {
    if (!Array.isArray(scheme.verify_notes)) {
      errors.push(`${prefix}.verify_notes: must be an array`);
    } else {
      scheme.verify_notes.forEach((note, nIdx) => {
        if (!note || typeof note !== 'object' || Array.isArray(note)) {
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
        if (note.informational !== undefined && typeof note.informational !== 'boolean') {
          errors.push(`${prefix}.verify_notes[${nIdx}].informational: must be a boolean`);
        }
      });
    }
  }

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
  if (
    typeof scheme.last_verified === 'string' &&
    (!ISO_DATE_RE.test(scheme.last_verified) ||
      Number.isNaN(Date.parse(scheme.last_verified)))
  ) {
    errors.push(`${prefix}.last_verified: must be YYYY-MM-DD`);
  }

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
    const schemeErrors = validateScheme(scheme, idx);
    errors.push(...schemeErrors);
    if (scheme && typeof scheme.id === 'string') {
      if (seenIds.has(scheme.id)) {
        errors.push(`Duplicate scheme id: "${scheme.id}"`);
      }
      seenIds.add(scheme.id);
    }
  });

  return { valid: errors.length === 0, errors };
}
