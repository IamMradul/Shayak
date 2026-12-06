/**
 * @fileoverview Pure input validation and sanitization for citizen profile data.
 */

export const VALID_GENDERS = Object.freeze(['female', 'male', 'other']);

export const VALID_OCCUPATIONS = Object.freeze([
  'farmer',
  'street_vendor',
  'artisan',
  'daily_wage',
  'salaried',
  'self_employed',
  'unemployed',
  'homemaker',
  'retired',
]);

export const VALID_SOCIAL_CATEGORIES = Object.freeze([
  'general',
  'obc',
  'sc',
  'st',
  'ews',
]);

export const VALID_STATES = Object.freeze([
  'andhra_pradesh',
  'arunachal_pradesh',
  'assam',
  'bihar',
  'chhattisgarh',
  'goa',
  'gujarat',
  'haryana',
  'himachal_pradesh',
  'jharkhand',
  'karnataka',
  'kerala',
  'madhya_pradesh',
  'maharashtra',
  'manipur',
  'meghalaya',
  'mizoram',
  'nagaland',
  'odisha',
  'punjab',
  'rajasthan',
  'sikkim',
  'tamil_nadu',
  'telangana',
  'tripura',
  'uttar_pradesh',
  'uttarakhand',
  'west_bengal',
  'andaman_and_nicobar',
  'chandigarh',
  'dadra_nagar_haveli_daman_diu',
  'delhi',
  'jammu_and_kashmir',
  'ladakh',
  'lakshadweep',
  'puducherry',
]);

export const PROFILE_FIELDS = Object.freeze([
  'age',
  'gender',
  'state',
  'occupation',
  'annual_income',
  'social_category',
  'disability_status',
  'student_status',
]);

const MAX_AGE = 120;
const MAX_INCOME = 1_000_000_000;

/**
 * Checks whether a value represents an intentionally omitted / blank input.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isBlank(value) {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  );
}

/**
 * Validates and normalizes an age value.
 * @param {unknown} rawValue
 * @returns {{ valid: boolean, value: number|null, errorCode: string|null }}
 */
export function validateAge(rawValue) {
  if (isBlank(rawValue)) {
    return { valid: true, value: null, errorCode: null };
  }
  if (typeof rawValue === 'boolean') {
    return { valid: false, value: null, errorCode: 'validation.age.invalid' };
  }
  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { valid: false, value: null, errorCode: 'validation.age.invalid' };
  }
  if (num < 0 || num > MAX_AGE) {
    return { valid: false, value: null, errorCode: 'validation.age.range' };
  }
  return { valid: true, value: num, errorCode: null };
}

/**
 * Validates and normalizes an annual income value (in INR).
 * @param {unknown} rawValue
 * @returns {{ valid: boolean, value: number|null, errorCode: string|null }}
 */
export function validateAnnualIncome(rawValue) {
  if (isBlank(rawValue)) {
    return { valid: true, value: null, errorCode: null };
  }
  if (typeof rawValue === 'boolean') {
    return { valid: false, value: null, errorCode: 'validation.income.invalid' };
  }
  const cleaned =
    typeof rawValue === 'string' ? rawValue.replace(/,/g, '').trim() : rawValue;
  const num = typeof cleaned === 'number' ? cleaned : Number(cleaned);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null, errorCode: 'validation.income.invalid' };
  }
  if (num < 0 || num > MAX_INCOME) {
    return { valid: false, value: null, errorCode: 'validation.income.range' };
  }
  return { valid: true, value: Math.round(num), errorCode: null };
}

/**
 * Validates a string value against an allowed enum list.
 * @param {unknown} rawValue
 * @param {readonly string[]} allowedValues
 * @param {string} errorCode
 * @returns {{ valid: boolean, value: string|null, errorCode: string|null }}
 */
export function validateEnum(rawValue, allowedValues, errorCode) {
  if (isBlank(rawValue)) {
    return { valid: true, value: null, errorCode: null };
  }
  if (typeof rawValue !== 'string') {
    return { valid: false, value: null, errorCode };
  }
  const normalized = rawValue.trim().toLowerCase();
  if (!allowedValues.includes(normalized)) {
    return { valid: false, value: null, errorCode };
  }
  return { valid: true, value: normalized, errorCode: null };
}

/**
 * Validates a boolean flag (accepts true/false or "true"/"false"/"yes"/"no").
 * @param {unknown} rawValue
 * @param {string} errorCode
 * @returns {{ valid: boolean, value: boolean|null, errorCode: string|null }}
 */
export function validateBoolean(rawValue, errorCode) {
  if (isBlank(rawValue)) {
    return { valid: true, value: null, errorCode: null };
  }
  if (typeof rawValue === 'boolean') {
    return { valid: true, value: rawValue, errorCode: null };
  }
  if (typeof rawValue === 'string') {
    const normalized = rawValue.trim().toLowerCase();
    if (normalized === 'true' || normalized === 'yes') {
      return { valid: true, value: true, errorCode: null };
    }
    if (normalized === 'false' || normalized === 'no') {
      return { valid: true, value: false, errorCode: null };
    }
  }
  return { valid: false, value: null, errorCode };
}

/**
 * Validates a single named profile field.
 * @param {string} field
 * @param {unknown} rawValue
 * @returns {{ valid: boolean, value: unknown, errorCode: string|null }}
 */
export function validateField(field, rawValue) {
  switch (field) {
    case 'age':
      return validateAge(rawValue);
    case 'annual_income':
      return validateAnnualIncome(rawValue);
    case 'gender':
      return validateEnum(rawValue, VALID_GENDERS, 'validation.gender.invalid');
    case 'state':
      return validateEnum(rawValue, VALID_STATES, 'validation.state.invalid');
    case 'occupation':
      return validateEnum(rawValue, VALID_OCCUPATIONS, 'validation.occupation.invalid');
    case 'social_category':
      return validateEnum(
        rawValue,
        VALID_SOCIAL_CATEGORIES,
        'validation.social_category.invalid'
      );
    case 'disability_status':
      return validateBoolean(rawValue, 'validation.disability_status.invalid');
    case 'student_status':
      return validateBoolean(rawValue, 'validation.student_status.invalid');
    default:
      return { valid: false, value: null, errorCode: 'validation.field.unknown' };
  }
}

/**
 * Validates and normalizes an entire citizen profile object.
 * @param {Record<string, unknown>} rawProfile
 * @returns {{ valid: boolean, profile: Record<string, unknown>, errors: Record<string, string> }}
 */
export function validateProfile(rawProfile) {
  if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile)) {
    return {
      valid: false,
      profile: {},
      errors: { _root: 'validation.profile.invalid' },
    };
  }

  const profile = {};
  const errors = {};

  for (const field of PROFILE_FIELDS) {
    const result = validateField(field, rawProfile[field]);
    if (!result.valid) {
      errors[field] = result.errorCode;
    } else {
      profile[field] = result.value;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    profile,
    errors,
  };
}
