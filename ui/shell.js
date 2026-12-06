/**
 * @fileoverview Static shell localization, ARIA live announcer, load errors, and Q&A binding.
 */

import { clearElement, el, sanitizeExternalUrl } from './dom.js';

const DOM_ELEMENT_IDS = Object.freeze({
  navigatorWorkspace: 'navigator-workspace',
  wizardSection: 'wizard-section',
  stepDots: 'step-dots',
  profileSnapshotList: 'profile-snapshot-list',
  resultsSection: 'results-section',
  infoHowPanel: 'info-how-it-works',
  infoPrivacyPanel: 'info-privacy',
  backFromHowBtn: 'btn-back-from-how',
  backFromPrivacyBtn: 'btn-back-from-privacy',
  navCheckLink: 'nav-navigator',
  navHowLink: 'nav-how-it-works',
  navPrivacyLink: 'nav-privacy',
  resultsContainer: 'results-container',
  questionContainer: 'question-container',
  progressLabel: 'progress-label',
  progressBar: 'progress-bar',
  progressFill: 'progress-fill',
  wizardForm: 'wizard-form',
  backBtn: 'btn-back',
  skipBtn: 'btn-skip',
  nextBtn: 'btn-next',
  errorEl: 'question-error',
  srLive: 'sr-live',
  langSelect: 'lang-select',
  qaSection: 'qa-section',
  qaForm: 'qa-form',
  qaInput: 'qa-input',
  qaAnswer: 'qa-answer',
});

/**
 * Collects static DOM element references needed by the application.
 * @param {Document} doc
 * @returns {Record<string, any>}
 */
export function collectDom(doc) {
  const dom = Object.fromEntries(
    Object.entries(DOM_ELEMENT_IDS).map(([prop, id]) => [prop, doc.getElementById(id)])
  );
  dom.wizardActions = dom.wizardForm.querySelector('.wizard-actions');
  return dom;
}

const SHELL_TEXT_BINDINGS = Object.freeze([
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
]);

/**
 * Updates static page shell text and `<html lang>` for the active locale.
 * @param {Function} t
 * @param {string} lang
 * @param {Document} [doc]
 */
export function applyShellTranslations(t, lang, doc = document) {
  doc.documentElement.lang = lang;
  doc.title = t('app.pageTitle') || doc.title;

  for (const [id, key] of SHELL_TEXT_BINDINGS) {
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
export function renderLoadError(container, actionsBar, t, onRetry) {
  actionsBar.hidden = true;
  clearElement(container);

  const message =
    t('app.loadError') ||
    'Unable to load scheme data. Please ensure you started the app using npm start.';
  const alertBox = el('div', { className: 'error-text', role: 'alert' }, [
    el('p', { text: message }),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: t('app.retry') || 'Retry',
      onClick: onRetry,
    }),
  ]);
  container.appendChild(alertBox);
}

/**
 * Creates a polite ARIA live region announcer function.
 * @param {HTMLElement} srLive
 * @param {{ setTimeout: Function }} [win]
 * @returns {(message: string) => void}
 */
export function createAnnouncer(srLive, win = window) {
  return (message) => {
    srLive.textContent = '';
    win.setTimeout(() => {
      srLive.textContent = message;
    }, 30);
  };
}

/**
 * Binds optional Q&A form submission to /api/qa and renders grounded scheme links.
 * @param {{ qaForm: HTMLElement | null, qaInput: HTMLInputElement | null, qaAnswer: HTMLElement | null }} els
 * @param {Function} t
 * @param {Function} [fetchFn]
 */
export function bindQaForm({ qaForm, qaInput, qaAnswer }, t, fetchFn = fetch) {
  if (!qaForm) {
    return;
  }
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
      const res = await fetchFn('./api/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      clearElement(qaAnswer);
      qaAnswer.appendChild(el('p', { text: data.answer || data.error || t('qa.empty') }));
      if (Array.isArray(data.matchedSchemes) && data.matchedSchemes.length > 0) {
        const items = data.matchedSchemes.map((s) =>
          el('li', {}, [
            el('a', {
              href: sanitizeExternalUrl(s.official_url),
              target: '_blank',
              rel: 'noopener noreferrer',
              text: t(`schemes.${s.id}.name`) || s.name,
            }),
          ])
        );
        qaAnswer.appendChild(el('ul', {}, items));
      }
    } catch {
      clearElement(qaAnswer);
      qaAnswer.appendChild(el('p', { text: t('qa.error') }));
    }
  });
}
