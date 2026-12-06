# Sahayak — Government Scheme Navigator for India

**Chosen Vertical:** Societal Benefit

Sahayak is a lightweight, privacy-first web assistant that helps Indian citizens discover central and Punjab welfare schemes they may qualify for based on their personal context, explains why each scheme matched or needs verification, lists required documents as an interactive checklist, and provides step-by-step application guidance in English, Hindi, and Punjabi.

## Problem Statement

Millions of eligible citizens miss out on social pensions, scholarships, health cover, housing subsidies, and livelihood loans because eligibility rules are spread across dozens of portals in dense bureaucratic language. Citizens often do not know which schemes fit their exact age, income, state, occupation, category, or disability status—or which documents to carry before visiting a Common Service Centre (CSC) or Sewa Kendra. Sahayak bridges this gap with a plain-language, guided one-question-at-a-time flow and transparent rule evaluation that keeps all personal answers strictly in browser memory.

---

## Challenge Expectations & Evaluation Criteria Mapping

| Expectation / Criterion     | How Sahayak Delivers                                                                                                                                                                                                                         | Implementing Files                                                                                                                                                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Smart Assistant**         | Guided 8-step questionnaire (one question at a time, Back, Skip, progress indicator) plus optional feature-flagged `schemes.json`-only Q&A                                                                                                   | [index.html](index.html), [ui/wizard.js](ui/wizard.js), [engine/qa.js](engine/qa.js)                                                                                                                                                                               |
| **Context-Based Decisions** | Declarative JSON rules evaluated against 8 citizen fields (`age`, `gender`, `state`, `occupation`, `annual_income`, `social_category`, `disability_status`, `student_status`), returning `eligible`, `maybe`, or `not_eligible` with reasons | [data/schemes.json](data/schemes.json), [engine/evaluator.js](engine/evaluator.js), [engine/ranker.js](engine/ranker.js)                                                                                                                                           |
| **Real-World Usability**    | 17 verified Central + Punjab schemes, ranked cards, filters, interactive document checklist, printable summary, English/Hindi/Punjabi UI, official links, clear disclaimer                                                                   | [ui/results.js](ui/results.js), [i18n/en.json](i18n/en.json), [i18n/hi.json](i18n/hi.json), [i18n/pa.json](i18n/pa.json)                                                                                                                                           |
| **Code Quality**            | Modular `engine/`, `ui/`, `data/`, `i18n/`, `tests/` split, pure functions, JSDoc on exported APIs, ESLint + Prettier enforced                                                                                                               | [eslint.config.js](eslint.config.js), [.prettierrc.json](.prettierrc.json), [package.json](package.json)                                                                                                                                                           |
| **Security**                | Strict CSP, security headers, path-traversal blocking, `textContent`-only DOM rendering, zero client persistence/logging, server-side Q&A proxy cap (`413`)                                                                                  | [server.js](server.js), [ui/dom.js](ui/dom.js), [SECURITY.md](SECURITY.md), [tests/security.test.js](tests/security.test.js)                                                                                                                                       |
| **Efficiency**              | Zero runtime dependencies, vanilla ES modules, lazy-loaded locale JSONs cached in memory, compact repo under 1 MB                                                                                                                            | [package.json](package.json), [i18n/loader.js](i18n/loader.js)                                                                                                                                                                                                     |
| **Testing**                 | 33 automated tests covering validator, boundary rules, immutability, ranker determinism, schema validation, i18n parity, WCAG contrast, and security                                                                                         | [tests/engine.test.js](tests/engine.test.js), [tests/schemes.schema.test.js](tests/schemes.schema.test.js), [tests/i18n.test.js](tests/i18n.test.js), [tests/accessibility.test.js](tests/accessibility.test.js), [tests/security.test.js](tests/security.test.js) |
| **Accessibility**           | Semantic HTML, skip link, heading focus management, ARIA live announcements, >= 4.5:1 text & >= 3:1 UI contrast, >= 44 px targets, 320 px / 200% zoom, `prefers-reduced-motion`                                                              | [index.html](index.html), [ui/styles.css](ui/styles.css), [ui/wizard.js](ui/wizard.js), [ui/app.js](ui/app.js)                                                                                                                                                     |
| **Problem Alignment**       | Conservative `"maybe"` marking for BPL/SECC/land/certificate checks instead of guessing, plain Grade 6-8 explanations, `last_verified` + `source_url` per scheme                                                                             | [data/schemes.json](data/schemes.json), [data/schema.js](data/schema.js)                                                                                                                                                                                           |

---

## Approach and Decision Logic

Sahayak uses a deterministic, rule-based eligibility engine rather than opaque heuristics or ungrounded LLM guesses:

```mermaid
flowchart TD
  Start["Citizen opens Sahayak"] --> Lang["Lazy-load locale JSON (en / hi / pa)"]
  Lang --> Step["Show 1 question at a time + focus heading"]
  Step --> Action{"User action"}
  Action -- "Back" --> Prev["Return to previous step"] --> Step
  Action -- "Skip" --> NullField["Set field = null"] --> NextOrEval
  Action -- "Next / Submit" --> Validate{"validateField(field, value)"}
  Validate -- "Invalid" --> Err["Show role=alert error"] --> Step
  Validate -- "Valid" --> SaveMem["Store in browser memory only"] --> NextOrEval{"More steps?"}
  NextOrEval -- "Yes" --> Step
  NextOrEval -- "No" --> Eval["evaluateAllSchemes(schemes, profile)"]
  Eval --> RuleCheck{"Evaluate allOf / anyOf rules"}
  RuleCheck -- "Strict rule fails" --> NotElig["Status: not_eligible"]
  RuleCheck -- "Field missing OR certainty = maybe" --> Maybe["Status: maybe (list needed info / official check)"]
  RuleCheck -- "All strict rules pass" --> Elig["Status: eligible"]
  NotElig --> Rank["rankResults: status > state match > benefit_score > name"]
  Maybe --> Rank
  Elig --> Rank
  Rank --> Render["Render ranked cards, filters, doc checklist & print view"]
```

### Declarative Rule Format

Each scheme in `data/schemes.json` defines `eligibility.rules` using composable `allOf` (AND) and `anyOf` (OR) nodes over leaf rules `{ key, field, op, value, certainty?, label, reason? }`:

- Supported operators (`op`): `eq`, `neq`, `in`, `gte`, `lte`, `gt`, `lt`.
- **Fail-fast correctness**: If a leaf condition evaluates to `false` (for example, `disability_status: false` when `true` is required), it returns `unmet` (`not_eligible`) even if `certainty` is `"maybe"`.
- **`certainty: "maybe"`**: When a rule's base condition passes (or is an approximate proxy for BPL, SECC-2011, income-tax exclusion, or certificate percentage), `certainty: "maybe"` prevents false certainty and surfaces the exact verification `reason` to the citizen.
- **Missing fields**: Skipping a question leaves that field `null`; if no strict rule fails, any scheme needing that field is marked `"maybe"` and states which field is needed.

---

## How It Works

### Architecture & Folder Tree

```text
sahayak/
├── .env.example                 # Feature-flag & optional proxy defaults (ENABLE_QA=false)
├── .gitignore                   # Excludes node_modules, .env, coverage, Lighthouse reports
├── .prettierrc.json             # Code formatting rules
├── eslint.config.js             # ESLint v9 flat config
├── index.html                   # Semantic HTML shell + CSP meta tag
├── package.json                 # Zero runtime deps; scripts & Node >=18 engine
├── package-lock.json            # Locked devDependency tree
├── SECURITY.md                  # Detailed security controls & file map
├── server.js                    # Zero-dep HTTP server, security headers, safe paths, Q&A proxy
├── data/
│   ├── schema.js                # Declarative schema & dataset validator
│   └── schemes.json             # 17 verified schemes (12 Central + 5 Punjab)
├── engine/
│   ├── validator.js             # Input normalization & validation for 8 citizen fields
│   ├── evaluator.js             # Pure allOf/anyOf rule evaluator + i18n message keys
│   ├── ranker.js                # Deterministic ranking & status/scope/category filters
│   └── qa.js                    # Grounded keyword Q&A over schemes.json only
├── i18n/
│   ├── loader.js                # Lazy-loading, in-memory cached locale manager
│   ├── en.json                  # English UI, states, docs, steps, rules
│   ├── hi.json                  # Hindi UI, states, docs, steps, rules
│   └── pa.json                  # Punjabi UI, states, docs, steps, rules
├── ui/
│   ├── app.js                   # App coordinator, i18n switching, ARIA live announcements
│   ├── dom.js                   # Safe DOM helpers (textContent only) & URL sanitization
│   ├── results.js               # Ranked results, filters, document checklist, print summary
│   ├── styles.css               # Accessible WCAG AA styles, 320px/200% zoom, @media print
│   └── wizard.js                # Guided 8-step questionnaire & heading focus management
└── tests/
    ├── accessibility.test.js    # WCAG AA contrast ratios, reduced-motion, 44px target checks
    ├── engine.test.js           # Validator, boundary rules, immutability, ranker tests
    ├── i18n.test.js             # Full key/placeholder parity across en, hi, pa & lazy loading
    ├── schemes.schema.test.js   # Dataset schema, HTTPS URLs, invalid-scheme rejection tests
    └── security.test.js         # No innerHTML/storage/logs, path traversal, headers, 405/413
```

### Worked Example Profiles (Actual Engine Output)

1. **62-year-old male farmer in Punjab** (`annual_income: 55000`, `social_category: "general"`, `disability_status: false`, `student_status: false`):
   - **Eligible (`1`)**: `pmsby` — _"You match all checked rules: age 18 or older; age 70 or younger."_
   - **May Qualify (`5`)**: `punjab-smart-ration-card` (verify NFSA PHH/AAY criteria), `ayushman-bharat-pmjay` (verify SECC-2011 for age < 70), `pmay-housing` (verify no pucca house & income tier), `pm-kisan` (_"You match: adult farmer (age 18 or older); farmer occupation. Needs official verification: PM-KISAN has no fixed income cap, but excludes income-tax payers, government officers, and institutional landholders, and requires cultivable land in your name."_), `ignoaps` (age 60+ matched; verify BPL status).
   - **Not Eligible (`11`)**: Includes `punjab-old-age-pension` (men require age 65+), `punjab-disability-pension`, `pm-vishwakarma`, etc.

2. **25-year-old female street vendor in Delhi** (`annual_income: 90000`, `social_category: "obc"`, `disability_status: false`, `student_status: false`):
   - **Eligible (`2`)**: `atal-pension-yojana` (age 18–40), `pmsby` (age 18–70).
   - **May Qualify (`4`)**: `ayushman-bharat-pmjay`, `pmay-housing`, `pm-ujjwala` (adult woman matched; verify poor household & no-LPG declaration), `pm-svanidhi` (_"You match: street vendor occupation. Needs official verification: Applicant must be an adult urban street vendor holding a Certificate of Vending (CoV), Vendor ID, or Urban Local Body Letter of Recommendation (LoR)."_).
   - **Not Eligible (`11`)**: All Punjab state schemes, student scholarships, senior pensions, `pm-vishwakarma`, etc.

3. **20-year-old SC student with disability in Punjab** (`occupation: "unemployed"`, `annual_income: 50000`, `social_category: "sc"`, `disability_status: true`, `student_status: true`):
   - **Eligible (`3`)**: `punjab-post-matric-sc` (_"You match all checked rules: domicile of Punjab; enrolled post-matric student; Scheduled Caste (SC) student; annual family income Rs. 2,50,000 or less."_), `atal-pension-yojana`, `pmsby`.
   - **May Qualify (`6`)**: `punjab-disability-pension` (Punjab, age 18+, income <= Rs. 60,000 matched; verify 50%+ disability certificate & land limits), `punjab-smart-ration-card`, `ayushman-bharat-pmjay`, `pmay-housing`, `nsp-central-sector` (verify 80th percentile Class 12 merit), `igndps` (verify BPL & 80%+ severe disability).
   - **Not Eligible (`8`)**: Senior/marriage/farmer/artisan/vendor schemes.

---

## Run and Test

> **Important:** Because the UI uses native ES modules (`<script type="module">`) and fetches JSON files (`data/schemes.json`, `i18n/*.json`), browsers block `file://` requests via CORS. Always run the app over `http://` using `npm start`.

### Setup & Run

```powershell
npm install
npm start
# Open http://localhost:3000 in your browser
```

To optionally enable the `schemes.json`-only Q&A box (off by default), copy `.env.example` to `.env` and start with `ENABLE_QA=true` (and optionally `LLM_API_URL`, `LLM_API_KEY`, `LLM_MODEL` for server-side proxying; never commit `.env`).

### Automated Verification Output

#### `npm test` (33/33 passed across 7 suites)

```text
> sahayak@1.0.0 test
> node --test tests/*.test.js

TAP version 13
ok 1 - Accessibility color contrast and CSS safeguards (3/3 passed)
ok 2 - Input validator (4/4 passed)
ok 3 - Eligibility evaluator boundary and edge cases (9/9 passed)
ok 4 - Ranker and filter helpers (3/3 passed)
ok 5 - i18n translation files and lazy loader (4/4 passed)
ok 6 - schemes.json dataset validation (4/4 passed)
ok 7 - Security and safe rendering checks (6/6 passed)
# tests 33
# suites 7
# pass 33
# fail 0
# duration_ms 177.2699
```

#### `npm run test:coverage`

```text
file                    | line % | branch % | funcs %
------------------------|--------|----------|--------
data/schema.js          |  99.11 |    98.77 |  100.00
engine/evaluator.js     |  94.55 |    86.55 |   94.44
engine/qa.js            |  86.03 |    61.90 |   88.89
engine/ranker.js        |  96.92 |    80.00 |  100.00
engine/validator.js     |  95.58 |    93.55 |  100.00
i18n/loader.js          |  97.67 |    57.14 |   66.67
server.js               |  79.26 |    84.21 |   78.57
all files               |  73.35 |    86.96 |   89.47
```

_(Browser DOM rendering modules in `ui/` are verified via Lighthouse, CSP/DOM static security tests, and pure helper unit tests rather than JSDOM.)_

#### `npm run lint` and `npm run format:check`

```text
> sahayak@1.0.0 lint
> eslint .

> sahayak@1.0.0 format:check
> prettier --check .

Checking formatting...
All matched files use Prettier code style!
```

---

## Accessibility

### Accessibility Checklist

- [x] Skip-to-content link (`#skip-link`) jumping straight to `#main-content`.
- [x] Semantic landmarks (`<header>`, `<main>`, `<footer>`, `<article>`, `<fieldset>`, `<legend>`).
- [x] Explicit `<label>` associations on all inputs, selects, checkboxes, radio options, and language picker.
- [x] Keyboard-only navigation (`Tab`, `Shift+Tab`, `Arrow` keys on radios, `Enter` to advance/submit, `Escape` to clear step errors) with zero keyboard traps.
- [x] Visible `:focus-visible` outlines (`5.18:1` on light surfaces, `5.44:1` `#ffd166` on header blue).
- [x] Programmatic focus management: focus moves to each step's `<h2>` heading (`tabindex="-1"`) and to `#results-heading` on completion.
- [x] ARIA live region (`#sr-live`, `aria-live="polite"`) announcing step progress, filter updates, results summary, and `"Language changed to ..."` plus dynamic `<html lang>` updates (`en`, `hi`, `pa`).
- [x] Automated WCAG AA contrast verification ([tests/accessibility.test.js](tests/accessibility.test.js)): all 17 text/background pairs >= `4.5:1` (`6.30:1`–`16.52:1`) and all 9 UI border/focus pairs >= `3.0:1` (`3.64:1`–`5.44:1`).
- [x] >= 44×44 px touch targets on buttons, selects, footer links, skip link, and document checklist labels.
- [x] Responsive 320 px layout, 200% zoom reflow (`overflow-wrap: anywhere`), `@media (prefers-reduced-motion: reduce)`, and Grade 6–8 plain language.

### Lighthouse & Axe Audit Results

- **Lighthouse `13.7.0`** (run against live `http://127.0.0.1:3456` in headless Chrome):
  - **Accessibility:** **100 / 100** (`24/24` applicable audits passed, `0` failed)
  - **Best Practices:** **100 / 100** (`0` browser console errors)
- **Standalone `@axe-core/cli` note:** Running `npx @axe-core/cli` directly failed because its bundled ChromeDriver (`v154`) did not match the locally installed Chrome (`v158`). Lighthouse `13.7.0` executes `axe-core` internally over Chrome DevTools Protocol to compute the `100 / 100` Accessibility score above.

---

## Security

Sahayak stores no user data on disk, in cookies, or in `localStorage`/`sessionStorage`, logs no personal input, blocks directory traversal and private dotfiles on the static server, enforces strict Content Security Policy headers and `textContent`-only DOM rendering, and keeps Q&A disabled (`403`) by default with a 16 KB body cap. See [SECURITY.md](SECURITY.md) for the full table of controls and implementing files.

---

## Efficiency

- **Zero runtime dependencies**: `"dependencies"` in `package.json` is empty; only Node.js built-ins (`node:http`, `node:fs/promises`, `node:path`, `node:test`) run in production. ESLint and Prettier are dev-only.
- **Lazy-loaded i18n**: Only the active locale JSON (`~25 KB`) is fetched at startup; Hindi or Punjabi JSON files load on demand and are cached in memory.
- **Repository size** (`git count-objects -vH` measured before final README commit; well under the 10 MB limit):
  ```text
  count: 86
  size: 188.59 KiB
  ```

---

## Assumptions and Limitations

1. **Guidance only, not an official determination**: Sahayak provides indicative eligibility matching. Final approval rests solely with the concerned Central or State department.
2. **Schemes change over time**: Benefits, deadlines, income caps, and application portals can be revised by government notifications. Every scheme carries a `last_verified` date (`2026-12-06`) and direct `official_url` + `source_url` links so citizens can confirm current rules.
3. **Simplified 8-field model & `"maybe"` proxies**: To keep the questionnaire short and accessible, fields like cultivable land size, urban house square-footage, BPL/SECC-2011 list inclusion, LPG connection ownership, disability percentage, and Class 12 percentile are not asked directly. Instead, affected schemes use `certainty: "maybe"` rules:
   - `pm-kisan`: `tax_proxy` (`maybe`) — no fixed income cap; excludes income-tax payers/officials and requires cultivable land.
   - `ayushman-bharat-pmjay`: `secc_deprivation` (`maybe` under age 70) — depends on SECC-2011/state lists rather than a single income cap (`70+` is universally eligible).
   - `pm-ujjwala`: `sc_st_check` & `poor_household_check` (`maybe`) — requires no existing LPG connection and poor/14-point/AAY/BPL status.
   - `pmay-housing`: `adult_head_check` & `income_housing_check` (`maybe`, up to Rs. 9 lakh) — spans PMAY-U EWS/LIG/MIG tiers and rural PMAY-G SECC data, and requires owning no pucca house.
   - `nsp-central-sector`: `income_merit_check` (`maybe`, up to Rs. 8 lakh) — guidelines vary between Rs. 4.5 lakh and Rs. 8 lakh and require >80th percentile in Class 12.
   - `ignoaps` / `igndps`: `bpl_check` / `bpl_severe_disability` (`maybe`) — require official BPL status (and >= 80% disability for IGNDPS).
   - `pm-svanidhi`: `adult_vendor_check` (`maybe`) — requires an urban Certificate of Vending (CoV) or ULB Letter of Recommendation.
   - `pm-vishwakarma`: `artisan_trades_check` (`maybe`) — restricted to 18 specified traditional trades, 1 member per family, and no recent PMEGP/Mudra/SVANidhi loan.
   - `punjab-old-age-pension`: `income_60000` (Rs. 60,000 cap) and women `58+` / men `65+` are confirmed against Punjab SSWCD guidelines, while `other` gender age uses `certainty: "maybe"`. Additional Punjab property limits (max 2.5 acres irrigated / 5 acres dry land, or 200 sq m urban house) are noted in documents/limitations.
   - `punjab-disability-pension`: `disability_pct_check` (`maybe`) — requires >= 50% certified disability (any % for mental disability) and Punjab land limits.
   - `punjab-ashirwad`: `general_exception` (`maybe`) — General category qualifies only for Christian families or daughters of widows.
   - `punjab-smart-ration-card`: `nfsa_verification` (`maybe`) — depends on NFSA Priority Household / AAY verification.
4. **Translation review**: English, Hindi, and Punjabi translations were authored carefully for Grade 6–8 readability, but Hindi (`hi.json`) and Punjabi (`pa.json`) strings have not yet undergone formal native-speaker / regional department review.
