/**
 * @fileoverview Thin Sahayak web UI bootstrap orchestrating state, i18n, navigation, and events.
 */

import { createI18nManager } from '../i18n/loader.js';
import {
  bindInteractiveEvents,
  bootstrapAppData,
  createViewRenderers,
} from './controller.js';
import { createNavigationController } from './navigation.js';
import {
  applyShellTranslations,
  bindQaForm,
  collectDom,
  createAnnouncer,
} from './shell.js';
import { createInitialState } from './state.js';

export { applyShellTranslations };

/**
 * Initializes the Sahayak web UI.
 * @param {Document} [doc]
 * @param {Window} [win]
 * @param {Function} [fetchFn]
 */
export async function initApp(doc = document, win = window, fetchFn = fetch) {
  const dom = collectDom(doc);
  const i18n = createI18nManager(fetchFn);
  const state = createInitialState();
  const announce = createAnnouncer(dom.srLive, win);

  const navState = { current: null };
  const { showWizardStep, showResults } = createViewRenderers({
    dom,
    state,
    t: i18n.t,
    announce,
    getNav: () => navState.current,
  });

  navState.current = createNavigationController({
    dom,
    state,
    onShowWizard: () => showWizardStep(false),
    onShowResults: () => showResults(false),
    doc,
    win,
  });

  const retryLoad = () =>
    bootstrapAppData({
      dom,
      state,
      i18n,
      announce,
      nav: navState.current,
      doc,
      fetchFn,
      showWizardStep,
    });

  bindInteractiveEvents({
    dom,
    state,
    i18n,
    announce,
    doc,
    showWizardStep,
    showResults,
    onRetry: retryLoad,
  });

  navState.current.bind();
  bindQaForm(dom, i18n.t, fetchFn);
  await retryLoad();
}

if (typeof document !== 'undefined') {
  initApp();
}
