/**
 * @fileoverview Section navigation controller for Eligibility Check, How It Works, and Privacy views.
 */

const HASH_PANEL_MAP = Object.freeze({
  '#how-it-works-card': 'how',
  '#info-how-it-works': 'how',
  '#footer-privacy': 'privacy',
  '#info-privacy': 'privacy',
});

/**
 * Updates active navigation state and `aria-current="page"` on top header links.
 * @param {Array<[HTMLElement|null, boolean]>} linkPairs
 */
function updateNavLinks(linkPairs) {
  for (const [link, active] of linkPairs) {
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

/**
 * Attaches click handlers to header/footer section anchor links.
 * @param {Document} doc
 * @param {(tab: 'how'|'privacy') => void} showInfoPanel
 * @param {() => void} showActiveCheck
 */
function bindAnchorLinks(doc, showInfoPanel, showActiveCheck) {
  for (const anchor of doc.querySelectorAll(
    '.site-header a[href^="#"], .site-footer a[href^="#"]'
  )) {
    anchor.addEventListener('click', (event) => {
      event.preventDefault();
      const targetId = anchor.getAttribute('href').slice(1);
      if (targetId === 'how-it-works-card') {
        showInfoPanel('how');
      } else if (targetId === 'footer-privacy') {
        showInfoPanel('privacy');
      } else {
        showActiveCheck();
      }
    });
  }
}

/**
 * Hides both informational sections inside `<main>`.
 * @param {Record<string, HTMLElement|null>} dom
 */
function hidePanelsDom(dom) {
  if (dom.infoHowPanel) dom.infoHowPanel.hidden = true;
  if (dom.infoPrivacyPanel) dom.infoPrivacyPanel.hidden = true;
}

/**
 * Reveals one info panel while hiding the interactive check workspace and results views.
 * @param {Record<string, HTMLElement|null>} dom
 * @param {'how'|'privacy'} tab
 */
function revealInfoPanelDom(dom, tab) {
  const panel = tab === 'how' ? dom.infoHowPanel : dom.infoPrivacyPanel;
  if (!panel) return null;
  hidePanelsDom(dom);
  if (dom.navigatorWorkspace) dom.navigatorWorkspace.hidden = true;
  dom.wizardSection.hidden = true;
  dom.resultsSection.hidden = true;
  panel.hidden = false;
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  panel.focus({ preventScroll: true });
  return panel;
}

/**
 * Creates a view-switching controller for the main check, How It Works, and Privacy panels.
 * @param {Object} opts
 * @param {Record<string, HTMLElement|null>} opts.dom
 * @param {Record<string, any>} opts.state
 * @param {() => void} opts.onShowWizard
 * @param {() => void} opts.onShowResults
 * @param {Document} [opts.doc]
 * @param {Window} [opts.win]
 */
export function createNavigationController({
  dom,
  state,
  onShowWizard,
  onShowResults,
  doc = document,
  win = window,
}) {
  const setActiveNav = (tab) =>
    updateNavLinks([
      [dom.navCheckLink, tab === 'check'],
      [dom.navHowLink, tab === 'how'],
      [dom.navPrivacyLink, tab === 'privacy'],
    ]);

  const hideInfoPanels = () => hidePanelsDom(dom);
  const showInfoPanel = (tab) => {
    if (revealInfoPanelDom(dom, tab)) setActiveNav(tab);
  };

  const showActiveCheck = () => {
    hideInfoPanels();
    setActiveNav('check');
    if (state.view === 'results' && state.rankedResults.length > 0) onShowResults();
    else onShowWizard();
    const target = state.view === 'results' ? dom.resultsSection : dom.navigatorWorkspace;
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const syncPanelFromHash = () => {
    const panel = HASH_PANEL_MAP[win.location?.hash || ''];
    if (panel) showInfoPanel(panel);
  };

  const bind = () => {
    dom.backFromHowBtn?.addEventListener('click', showActiveCheck);
    dom.backFromPrivacyBtn?.addEventListener('click', showActiveCheck);
    win.addEventListener?.('hashchange', syncPanelFromHash);
    bindAnchorLinks(doc, showInfoPanel, showActiveCheck);
  };

  return {
    setActiveNav,
    hideInfoPanels,
    showInfoPanel,
    showActiveCheck,
    syncPanelFromHash,
    bind,
  };
}
