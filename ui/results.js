/**
 * @fileoverview Results page renderer with filters, document checklist, and print summary.
 */

import { VALID_CATEGORIES } from '../data/schema.js';
import { filterResults } from '../engine/ranker.js';
import { clearElement, el, sanitizeExternalUrl } from './dom.js';
import { humanizeSlug } from './wizard.js';

/**
 * Builds a status badge element for a scheme card.
 * @param {'eligible'|'maybe'|'not_eligible'} status
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildStatusBadge(status, t) {
  return el('span', {
    className: `badge badge-${status}`,
    text: t(`results.status.${status}`),
  });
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
      if (Array.isArray(p.ruleKeys)) {
        const rules = p.ruleKeys
          .map((k, idx) => (k ? t(k) : '') || p.fallbackRules?.[idx] || '')
          .filter(Boolean);
        return t(msg.key, { rules: rules.join('; ') }) || item.explanation;
      }
      if (Array.isArray(p.fieldKeys)) {
        const fields = p.fieldKeys
          .map((k, idx) => (k ? t(k) : '') || p.fallbackFields?.[idx] || '')
          .filter(Boolean);
        return t(msg.key, { fields: fields.join(', ') }) || item.explanation;
      }
      if (Array.isArray(p.reasonKeys)) {
        const reasons = p.reasonKeys
          .map((k, idx) => (k ? t(k) : '') || p.fallbackReasons?.[idx] || '')
          .filter(Boolean);
        return t(msg.key, { reasons: reasons.join(' ') }) || item.explanation;
      }
      return t(msg.key) || item.explanation;
    })
    .filter(Boolean)
    .join(' ');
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
  const {
    scheme,
    matchedRules,
    matchedRuleKeys = [],
    unmetRules,
    unmetRuleKeys = [],
    uncertainRules,
    verifyNotes = [],
    status,
  } = item;

  const card = el('article', {
    className: `card scheme-card status-${status}`,
    'aria-labelledby': `scheme-title-${scheme.id}`,
  });

  const stateLabel =
    scheme.scope === 'state'
      ? t(`options.state.${scheme.state}`) || humanizeSlug(scheme.state)
      : '';

  const scopeText =
    scheme.scope === 'state'
      ? `${t('results.scope.state')} (${stateLabel})`
      : t('results.scope.central');

  const localizedName = t(`schemes.${scheme.id}.name`) || scheme.name;
  const localizedBenefit = t(`schemes.${scheme.id}.benefit`) || scheme.benefit;

  const header = el('div', { className: 'scheme-top' }, [
    el('div', {}, [
      el('h3', {
        id: `scheme-title-${scheme.id}`,
        className: 'scheme-title',
        text: localizedName,
      }),
      el('div', { className: 'badge-row' }, [
        buildStatusBadge(status, t),
        el('span', { className: 'badge badge-meta', text: scopeText }),
        el('span', {
          className: 'badge badge-meta',
          text: t(`categories.${scheme.category}`) || humanizeSlug(scheme.category),
        }),
      ]),
    ]),
  ]);

  const benefitSection = el('div', { className: 'scheme-section scheme-benefit' }, [
    el('h4', { text: t('results.benefitHeading') }),
    el('p', { text: localizedBenefit }),
  ]);

  const localizedMatched = matchedRules.map(
    (fallback, idx) => (matchedRuleKeys[idx] ? t(matchedRuleKeys[idx]) : '') || fallback
  );
  const localizedUnmet = unmetRules.map(
    (fallback, idx) => (unmetRuleKeys[idx] ? t(unmetRuleKeys[idx]) : '') || fallback
  );

  const whyItems = [];
  if (localizedMatched.length > 0) {
    whyItems.push(
      el('li', {
        text: `${t('results.matchedPrefix')} ${localizedMatched.join(', ')}`,
      })
    );
  }
  if (uncertainRules.length > 0) {
    for (const u of uncertainRules) {
      const reasonText = (u.reasonKey ? t(u.reasonKey) : '') || u.reason;
      whyItems.push(el('li', { text: `${t('results.verifyPrefix')} ${reasonText}` }));
    }
  }
  if (localizedUnmet.length > 0) {
    whyItems.push(
      el('li', {
        text: `${t('results.unmetPrefix')} ${localizedUnmet.join(', ')}`,
      })
    );
  }

  const whySection = el('div', { className: 'scheme-section scheme-why' }, [
    el('h4', { text: t('results.whyHeading') }),
    el('p', { text: formatLocalizedExplanation(item, t) }),
    whyItems.length > 0 ? el('ul', { className: 'why-list' }, whyItems) : null,
  ]);

  const verifyNotesSection =
    verifyNotes.length > 0
      ? el('div', { className: 'scheme-section scheme-verify' }, [
          el('h4', { text: t('results.verifyNotesHeading') }),
          el(
            'ul',
            { className: 'verify-list' },
            verifyNotes.map((note) =>
              el('li', { text: (note.i18nKey ? t(note.i18nKey) : '') || note.text })
            )
          ),
        ])
      : null;

  const docList = el('ul', { className: 'doc-list' });
  scheme.required_documents.forEach((docName, idx) => {
    const key = `${scheme.id}::${idx}`;
    const checkboxId = `doc-${scheme.id}-${idx}`;
    const checkbox = el('input', {
      id: checkboxId,
      type: 'checkbox',
    });
    checkbox.checked = checkedDocs.has(key);
    checkbox.addEventListener('change', () => {
      onToggleDoc(key, checkbox.checked);
    });

    const localizedDoc = t(`schemes.${scheme.id}.docs.${idx}`) || docName;
    docList.appendChild(
      el('li', { className: 'doc-item' }, [
        el('label', { htmlFor: checkboxId }, [
          checkbox,
          el('span', { text: localizedDoc }),
        ]),
      ])
    );
  });

  const docsSection = el('div', { className: 'scheme-section' }, [
    el('h4', { text: t('results.documentsHeading') }),
    docList,
  ]);

  const stepsList = el(
    'ol',
    { className: 'steps-list' },
    scheme.application_steps.map((stepText, idx) =>
      el('li', { text: t(`schemes.${scheme.id}.steps.${idx}`) || stepText })
    )
  );

  const stepsSection = el('div', { className: 'scheme-section' }, [
    el('h4', { text: t('results.stepsHeading') }),
    stepsList,
  ]);

  const officialHref = sanitizeExternalUrl(scheme.official_url);
  const sourceHref = sanitizeExternalUrl(scheme.source_url);

  const footer = el('div', { className: 'scheme-footer' }, [
    el('div', {}, [
      el('a', {
        href: officialHref,
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-ghost',
        text: t('results.officialLink'),
      }),
    ]),
    el(
      'span',
      {
        text: `${t('results.verifiedOn')} ${scheme.last_verified} · `,
      },
      [
        el('a', {
          href: sourceHref,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('results.sourceLink'),
        }),
      ]
    ),
  ]);

  card.appendChild(header);
  card.appendChild(benefitSection);

  const bodyGrid = el('div', { className: 'scheme-body-grid' }, [
    el('div', { className: 'scheme-col' }, [whySection, verifyNotesSection]),
    el('div', { className: 'scheme-col' }, [docsSection, stepsSection]),
  ]);

  card.appendChild(bodyGrid);
  card.appendChild(footer);
  return card;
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

  const eligibleCount = rankedResults.filter((r) => r.status === 'eligible').length;
  const maybeCount = rankedResults.filter((r) => r.status === 'maybe').length;
  const notEligibleCount = rankedResults.filter(
    (r) => r.status === 'not_eligible'
  ).length;

  const filtered = filterResults(rankedResults, filters);

  const heading = el('h2', {
    id: 'results-heading',
    className: 'question-heading',
    tabindex: '-1',
    text: t('results.heading'),
  });

  const editBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary',
    text: t('results.editAnswers'),
    onClick: onRestart,
  });

  const printBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: t('results.printSummary'),
    onClick: () => window.print(),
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
    el('div', { className: 'results-actions' }, [editBtn, printBtn]),
  ]);

  const stats = el('div', { className: 'summary-stats' }, [
    el('div', { className: 'stat-box stat-eligible' }, [
      el('span', { className: 'stat-value', text: String(eligibleCount) }),
      el('span', { className: 'stat-label', text: t('results.status.eligible') }),
    ]),
    el('div', { className: 'stat-box stat-maybe' }, [
      el('span', { className: 'stat-value', text: String(maybeCount) }),
      el('span', { className: 'stat-label', text: t('results.status.maybe') }),
    ]),
    el('div', { className: 'stat-box stat-not-eligible' }, [
      el('span', { className: 'stat-value', text: String(notEligibleCount) }),
      el('span', { className: 'stat-label', text: t('results.status.not_eligible') }),
    ]),
  ]);

  const statusSelect = el('select', { id: 'filter-status', className: 'field-select' }, [
    el('option', { value: 'all', text: t('results.filters.allStatuses') }),
    el('option', { value: 'eligible', text: t('results.status.eligible') }),
    el('option', { value: 'maybe', text: t('results.status.maybe') }),
    el('option', { value: 'not_eligible', text: t('results.status.not_eligible') }),
  ]);
  statusSelect.value = filters.status;
  statusSelect.addEventListener('change', () => {
    onFilterChange({ ...filters, status: statusSelect.value });
  });

  const scopeSelect = el('select', { id: 'filter-scope', className: 'field-select' }, [
    el('option', { value: 'all', text: t('results.filters.allScopes') }),
    el('option', { value: 'central', text: t('results.scope.central') }),
    el('option', { value: 'state', text: t('results.scope.state') }),
  ]);
  scopeSelect.value = filters.scope;
  scopeSelect.addEventListener('change', () => {
    onFilterChange({ ...filters, scope: scopeSelect.value });
  });

  const categorySelect = el(
    'select',
    { id: 'filter-category', className: 'field-select' },
    [
      el('option', { value: 'all', text: t('results.filters.allCategories') }),
      ...VALID_CATEGORIES.map((cat) =>
        el('option', {
          value: cat,
          text: t(`categories.${cat}`) || humanizeSlug(cat),
        })
      ),
    ]
  );
  categorySelect.value = filters.category;
  categorySelect.addEventListener('change', () => {
    onFilterChange({ ...filters, category: categorySelect.value });
  });

  const filtersBar = el('div', { className: 'card filters-bar' }, [
    el('div', { className: 'filter-group' }, [
      el('label', { htmlFor: 'filter-status', text: t('results.filters.statusLabel') }),
      statusSelect,
    ]),
    el('div', { className: 'filter-group' }, [
      el('label', { htmlFor: 'filter-scope', text: t('results.filters.scopeLabel') }),
      scopeSelect,
    ]),
    el('div', { className: 'filter-group' }, [
      el('label', {
        htmlFor: 'filter-category',
        text: t('results.filters.categoryLabel'),
      }),
      categorySelect,
    ]),
  ]);

  const list = el('div', { className: 'scheme-list' });
  if (filtered.length === 0) {
    list.appendChild(
      el('div', { className: 'card' }, [el('p', { text: t('results.emptyFiltered') })])
    );
  } else {
    for (const item of filtered) {
      list.appendChild(buildSchemeCard(item, checkedDocs, onToggleDoc, t));
    }
  }

  container.appendChild(header);
  container.appendChild(stats);
  container.appendChild(filtersBar);
  container.appendChild(list);

  if (focusHeading) {
    heading.focus();
  }
}
