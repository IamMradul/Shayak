import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { STATUS } from '../engine/constants.js';
import { evaluateAllSchemes, evaluateScheme } from '../engine/evaluator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemes = JSON.parse(
  readFileSync(resolve(__dirname, '../data/schemes.json'), 'utf8')
);
const byId = Object.fromEntries(schemes.map((s) => [s.id, s]));

test('enforces exact age boundaries on Atal Pension Yojana and Sukanya Samriddhi', () => {
  assert.equal(
    evaluateScheme(byId['atal-pension-yojana'], { age: 17 }).status,
    STATUS.NOT_ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['atal-pension-yojana'], { age: 18 }).status,
    STATUS.ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['atal-pension-yojana'], { age: 40 }).status,
    STATUS.ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['atal-pension-yojana'], { age: 41 }).status,
    STATUS.NOT_ELIGIBLE
  );

  assert.equal(
    evaluateScheme(byId['sukanya-samriddhi'], { gender: 'female', age: 9 }).status,
    STATUS.ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['sukanya-samriddhi'], { gender: 'female', age: 10 }).status,
    STATUS.NOT_ELIGIBLE
  );
});

test('handles gender-specific age boundaries for Punjab Old Age Pension (58F / 65M)', () => {
  const base = { state: 'punjab', annual_income: 60000 };
  assert.equal(
    evaluateScheme(byId['punjab-old-age-pension'], { ...base, gender: 'female', age: 57 })
      .status,
    STATUS.NOT_ELIGIBLE
  );
  const f58 = evaluateScheme(byId['punjab-old-age-pension'], {
    ...base,
    gender: 'female',
    age: 58,
  });
  assert.equal(f58.status, STATUS.MAYBE);
  assert.ok(f58.matchedRules.includes('age 58 or older (women)'));

  assert.equal(
    evaluateScheme(byId['punjab-old-age-pension'], { ...base, gender: 'male', age: 64 })
      .status,
    STATUS.NOT_ELIGIBLE
  );
  const m65 = evaluateScheme(byId['punjab-old-age-pension'], {
    ...base,
    gender: 'male',
    age: 65,
  });
  assert.equal(m65.status, STATUS.MAYBE);
  assert.ok(m65.matchedRules.includes('age 65 or older (men)'));
});

test('enforces exact income boundaries on Punjab schemes', () => {
  const oap60k = evaluateScheme(byId['punjab-old-age-pension'], {
    state: 'punjab',
    gender: 'female',
    age: 60,
    annual_income: 60000,
  });
  assert.equal(oap60k.status, STATUS.MAYBE);
  assert.ok(oap60k.matchedRules.includes('annual income Rs. 60,000 or less'));
  assert.equal(
    evaluateScheme(byId['punjab-old-age-pension'], {
      state: 'punjab',
      gender: 'female',
      age: 60,
      annual_income: 60001,
    }).status,
    STATUS.NOT_ELIGIBLE
  );

  assert.equal(
    evaluateScheme(byId['punjab-ashirwad'], {
      state: 'punjab',
      gender: 'female',
      age: 21,
      annual_income: 32790,
      social_category: 'sc',
    }).status,
    STATUS.ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['punjab-ashirwad'], {
      state: 'punjab',
      gender: 'female',
      age: 21,
      annual_income: 32791,
      social_category: 'sc',
    }).status,
    STATUS.NOT_ELIGIBLE
  );
});

test('enforces Post-Matric SC cap and marks missing fields as maybe', () => {
  assert.equal(
    evaluateScheme(byId['punjab-post-matric-sc'], {
      state: 'punjab',
      student_status: true,
      social_category: 'sc',
      annual_income: 250000,
    }).status,
    STATUS.ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['punjab-post-matric-sc'], {
      state: 'punjab',
      student_status: true,
      social_category: 'sc',
      annual_income: 250001,
    }).status,
    STATUS.NOT_ELIGIBLE
  );

  const missingRes = evaluateScheme(byId['punjab-disability-pension'], {
    state: 'punjab',
    disability_status: true,
    age: 30,
    annual_income: null,
  });
  assert.equal(missingRes.status, STATUS.MAYBE);
  assert.deepEqual(missingRes.missingFields, ['annual_income']);
  assert.match(missingRes.explanation, /annual income/i);
});

test('distinguishes certainty "maybe" branches from failing hard conditions', () => {
  const generalAshirwad = evaluateScheme(byId['punjab-ashirwad'], {
    state: 'punjab',
    gender: 'female',
    age: 22,
    annual_income: 30000,
    social_category: 'general',
  });
  assert.equal(generalAshirwad.status, STATUS.MAYBE);
  assert.ok(generalAshirwad.uncertainRules.length > 0);

  const scAshirwad = evaluateScheme(byId['punjab-ashirwad'], {
    state: 'punjab',
    gender: 'female',
    age: 22,
    annual_income: 30000,
    social_category: 'sc',
  });
  assert.equal(scAshirwad.status, STATUS.ELIGIBLE);

  assert.equal(
    evaluateScheme(byId['punjab-old-age-pension'], {
      state: 'punjab',
      gender: 'other',
      age: 50,
      annual_income: 40000,
    }).status,
    STATUS.NOT_ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['pm-vishwakarma'], { age: 30, occupation: 'farmer' }).status,
    STATUS.NOT_ELIGIBLE
  );
});

test('returns "maybe" for unresolved verify_notes and "eligible" when notes are informational', () => {
  const farmerHighIncome = evaluateScheme(byId['pm-kisan'], {
    age: 45,
    occupation: 'farmer',
    annual_income: 800000,
  });
  assert.equal(farmerHighIncome.status, STATUS.MAYBE);
  assert.ok(farmerHighIncome.verifyNotes.length > 0);
  assert.match(farmerHighIncome.explanation, /Needs official verification/i);

  assert.equal(
    evaluateScheme(byId['pm-kisan'], {
      age: 45,
      occupation: 'salaried',
      annual_income: 100000,
    }).status,
    STATUS.NOT_ELIGIBLE
  );
  assert.equal(
    evaluateScheme(byId['ayushman-bharat-pmjay'], { age: 35, annual_income: 500000 })
      .status,
    STATUS.MAYBE
  );
  const apy = evaluateScheme(byId['atal-pension-yojana'], { age: 25 });
  assert.equal(apy.status, STATUS.ELIGIBLE);
  assert.ok(apy.verifyNotes.some((n) => n.informational === true));
});

test('evaluates all schemes cleanly, rejects invalid input, and preserves input immutability', () => {
  assert.equal(evaluateAllSchemes(schemes, { age: -5 }).valid, false);
  const frozen = Object.freeze({
    age: 22,
    gender: 'female',
    state: 'punjab',
    occupation: 'artisan',
    annual_income: 30000,
    social_category: 'sc',
    disability_status: false,
    student_status: true,
  });
  const out = evaluateAllSchemes(schemes, frozen);
  assert.equal(out.valid, true);
  const eligibleIds = out.results
    .filter((r) => r.status === STATUS.ELIGIBLE)
    .map((r) => r.scheme.id);
  for (const id of [
    'atal-pension-yojana',
    'pmsby',
    'punjab-ashirwad',
    'punjab-post-matric-sc',
  ]) {
    assert.ok(eligibleIds.includes(id));
  }
  assert.equal(
    out.results.find((r) => r.scheme.id === 'pm-vishwakarma').status,
    STATUS.MAYBE
  );
});

test('evaluates neq/gt/lt/unknown operators and open schemes with empty rule lists', () => {
  const customScheme = {
    id: 'custom-op-test',
    name: 'Custom Op Scheme',
    eligibility: {
      rules: [
        { field: 'state', op: 'neq', value: 'goa' },
        { field: 'age', op: 'gt', value: 17 },
        { field: 'annual_income', op: 'lt', value: 100000 },
      ],
    },
  };
  assert.equal(
    evaluateScheme(customScheme, { state: 'punjab', age: 30, annual_income: 50000 })
      .status,
    STATUS.ELIGIBLE
  );

  const badOpScheme = {
    ...customScheme,
    eligibility: { rules: [{ field: 'age', op: 'unknown_op', value: 10 }] },
  };
  assert.equal(evaluateScheme(badOpScheme, { age: 30 }).status, STATUS.NOT_ELIGIBLE);

  const openRes = evaluateScheme(
    { id: 'open-scheme', name: 'Open', eligibility: { rules: [] } },
    {}
  );
  assert.equal(openRes.status, STATUS.ELIGIBLE);
  assert.equal(openRes.explanationMessages[0].key, 'explanation.eligible_open');
});
