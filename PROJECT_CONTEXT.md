# Retirement Income Planner: project context
Updated 2026-12-23.

## Architecture
React 18 + Vite. Main UI and household projection engine are in `src/App.jsx`; reusable pension/TFSA/OAS calculations are in `src/calc/retirement.js`; Node tests are in `tests/`. User inputs are persisted in browser sessionStorage.

## Implemented in this version
- DB pension input can be treated as today's value or as an amount already projected to pension start age.
- Separate pre-commencement pension escalation and post-commencement pension indexing assumptions. Pension value at commencement is shown in future dollars and converted to today's purchasing power using household inflation.
- TFSA current balance, annual contributions, expected return and optional monthly retirement withdrawals.
- TFSA contributions increase with household inflation until retirement; TFSA growth and withdrawals are projected annually.
- TFSA withdrawals are included in take-home cash flow but excluded from taxable income, OAS recovery, GIS income testing and pension splitting.
- TFSA balances are included in year-by-year asset balances and the spouse income breakdown.
- OAS gross amount, recovery-tax monthly equivalent and net OAS are shown in the selected-year spouse breakdown and OAS/GIS table. The household year-by-year table shows combined monthly-equivalent recovery.
- OAS recovery deduction is reflected in the income-tax calculation as a line-23500 style deduction. The UI notes that actual withholding follows the prior-year income July-to-June schedule; projection displays an annualized monthly equivalent in the income year.
- Existing CPP, GIS, RRSP/RRIF, pension splitting, federal/BC tax estimates, summary and year-by-year projections retained.

## Calculation conventions
- Tax and benefit parameters in `src/App.jsx` are 2026 planning estimates and must be verified against CRA/ESDC/BC publications before financial decisions or tax filing.
- Pension pre-start growth is separate from post-start indexing. Selecting `future` basis prevents pre-start growth from being applied again.
- TFSA contributions are modelled at year-end; withdrawals at year-start; growth applies to the post-withdrawal balance. Contributions stop at the modelled retirement age (capped at 71 to match the RRSP/RRIF retirement convention).
- TFSA withdrawal amount is escalated with household inflation to maintain today's-dollar purchasing power.
- TFSA contribution room and overcontribution penalties are not modelled. Users must verify available CRA room.
- OAS recovery is shown in the income year as a monthly equivalent, while actual recovery withholding is normally based on prior-year income and occurs July through June.
- GIS, tax brackets, credits and OAS maximums remain estimates, not tax-return calculations.

## Tests
Run `node --test tests/*.test.mjs`. Tests cover pension pre-start growth and post-start indexing, future-basis handling, TFSA growth/contribution/withdrawal and inflation escalation, OAS recovery caps, and input sanitization.

## Build status
`npm run build` could not be completed in the editing environment because the dependency installation did not finish and the Vite executable was unavailable. Run `npm ci` followed by `npm run build` in a network-enabled environment before deployment.

## Outstanding / known limitations
- Verify all 2026 federal and BC brackets, credits and benefit parameters against primary government sources.
- Confirm pension pre-start escalation against each employer plan's actual early-retirement/indexation rules; it is an editable assumption, not a universal rule.
- TFSA contribution room, spouse-to-spouse transfers, successor-holder rules and beneficiary treatment are not modelled.
- RRSP/TFSA rollover to a surviving spouse is not modelled; balances may not carry forward after death.
- OAS recovery withholding timing is simplified in the projection.
- GIS formula is a planning approximation; household/family-status and income-definition details need a dedicated CRA-rule audit.
- CPP estimate is simplified; use a My Service Canada Statement of Contributions for personalized estimates.
- Add full integration/browser tests and security/dependency audit before public deployment.
