/**
 * @fileoverview In-memory UI state factory, step rail, and live household snapshot renderer.
 */

import { FILTER_ALL } from '../engine/constants.js';
import { clearElement, el } from './dom.js';
import { QUESTION_STEPS, humanizeSlug } from './wizard.js';

const ENUM_OPTION_STEPS = new Set(['gender', 'state', 'occupation', 'social_category']);

/**
 * Creates a clean in-memory application state container.
 * @returns {{ schemes: Array<Record<string, any>>, view: 'wizard'|'results', stepIndex: number, answers: Record<string, unknown>, filters: { status: string, scope: string, category: string }, checkedDocs: Set<string>, rankedResults: Array<Record<string, any>> }}
 */
export function createInitialState() {
  return {
    schemes: [],
    view: 'wizard',
    stepIndex: 0,
    answers: {},
    filters: { status: FILTER_ALL, scope: FILTER_ALL, category: FILTER_ALL },
    checkedDocs: new Set(),
    rankedResults: [],
  };
}

/**
 * Formats an answer value into a concise human-readable summary for the sidebar snapshot.
 * @param {string} stepId
 * @param {unknown} value
 * @param {Function} t
 * @returns {string}
 */
export function formatSnapshotValue(stepId, value, t) {
  if (value === null) {
    return t('sidebar.skipped') || 'Skipped';
  }
  if (stepId === 'annual_income') {
    return `Rs. ${Number(value).toLocaleString('en-IN')}`;
  }
  if (stepId === 'disability_status' || stepId === 'student_status') {
    return t(`options.boolean.${String(value)}`) || String(value);
  }
  if (ENUM_OPTION_STEPS.has(stepId)) {
    return t(`options.${stepId}.${value}`) || humanizeSlug(String(value));
  }
  return String(value);
}

/**
 * Renders the visual numbered step rail above the active question.
 * @param {HTMLElement | null} stepDotsEl
 * @param {number} stepIndex
 * @param {Record<string, unknown>} answers
 */
export function renderStepRail(stepDotsEl, stepIndex, answers) {
  if (!stepDotsEl) {
    return;
  }
  clearElement(stepDotsEl);
  QUESTION_STEPS.forEach((step, idx) => {
    const cls = ['step-dot'];
    if (idx === stepIndex) {
      cls.push('is-current');
    } else if (Object.hasOwn(answers, step.id)) {
      cls.push(answers[step.id] === null ? 'is-skipped' : 'is-done');
    }
    stepDotsEl.appendChild(el('li', { className: cls.join(' '), text: String(idx + 1) }));
  });
}

/**
 * Renders the live household profile snapshot list in the workspace sidebar.
 * @param {HTMLElement | null} snapshotListEl
 * @param {number} stepIndex
 * @param {Record<string, unknown>} answers
 * @param {Function} t
 */
export function renderProfileSnapshot(snapshotListEl, stepIndex, answers, t) {
  if (!snapshotListEl) {
    return;
  }
  clearElement(snapshotListEl);
  QUESTION_STEPS.forEach((step, idx) => {
    const rawLabel = t(`fields.${step.id}`) || humanizeSlug(step.id);
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    const hasValue = Object.hasOwn(answers, step.id);
    const valueText = hasValue
      ? formatSnapshotValue(step.id, answers[step.id], t)
      : t('sidebar.pending') || 'Not answered yet';

    const rowClass = ['profile-row'];
    if (idx === stepIndex) {
      rowClass.push('is-active');
    } else if (hasValue && answers[step.id] !== null) {
      rowClass.push('is-filled');
    }

    snapshotListEl.appendChild(
      el('div', { className: rowClass.join(' ') }, [
        el('dt', { className: 'profile-term', text: label }),
        el('dd', {
          className: `profile-val${hasValue ? '' : ' is-empty'}`,
          text: valueText,
        }),
      ])
    );
  });
}
