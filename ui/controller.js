/**
 * @fileoverview Wizard step/result transitions, language switching, and form event handlers.
 */

import { STATUS } from '../engine/constants.js';
import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { renderResultsView } from './results.js';
import { applyShellTranslations, renderLoadError } from './shell.js';
import { renderProfileSnapshot, renderStepRail } from './state.js';
import { QUESTION_STEPS, readAndValidateStep, renderWizardStep } from './wizard.js';

/**
 * Loads initial locale JSON, scheme dataset, and optional Q&A configuration flag.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, i18n: any, announce: Function, nav: any, doc: Document, fetchFn: Function, showWizardStep: (f?: boolean) => void }} ctx
 */
export async function bootstrapAppData(ctx) {
  const { dom, state, i18n, nav, doc, fetchFn, showWizardStep } = ctx;
  const { t } = i18n;

  try {
    await i18n.setLanguage(dom.langSelect.value || 'en');
    applyShellTranslations(t, i18n.getLanguage(), doc);
    renderStepRail(dom.stepDots, state.stepIndex, state.answers);
    renderProfileSnapshot(dom.profileSnapshotList, state.stepIndex, state.answers, t);
    const response = await fetchFn('./data/schemes.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    state.schemes = await response.json();
  } catch {
    renderLoadError(dom.questionContainer, dom.wizardActions, t, () =>
      bootstrapAppData(ctx)
    );
    return;
  }

  try {
    const cfgRes = await fetchFn('./api/config');
    if (cfgRes.ok && Boolean((await cfgRes.json()).qaEnabled) && dom.qaSection) {
      dom.qaSection.hidden = false;
    }
  } catch {
    // Q&A remains disabled cleanly when config endpoint cannot be reached.
  }

  showWizardStep(false);
  nav.syncPanelFromHash();
}

/**
 * Renders the active questionnaire step and announces progress.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, t: Function, announce: Function, getNav: () => any }} ctx
 * @param {boolean} focusHeading
 */
function renderWizardView({ dom, state, t, announce, getNav }, focusHeading) {
  state.view = 'wizard';
  getNav().hideInfoPanels();
  getNav().setActiveNav('check');
  if (dom.navigatorWorkspace) {
    dom.navigatorWorkspace.hidden = false;
  }
  dom.wizardActions.hidden = false;
  dom.wizardSection.hidden = false;
  dom.resultsSection.hidden = true;
  renderStepRail(dom.stepDots, state.stepIndex, state.answers);
  renderProfileSnapshot(dom.profileSnapshotList, state.stepIndex, state.answers, t);
  renderWizardStep({
    stepIndex: state.stepIndex,
    answers: state.answers,
    t,
    container: dom.questionContainer,
    progressLabel: dom.progressLabel,
    progressBar: dom.progressBar,
    progressFill: dom.progressFill,
    backButton: dom.backBtn,
    nextButton: dom.nextBtn,
    skipButton: dom.skipBtn,
    errorEl: dom.errorEl,
    focusHeading,
  });
  const step = QUESTION_STEPS[state.stepIndex];
  announce(
    `${t('wizard.progress', { current: state.stepIndex + 1, total: QUESTION_STEPS.length })}: ${t(`questions.${step.id}.title`)}`
  );
}

/**
 * Evaluates and renders ranked scheme results when answers are complete/valid.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, t: Function, announce: Function, getNav: () => any }} ctx
 * @param {boolean} focusHeading
 * @param {{ showWizardStep: Function, showResults: Function }} viewApi
 */
function renderEvaluatedResults(ctx, focusHeading, viewApi) {
  const { dom, state, t, announce, getNav } = ctx;
  const evaluation = evaluateAllSchemes(state.schemes, state.answers);
  if (!evaluation.valid) {
    return;
  }
  state.view = 'results';
  getNav().hideInfoPanels();
  getNav().setActiveNav('check');
  state.rankedResults = rankResults(evaluation.results, evaluation.profile.state);
  if (dom.navigatorWorkspace) {
    dom.navigatorWorkspace.hidden = true;
  }
  dom.wizardSection.hidden = true;
  dom.resultsSection.hidden = false;
  renderResultsView({
    rankedResults: state.rankedResults,
    filters: state.filters,
    checkedDocs: state.checkedDocs,
    onFilterChange: (next) => {
      state.filters = next;
      viewApi.showResults(false);
      announce(t('results.filtersUpdated'));
    },
    onToggleDoc: (key, checked) =>
      checked ? state.checkedDocs.add(key) : state.checkedDocs.delete(key),
    onRestart: () => {
      state.stepIndex = 0;
      viewApi.showWizardStep(true);
    },
    t,
    container: dom.resultsContainer,
    focusHeading,
  });
  const eligible = state.rankedResults.filter((r) => r.status === STATUS.ELIGIBLE).length;
  const maybe = state.rankedResults.filter((r) => r.status === STATUS.MAYBE).length;
  announce(t('results.liveSummary', { eligible, maybe }));
}

/**
 * Creates view transition handlers (`showWizardStep`, `showResults`) sharing app state and DOM.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, t: Function, announce: Function, getNav: () => any }} ctx
 */
export function createViewRenderers(ctx) {
  const viewApi = {
    showWizardStep: (focusHeading = true) => renderWizardView(ctx, focusHeading),
    showResults: (focusHeading = true) =>
      renderEvaluatedResults(ctx, focusHeading, viewApi),
  };
  return viewApi;
}

/**
 * Attaches the language selector change listener to reload locale strings dynamically.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, i18n: any, announce: Function, doc: Document, showWizardStep: (f?: boolean) => void, showResults: (f?: boolean) => void, onRetry: () => void }} ctx
 */
function bindLanguageSelector(ctx) {
  const { dom, state, i18n, announce, doc, showWizardStep, showResults, onRetry } = ctx;
  const { t } = i18n;

  dom.langSelect.addEventListener('change', async () => {
    try {
      const lang = await i18n.setLanguage(dom.langSelect.value);
      applyShellTranslations(t, lang, doc);
      if (state.schemes.length === 0) {
        renderLoadError(dom.questionContainer, dom.wizardActions, t, onRetry);
      } else if (state.view === 'results') {
        showResults(false);
      } else {
        showWizardStep(false);
      }
      announce(t('app.langChanged'));
    } catch {
      dom.errorEl.textContent = t('app.loadError') || 'Unable to load language file.';
      dom.errorEl.hidden = false;
    }
  });
}

/**
 * Attaches form submission, Skip, Back, Escape-to-clear, and language switch listeners.
 * @param {{ dom: Record<string, any>, state: Record<string, any>, i18n: any, announce: Function, doc: Document, showWizardStep: (f?: boolean) => void, showResults: (f?: boolean) => void, onRetry: () => void }} ctx
 */
export function bindInteractiveEvents(ctx) {
  const { dom, state, i18n, showWizardStep, showResults } = ctx;
  const { t } = i18n;
  const advanceStep = () =>
    state.stepIndex < QUESTION_STEPS.length - 1
      ? ((state.stepIndex += 1), showWizardStep(true))
      : showResults(true);

  bindLanguageSelector(ctx);

  dom.wizardForm.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.errorEl.hidden) {
      dom.errorEl.hidden = true;
      dom.errorEl.textContent = '';
    }
  });

  dom.wizardForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = readAndValidateStep(state.stepIndex, dom.wizardForm);
    if (!res.valid) {
      dom.errorEl.textContent = t(res.errorCode);
      dom.errorEl.hidden = false;
      return;
    }
    state.answers[QUESTION_STEPS[state.stepIndex].id] = res.value;
    advanceStep();
  });

  dom.skipBtn.addEventListener('click', () => {
    state.answers[QUESTION_STEPS[state.stepIndex].id] = null;
    advanceStep();
  });

  dom.backBtn?.addEventListener('click', () => {
    if (state.stepIndex > 0) {
      state.stepIndex -= 1;
      showWizardStep(true);
    }
  });
}
