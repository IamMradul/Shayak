import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSchemesDataset } from '../data/schema.js';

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
});
