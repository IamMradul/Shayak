import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateAge,
  validateAnnualIncome,
  validateField,
  validateProfile,
} from '../engine/validator.js';
import { evaluateScheme, evaluateAllSchemes } from '../engine/evaluator.js';
import { answerQuestionFromSchemes } from '../engine/qa.js';
import { rankResults, filterResults } from '../engine/ranker.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemes = JSON.parse(
  readFileSync(resolve(__dirname, '../data/schemes.json'), 'utf8')
);
const byId = Object.fromEntries(schemes.map((s) => [s.id, s]));

describe('Input validator', () => {
  it('rejects negative, fractional, non-numeric, and out-of-range ages', () => {
    assert.equal(validateAge(-1).valid, false);
    assert.equal(validateAge(-25).valid, false);
    assert.equal(validateAge(121).valid, false);
    assert.equal(validateAge(24.5).valid, false);
    assert.equal(validateAge('abc').valid, false);
    assert.equal(validateAge(true).valid, false);

    assert.deepEqual(validateAge(0), { valid: true, value: 0, errorCode: null });
    assert.deepEqual(validateAge('65'), { valid: true, value: 65, errorCode: null });
    assert.deepEqual(validateAge(''), { valid: true, value: null, errorCode: null });
  });

  it('rejects non-numeric and negative annual income', () => {
    assert.equal(validateAnnualIncome('not-a-number').valid, false);
    assert.equal(validateAnnualIncome(-1).valid, false);
    assert.equal(validateAnnualIncome(-50000).valid, false);
    assert.equal(validateAnnualIncome(Number.NaN).valid, false);
    assert.equal(validateAnnualIncome(false).valid, false);

    assert.deepEqual(validateAnnualIncome('60,000'), {
      valid: true,
      value: 60000,
      errorCode: null,
    });
    assert.deepEqual(validateAnnualIncome(0), {
      valid: true,
      value: 0,
      errorCode: null,
    });
  });

  it('rejects unknown state, gender, occupation, category, and booleans', () => {
    assert.equal(validateField('state', 'atlantis').valid, false);
    assert.equal(validateField('state', 'punjab').valid, true);
    assert.equal(validateField('gender', 'unknown_val').valid, false);
    assert.equal(validateField('occupation', 'astronaut').valid, false);
    assert.equal(validateField('social_category', 'vip').valid, false);
    assert.equal(validateField('disability_status', 'maybe').valid, false);
    assert.equal(validateField('student_status', 123).valid, false);
  });

  it('validates and normalizes a complete profile', () => {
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
});

describe('Eligibility evaluator boundary and edge cases', () => {
  it('enforces exact age boundaries on Atal Pension Yojana (18 to 40)', () => {
    assert.equal(
      evaluateScheme(byId['atal-pension-yojana'], { age: 17 }).status,
      'not_eligible'
    );
    assert.equal(
      evaluateScheme(byId['atal-pension-yojana'], { age: 18 }).status,
      'eligible'
    );
    assert.equal(
      evaluateScheme(byId['atal-pension-yojana'], { age: 40 }).status,
      'eligible'
    );
    assert.equal(
      evaluateScheme(byId['atal-pension-yojana'], { age: 41 }).status,
      'not_eligible'
    );
  });

  it('enforces strict under-10 age limit on Sukanya Samriddhi Yojana', () => {
    assert.equal(
      evaluateScheme(byId['sukanya-samriddhi'], { gender: 'female', age: 9 }).status,
      'eligible'
    );
    assert.equal(
      evaluateScheme(byId['sukanya-samriddhi'], { gender: 'female', age: 10 }).status,
      'not_eligible'
    );
  });

  it('handles gender-specific age boundaries for Punjab Old Age Pension (58F / 65M)', () => {
    const base = { state: 'punjab', annual_income: 60000 };
    assert.equal(
      evaluateScheme(byId['punjab-old-age-pension'], {
        ...base,
        gender: 'female',
        age: 57,
      }).status,
      'not_eligible'
    );
    const f58 = evaluateScheme(byId['punjab-old-age-pension'], {
      ...base,
      gender: 'female',
      age: 58,
    });
    assert.equal(f58.status, 'maybe');
    assert.ok(f58.matchedRules.includes('age 58 or older (women)'));

    assert.equal(
      evaluateScheme(byId['punjab-old-age-pension'], { ...base, gender: 'male', age: 64 })
        .status,
      'not_eligible'
    );
    const m65 = evaluateScheme(byId['punjab-old-age-pension'], {
      ...base,
      gender: 'male',
      age: 65,
    });
    assert.equal(m65.status, 'maybe');
    assert.ok(m65.matchedRules.includes('age 65 or older (men)'));
  });

  it('enforces exact income boundaries on Punjab schemes', () => {
    const oap60k = evaluateScheme(byId['punjab-old-age-pension'], {
      state: 'punjab',
      gender: 'female',
      age: 60,
      annual_income: 60000,
    });
    assert.equal(oap60k.status, 'maybe');
    assert.ok(oap60k.matchedRules.includes('annual income Rs. 60,000 or less'));

    assert.equal(
      evaluateScheme(byId['punjab-old-age-pension'], {
        state: 'punjab',
        gender: 'female',
        age: 60,
        annual_income: 60001,
      }).status,
      'not_eligible'
    );

    assert.equal(
      evaluateScheme(byId['punjab-ashirwad'], {
        state: 'punjab',
        gender: 'female',
        age: 21,
        annual_income: 32790,
        social_category: 'sc',
      }).status,
      'eligible'
    );
    assert.equal(
      evaluateScheme(byId['punjab-ashirwad'], {
        state: 'punjab',
        gender: 'female',
        age: 21,
        annual_income: 32791,
        social_category: 'sc',
      }).status,
      'not_eligible'
    );

    assert.equal(
      evaluateScheme(byId['punjab-post-matric-sc'], {
        state: 'punjab',
        student_status: true,
        social_category: 'sc',
        annual_income: 250000,
      }).status,
      'eligible'
    );
    assert.equal(
      evaluateScheme(byId['punjab-post-matric-sc'], {
        state: 'punjab',
        student_status: true,
        social_category: 'sc',
        annual_income: 250001,
      }).status,
      'not_eligible'
    );
  });

  it('marks schemes "maybe" when required fields are missing and names what is needed', () => {
    const res = evaluateScheme(byId['punjab-disability-pension'], {
      state: 'punjab',
      disability_status: true,
      age: 30,
      annual_income: null,
    });
    assert.equal(res.status, 'maybe');
    assert.deepEqual(res.missingFields, ['annual_income']);
    assert.match(res.explanation, /annual income/i);
  });

  it('marks schemes "maybe" when a certainty "maybe" rule applies, and "eligible" when strict branch passes', () => {
    const generalAshirwad = evaluateScheme(byId['punjab-ashirwad'], {
      state: 'punjab',
      gender: 'female',
      age: 22,
      annual_income: 30000,
      social_category: 'general',
    });
    assert.equal(generalAshirwad.status, 'maybe');
    assert.ok(generalAshirwad.uncertainRules.length > 0);

    const scAshirwad = evaluateScheme(byId['punjab-ashirwad'], {
      state: 'punjab',
      gender: 'female',
      age: 22,
      annual_income: 30000,
      social_category: 'sc',
    });
    assert.equal(scAshirwad.status, 'eligible');
  });

  it('marks schemes "not_eligible" when a certainty "maybe" rule fails its base condition', () => {
    const underAgeOther = evaluateScheme(byId['punjab-old-age-pension'], {
      state: 'punjab',
      gender: 'other',
      age: 50,
      annual_income: 40000,
    });
    assert.equal(underAgeOther.status, 'not_eligible');

    const nonArtisan = evaluateScheme(byId['pm-vishwakarma'], {
      age: 30,
      occupation: 'farmer',
    });
    assert.equal(nonArtisan.status, 'not_eligible');
  });

  it('returns "maybe" for unresolved verify_notes and "eligible" when notes are informational only', () => {
    const farmerHighIncome = evaluateScheme(byId['pm-kisan'], {
      age: 45,
      occupation: 'farmer',
      annual_income: 800000,
    });
    assert.equal(farmerHighIncome.status, 'maybe');
    assert.ok(farmerHighIncome.verifyNotes.length > 0);
    assert.match(farmerHighIncome.explanation, /Needs official verification/i);

    const nonFarmer = evaluateScheme(byId['pm-kisan'], {
      age: 45,
      occupation: 'salaried',
      annual_income: 100000,
    });
    assert.equal(nonFarmer.status, 'not_eligible');
    assert.ok(nonFarmer.verifyNotes.length > 0);

    const pmjayUnder70 = evaluateScheme(byId['ayushman-bharat-pmjay'], {
      age: 35,
      annual_income: 500000,
    });
    assert.equal(pmjayUnder70.status, 'maybe');
    assert.ok(pmjayUnder70.verifyNotes.length > 0);

    const apy = evaluateScheme(byId['atal-pension-yojana'], {
      age: 25,
    });
    assert.equal(apy.status, 'eligible');
    assert.ok(apy.verifyNotes.some((n) => n.informational === true));
  });

  it('rejects invalid profiles in evaluateAllSchemes and handles multiple matches cleanly', () => {
    const bad = evaluateAllSchemes(schemes, { age: -5 });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.age);

    const multi = evaluateAllSchemes(schemes, {
      age: 22,
      gender: 'female',
      state: 'punjab',
      occupation: 'artisan',
      annual_income: 30000,
      social_category: 'sc',
      disability_status: false,
      student_status: true,
    });

    assert.equal(multi.valid, true);
    const eligibleIds = multi.results
      .filter((r) => r.status === 'eligible')
      .map((r) => r.scheme.id);

    assert.ok(eligibleIds.includes('atal-pension-yojana'));
    assert.ok(eligibleIds.includes('pmsby'));
    assert.ok(eligibleIds.includes('punjab-ashirwad'));
    assert.ok(eligibleIds.includes('punjab-post-matric-sc'));
    const vishwakarma = multi.results.find((r) => r.scheme.id === 'pm-vishwakarma');
    assert.equal(vishwakarma.status, 'maybe');
  });

  it('never mutates its input profile object', () => {
    const frozenProfile = Object.freeze({
      age: 28,
      gender: 'female',
      state: 'punjab',
      occupation: 'farmer',
      annual_income: 40000,
      social_category: 'sc',
      disability_status: false,
      student_status: false,
    });
    const snapshot = JSON.stringify(frozenProfile);
    const out = evaluateAllSchemes(schemes, frozenProfile);
    assert.equal(out.valid, true);
    assert.equal(JSON.stringify(frozenProfile), snapshot);
  });
});

describe('Ranker and filter helpers', () => {
  it('orders results by status (eligible > maybe > not_eligible), state relevance, and benefit_score', () => {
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
    const firstMaybe = statuses.indexOf('maybe');
    const firstNotEligible = statuses.indexOf('not_eligible');

    assert.ok(firstMaybe > 0);
    assert.ok(firstNotEligible > firstMaybe);
    assert.equal(
      statuses.slice(0, firstMaybe).every((s) => s === 'eligible'),
      true
    );
    assert.equal(
      statuses.slice(firstMaybe, firstNotEligible).every((s) => s === 'maybe'),
      true
    );
    assert.equal(
      statuses.slice(firstNotEligible).every((s) => s === 'not_eligible'),
      true
    );

    const eligibleItems = ranked.slice(0, firstMaybe);
    const firstCentralEligibleIdx = eligibleItems.findIndex(
      (r) => r.scheme.scope === 'central'
    );
    const lastPunjabEligibleIdx = eligibleItems.findLastIndex(
      (r) => r.scheme.state === 'punjab'
    );
    assert.ok(
      lastPunjabEligibleIdx < firstCentralEligibleIdx,
      'State schemes matching user state should rank before central schemes within same status'
    );
  });

  it('filters results by status, scope, and category', () => {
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

    const ranked = rankResults(evaluated.results, 'punjab');
    const filtered = filterResults(ranked, {
      status: 'maybe',
      scope: 'state',
      category: 'pension',
    });

    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].scheme.id, 'punjab-old-age-pension');
  });

  it('produces stable and deterministic ordering for equal scores', () => {
    const tied = [
      {
        status: 'eligible',
        scheme: {
          id: 'z',
          name: 'Zeta Scheme',
          scope: 'central',
          state: 'all',
          benefit_score: 80,
        },
      },
      {
        status: 'eligible',
        scheme: {
          id: 'a',
          name: 'Alpha Scheme',
          scope: 'central',
          state: 'all',
          benefit_score: 80,
        },
      },
      {
        status: 'eligible',
        scheme: {
          id: 'm',
          name: 'Mid Scheme',
          scope: 'central',
          state: 'all',
          benefit_score: 80,
        },
      },
    ];
    const run1 = rankResults(tied, 'delhi').map((r) => r.scheme.id);
    const run2 = rankResults(tied.slice().reverse(), 'delhi').map((r) => r.scheme.id);
    assert.deepEqual(run1, ['a', 'm', 'z']);
    assert.deepEqual(run2, ['a', 'm', 'z']);
  });

  it('evaluates additional rule operators, open rules, validator flags, and Q&A fallbacks', () => {
    const customScheme = {
      id: 'custom-op-test',
      name: 'Custom Op Scheme',
      scope: 'central',
      state: 'all',
      benefit_score: 50,
      eligibility: {
        rules: [
          { field: 'state', op: 'neq', value: 'goa' },
          { field: 'age', op: 'gt', value: 17 },
          { field: 'annual_income', op: 'lt', value: 100000 },
        ],
      },
    };
    const okRes = evaluateScheme(customScheme, {
      state: 'punjab',
      age: 30,
      annual_income: 50000,
    });
    assert.equal(okRes.status, 'eligible');

    const badOpScheme = {
      ...customScheme,
      eligibility: { rules: [{ field: 'age', op: 'unknown_op', value: 10 }] },
    };
    assert.equal(evaluateScheme(badOpScheme, { age: 30 }).status, 'not_eligible');

    const openScheme = { id: 'open-scheme', name: 'Open', eligibility: { rules: [] } };
    const openRes = evaluateScheme(openScheme, {});
    assert.equal(openRes.status, 'eligible');
    assert.equal(openRes.explanationMessages[0].key, 'explanation.eligible_open');

    assert.equal(validateField('state', 123).valid, false);
    assert.equal(validateField('disability_status', 'yes').value, true);
    assert.equal(validateField('disability_status', 'no').value, false);
    assert.equal(validateField('disability_status', 99).valid, false);
    assert.equal(validateField('unknown_field', 'abc').valid, false);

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
    assert.deepEqual(filterResults([]), []);
  });
});
