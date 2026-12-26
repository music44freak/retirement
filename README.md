# Retirement Income Planner

A simple planner for a couple retiring in British Columbia. It estimates monthly take-home income and yearly tax from:

- Workplace (defined-benefit) pension, entered either as the amount paid when it starts or in today's dollars (grown by an inflation % you choose)
- CPP (typed in, or estimated from earnings history)
- OAS, including the recovery tax ("clawback") and the 75+ increase
- GIS (Guaranteed Income Supplement)
- RRSP / RRIF with the minimum withdrawal rules
- TFSA (balance, yearly growth, contributions, withdrawals). It never affects income tax, OAS clawback or GIS
- Pension income splitting between spouses (automatic best split, or a fixed percent)
- 2026 federal and BC income tax, with inflation indexing (BC indexing is paused 2027 to 2030)

Pages: **Inputs**, **Summary** (including money saved), **Year by year**, **Tax strategy** (plain-English ideas).

Your inputs are kept while the browser tab stays open (session storage) and clear when you press Reset or close the tab.

## Run it

```bash
npm install
npm run dev      # development server
npm run build    # production build in dist/
```

## Where the numbers come from

2026 figures from CRA, Finance Canada, the BC Ministry of Finance and Service Canada (CPP, OAS and GIS amounts for October to December 2026, and the OAS recovery tax page on Canada.ca). Rates change every year and OAS/GIS change every quarter, so update the constants at the top of `src/App.jsx` when they do.

## Not included

Survivor benefits, GST/HST and BC credits, medical and charitable credits, dividends and capital gains, the OAS repayment deduction on the tax return, GIS use of prior-year income, withholding and instalments.

This is a planning tool. It is not tax or financial advice. Have an accountant confirm anything you rely on.
