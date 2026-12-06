/**
 * @fileoverview Results page renderer with filters, summary counts, and print action.
 */

import { VALID_CATEGORIES } from '../data/schema.js';
import { FILTER_ALL, SCOPES, STATUS } from '../engine/constants.js';
import { filterResults } from '../engine/ranker.js';
import { clearElement, el } from './dom.js';
import { buildSchemeCard, formatLocalizedExplanation } from './scheme-card.js';
import { humanizeSlug } from './wizard.js';

export { formatLocalizedExplanation };

/**
 * Counts evaluated schemes by eligibility status.
 * @param {Array<Record<string, any>>} rankedResults
 */
function countStatuses(rankedResults) {
  const counts = {
    [STATUS.ELIGIBLE]: 0,
    [STATUS.MAYBE]: 0,
    [STATUS.NOT_ELIGIBLE]: 0,
  };
  for (const r of rankedResults) {
    if (Object.hasOwn(counts, r.status)) {
      counts[r.status] += 1;
    }
  }
  return counts;
}

/**
 * Builds the results summary stat cards grid.
 * @param {Record<string, number>} counts
 * @param {Function} t
 * @returns {HTMLElement}
 */
function buildSummaryStats(counts, t) {
  const statSpecs = [
    ['stat-eligible', counts[STATUS.ELIGIBLE], `results.status.${STATUS.ELIGIBLE}`],
    ['stat-maybe', counts[STATUS.MAYBE], `results.status.${STATUS.MAYBE}`],
    [
      'stat-not-eligible',
      counts[STATUS.NOT_ELIGIBLE],
      `results.status.${STATUS.NOT_ELIGIBLE}`,
    ],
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
        [FILTER_ALL, t('results.filters.allStatuses')],
        [STATUS.ELIGIBLE, t(`results.status.${STATUS.ELIGIBLE}`)],
        [STATUS.MAYBE, t(`results.status.${STATUS.MAYBE}`)],
        [STATUS.NOT_ELIGIBLE, t(`results.status.${STATUS.NOT_ELIGIBLE}`)],
      ],
      onChange: (status) => onFilterChange({ ...filters, status }),
    },
    {
      id: 'filter-scope',
      label: t('results.filters.scopeLabel'),
      value: filters.scope,
      options: [
        [FILTER_ALL, t('results.filters.allScopes')],
        [SCOPES.CENTRAL, t('results.scope.central')],
        [SCOPES.STATE, t('results.scope.state')],
      ],
      onChange: (scope) => onFilterChange({ ...filters, scope }),
    },
    {
      id: 'filter-category',
      label: t('results.filters.categoryLabel'),
      value: filters.category,
      options: [
        [FILTER_ALL, t('results.filters.allCategories')],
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
 * Builds the results header with title, match count subtitle, Edit Answers, and Print buttons.
 * @param {{ shownCount: number, totalCount: number, onRestart: Function, t: Function }} opts
 * @returns {{ heading: HTMLElement, header: HTMLElement }}
 */
function buildResultsHeader({ shownCount, totalCount, onRestart, t }) {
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
        text: t('results.showingCount', { shown: shownCount, total: totalCount }),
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

  return { heading, header };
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
  const { heading, header } = buildResultsHeader({
    shownCount: filtered.length,
    totalCount: rankedResults.length,
    onRestart,
    t,
  });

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
