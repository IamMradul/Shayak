/**
 * @fileoverview Single scheme result card renderer and explanation localizer.
 */

import { SCOPES } from '../engine/constants.js';
import { el, sanitizeExternalUrl } from './dom.js';
import { humanizeSlug } from './wizard.js';

const MESSAGE_LIST_FIELDS = Object.freeze([
  ['ruleKeys', 'fallbackRules', 'rules', '; '],
  ['fieldKeys', 'fallbackFields', 'fields', ', '],
  ['reasonKeys', 'fallbackReasons', 'reasons', ' '],
]);

/**
 * Resolves a paired list of translation keys and fallback strings, joined for template substitution.
 * @param {string[]} keys
 * @param {string[]|undefined} fallbacks
 * @param {Function} t
 * @param {string} joiner
 * @returns {string}
 */
function resolveMessageList(keys, fallbacks, t, joiner) {
  return keys
    .map((k, idx) => (k ? t(k) : '') || fallbacks?.[idx] || '')
    .filter(Boolean)
    .join(joiner);
}

/**
 * Formats an evaluated scheme's structured explanation messages using the active translator.
 * @param {Record<string, any>} item
 * @param {Function} t
 * @returns {string}
 */
export function formatLocalizedExplanation(item, t) {
  if (!Array.isArray(item.explanationMessages) || item.explanationMessages.length === 0) {
    return item.explanation || '';
  }

  return item.explanationMessages
    .map((msg) => {
      const p = msg.params || {};
      for (const [keysProp, fallbackProp, varName, joiner] of MESSAGE_LIST_FIELDS) {
        if (Array.isArray(p[keysProp])) {
          const joined = resolveMessageList(p[keysProp], p[fallbackProp], t, joiner);
          return t(msg.key, { [varName]: joined }) || item.explanation;
        }
      }
      return t(msg.key) || item.explanation;
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Builds the top header and metadata badges of a scheme card.
 * @param {Record<string, any>} scheme
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildSchemeHeader(scheme, status, t) {
  const stateLabel =
    scheme.scope === SCOPES.STATE
      ? t(`options.state.${scheme.state}`) || humanizeSlug(scheme.state)
      : '';
  const scopeText =
    scheme.scope === SCOPES.STATE
      ? `${t('results.scope.state')} (${stateLabel})`
      : t('results.scope.central');

  return el('div', { className: 'scheme-top' }, [
    el('div', {}, [
      el('h3', {
        id: `scheme-title-${scheme.id}`,
        className: 'scheme-title',
        text: t(`schemes.${scheme.id}.name`) || scheme.name,
      }),
      el('div', { className: 'badge-row' }, [
        el('span', {
          className: `badge badge-${status}`,
          text: t(`results.status.${status}`),
        }),
        el('span', { className: 'badge badge-meta', text: scopeText }),
        el('span', {
          className: 'badge badge-meta',
          text: t(`categories.${scheme.category}`) || humanizeSlug(scheme.category),
        }),
      ]),
    ]),
  ]);
}

/**
 * Localizes an array of rule summary labels using their companion i18n keys.
 * @param {string[]} rules
 * @param {string[]} keys
 * @param {Function} t
 * @returns {string[]}
 */
function localizeRuleList(rules, keys, t) {
  return rules.map((fallback, idx) => (keys[idx] ? t(keys[idx]) : '') || fallback);
}

/**
 * Formats uncertain rule reasons into localized list elements.
 * @param {Array<{ reason: string, reasonKey?: string }>} uncertainRules
 * @param {Function} t
 * @returns {HTMLElement[]}
 */
function buildUncertainBullets(uncertainRules, t) {
  return uncertainRules.map((u) => {
    const reasonText = (u.reasonKey ? t(u.reasonKey) : '') || u.reason;
    return el('li', { text: `${t('results.verifyPrefix')} ${reasonText}` });
  });
}

/**
 * Collects localized matched, uncertain, and unmet bullet elements for buildWhySection.
 * @param {Record<string, any>} item
 * @param {Function} t
 * @returns {HTMLElement[]}
 */
function buildWhyBullets(item, t) {
  const matched = localizeRuleList(
    item.matchedRules || [],
    item.matchedRuleKeys || [],
    t
  );
  const unmet = localizeRuleList(item.unmetRules || [], item.unmetRuleKeys || [], t);
  const bullets = [];

  if (matched.length > 0) {
    bullets.push(
      el('li', { text: `${t('results.matchedPrefix')} ${matched.join(', ')}` })
    );
  }
  bullets.push(...buildUncertainBullets(item.uncertainRules || [], t));
  if (unmet.length > 0) {
    bullets.push(el('li', { text: `${t('results.unmetPrefix')} ${unmet.join(', ')}` }));
  }
  return bullets;
}

/**
 * Builds the "Why you got this result" section with matched, uncertain, and unmet bullet points.
 * @param {Record<string, any>} item
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildWhySection(item, t) {
  const bullets = buildWhyBullets(item, t);
  return el('div', { className: 'scheme-section scheme-why' }, [
    el('h4', { text: t('results.whyHeading') }),
    el('p', { text: formatLocalizedExplanation(item, t) }),
    bullets.length > 0 ? el('ul', { className: 'why-list' }, bullets) : null,
  ]);
}

/**
 * Builds the optional advisory verification notes panel for a scheme card.
 * @param {Array<{ key: string, text: string, i18nKey?: string }>} verifyNotes
 * @param {Function} t
 * @returns {HTMLElement | null}
 */
function buildVerifyNotesSection(verifyNotes, t) {
  if (!Array.isArray(verifyNotes) || verifyNotes.length === 0) {
    return null;
  }
  return el('div', { className: 'scheme-section scheme-verify' }, [
    el('h4', { text: t('results.verifyNotesHeading') }),
    el(
      'ul',
      { className: 'verify-list' },
      verifyNotes.map((note) =>
        el('li', { text: (note.i18nKey ? t(note.i18nKey) : '') || note.text })
      )
    ),
  ]);
}

/**
 * Builds the interactive required-documents checklist section.
 * @param {Record<string, any>} scheme
 * @param {Set<string>} checkedDocs
 * @param {Function} onToggleDoc
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildDocumentsSection(scheme, checkedDocs, onToggleDoc, t) {
  const items = scheme.required_documents.map((docName, idx) => {
    const key = `${scheme.id}::${idx}`;
    const checkboxId = `doc-${scheme.id}-${idx}`;
    const checkbox = el('input', { id: checkboxId, type: 'checkbox' });
    checkbox.checked = checkedDocs.has(key);
    checkbox.addEventListener('change', () => onToggleDoc(key, checkbox.checked));

    const localizedDoc = t(`schemes.${scheme.id}.docs.${idx}`) || docName;
    return el('li', { className: 'doc-item' }, [
      el('label', { htmlFor: checkboxId }, [
        checkbox,
        el('span', { text: localizedDoc }),
      ]),
    ]);
  });

  return el('div', { className: 'scheme-section' }, [
    el('h4', { text: t('results.documentsHeading') }),
    el('ul', { className: 'doc-list' }, items),
  ]);
}

/**
 * Builds the numbered "How to Apply" list section.
 * @param {Record<string, any>} scheme
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildStepsSection(scheme, t) {
  const stepItems = scheme.application_steps.map((stepText, idx) =>
    el('li', { text: t(`schemes.${scheme.id}.steps.${idx}`) || stepText })
  );
  return el('div', { className: 'scheme-section' }, [
    el('h4', { text: t('results.stepsHeading') }),
    el('ol', { className: 'steps-list' }, stepItems),
  ]);
}

/**
 * Builds the scheme card footer containing sanitized portal and reference links.
 * @param {Record<string, any>} scheme
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildSchemeFooter(scheme, t) {
  return el('div', { className: 'scheme-footer' }, [
    el('div', {}, [
      el('a', {
        href: sanitizeExternalUrl(scheme.official_url),
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-ghost',
        text: t('results.officialLink'),
      }),
    ]),
    el('span', { text: `${t('results.verifiedOn')} ${scheme.last_verified} · ` }, [
      el('a', {
        href: sanitizeExternalUrl(scheme.source_url),
        target: '_blank',
        rel: 'noopener noreferrer',
        text: t('results.sourceLink'),
      }),
    ]),
  ]);
}

/**
 * Builds a single scheme card including why, document checklist, steps, and official links.
 * @param {Record<string, any>} item
 * @param {Set<string>} checkedDocs
 * @param {Function} onToggleDoc
 * @param {Function} t
 * @returns {HTMLElement}
 */
export function buildSchemeCard(item, checkedDocs, onToggleDoc, t) {
  const { scheme, verifyNotes = [], status } = item;

  const benefitSection = el('div', { className: 'scheme-section scheme-benefit' }, [
    el('h4', { text: t('results.benefitHeading') }),
    el('p', { text: t(`schemes.${scheme.id}.benefit`) || scheme.benefit }),
  ]);

  const bodyGrid = el('div', { className: 'scheme-body-grid' }, [
    el('div', { className: 'scheme-col' }, [
      buildWhySection(item, t),
      buildVerifyNotesSection(verifyNotes, t),
    ]),
    el('div', { className: 'scheme-col' }, [
      buildDocumentsSection(scheme, checkedDocs, onToggleDoc, t),
      buildStepsSection(scheme, t),
    ]),
  ]);

  return el(
    'article',
    {
      className: `card scheme-card status-${status}`,
      'aria-labelledby': `scheme-title-${scheme.id}`,
    },
    [
      buildSchemeHeader(scheme, status, t),
      benefitSection,
      bodyGrid,
      buildSchemeFooter(scheme, t),
    ]
  );
}
