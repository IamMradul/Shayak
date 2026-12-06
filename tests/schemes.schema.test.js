import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScheme, validateSchemesDataset } from '../data/schema.js';
import { SCOPES } from '../engine/constants.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMES = JSON.parse(
  readFileSync(resolve(__dirname, '../data/schemes.json'), 'utf8')
);

test('schemes.json contains at least 12 central and 4 Punjab schemes (15+ total)', () => {
  assert.ok(Array.isArray(SCHEMES));
  assert.ok(SCHEMES.length >= 15, `Expected >= 15 schemes, got ${SCHEMES.length}`);
  const central = SCHEMES.filter((s) => s.scope === SCOPES.CENTRAL);
  const punjab = SCHEMES.filter((s) => s.scope === SCOPES.STATE && s.state === 'punjab');
  assert.ok(
    central.length >= 12,
    `Expected >= 12 central schemes, got ${central.length}`
  );
  assert.ok(punjab.length >= 4, `Expected >= 4 Punjab schemes, got ${punjab.length}`);
});

test('schemes.json passes full schema validation for every scheme', () => {
  const result = validateSchemesDataset(SCHEMES);
  assert.equal(result.valid, true, `Schema errors:\n${result.errors.join('\n')}`);
});

test('schemes.json requires https:// official_url and source_url on every scheme', () => {
  for (const scheme of SCHEMES) {
    assert.ok(
      scheme.official_url.startsWith('https://'),
      `${scheme.id} official_url must use https://`
    );
    assert.ok(
      scheme.source_url.startsWith('https://'),
      `${scheme.id} source_url must use https://`
    );
  }
});

test('validateSchemesDataset rejects non-arrays, short arrays, and duplicate ids', () => {
  assert.equal(validateSchemesDataset('not-an-array').valid, false);
  assert.equal(validateSchemesDataset([]).valid, false);

  const dupSet = Array.from({ length: 15 }, () => ({ ...SCHEMES[0] }));
  const dupRes = validateSchemesDataset(dupSet);
  assert.equal(dupRes.valid, false);
  assert.ok(dupRes.errors.some((e) => e.includes('Duplicate scheme id')));
});

test('validateScheme rejects malformed scheme objects, rules, URLs, and verify_notes', () => {
  assert.ok(validateScheme(null, 0).length > 0);
  assert.ok(validateScheme([], 0).length > 0);

  const badScheme = {
    id: 'Bad ID',
    name: '',
    benefit: '   ',
    scope: 'local',
    state: '',
    category: 'unknown',
    benefit_score: 500,
    eligibility: {
      rules: [
        'not-an-object',
        { anyOf: [] },
        { allOf: [] },
        { key: 'BadKey', field: 'nope', op: 'regex', certainty: 'guess' },
        {
          key: 'in_non_arr',
          field: 'age',
          op: 'in',
          value: 'farmer',
          certainty: 'maybe',
        },
        { key: 'gte_non_num', field: 'age', op: 'gte', value: '18' },
      ],
    },
    required_documents: [],
    application_steps: [''],
    official_url: 'http://insecure.example.com',
    source_url: 'not-a-url',
    last_verified: '06-12-2026',
  };

  assert.ok(validateScheme(badScheme, 0).length >= 15);
  assert.ok(validateScheme({ ...SCHEMES[0], eligibility: {} }, 0).length > 0);
  assert.ok(
    validateScheme({ ...SCHEMES[0], eligibility: { rules: [] }, verify_notes: [] }, 0)
      .length > 0
  );
  assert.ok(validateScheme({ ...SCHEMES[0], verify_notes: 'bad' }, 0).length > 0);
  assert.ok(
    validateScheme(
      {
        ...SCHEMES[0],
        verify_notes: [null, { key: 'BAD', text: ' ', informational: 'yes' }],
      },
      0
    ).length > 0
  );
});
