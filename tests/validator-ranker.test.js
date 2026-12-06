import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SCOPES, STATUS } from '../engine/constants.js';
import { evaluateAllSchemes } from '../engine/evaluator.js';
import { answerQuestionFromSchemes } from '../engine/qa.js';
import { filterResults, rankResults } from '../engine/ranker.js';
import {
  validateAge,
  validateAnnualIncome,
  validateField,
  validateProfile,
} from '../engine/validator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemes = JSON.parse(
  readFileSync(resolve(__dirname, '../data/schemes.json'), 'utf8')
);

test('rejects invalid ages and normalizes valid age inputs', () => {
  for (const bad of [-1, -25, 121, 24.5, 'abc', true]) {
    assert.equal(validateAge(bad).valid, false);
  }
  assert.deepEqual(validateAge(0), { valid: true, value: 0, errorCode: null });
  assert.deepEqual(validateAge('65'), { valid: true, value: 65, errorCode: null });
  assert.deepEqual(validateAge(''), { valid: true, value: null, errorCode: null });
});

test('rejects non-numeric/negative income and normalizes comma-separated income', () => {
  for (const bad of ['not-a-number', -1, -50000, Number.NaN, false]) {
    assert.equal(validateAnnualIncome(bad).valid, false);
  }
  assert.deepEqual(validateAnnualIncome('60,000'), {
    valid: true,
    value: 60000,
    errorCode: null,
  });
  assert.deepEqual(validateAnnualIncome(0), { valid: true, value: 0, errorCode: null });
});

test('validates enums, booleans, unknown fields, and normalizes complete profiles', () => {
  assert.equal(validateField('state', 'atlantis').valid, false);
  assert.equal(validateField('state', 123).valid, false);
  assert.equal(validateField('state', 'punjab').valid, true);
  assert.equal(validateField('occupation', 'astronaut').valid, false);
  assert.equal(validateField('social_category', 'vip').valid, false);
  assert.equal(validateField('disability_status', 'yes').value, true);
  assert.equal(validateField('disability_status', 'no').value, false);
  assert.equal(validateField('disability_status', 99).valid, false);
  assert.equal(validateField('unknown_field', 'abc').valid, false);

  const res = validateProfile({
    age: ' 30 ',
    gender: 'Female',
    state: 'Punjab',
    occupation: 'farmer',
    annual_income: '45,000',
    social_category: 'SC',
    disability_status: 'no',
    student_status: false,
  });
  assert.equal(res.valid, true);
  assert.deepEqual(res.profile, {
    age: 30,
    gender: 'female',
    state: 'punjab',
    occupation: 'farmer',
    annual_income: 45000,
    social_category: 'sc',
    disability_status: false,
    student_status: false,
  });
});

test('ranks results by status (eligible > maybe > not_eligible), state match, and benefit', () => {
  const evaluated = evaluateAllSchemes(schemes, {
    age: 22,
    gender: 'female',
    state: 'punjab',
    occupation: 'artisan',
    annual_income: 30000,
    social_category: 'sc',
    disability_status: false,
    student_status: true,
  });

  const ranked = rankResults(evaluated.results, 'punjab');
  const statuses = ranked.map((r) => r.status);
  const firstMaybe = statuses.indexOf(STATUS.MAYBE);
  const firstNot = statuses.indexOf(STATUS.NOT_ELIGIBLE);
  assert.ok(firstMaybe > 0 && firstNot > firstMaybe);

  const eligibleItems = ranked.slice(0, firstMaybe);
  const firstCentralIdx = eligibleItems.findIndex(
    (r) => r.scheme.scope === SCOPES.CENTRAL
  );
  const lastPunjabIdx = eligibleItems.findLastIndex((r) => r.scheme.state === 'punjab');
  assert.ok(lastPunjabIdx < firstCentralIdx);
});

test('filters ranked results and orders ties deterministically', () => {
  const evaluated = evaluateAllSchemes(schemes, {
    age: 65,
    gender: 'male',
    state: 'punjab',
    occupation: 'retired',
    annual_income: 50000,
    social_category: 'general',
    disability_status: false,
    student_status: false,
  });
  const filtered = filterResults(rankResults(evaluated.results, 'punjab'), {
    status: STATUS.MAYBE,
    scope: SCOPES.STATE,
    category: 'pension',
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].scheme.id, 'punjab-old-age-pension');
  assert.deepEqual(filterResults([]), []);

  const tied = ['z', 'a', 'm'].map((id) => ({
    status: STATUS.ELIGIBLE,
    scheme: {
      id,
      name: `${id.toUpperCase()} Scheme`,
      scope: SCOPES.CENTRAL,
      state: 'all',
      benefit_score: 80,
    },
  }));
  assert.deepEqual(
    rankResults(tied, 'delhi').map((r) => r.scheme.id),
    ['a', 'm', 'z']
  );
  assert.deepEqual(
    rankResults(tied.slice().reverse(), 'delhi').map((r) => r.scheme.id),
    ['a', 'm', 'z']
  );
});

test('grounds keyword Q&A responses in schemes.json and handles edge queries cleanly', () => {
  assert.match(
    answerQuestionFromSchemes(null, schemes).answer,
    /Please ask about a specific scheme name/i
  );
  assert.match(
    answerQuestionFromSchemes('is the', schemes).answer,
    /Please ask about a specific scheme name/i
  );
  assert.match(
    answerQuestionFromSchemes('zzzzquantumfoo', schemes).answer,
    /could not find an answer/i
  );
  assert.match(
    answerQuestionFromSchemes('How to apply for PM-KISAN?', schemes).answer,
    /pmkisan|Aadhaar/i
  );
  const docsReply = answerQuestionFromSchemes(
    'What documents are needed for PM-KISAN?',
    schemes
  );
  assert.match(docsReply.answer, /Aadhaar Card/i);
  assert.ok(docsReply.matchedSchemes.some((m) => m.id === 'pm-kisan'));
});
