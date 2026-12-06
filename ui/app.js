/**
 * @fileoverview Main Sahayak application coordinator.
 */

import { evaluateAllSchemes } from '../engine/evaluator.js';
import { rankResults } from '../engine/ranker.js';
import { clearElement, el, sanitizeExternalUrl } from './dom.js';
import { renderResultsView } from './results.js';
import { QUESTION_STEPS, readAndValidateStep, renderWizardStep } from './wizard.js';

const DEFAULT_STRINGS = Object.freeze({
  'wizard.progress': 'Question {current} of {total}',
  'wizard.back': 'Back',
  'wizard.skip': 'Skip / Not sure',
  'wizard.next': 'Next',
  'wizard.submit': 'Find Schemes',
  'validation.required': 'Please choose or enter an answer, or select Skip / Not sure.',
  'validation.age.invalid': 'Please enter a whole number for age (for example, 35).',
  'validation.age.range': 'Age must be between 0 and 120.',
  'validation.income.invalid':
    'Please enter annual income as a number (for example, 60000).',
  'validation.income.range': 'Annual income must be 0 or higher.',
  'validation.state.invalid': 'Please select a valid state or union territory.',
  'validation.gender.invalid': 'Please choose a valid option.',
  'validation.occupation.invalid': 'Please choose a valid occupation.',
  'validation.social_category.invalid': 'Please choose a valid category.',
  'validation.disability_status.invalid': 'Please choose Yes or No.',
  'validation.student_status.invalid': 'Please choose Yes or No.',
  'questions.age.title': 'How old is the applicant?',
  'questions.age.help':
    'Enter age in completed years (0 to 120). For child schemes, enter the child age.',
  'questions.age.placeholder': 'e.g. 35',
  'questions.gender.title': 'What is the applicant gender?',
  'questions.gender.help':
    'Some schemes are designed specifically for women or girl children.',
  'questions.state.title': 'Which state or union territory do you live in?',
  'questions.state.help':
    'Central schemes apply across India, while state schemes depend on your home state.',
  'questions.state.placeholder': '-- Select your state or UT --',
  'questions.occupation.title': 'What is your main work or occupation?',
  'questions.occupation.help':
    'Choose the option that best matches your primary livelihood.',
  'questions.annual_income.title': 'What is your yearly household income (in Rs.)?',
  'questions.annual_income.help':
    'Enter total family income for one year in rupees (for example, 60000).',
  'questions.annual_income.placeholder': 'e.g. 60000',
  'questions.social_category.title': 'What is your social category?',
  'questions.social_category.help':
    'Some scholarships and welfare grants depend on social or EWS category.',
  'questions.disability_status.title': 'Does the applicant have a certified disability?',
  'questions.disability_status.help':
    'Choose Yes if the person has a disability certificate or UDID card.',
  'questions.student_status.title':
    'Is the applicant currently studying in school or college?',
  'questions.student_status.help':
    'Choose Yes if enrolled in a recognized school, college, or university.',
  'options.boolean.true': 'Yes',
  'options.boolean.false': 'No',
  'options.gender.female': 'Female',
  'options.gender.male': 'Male',
  'options.gender.other': 'Other',
  'options.occupation.farmer': 'Farmer',
  'options.occupation.street_vendor': 'Street Vendor',
  'options.occupation.artisan': 'Traditional Artisan / Craftsperson',
  'options.occupation.daily_wage': 'Daily Wage Worker',
  'options.occupation.salaried': 'Salaried Employee',
  'options.occupation.self_employed': 'Self-Employed / Small Business',
  'options.occupation.unemployed': 'Unemployed / Looking for Work',
  'options.occupation.homemaker': 'Homemaker',
  'options.occupation.retired': 'Retired / Senior',
  'options.social_category.general': 'General',
  'options.social_category.obc': 'OBC / BC',
  'options.social_category.sc': 'Scheduled Caste (SC)',
  'options.social_category.st': 'Scheduled Tribe (ST)',
  'options.social_category.ews': 'Economically Weaker Section (EWS)',
  'results.heading': 'Your Scheme Matches',
  'results.showingCount': 'Showing {shown} of {total} checked schemes',
  'results.editAnswers': 'Edit Answers',
  'results.printSummary': 'Print Summary',
  'results.status.eligible': 'Eligible',
  'results.status.maybe': 'May Qualify (Verify)',
  'results.status.not_eligible': 'Not Eligible',
  'results.scope.central': 'Central Scheme',
  'results.scope.state': 'State Scheme',
  'results.benefitHeading': 'Benefit',
  'results.whyHeading': 'Why you got this result',
  'results.matchedPrefix': 'Matched:',
  'results.verifyPrefix': 'Check officially:',
  'results.unmetPrefix': 'Not matched:',
  'results.documentsHeading': 'Required Documents Checklist',
  'results.stepsHeading': 'How to Apply',
  'results.officialLink': 'Visit Official Portal',
  'results.verifiedOn': 'Last verified:',
  'results.sourceLink': 'Reference source',
  'results.emptyFiltered': 'No schemes match the selected filters. Try choosing "All".',
  'results.filters.statusLabel': 'Eligibility Status',
  'results.filters.scopeLabel': 'Scheme Level',
  'results.filters.categoryLabel': 'Category',
  'results.filters.allStatuses': 'All statuses',
  'results.filters.allScopes': 'All levels (Central & State)',
  'results.filters.allCategories': 'All categories',
  'categories.agriculture': 'Agriculture',
  'categories.health': 'Health',
  'categories.pension': 'Pension',
  'categories.insurance': 'Insurance',
  'categories.welfare': 'Welfare',
  'categories.housing': 'Housing',
  'categories.education': 'Education & Scholarships',
  'categories.disability': 'Disability Support',
  'categories.livelihood': 'Livelihood & Loans',
  'categories.food_security': 'Food Security',
});

/**
 * Simple template formatter replacing {key} placeholders safely.
 * @param {string} key
 * @param {Record<string, string|number>} [vars]
 * @returns {string}
 */
function translate(key, vars = {}) {
  const raw = DEFAULT_STRINGS[key] || '';
  return raw.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  );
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
  const backBtn = document.getElementById('btn-back');
  const skipBtn = document.getElementById('btn-skip');
  const nextBtn = document.getElementById('btn-next');
  const errorEl = document.getElementById('question-error');
  const srLive = document.getElementById('sr-live');
  const qaSection = document.getElementById('qa-section');
  const qaForm = document.getElementById('qa-form');
  const qaInput = document.getElementById('qa-input');
  const qaAnswer = document.getElementById('qa-answer');

  let schemes = [];
  try {
    const response = await fetch('./data/schemes.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    schemes = await response.json();
  } catch {
    errorEl.textContent =
      'Unable to load scheme data. Please ensure you started the app using npm start.';
    errorEl.hidden = false;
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

  const state = {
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
    wizardSection.hidden = false;
    resultsSection.hidden = true;
    renderWizardStep({
      stepIndex: state.stepIndex,
      answers: state.answers,
      t: translate,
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
      `${translate('wizard.progress', {
        current: state.stepIndex + 1,
        total: QUESTION_STEPS.length,
      })}: ${translate(`questions.${step.id}.title`)}`
    );
  }

  function showResults(focusHeading = true) {
    const evaluation = evaluateAllSchemes(schemes, state.answers);
    if (!evaluation.valid) {
      return;
    }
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
        announce('Scheme filters updated.');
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
      t: translate,
      container: resultsContainer,
      focusHeading,
    });

    const eligibleCount = state.rankedResults.filter(
      (r) => r.status === 'eligible'
    ).length;
    const maybeCount = state.rankedResults.filter((r) => r.status === 'maybe').length;
    announce(
      `Results ready: ${eligibleCount} eligible schemes and ${maybeCount} schemes to verify.`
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

  wizardForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const validation = readAndValidateStep(state.stepIndex, wizardForm);
    if (!validation.valid) {
      errorEl.textContent = translate(validation.errorCode);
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
      qaAnswer.appendChild(el('p', { text: 'Checking verified schemes...' }));

      try {
        const res = await fetch('./api/qa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question }),
        });
        const data = await res.json();
        clearElement(qaAnswer);
        qaAnswer.appendChild(
          el('p', { text: data.answer || data.error || 'No answer.' })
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
                  text: s.name,
                }),
              ])
            )
          );
          qaAnswer.appendChild(list);
        }
      } catch {
        clearElement(qaAnswer);
        qaAnswer.appendChild(el('p', { text: 'Unable to reach Q&A service right now.' }));
      }
    });
  }

  showWizardStep(false);
}

initApp();
