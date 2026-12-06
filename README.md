# Sahayak — Government Scheme Navigator for India

**Chosen Vertical:** Societal Benefit

Sahayak is a lightweight, privacy-first web assistant that helps Indian citizens discover central and Punjab welfare schemes they may qualify for based on their personal context, explains why each scheme matched or needs verification, lists required documents as an interactive checklist, and provides step-by-step application guidance in English, Hindi, and Punjabi.

## Problem Statement

Millions of eligible citizens miss out on social pensions, scholarships, health cover, housing subsidies, and livelihood loans because eligibility rules are spread across dozens of portals in dense bureaucratic language. Citizens often do not know which schemes fit their exact age, income, state, occupation, category, or disability status—or which documents to carry before visiting a Common Service Centre (CSC) or Sewa Kendra. Sahayak bridges this gap with a plain-language, guided one-question-at-a-time flow and transparent rule evaluation that keeps all personal answers strictly in browser memory.

---

## Challenge Expectations & Evaluation Criteria Mapping

| Expectation / Criterion     | How Sahayak Delivers                                                                                                                                                                                                                         | Implementing Files                                                                                                                                                                                                                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Smart Assistant**         | Guided 8-step questionnaire (one question at a time, Back, Skip, progress indicator) plus optional feature-flagged `schemes.json`-only Q&A                                                                                                   | [index.html](index.html), [ui/wizard.js](ui/wizard.js), [engine/qa.js](engine/qa.js)                                                                                                                                                                                                                     |
| **Context-Based Decisions** | Declarative JSON rules evaluated against 8 citizen fields (`age`, `gender`, `state`, `occupation`, `annual_income`, `social_category`, `disability_status`, `student_status`), returning `eligible`, `maybe`, or `not_eligible` with reasons | [data/schemes.json](data/schemes.json), [engine/evaluator.js](engine/evaluator.js), [engine/ranker.js](engine/ranker.js)                                                                                                                                                                                 |
| **Real-World Usability**    | 17 verified Central + Punjab schemes, ranked cards, filters, interactive document checklist, printable summary, English/Hindi/Punjabi UI, official links, clear disclaimer                                                                   | [ui/results.js](ui/results.js), [i18n/en.json](i18n/en.json), [i18n/hi.json](i18n/hi.json), [i18n/pa.json](i18n/pa.json)                                                                                                                                                                                 |
| **Code Quality**            | Modular `server/`, `engine/`, `ui/`, `data/`, `i18n/`, `tests/` split, small single-purpose helpers, JSDoc, ESLint + Prettier enforced                                                                                                       | [eslint.config.js](eslint.config.js), [.prettierrc.json](.prettierrc.json), [package.json](package.json)                                                                                                                                                                                                 |
| **Security**                | Strict CSP, security headers, path-traversal blocking, `textContent`-only DOM rendering, zero client persistence/logging, server-side Q&A proxy cap (`413`)                                                                                  | [server.js](server.js), [server/headers.js](server/headers.js), [server/static.js](server/static.js), [server/qa-route.js](server/qa-route.js), [ui/dom.js](ui/dom.js), [SECURITY.md](SECURITY.md), [tests/security.test.js](tests/security.test.js)                                                     |
| **Efficiency**              | Zero runtime dependencies, vanilla ES modules, lazy-loaded locale JSONs cached in memory, compact repo under 1 MB                                                                                                                            | [package.json](package.json), [i18n/loader.js](i18n/loader.js)                                                                                                                                                                                                                                           |
| **Testing**                 | 40 automated tests covering validator, boundary rules, immutability, ranker determinism, schema validation, i18n parity, WCAG contrast, UI rendering, and security                                                                           | [tests/engine.test.js](tests/engine.test.js), [tests/schemes.schema.test.js](tests/schemes.schema.test.js), [tests/i18n.test.js](tests/i18n.test.js), [tests/accessibility.test.js](tests/accessibility.test.js), [tests/security.test.js](tests/security.test.js), [tests/ui.test.js](tests/ui.test.js) |
| **Accessibility**           | Semantic HTML, skip link, heading focus management, ARIA live announcements, >= 4.5:1 text & >= 3:1 UI contrast, >= 44 px targets, 320 px / 200% zoom, `prefers-reduced-motion`                                                              | [index.html](index.html), [ui/styles.css](ui/styles.css), [ui/wizard.js](ui/wizard.js), [ui/app.js](ui/app.js)                                                                                                                                                                                           |
| **Problem Alignment**       | Conservative `"maybe"` marking for BPL/SECC/land/certificate checks instead of guessing, plain Grade 6-8 explanations, `last_verified` + `source_url` per scheme                                                                             | [data/schemes.json](data/schemes.json), [data/schema.js](data/schema.js)                                                                                                                                                                                                                                 |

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
  RuleCheck -- "Field missing, certainty=maybe, or unresolved verify_notes" --> Maybe["Status: maybe (You may qualify - please verify)"]
  RuleCheck -- "All hard rules pass and notes informational or none" --> Elig["Status: eligible"]
  NotElig --> Rank["rankResults: status > state match > benefit_score > name"]
  Maybe --> Rank
  Elig --> Rank
  Rank --> Render["Render ranked cards, filters, doc checklist & print view"]
```

### Declarative Rule Format

Each scheme in `data/schemes.json` defines `eligibility.rules` using composable `allOf` (AND) and `anyOf` (OR) nodes over leaf rules `{ key, field, op, value, certainty?, label, reason? }`, plus optional `verify_notes` (`[{ key, text, informational? }]`):

- Supported operators (`op`): `eq`, `neq`, `in`, `gte`, `lte`, `gt`, `lt`.
- **Hard rules**: Verified criteria (`state`, `age`, `gender`, `occupation`, `student_status`, `disability_status`, and confirmed Punjab income caps) are evaluated strictly. If any leaf condition evaluates to `false`, it returns `unmet` (`not_eligible`) regardless of `certainty` or `verify_notes`.
- **Unresolved `verify_notes` vs `informational`**: Non-profile or proxy conditions (BPL/SECC-2011 lists, cultivable land ownership, no existing LPG connection, 18 artisan trades, CoV/LoR, 50%/80% disability percentage, NSP/PMAY cycle income tiers) live in `verify_notes`. When all hard rules pass and a scheme has unresolved `verify_notes` (`informational !== true`), the engine returns `"maybe"` (**"You may qualify - please verify"**) instead of a plain `"eligible"`, and never marks a user `not_eligible` for an uncollected proxy. Schemes whose hard rules all pass and whose `verify_notes` are absent or purely `informational: true` (such as `atal-pension-yojana`, `pmsby`, `sukanya-samriddhi`, `punjab-post-matric-sc`, `punjab-ashirwad`) return `"eligible"`.
- **`certainty: "maybe"`**: Reserved for genuine conditional exceptions where our profile cannot disambiguate (`punjab-old-age-pension` for `gender === "other"`, and `punjab-ashirwad` for `social_category === "general"` widow's daughter/Christian family).
- **Missing fields**: Skipping a question leaves that field `null`; if no hard rule fails, any scheme needing that field is marked `"maybe"` and states which field is needed.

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
├── server.js                    # Zero-dep HTTP entry point, /api/config, and route dispatch
├── server/
│   ├── headers.js               # CSP, security response headers, and JSON/text helpers
│   ├── static.js                # Directory/extension allowlist, TRACED_ASSET_PATHS, static serving
│   └── qa-route.js              # Feature-flagged /api/qa handler, 16 KB cap, optional LLM proxy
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
    ├── engine.test.js           # Validator, boundary rules, immutability, ranker & Q&A tests
    ├── i18n.test.js             # Full key/placeholder parity across en, hi, pa & lazy loading
    ├── schemes.schema.test.js   # Dataset schema, HTTPS URLs, invalid-scheme rejection tests
    ├── security.test.js         # No innerHTML/storage/logs, traversal, server modules, 405/413
    └── ui.test.js               # Pure-JS mock DOM tests for dom.js, wizard.js, results.js, app.js
```

### Worked Example Profiles (Actual Engine Output)

1. **62-year-old male farmer in Punjab** (`annual_income: 55000`, `social_category: "general"`, `disability_status: false`, `student_status: false`):
   - **Eligible (`1`)**:
     - `pmsby` — _"You match all checked rules: age 18 or older; age 70 or younger."_
   - **You may qualify - please verify (`5`)**:
     - `punjab-smart-ration-card` — _"You match: resident of Punjab. Needs official verification: Inclusion depends on NFSA Priority Household (PHH) or Antyodaya Anna Yojana (AAY) verification by Punjab Food & Civil Supplies rather than a single income figure."_
     - `ayushman-bharat-pmjay` — _"Needs official verification: Senior citizens aged 70 or older are universally covered. For people under 70, eligibility depends on SECC-2011 deprivation or state ration/welfare lists rather than a single income limit."_
     - `pmay-housing` — _"You match: adult head or applicant (age 18 or older). Needs official verification: Family must not own a pucca house anywhere in India. PMAY-U covers EWS (up to Rs. 3 lakh), LIG (up to Rs. 6 lakh), and MIG (up to Rs. 9 lakh in PMAY-U 2.0); PMAY-G uses rural SECC-2011 housing deprivation data."_
     - `pm-kisan` — _"You match: adult farmer (age 18 or older); farmer occupation. Needs official verification: PM-KISAN has no fixed income cap, but excludes income-tax payers, government officers, and institutional landholders, and requires cultivable land in your name."_
     - `ignoaps` — _"You match: age 60 or older. Needs official verification: Requires your household to be listed under official Below Poverty Line (BPL) criteria defined by your state."_
   - **Not Eligible (`11`)**: `punjab-post-matric-sc`, `punjab-old-age-pension` (men require age 65+), `punjab-disability-pension`, `punjab-ashirwad`, `pm-vishwakarma`, `nsp-central-sector`, `pm-ujjwala`, `pm-svanidhi`, `sukanya-samriddhi`, `igndps`, `atal-pension-yojana`.

2. **25-year-old female street vendor in Delhi** (`annual_income: 90000`, `social_category: "obc"`, `disability_status: false`, `student_status: false`):
   - **Eligible (`2`)**:
     - `atal-pension-yojana` — _"You match all checked rules: age 18 or older; age 40 or younger."_ (Informational note: savings bank / Post Office account required).
     - `pmsby` — _"You match all checked rules: age 18 or older; age 70 or younger."_
   - **You may qualify - please verify (`4`)**:
     - `ayushman-bharat-pmjay` — _"Needs official verification: Senior citizens aged 70 or older are universally covered. For people under 70, eligibility depends on SECC-2011 deprivation or state ration/welfare lists rather than a single income limit."_
     - `pmay-housing` — _"You match: adult head or applicant (age 18 or older). Needs official verification: Family must not own a pucca house anywhere in India. PMAY-U covers EWS (up to Rs. 3 lakh), LIG (up to Rs. 6 lakh), and MIG (up to Rs. 9 lakh in PMAY-U 2.0); PMAY-G uses rural SECC-2011 housing deprivation data."_
     - `pm-ujjwala` — _"You match: adult woman applicant; age 18 or older. Needs official verification: Household must have no existing LPG connection and qualify under SC/ST, AAY/BPL/SECC-2011, PMAY-G, or the 14-point poor household declaration."_
     - `pm-svanidhi` — _"You match: adult applicant (age 18 or older); street vendor occupation. Needs official verification: Applicant must vend in an urban area and hold a Certificate of Vending (CoV), Vendor ID, or Urban Local Body Letter of Recommendation (LoR)."_
   - **Not Eligible (`11`)**: `punjab-post-matric-sc`, `punjab-old-age-pension`, `punjab-disability-pension`, `pm-vishwakarma`, `punjab-ashirwad`, `nsp-central-sector`, `punjab-smart-ration-card`, `pm-kisan`, `sukanya-samriddhi`, `igndps`, `ignoaps`.

3. **20-year-old SC student with disability in Punjab** (`occupation: "unemployed"`, `annual_income: 50000`, `social_category: "sc"`, `disability_status: true`, `student_status: true`):
   - **Eligible (`3`)**:
     - `punjab-post-matric-sc` — _"You match all checked rules: domicile of Punjab; enrolled post-matric student; Scheduled Caste (SC) student; annual family income Rs. 2,50,000 or less."_
     - `atal-pension-yojana` — _"You match all checked rules: age 18 or older; age 40 or younger."_
     - `pmsby` — _"You match all checked rules: age 18 or older; age 70 or younger."_
   - **You may qualify - please verify (`6`)**:
     - `punjab-disability-pension` — _"You match: resident of Punjab; person with disability; age 18 or older; annual income Rs. 60,000 or less. Needs official verification: Requires a valid disability certificate showing 50% or more disability (any percentage for mental disability) plus Punjab landholding limits."_
     - `punjab-smart-ration-card` — _"You match: resident of Punjab. Needs official verification: Inclusion depends on NFSA Priority Household (PHH) or Antyodaya Anna Yojana (AAY) verification by Punjab Food & Civil Supplies rather than a single income figure."_
     - `ayushman-bharat-pmjay` — _"Needs official verification: Senior citizens aged 70 or older are universally covered. For people under 70, eligibility depends on SECC-2011 deprivation or state ration/welfare lists rather than a single income limit."_
     - `pmay-housing` — _"You match: adult head or applicant (age 18 or older). Needs official verification: Family must not own a pucca house anywhere in India. PMAY-U covers EWS (up to Rs. 3 lakh), LIG (up to Rs. 6 lakh), and MIG (up to Rs. 9 lakh in PMAY-U 2.0); PMAY-G uses rural SECC-2011 housing deprivation data."_
     - `nsp-central-sector` — _"You match: currently enrolled student; age 18 or older; age 25 or younger. Needs official verification: Family income limits cited across recent NSP cycles range from Rs. 4.5 lakh to Rs. 8 lakh; applicants must also score above the 80th percentile in Class 12 and pursue a regular college degree."_
     - `igndps` — _"You match: age 18 or older; person with disability. Needs official verification: Requires official BPL household status and a certified severe or multiple disability of 80% or more (or dwarfism)."_
   - **Not Eligible (`8`)**: `punjab-old-age-pension`, `punjab-ashirwad`, `pm-vishwakarma`, `pm-kisan`, `pm-ujjwala`, `pm-svanidhi`, `sukanya-samriddhi`, `ignoaps`.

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

#### `npm test` (40/40 passed across 8 suites)

```text
> sahayak@1.0.0 test
> node --test tests/*.test.js

TAP version 13
ok 1 - Accessibility color contrast and CSS safeguards (3/3 passed)
ok 2 - Input validator (4/4 passed)
ok 3 - Eligibility evaluator boundary and edge cases (10/10 passed)
ok 4 - Ranker and filter helpers (4/4 passed)
ok 5 - i18n translation files and lazy loader (4/4 passed)
ok 6 - schemes.json dataset validation (4/4 passed)
ok 7 - Security and safe rendering checks (8/8 passed)
ok 8 - UI DOM helpers, wizard renderer, and results view (3/3 passed)
# tests 40
# suites 8
# pass 40
# fail 0
# duration_ms 238.526
```

#### `npm run test:coverage`

```text
file                    | line % | branch % | funcs %
------------------------|--------|----------|--------
data/schema.js          |  99.19 |    99.00 |  100.00
engine/evaluator.js     |  99.11 |    93.66 |  100.00
engine/qa.js            |  98.53 |    83.33 |   88.89
engine/ranker.js        | 100.00 |    87.50 |  100.00
engine/validator.js     |  97.59 |    98.41 |  100.00
i18n/loader.js          |  97.67 |    57.14 |   66.67
server.js               |  93.83 |    82.61 |   80.00
server/headers.js       | 100.00 |   100.00 |  100.00
server/qa-route.js      | 100.00 |    93.48 |  100.00
server/static.js        |  95.87 |    86.11 |  100.00
ui/app.js               |  23.43 |    71.43 |   16.67
ui/dom.js               | 100.00 |   100.00 |  100.00
ui/results.js           |  99.36 |    71.83 |  100.00
ui/wizard.js            | 100.00 |    86.21 |  100.00
all files               |  90.80 |    90.45 |   95.58
```

_(UI modules `ui/dom.js`, `ui/wizard.js`, `ui/results.js`, and `applyShellTranslations` in `ui/app.js` are tested via pure-JS mock DOM tests in `tests/ui.test.js`, alongside Lighthouse accessibility/best-practices and CSP static security audits.)_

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
3. **Simplified 8-field model, advisory `verify_notes`, and `"maybe"` rules**: To keep the questionnaire short and accessible, non-profile conditions (land size, house square-footage, BPL/SECC-2011 lists, LPG connection ownership, disability percentage, Class 12 percentile, ULB certificates) are captured as advisory `verify_notes` (shown on each result card without excluding users), while genuine ambiguous profile branches remain `certainty: "maybe"`:
   - **Advisory `verify_notes`**:
     - `pm-kisan`: excludes income-tax payers/officials and requires cultivable land.
     - `ayushman-bharat-pmjay`: `70+` universal cover; under 70 depends on SECC-2011 or state ration/welfare lists.
     - `atal-pension-yojana`: requires savings bank/Post Office account; taxpayers excluded from co-contribution.
     - `pm-ujjwala`: requires no existing LPG connection and SC/ST/AAY/BPL/SECC-2011/14-point poor household status.
     - `pmay-housing`: requires owning no pucca house; spans PMAY-U EWS/LIG/MIG (Rs. 3L/6L/9L) and PMAY-G SECC-2011 data.
     - `nsp-central-sector`: cycle income caps range Rs. 4.5L–8L plus >80th percentile Class 12 merit.
     - `ignoaps` / `igndps`: require official BPL household status (and >= 80% severe disability for IGNDPS).
     - `pm-svanidhi`: requires urban vending + Certificate of Vending (CoV) or ULB Letter of Recommendation.
     - `pm-vishwakarma`: covers 18 traditional trades, 1 member per family, no recent PMEGP/Mudra/SVANidhi loan.
     - `punjab-old-age-pension`: Rs. 60,000 income cap and women `58+` / men `65+` are confirmed against Punjab SSWCD guidelines; spouses must also stay within 2.5 acres irrigated / 5 acres dry land and 200 sq m urban house limits.
     - `punjab-disability-pension`: requires >= 50% certified disability (any % for mental disability) and Punjab landholding limits.
     - `punjab-smart-ration-card`: depends on NFSA Priority Household / AAY verification.
   - **`certainty: "maybe"` rules**:
     - `punjab-old-age-pension`: `gender === "other"` with `age >= 58`.
     - `punjab-ashirwad`: `social_category === "general"` (qualifies only for Christian families or daughters of widows).
4. **Translation review**: English, Hindi, and Punjabi translations were authored carefully for Grade 6–8 readability, but Hindi (`hi.json`) and Punjabi (`pa.json`) strings have not yet undergone formal native-speaker / regional department review.
