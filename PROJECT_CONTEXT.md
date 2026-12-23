# Retirement Income Planner: project context
Updated 2026-12-23.

## Architecture
React 18 + Vite. UI and main engine in `src/App.jsx`; newer pure calculations in `src/calc/retirement.js`; tests in `tests/`. Inputs live in sessionStorage.

## Features
DB pension, CPP (typed or estimated), OAS, GIS, RRSP/RRIF minimums, pension splitting, 2026 federal and BC tax, summary / year-by-year / strategy pages.
Added by `apply-update.mjs`: pension today's-dollars or at-start basis, TFSA, OAS gross/recovery/net rows.
Fixed: OAS recovery now deducted before tax (line 23500); survivor GIS uses 50% reduction; year slider remount; split search in 1% steps; input clamping.

## Assumptions
- Tax parameters are 2026 (top of App.jsx). OAS threshold $95,323 for 2026 income. TFSA limit $7,000 (2026), $7,500 (2027).
- OAS recovery is shown in the income year; in reality it is withheld July to June afterwards.
- TFSA: withdraw at start of year, contribute at year end, contributions stop at retirement. Room is not tracked.
- TFSA withdrawals never enter taxable income, OAS recovery, GIS or splitting.

## Sources
- https://www.canada.ca/en/services/benefits/publicpensions/old-age-security/recovery-tax.html
- https://www.canada.ca/line-23500
- TFSA 2027: https://www.advisor.ca/tax/tax-strategies/tfsa-dollar-limit-rises-to-7500-in-2027-cra/ (secondary)

## Tests
`node --test tests/*.test.mjs` covers the calc module only. Patch script and `npm run build` not yet run against the repo.

## Security review (focused, by reading)
No server or secrets; React escapes names; no HTML injection found. Open: Google Fonts request leaks visits; Vite 5 / esbuild 0.21 have dev-server advisories (run `npm audit`).

## Outstanding
2027 tax parameters; move parameters out of App.jsx; full bracket re-verification; RRSP/TFSA rollover to survivor (balances currently vanish at death); RRSP contributions and room; CPP/OAS start-age comparison; non-registered accounts; scenarios; PDF/Excel export; withdrawal optimizer.
