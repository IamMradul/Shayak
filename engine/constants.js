/**
 * @fileoverview Shared eligibility status, operator, scope, certainty, and field label constants.
 */

export const STATUS = Object.freeze({
  ELIGIBLE: 'eligible',
  MAYBE: 'maybe',
  NOT_ELIGIBLE: 'not_eligible',
});

export const OUTCOME = Object.freeze({
  MATCHED: 'matched',
  UNMET: 'unmet',
  UNCERTAIN: 'uncertain',
  MISSING: 'missing',
});

export const OPERATORS = Object.freeze({
  EQ: 'eq',
  NEQ: 'neq',
  IN: 'in',
  GTE: 'gte',
  LTE: 'lte',
  GT: 'gt',
  LT: 'lt',
});

export const SCOPES = Object.freeze({
  CENTRAL: 'central',
  STATE: 'state',
});

export const CERTAINTIES = Object.freeze({
  STRICT: 'strict',
  MAYBE: 'maybe',
});

export const FILTER_ALL = 'all';

export const FIELD_LABELS = Object.freeze({
  age: 'age',
  gender: 'gender',
  state: 'state',
  occupation: 'occupation',
  annual_income: 'annual income',
  social_category: 'social category',
  disability_status: 'disability status',
  student_status: 'student status',
});
