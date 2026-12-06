/**
 * @fileoverview Results page renderer with filters, document checklist, and print summary.
 */

import { VALID_CATEGORIES } from '../data/schema.js';
import { filterResults } from '../engine/ranker.js';
import { clearElement, el, sanitizeExternalUrl } from './dom.js';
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
    scheme.scope === 'state'
      ? t(`options.state.${scheme.state}`) || humanizeSlug(scheme.state)
      : '';
  const scopeText =
    scheme.scope === 'state'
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
 * Builds the "Why you got this result" section with matched, uncertain, and unmet bullet points.
 * @param {Record<string, any>} item
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildWhySection(item, t) {
  const {
    matchedRules = [],
    matchedRuleKeys = [],
    unmetRules = [],
    unmetRuleKeys = [],
    uncertainRules = [],
  } = item;

  const localizedMatched = matchedRules.map(
    (fallback, idx) => (matchedRuleKeys[idx] ? t(matchedRuleKeys[idx]) : '') || fallback
  );
  const localizedUnmet = unmetRules.map(
    (fallback, idx) => (unmetRuleKeys[idx] ? t(unmetRuleKeys[idx]) : '') || fallback
  );

  const whyItems = [];
  if (localizedMatched.length > 0) {
    whyItems.push(
      el('li', { text: `${t('results.matchedPrefix')} ${localizedMatched.join(', ')}` })
    );
  }
  for (const u of uncertainRules) {
    const reasonText = (u.reasonKey ? t(u.reasonKey) : '') || u.reason;
    whyItems.push(el('li', { text: `${t('results.verifyPrefix')} ${reasonText}` }));
  }
  if (localizedUnmet.length > 0) {
    whyItems.push(
      el('li', { text: `${t('results.unmetPrefix')} ${localizedUnmet.join(', ')}` })
    );
  }

  return el('div', { className: 'scheme-section scheme-why' }, [
    el('h4', { text: t('results.whyHeading') }),
    el('p', { text: formatLocalizedExplanation(item, t) }),
    whyItems.length > 0 ? el('ul', { className: 'why-list' }, whyItems) : null,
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
function buildSchemeCard(item, checkedDocs, onToggleDoc, t) {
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

/**
 * Counts evaluated schemes by eligibility status.
 * @param {Array<Record<string, any>>} rankedResults
 */
function countStatuses(rankedResults) {
  const counts = { eligible: 0, maybe: 0, not_eligible: 0 };
  for (const r of rankedResults) {
    if (Object.hasOwn(counts, r.status)) {
      counts[r.status] += 1;
    }
  }
  return counts;
}

/**
 * Builds the results summary stat cards grid.
 * @param {{ eligible: number, maybe: number, not_eligible: number }} counts
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildSummaryStats(counts, t) {
  const statSpecs = [
    ['stat-eligible', counts.eligible, 'results.status.eligible'],
    ['stat-maybe', counts.maybe, 'results.status.maybe'],
    ['stat-not-eligible', counts.not_eligible, 'results.status.not_eligible'],
  ];

  return el(
    'div',
    { className: 'summary-stats' },
    statSpecs.map(([cls, value, labelKey]) =>
      el('div', { className: `stat-box ${cls}` }, [
        el('span', { className: 'stat-value', text: String(value) }),
        el('span', { className: 'stat-label', text: t(labelKey) }),
      ])
    )
  );
}

/**
 * Builds a single labeled `<select>` filter control.
 * @param {{ id: string, label: string, value: string, options: Array<[string, string]>, onChange: (val: string) => void }} spec
 * @returns {HTMLElement}
 */
function createFilterGroup({ id, label, value, options, onChange }) {
  const selectEl = el(
    'select',
    { id, className: 'field-select' },
    options.map(([optVal, optText]) => el('option', { value: optVal, text: optText }))
  );
  selectEl.value = value;
  selectEl.addEventListener('change', () => onChange(selectEl.value));

  return el('div', { className: 'filter-group' }, [
    el('label', { htmlFor: id, text: label }),
    selectEl,
  ]);
}

/**
 * Builds the 3-select filter bar for status, scope, and category.
 * @param {{ status: string, scope: string, category: string }} filters
 * @param {Function} onFilterChange
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildFiltersBar(filters, onFilterChange, t) {
  const specs = [
    {
      id: 'filter-status',
      label: t('results.filters.statusLabel'),
      value: filters.status,
      options: [
        ['all', t('results.filters.allStatuses')],
        ['eligible', t('results.status.eligible')],
        ['maybe', t('results.status.maybe')],
        ['not_eligible', t('results.status.not_eligible')],
      ],
      onChange: (status) => onFilterChange({ ...filters, status }),
    },
    {
      id: 'filter-scope',
      label: t('results.filters.scopeLabel'),
      value: filters.scope,
      options: [
        ['all', t('results.filters.allScopes')],
        ['central', t('results.scope.central')],
        ['state', t('results.scope.state')],
      ],
      onChange: (scope) => onFilterChange({ ...filters, scope }),
    },
    {
      id: 'filter-category',
      label: t('results.filters.categoryLabel'),
      value: filters.category,
      options: [
        ['all', t('results.filters.allCategories')],
        ...VALID_CATEGORIES.map((cat) => [
          cat,
          t(`categories.${cat}`) || humanizeSlug(cat),
        ]),
      ],
      onChange: (category) => onFilterChange({ ...filters, category }),
    },
  ];

  return el('div', { className: 'card filters-bar' }, specs.map(createFilterGroup));
}

/**
 * Renders the full results page with summary stats, filters, scheme cards, and print action.
 * @param {Object} params
 * @param {Array<Record<string, any>>} params.rankedResults
 * @param {{ status: string, scope: string, category: string }} params.filters
 * @param {Set<string>} params.checkedDocs
 * @param {Function} params.onFilterChange
 * @param {Function} params.onToggleDoc
 * @param {Function} params.onRestart
 * @param {Function} params.t
 * @param {HTMLElement} params.container
 * @param {boolean} [params.focusHeading]
 */
export function renderResultsView({
  rankedResults,
  filters,
  checkedDocs,
  onFilterChange,
  onToggleDoc,
  onRestart,
  t,
  container,
  focusHeading = true,
}) {
  clearElement(container);

  const counts = countStatuses(rankedResults);
  const filtered = filterResults(rankedResults, filters);

  const heading = el('h2', {
    id: 'results-heading',
    className: 'question-heading',
    tabindex: '-1',
    text: t('results.heading'),
  });

  const header = el('div', { className: 'results-header' }, [
    el('div', {}, [
      heading,
      el('p', {
        className: 'muted-text',
        text: t('results.showingCount', {
          shown: filtered.length,
          total: rankedResults.length,
        }),
      }),
    ]),
    el('div', { className: 'results-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-secondary',
        text: t('results.editAnswers'),
        onClick: onRestart,
      }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: t('results.printSummary'),
        onClick: () => window.print(),
      }),
    ]),
  ]);

  const cardNodes =
    filtered.length === 0
      ? [
          el('div', { className: 'card' }, [
            el('p', { text: t('results.emptyFiltered') }),
          ]),
        ]
      : filtered.map((item) => buildSchemeCard(item, checkedDocs, onToggleDoc, t));

  container.appendChild(header);
  container.appendChild(buildSummaryStats(counts, t));
  container.appendChild(buildFiltersBar(filters, onFilterChange, t));
  container.appendChild(el('div', { className: 'scheme-list' }, cardNodes));

  if (focusHeading) {
    heading.focus();
  }
}
