/**
 * @fileoverview Guided one-question-at-a-time questionnaire component.
 */

import {
  VALID_GENDERS,
  VALID_OCCUPATIONS,
  VALID_SOCIAL_CATEGORIES,
  VALID_STATES,
  validateField,
} from '../engine/validator.js';
import { clearElement, el } from './dom.js';

export const QUESTION_STEPS = Object.freeze([
  { id: 'age', type: 'number', min: 0, max: 120, placeholder: 'e.g. 35' },
  { id: 'gender', type: 'radio', options: VALID_GENDERS },
  { id: 'state', type: 'select', options: VALID_STATES },
  { id: 'occupation', type: 'radio', options: VALID_OCCUPATIONS },
  {
    id: 'annual_income',
    type: 'number',
    min: 0,
    max: 1000000000,
    placeholder: 'e.g. 60000',
  },
  { id: 'social_category', type: 'radio', options: VALID_SOCIAL_CATEGORIES },
  { id: 'disability_status', type: 'boolean', options: ['true', 'false'] },
  { id: 'student_status', type: 'boolean', options: ['true', 'false'] },
]);

/**
 * Formats an enum slug into readable English fallback text.
 * @param {string} slug
 * @returns {string}
 */
export function humanizeSlug(slug) {
  return slug
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Builds and appends a numeric input control for number wizard steps.
 * @param {HTMLElement} container
 * @param {Record<string, any>} step
 * @param {unknown} currentVal
 * @param {string} helpId
 * @param {Function} t
 */
function appendNumberField(container, step, currentVal, helpId, t) {
  const inputId = `input-${step.id}`;
  const input = el('input', {
    id: inputId,
    name: step.id,
    type: 'number',
    inputmode: 'numeric',
    min: step.min,
    max: step.max,
    step: '1',
    className: 'field-input',
    placeholder: t(`questions.${step.id}.placeholder`) || step.placeholder,
    'aria-describedby': helpId,
  });
  if (currentVal !== null && currentVal !== undefined) {
    input.value = String(currentVal);
  }
  container.appendChild(
    el('label', {
      htmlFor: inputId,
      className: 'sr-only',
      text: t(`questions.${step.id}.title`),
    })
  );
  container.appendChild(input);
}

/**
 * Builds and appends a `<select>` dropdown control for select wizard steps.
 * @param {HTMLElement} container
 * @param {Record<string, any>} step
 * @param {unknown} currentVal
 * @param {string} helpId
 * @param {Function} t
 */
function appendSelectField(container, step, currentVal, helpId, t) {
  const selectId = `input-${step.id}`;
  const select = el('select', {
    id: selectId,
    name: step.id,
    className: 'field-select',
    'aria-describedby': helpId,
  });
  select.appendChild(
    el('option', { value: '', text: t(`questions.${step.id}.placeholder`) })
  );
  for (const opt of step.options) {
    const optionEl = el('option', {
      value: opt,
      text: t(`options.${step.id}.${opt}`) || humanizeSlug(opt),
    });
    if (currentVal === opt) {
      optionEl.selected = true;
    }
    select.appendChild(optionEl);
  }
  container.appendChild(
    el('label', {
      htmlFor: selectId,
      className: 'sr-only',
      text: t(`questions.${step.id}.title`),
    })
  );
  container.appendChild(select);
}

/**
 * Builds and appends a radio button `<fieldset>` for radio and boolean steps.
 * @param {HTMLElement} container
 * @param {Record<string, any>} step
 * @param {unknown} currentVal
 * @param {string} helpId
 * @param {Function} t
 */
function appendRadioFieldset(container, step, currentVal, helpId, t) {
  const fieldset = el(
    'fieldset',
    { className: 'option-grid', 'aria-describedby': helpId },
    [el('legend', { className: 'sr-only', text: t(`questions.${step.id}.title`) })]
  );

  for (const opt of step.options) {
    const optionId = `input-${step.id}-${opt}`;
    const radio = el('input', { id: optionId, type: 'radio', name: step.id, value: opt });
    if (String(currentVal) === opt) {
      radio.checked = true;
    }
    const optionText =
      step.type === 'boolean'
        ? t(`options.boolean.${opt}`)
        : t(`options.${step.id}.${opt}`) || humanizeSlug(opt);
    fieldset.appendChild(
      el('label', { htmlFor: optionId, className: 'option-label' }, [
        radio,
        el('span', { text: optionText }),
      ])
    );
  }
  container.appendChild(fieldset);
}

/**
 * Renders the current wizard step and moves keyboard focus to the question heading.
 * @param {Object} params
 * @param {number} params.stepIndex
 * @param {Record<string, unknown>} params.answers
 * @param {Function} params.t
 * @param {HTMLElement} params.container
 * @param {HTMLElement} params.progressLabel
 * @param {HTMLElement} params.progressBar
 * @param {HTMLElement} params.progressFill
 * @param {HTMLButtonElement} params.backButton
 * @param {HTMLButtonElement} params.nextButton
 * @param {HTMLButtonElement} params.skipButton
 * @param {HTMLElement} params.errorEl
 * @param {boolean} [params.focusHeading]
 */
export function renderWizardStep(params) {
  const { stepIndex, answers, t, container, progressLabel, progressBar, progressFill } =
    params;
  const { backButton, nextButton, skipButton, errorEl, focusHeading = true } = params;
  const step = QUESTION_STEPS[stepIndex];
  const total = QUESTION_STEPS.length;
  const currentNum = stepIndex + 1;

  progressLabel.textContent = t('wizard.progress', { current: currentNum, total });
  progressBar.setAttribute('aria-valuenow', String(currentNum));
  progressBar.setAttribute('aria-valuemax', String(total));
  progressFill.className = `progress-fill step-${currentNum}`;

  backButton.disabled = stepIndex === 0;
  backButton.textContent = t('wizard.back');
  skipButton.textContent = t('wizard.skip');
  nextButton.textContent =
    stepIndex === total - 1 ? t('wizard.submit') : t('wizard.next');
  errorEl.hidden = true;
  errorEl.textContent = '';

  clearElement(container);
  const helpId = `question-help-${step.id}`;
  const heading = el('h2', {
    id: `question-heading-${step.id}`,
    className: 'question-heading',
    tabindex: '-1',
    text: t(`questions.${step.id}.title`),
  });
  container.appendChild(heading);
  container.appendChild(
    el('p', {
      id: helpId,
      className: 'question-help',
      text: t(`questions.${step.id}.help`),
    })
  );

  const currentVal = answers[step.id];
  if (step.type === 'number') {
    appendNumberField(container, step, currentVal, helpId, t);
  } else if (step.type === 'select') {
    appendSelectField(container, step, currentVal, helpId, t);
  } else {
    appendRadioFieldset(container, step, currentVal, helpId, t);
  }

  if (focusHeading) {
    heading.focus();
  }
}

/**
 * Reads and validates the user's answer from the currently displayed step.
 * @param {number} stepIndex
 * @param {HTMLFormElement} form
 * @returns {{ valid: boolean, value: unknown, errorCode: string|null }}
 */
export function readAndValidateStep(stepIndex, form) {
  const step = QUESTION_STEPS[stepIndex];
  let rawValue = '';

  if (step.type === 'number' || step.type === 'select') {
    const fieldEl = form.elements.namedItem(step.id);
    rawValue = fieldEl && 'value' in fieldEl ? fieldEl.value : '';
    if (String(rawValue).trim() === '') {
      return { valid: false, value: null, errorCode: 'validation.required' };
    }
  } else {
    const checked = form.querySelector(`input[name="${step.id}"]:checked`);
    if (!checked) {
      return { valid: false, value: null, errorCode: 'validation.required' };
    }
    rawValue = checked.value;
  }

  return validateField(step.id, rawValue);
}
