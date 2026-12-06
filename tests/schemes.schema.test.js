import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScheme, validateSchemesDataset } from '../data/schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMES_PATH = resolve(__dirname, '../data/schemes.json');

describe('schemes.json dataset validation', () => {
  const raw = readFileSync(SCHEMES_PATH, 'utf8');
  const schemes = JSON.parse(raw);

  it('contains at least 12 central and 4 Punjab schemes (15+ total)', () => {
    assert.ok(Array.isArray(schemes));
    assert.ok(schemes.length >= 15, `Expected >= 15 schemes, got ${schemes.length}`);
    const central = schemes.filter((s) => s.scope === 'central');
    const punjab = schemes.filter((s) => s.scope === 'state' && s.state === 'punjab');
    assert.ok(
      central.length >= 12,
      `Expected >= 12 central schemes, got ${central.length}`
    );
    assert.ok(punjab.length >= 4, `Expected >= 4 Punjab schemes, got ${punjab.length}`);
  });

  it('passes full schema validation for every scheme', () => {
    const result = validateSchemesDataset(schemes);
    assert.equal(result.valid, true, `Schema errors:\n${result.errors.join('\n')}`);
  });

  it('requires https:// official_url and source_url on every scheme', () => {
    for (const scheme of schemes) {
      assert.ok(
        scheme.official_url.startsWith('https://'),
        `${scheme.id}: official_url must start with https://`
      );
      assert.ok(
        scheme.source_url.startsWith('https://'),
        `${scheme.id}: source_url must start with https://`
      );
    }
  });

  it('rejects malformed datasets, duplicate ids, and invalid scheme fields', () => {
    assert.equal(validateSchemesDataset('not-an-array').valid, false);
    assert.equal(validateSchemesDataset([]).valid, false);

    const dupSet = Array.from({ length: 15 }, () => ({ ...schemes[0] }));
    const dupRes = validateSchemesDataset(dupSet);
    assert.equal(dupRes.valid, false);
    assert.ok(dupRes.errors.some((e) => e.includes('Duplicate scheme id')));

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
          {
            key: 'BadKey',
            field: 'nope',
            op: 'regex',
            certainty: 'guess',
          },
          {
            key: 'in_non_arr',
            field: 'age',
            op: 'in',
            value: 'farmer',
            certainty: 'maybe',
          },
          {
            key: 'gte_non_num',
            field: 'age',
            op: 'gte',
            value: '18',
          },
        ],
      },
      required_documents: [],
      application_steps: [''],
      official_url: 'http://insecure.example.com',
      source_url: 'not-a-url',
      last_verified: '06-12-2026',
    };

    const errs = validateScheme(badScheme, 0);
    assert.ok(errs.length >= 15);
    assert.ok(validateScheme({ ...schemes[0], eligibility: {} }, 0).length > 0);
    assert.ok(
      validateScheme({ ...schemes[0], eligibility: { rules: [] }, verify_notes: [] }, 0)
        .length > 0
    );
    assert.ok(validateScheme({ ...schemes[0], verify_notes: 'bad' }, 0).length > 0);
    assert.ok(
      validateScheme(
        {
          ...schemes[0],
          verify_notes: [null, { key: 'BAD', text: ' ', informational: 'yes' }],
        },
        0
      ).length > 0
    );
  });
});
