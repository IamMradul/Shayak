/**
 * @fileoverview Main Sahayak application coordinator with lazy-loaded i18n.
 */

import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { createI18nManager } from '../i18n/loader.js';
import { clearElement, el, sanitizeExternalUrl } from './dom.js';
import { renderResultsView } from './results.js';
import {
  QUESTION_STEPS,
  humanizeSlug,
  readAndValidateStep,
  renderWizardStep,
} from './wizard.js';

/**
 * Formats an answer value into a concise human-readable summary for the sidebar snapshot.
 * @param {string} stepId
 * @param {*} value
 * @param {Function} t
 * @returns {string}
 */
function formatSnapshotValue(stepId, value, t) {
  if (value === null) {
    return t('sidebar.skipped') || 'Skipped';
  }
  if (stepId === 'annual_income') {
    return `Rs. ${Number(value).toLocaleString('en-IN')}`;
  }
  if (stepId === 'disability_status' || stepId === 'student_status') {
    return t(`options.boolean.${String(value)}`) || String(value);
  }
  if (
    stepId === 'gender' ||
    stepId === 'state' ||
    stepId === 'occupation' ||
    stepId === 'social_category'
  ) {
    return t(`options.${stepId}.${value}`) || humanizeSlug(String(value));
  }
  return String(value);
}

/**
 * Renders the visual numbered step rail above the active question.
 * @param {HTMLElement | null} stepDotsEl
 * @param {number} stepIndex
 * @param {Record<string, any>} answers
 */
function renderStepRail(stepDotsEl, stepIndex, answers) {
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
    stepDotsEl.appendChild(
      el('li', {
        className: cls.join(' '),
        text: String(idx + 1),
      })
    );
  });
}

/**
 * Renders the live household profile snapshot list in the workspace sidebar.
 * @param {HTMLElement | null} snapshotListEl
 * @param {number} stepIndex
 * @param {Record<string, any>} answers
 * @param {Function} t
 */
function renderProfileSnapshot(snapshotListEl, stepIndex, answers, t) {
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
    ['footer-brand-name', 'app.title'],
    ['app-subtitle', 'app.subtitle'],
    ['lang-label', 'app.langLabel'],
    ['nav-navigator', 'nav.navigator'],
    ['nav-how-it-works', 'nav.howItWorks'],
    ['nav-privacy', 'nav.privacy'],
    ['hero-eyebrow', 'hero.eyebrow'],
    ['hero-headline', 'hero.headline'],
    ['hero-stat-schemes', 'hero.statSchemes'],
    ['hero-stat-langs', 'hero.statLangs'],
    ['hero-stat-privacy', 'hero.statPrivacy'],
    ['profile-snapshot-title', 'sidebar.profileTitle'],
    ['profile-snapshot-hint', 'sidebar.profileHint'],
    ['guide-title', 'sidebar.guideTitle'],
    ['guide-badge-eligible', 'results.status.eligible'],
    ['guide-badge-maybe', 'results.status.maybe'],
    ['guide-badge-not-eligible', 'results.status.not_eligible'],
    ['guide-eligible', 'sidebar.guideEligible'],
    ['guide-maybe', 'sidebar.guideMaybe'],
    ['guide-not-eligible', 'sidebar.guideNotEligible'],
    ['disclaimer-heading', 'app.disclaimerHeading'],
    ['disclaimer-text', 'app.disclaimerText'],
    ['footer-text', 'app.footerText'],
    ['footer-tagline', 'footer.tagline'],
    ['footer-privacy-badge', 'footer.privacyBadge'],
    ['footer-links-heading', 'footer.linksHeading'],
    ['footer-link-navigator', 'nav.navigator'],
    ['footer-link-how-it-works', 'nav.howItWorks'],
    ['footer-link-privacy', 'nav.privacy'],
    ['footer-coverage-heading', 'footer.coverageHeading'],
    ['footer-coverage-text', 'footer.coverageText'],
    ['footer-privacy-heading', 'footer.privacyHeading'],
    ['footer-privacy-text', 'footer.privacyText'],
    ['btn-back-from-how', 'nav.backToCheck'],
    ['btn-back-from-privacy', 'nav.backToCheck'],
    ['info-how-title', 'info.how.title'],
    ['info-how-lead', 'info.how.lead'],
    ['info-how-step1-title', 'info.how.step1Title'],
    ['info-how-step1-desc', 'info.how.step1Desc'],
    ['info-how-step2-title', 'info.how.step2Title'],
    ['info-how-step2-desc', 'info.how.step2Desc'],
    ['info-how-step3-title', 'info.how.step3Title'],
    ['info-how-step3-desc', 'info.how.step3Desc'],
    ['info-privacy-title', 'info.privacy.title'],
    ['info-privacy-lead', 'info.privacy.lead'],
    ['info-privacy-card1-title', 'info.privacy.card1Title'],
    ['info-privacy-card1-desc', 'info.privacy.card1Desc'],
    ['info-privacy-card2-title', 'info.privacy.card2Title'],
    ['info-privacy-card2-desc', 'info.privacy.card2Desc'],
    ['info-privacy-card3-title', 'info.privacy.card3Title'],
    ['info-privacy-card3-desc', 'info.privacy.card3Desc'],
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
  const navigatorWorkspace = document.getElementById('navigator-workspace');
  const wizardSection = document.getElementById('wizard-section');
  const stepDots = document.getElementById('step-dots');
  const profileSnapshotList = document.getElementById('profile-snapshot-list');
  const resultsSection = document.getElementById('results-section');
  const infoHowPanel = document.getElementById('info-how-it-works');
  const infoPrivacyPanel = document.getElementById('info-privacy');
  const backFromHowBtn = document.getElementById('btn-back-from-how');
  const backFromPrivacyBtn = document.getElementById('btn-back-from-privacy');
  const navCheckLink = document.getElementById('nav-navigator');
  const navHowLink = document.getElementById('nav-how-it-works');
  const navPrivacyLink = document.getElementById('nav-privacy');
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

  function setActiveNav(tab) {
    const map = [
      [navCheckLink, tab === 'check'],
      [navHowLink, tab === 'how'],
      [navPrivacyLink, tab === 'privacy'],
    ];
    for (const [link, active] of map) {
      if (!link) {
        continue;
      }
      link.classList.toggle('is-active', active);
      if (active) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  function hideInfoPanels() {
    if (infoHowPanel) {
      infoHowPanel.hidden = true;
    }
    if (infoPrivacyPanel) {
      infoPrivacyPanel.hidden = true;
    }
  }

  function showInfoPanel(tab) {
    const panel = tab === 'how' ? infoHowPanel : infoPrivacyPanel;
    if (!panel) {
      return;
    }
    hideInfoPanels();
    if (navigatorWorkspace) {
      navigatorWorkspace.hidden = true;
    }
    wizardSection.hidden = true;
    resultsSection.hidden = true;
    panel.hidden = false;
    setActiveNav(tab);
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panel.focus({ preventScroll: true });
  }

  function showActiveCheck() {
    hideInfoPanels();
    setActiveNav('check');
    if (state.view === 'results' && state.rankedResults.length > 0) {
      showResults(false);
    } else {
      showWizardStep(false);
    }
    const target = state.view === 'results' ? resultsSection : navigatorWorkspace;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function showWizardStep(focusHeading = true) {
    state.view = 'wizard';
    hideInfoPanels();
    setActiveNav('check');
    if (navigatorWorkspace) {
      navigatorWorkspace.hidden = false;
    }
    wizardActions.hidden = false;
    wizardSection.hidden = false;
    resultsSection.hidden = true;
    renderStepRail(stepDots, state.stepIndex, state.answers);
    renderProfileSnapshot(profileSnapshotList, state.stepIndex, state.answers, t);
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
    hideInfoPanels();
    setActiveNav('check');
    state.rankedResults = rankResults(evaluation.results, evaluation.profile.state);
    if (navigatorWorkspace) {
      navigatorWorkspace.hidden = true;
    }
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
      renderStepRail(stepDots, state.stepIndex, state.answers);
      renderProfileSnapshot(profileSnapshotList, state.stepIndex, state.answers, t);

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
    syncPanelFromHash();
  }

  function syncPanelFromHash() {
    const hash = window.location.hash;
    if (hash === '#how-it-works-card' || hash === '#info-how-it-works') {
      showInfoPanel('how');
    } else if (hash === '#footer-privacy' || hash === '#info-privacy') {
      showInfoPanel('privacy');
    }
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

  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (state.stepIndex > 0) {
        state.stepIndex -= 1;
        showWizardStep(true);
      }
    });
  }

  if (backFromHowBtn) {
    backFromHowBtn.addEventListener('click', showActiveCheck);
  }
  if (backFromPrivacyBtn) {
    backFromPrivacyBtn.addEventListener('click', showActiveCheck);
  }

  window.addEventListener('hashchange', syncPanelFromHash);

  for (const anchor of document.querySelectorAll(
    '.site-header a[href^="#"], .site-footer a[href^="#"]'
  )) {
    anchor.addEventListener('click', (event) => {
      event.preventDefault();
      const targetId = anchor.getAttribute('href').slice(1);
      if (targetId === 'how-it-works-card') {
        showInfoPanel('how');
        return;
      }
      if (targetId === 'footer-privacy') {
        showInfoPanel('privacy');
        return;
      }
      showActiveCheck();
    });
  }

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
