import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CSS_PATH = resolve(__dirname, '../ui/styles.css');
const CSS_TEXT = readFileSync(CSS_PATH, 'utf8');

function relativeLuminance(hex) {
  const clean = hex.trim().replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssTokens(cssText) {
  const tokens = {};
  for (const match of cssText.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

const TOKENS = extractCssTokens(CSS_TEXT);

test('meets >= 4.5:1 WCAG AA contrast for every text/background pair', () => {
  const textPairs = [
    ['text', 'bg'],
    ['text', 'surface'],
    ['text', 'surface-alt'],
    ['text-muted', 'bg'],
    ['text-muted', 'surface'],
    ['text-muted', 'surface-alt'],
    ['primary', 'surface'],
    ['primary', 'bg'],
    ['primary-contrast', 'primary'],
    ['primary-contrast', 'primary-hover'],
    ['site-subtitle', 'primary'],
    ['disclaimer-text', 'disclaimer-bg'],
    ['eligible-text', 'eligible-bg'],
    ['maybe-text', 'maybe-bg'],
    ['not-eligible-text', 'not-eligible-bg'],
    ['error', 'error-bg'],
    ['error', 'surface'],
  ];

  for (const [fg, bg] of textPairs) {
    assert.ok(TOKENS[fg], `Missing CSS token --${fg}`);
    assert.ok(TOKENS[bg], `Missing CSS token --${bg}`);
    const ratio = contrastRatio(TOKENS[fg], TOKENS[bg]);
    assert.ok(
      ratio >= 4.5,
      `Contrast --${fg}/--${bg} is ${ratio.toFixed(2)}:1 (< 4.5:1)`
    );
  }
});

test('meets >= 3.0:1 contrast for UI borders and focus indicators', () => {
  const uiPairs = [
    ['border', 'surface'],
    ['border', 'bg'],
    ['eligible-border', 'surface'],
    ['maybe-border', 'surface'],
    ['not-eligible-border', 'surface'],
    ['disclaimer-border', 'disclaimer-bg'],
    ['focus-ring', 'surface'],
    ['focus-ring', 'bg'],
    ['focus-ring-dark', 'primary'],
  ];

  for (const [fg, bg] of uiPairs) {
    const ratio = contrastRatio(TOKENS[fg], TOKENS[bg]);
    assert.ok(
      ratio >= 3.0,
      `UI contrast --${fg}/--${bg} is ${ratio.toFixed(2)}:1 (< 3.0:1)`
    );
  }
});

test('includes reduced-motion media query and 44px minimum touch target rules', () => {
  assert.match(CSS_TEXT, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(CSS_TEXT, /min-height:\s*44px/);
});
