import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CSS_PATH = resolve(__dirname, '../ui/styles.css');

function parseHexColor(hex) {
  const clean = hex.trim().replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHexColor(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssTokens(cssText) {
  const tokens = {};
  for (const match of cssText.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

describe('Accessibility color contrast and CSS safeguards', () => {
  const css = readFileSync(CSS_PATH, 'utf8');
  const tokens = extractCssTokens(css);

  it('meets >= 4.5:1 WCAG AA contrast for every text/background pair', () => {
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
      assert.ok(tokens[fg], `Missing CSS token --${fg}`);
      assert.ok(tokens[bg], `Missing CSS token --${bg}`);
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      assert.ok(
        ratio >= 4.5,
        `Contrast for --${fg} (${tokens[fg]}) on --${bg} (${tokens[bg]}) is ${ratio.toFixed(2)}:1, expected >= 4.5:1`
      );
    }
  });

  it('meets >= 3.0:1 contrast for UI borders and focus indicators', () => {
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
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      assert.ok(
        ratio >= 3.0,
        `UI contrast for --${fg} (${tokens[fg]}) on --${bg} (${tokens[bg]}) is ${ratio.toFixed(2)}:1, expected >= 3.0:1`
      );
    }
  });

  it('includes reduced-motion media query and 44px minimum touch target rules', () => {
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    assert.match(css, /min-height:\s*44px/);
  });
});
