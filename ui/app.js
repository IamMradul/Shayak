/**
 * @fileoverview Main Sahayak application coordinator with lazy-loaded i18n.
 */

import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { createI18nManager } from '../i18n/loader.js';
import { clearElement, el, sanitizeExternalUrl } from './dom.js';
import { renderResultsView } from './results.js';
import { QUESTION_STEPS, readAndValidateStep, renderWizardStep } from './wizard.js';

/**
 * Updates static page shell text and the <html lang> attribute for the active locale.
 * @param {Function} t
 * @param {string} lang
 * @param {Document} [doc]
 */
export function applyShellTranslations(t, lang, doc = document) {
  doc.documentElement.lang = lang;
  doc.title = t('app.pageTitle') || doc.title;

  const textBindings = [
    ['skip-link', 'app.skipLink'],
    ['app-title', 'app.title'],
    ['app-subtitle', 'app.subtitle'],
    ['lang-label', 'app.langLabel'],
    ['disclaimer-heading', 'app.disclaimerHeading'],
    ['disclaimer-text', 'app.disclaimerText'],
    ['footer-text', 'app.footerText'],
    ['qa-heading', 'qa.heading'],
    ['qa-hint', 'qa.hint'],
    ['qa-label', 'qa.label'],
    ['qa-submit', 'qa.submit'],
  ];

  for (const [id, key] of textBindings) {
    const node = doc.getElementById(id);
    const translated = t(key);
    if (node && translated) {
      node.textContent = translated;
    }
  }

  const qaInput = doc.getElementById('qa-input');
  const qaPlaceholder = t('qa.placeholder');
  if (qaInput && qaPlaceholder) {
    qaInput.placeholder = qaPlaceholder;
  }
}

/**
 * Renders a visible error alert with a Retry button when scheme loading fails.
 * @param {HTMLElement} container
 * @param {HTMLElement} actionsBar
 * @param {Function} t
 * @param {Function} onRetry
 */
function renderLoadError(container, actionsBar, t, onRetry) {
  actionsBar.hidden = true;
  clearElement(container);

  const message =
    t('app.loadError') ||
    'Unable to load scheme data. Please ensure you started the app using npm start.';
  const retryText = t('app.retry') || 'Retry';

  const alertBox = el('div', { className: 'error-text', role: 'alert' }, [
    el('p', { text: message }),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: retryText,
      onClick: onRetry,
    }),
  ]);

  container.appendChild(alertBox);
}

/**
 * Initializes the Sahayak web UI.
 */
async function initApp() {
  const wizardSection = document.getElementById('wizard-section');
  const resultsSection = document.getElementById('results-section');
  const resultsContainer = document.getElementById('results-container');
  const questionContainer = document.getElementById('question-container');
  const progressLabel = document.getElementById('progress-label');
  const progressBar = document.getElementById('progress-bar');
  const progressFill = document.getElementById('progress-fill');
  const wizardForm = document.getElementById('wizard-form');
  const wizardActions = wizardForm.querySelector('.wizard-actions');
  const backBtn = document.getElementById('btn-back');
  const skipBtn = document.getElementById('btn-skip');
  const nextBtn = document.getElementById('btn-next');
  const errorEl = document.getElementById('question-error');
  const srLive = document.getElementById('sr-live');
  const langSelect = document.getElementById('lang-select');
  const qaSection = document.getElementById('qa-section');
  const qaForm = document.getElementById('qa-form');
  const qaInput = document.getElementById('qa-input');
  const qaAnswer = document.getElementById('qa-answer');

  const i18n = createI18nManager();
  const { t } = i18n;

  const state = {
    schemes: [],
    view: 'wizard',
    stepIndex: 0,
    answers: {},
    filters: { status: 'all', scope: 'all', category: 'all' },
    checkedDocs: new Set(),
    rankedResults: [],
  };

  function announce(message) {
    srLive.textContent = '';
    window.setTimeout(() => {
      srLive.textContent = message;
    }, 30);
  }

  function showWizardStep(focusHeading = true) {
    state.view = 'wizard';
    wizardActions.hidden = false;
    wizardSection.hidden = false;
    resultsSection.hidden = true;
    renderWizardStep({
      stepIndex: state.stepIndex,
      answers: state.answers,
      t,
      container: questionContainer,
      progressLabel,
      progressBar,
      progressFill,
      backButton: backBtn,
      nextButton: nextBtn,
      skipButton: skipBtn,
      errorEl,
      focusHeading,
    });
    const step = QUESTION_STEPS[state.stepIndex];
    announce(
      `${t('wizard.progress', {
        current: state.stepIndex + 1,
        total: QUESTION_STEPS.length,
      })}: ${t(`questions.${step.id}.title`)}`
    );
  }

  function showResults(focusHeading = true) {
    const evaluation = evaluateAllSchemes(state.schemes, state.answers);
    if (!evaluation.valid) {
      return;
    }
    state.view = 'results';
    state.rankedResults = rankResults(evaluation.results, evaluation.profile.state);
    wizardSection.hidden = true;
    resultsSection.hidden = false;

    renderResultsView({
      rankedResults: state.rankedResults,
      filters: state.filters,
      checkedDocs: state.checkedDocs,
      onFilterChange: (nextFilters) => {
        state.filters = nextFilters;
        showResults(false);
        announce(t('results.filtersUpdated'));
      },
      onToggleDoc: (key, checked) => {
        if (checked) {
          state.checkedDocs.add(key);
        } else {
          state.checkedDocs.delete(key);
        }
      },
      onRestart: () => {
        state.stepIndex = 0;
        showWizardStep(true);
      },
      t,
      container: resultsContainer,
      focusHeading,
    });

    const eligibleCount = state.rankedResults.filter(
      (r) => r.status === 'eligible'
    ).length;
    const maybeCount = state.rankedResults.filter((r) => r.status === 'maybe').length;
    announce(
      t('results.liveSummary', {
        eligible: eligibleCount,
        maybe: maybeCount,
      })
    );
  }

  function advanceStep() {
    if (state.stepIndex < QUESTION_STEPS.length - 1) {
      state.stepIndex += 1;
      showWizardStep(true);
    } else {
      showResults(true);
    }
  }

  async function loadAppData() {
    try {
      await i18n.setLanguage(langSelect.value || 'en');
      applyShellTranslations(t, i18n.getLanguage());

      const response = await fetch('./data/schemes.json');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      state.schemes = await response.json();
    } catch {
      renderLoadError(questionContainer, wizardActions, t, loadAppData);
      return;
    }

    let qaEnabled = false;
    try {
      const cfgRes = await fetch('./api/config');
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        qaEnabled = Boolean(cfg.qaEnabled);
      }
    } catch {
      qaEnabled = false;
    }

    if (qaEnabled && qaSection) {
      qaSection.hidden = false;
    }

    showWizardStep(false);
  }

  langSelect.addEventListener('change', async () => {
    try {
      const lang = await i18n.setLanguage(langSelect.value);
      applyShellTranslations(t, lang);
      if (state.schemes.length === 0) {
        renderLoadError(questionContainer, wizardActions, t, loadAppData);
      } else if (state.view === 'results') {
        showResults(false);
      } else {
        showWizardStep(false);
      }
      announce(t('app.langChanged'));
    } catch {
      errorEl.textContent = t('app.loadError') || 'Unable to load language file.';
      errorEl.hidden = false;
    }
  });

  wizardForm.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !errorEl.hidden) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
  });

  wizardForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const validation = readAndValidateStep(state.stepIndex, wizardForm);
    if (!validation.valid) {
      errorEl.textContent = t(validation.errorCode);
      errorEl.hidden = false;
      return;
    }
    const step = QUESTION_STEPS[state.stepIndex];
    state.answers[step.id] = validation.value;
    advanceStep();
  });

  skipBtn.addEventListener('click', () => {
    const step = QUESTION_STEPS[state.stepIndex];
    state.answers[step.id] = null;
    advanceStep();
  });

  backBtn.addEventListener('click', () => {
    if (state.stepIndex > 0) {
      state.stepIndex -= 1;
      showWizardStep(true);
    }
  });

  if (qaForm) {
    qaForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const question = qaInput.value.trim();
      if (!question) {
        return;
      }
      clearElement(qaAnswer);
      qaAnswer.hidden = false;
      qaAnswer.appendChild(el('p', { text: t('qa.loading') }));

      try {
        const res = await fetch('./api/qa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question }),
        });
        const data = await res.json();
        clearElement(qaAnswer);
        qaAnswer.appendChild(
          el('p', { text: data.answer || data.error || t('qa.empty') })
        );
        if (Array.isArray(data.matchedSchemes) && data.matchedSchemes.length > 0) {
          const list = el(
            'ul',
            {},
            data.matchedSchemes.map((s) =>
              el('li', {}, [
                el('a', {
                  href: sanitizeExternalUrl(s.official_url),
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  text: t(`schemes.${s.id}.name`) || s.name,
                }),
              ])
            )
          );
          qaAnswer.appendChild(list);
        }
      } catch {
        clearElement(qaAnswer);
        qaAnswer.appendChild(el('p', { text: t('qa.error') }));
      }
    });
  }

  await loadAppData();
}

if (typeof document !== 'undefined') {
  initApp();
}
