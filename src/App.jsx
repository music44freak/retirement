import React, { useState, useMemo, useEffect } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";


/* ----------------------------------------------------------------------
   2026 British Columbia + Federal reference figures (planning estimates —
   CRA/ESDC update several of these quarterly or annually; treat as
   approximations for projection purposes, not a tax filing).
---------------------------------------------------------------------- */
const FEDERAL_BRACKETS = [
  { upTo: 58523, rate: 0.140 },
  { upTo: 117045, rate: 0.205 },
  { upTo: 181440, rate: 0.260 },
  { upTo: 258482, rate: 0.290 },
  { upTo: Infinity, rate: 0.330 },
];
const BC_BRACKETS = [ // 2026, BC Ministry of Finance (7 brackets)
  { upTo: 50363, rate: 0.056 },
  { upTo: 100728, rate: 0.077 },
  { upTo: 115648, rate: 0.105 },
  { upTo: 140430, rate: 0.1229 },
  { upTo: 190405, rate: 0.147 },
  { upTo: 265545, rate: 0.168 },
  { upTo: Infinity, rate: 0.205 },
];
const BC_TRC_MAX = 690, BC_TRC_THRESH = 25570, BC_TRC_RATE = 0.0356; // BC tax reduction credit 2026
const FED_CREDIT_RATE = 0.14;
const BC_CREDIT_RATE = 0.056;
const FED_BPA_MAX = 16452, FED_BPA_MIN = 14829, FED_BPA_LO = 181440, FED_BPA_HI = 258482;
const FED_AGE_MAX = 9208, FED_AGE_THRESH = 46432, FED_AGE_RATE = 0.15; // 2026 federal age amount (CRA)
const BC_AGE_MAX = 5927, BC_AGE_THRESH = 44119, BC_AGE_RATE = 0.15;
const BC_BPA = 13216;
const FED_PENSION_CREDIT_BASE = 2000;
const BC_PENSION_CREDIT_BASE = 1000;
const CPP_MAX_65_MONTHLY = 1507.65;
const OAS_MAX_65_74_MONTHLY = 762.50; // Oct-Dec 2026
const OAS_75_BUMP = 1.10;
const OAS_CLAWBACK_THRESHOLD = 95323;
const OAS_CLAWBACK_RATE = 0.15;
const RRIF_TABLE = {
  71: .0528, 72: .0540, 73: .0553, 74: .0567, 75: .0582, 76: .0598, 77: .0617, 78: .0636,
  79: .0658, 80: .0682, 81: .0708, 82: .0738, 83: .0771, 84: .0808, 85: .0851, 86: .0899,
  87: .0955, 88: .1021, 89: .1099, 90: .1192, 91: .1306, 92: .1449, 93: .1634, 94: .1879,
};
const CURRENT_YEAR = 2026;

// Guaranteed Income Supplement (GIS) — tax-free, tested on combined household
// income EXCLUDING OAS itself and Because it is
// tested on the COUPLE'S combined income, shifting income between spouses
// (pension splitting) does not change total household GIS — only lowering
// total household taxable income does. Figures below are 2026 planning
// approximations; GIS thresholds/amounts are revised quarterly.
const GIS_COUPLE_BOTH_OAS_MAX_MONTHLY_EACH = 685.56; // Oct-Dec 2026
const GIS_COUPLE_ONE_NO_OAS_MAX_MONTHLY = 1138.90;
const GIS_REDUCTION_RATE = 0.50;

function computeGIS(combinedIncomeExclOAS, s1Eligible, s2Eligible) {
  if (s1Eligible && s2Eligible) {
    const maxTotal = GIS_COUPLE_BOTH_OAS_MAX_MONTHLY_EACH * 12 * 2;
    const total = Math.max(0, maxTotal - GIS_REDUCTION_RATE * Math.max(0, combinedIncomeExclOAS));
    return { gis1: total / 2, gis2: total / 2 };
  }
  if (s1Eligible !== s2Eligible) {
    const maxTotal = GIS_COUPLE_ONE_NO_OAS_MAX_MONTHLY * 12;
    const total = Math.max(0, maxTotal - 0.25 * Math.max(0, combinedIncomeExclOAS));
    return { gis1: s1Eligible ? total : 0, gis2: s2Eligible ? total : 0 };
  }
  return { gis1: 0, gis2: 0 };
}

function bracketTax(income, brackets) {
  let tax = 0, prev = 0;
  for (const b of brackets) {
    if (income <= prev) break;
    const chunk = Math.min(income, b.upTo) - prev;
    tax += chunk * b.rate;
    prev = b.upTo;
    if (income <= b.upTo) break;
  }
  return Math.max(0, tax);
}
function fedBPA(income) {
  if (income <= FED_BPA_LO) return FED_BPA_MAX;
  if (income >= FED_BPA_HI) return FED_BPA_MIN;
  const frac = (income - FED_BPA_LO) / (FED_BPA_HI - FED_BPA_LO);
  return FED_BPA_MAX - frac * (FED_BPA_MAX - FED_BPA_MIN);
}
function fedAge(age, income) {
  if (age < 65) return 0;
  return Math.max(0, FED_AGE_MAX - Math.max(0, income - FED_AGE_THRESH) * FED_AGE_RATE);
}
function bcAge(age, income) {
  if (age < 65) return 0;
  return Math.max(0, BC_AGE_MAX - Math.max(0, income - BC_AGE_THRESH) * BC_AGE_RATE);
}
function rrifFactor(age) {
  if (age < 71) return 1 / (90 - age);
  if (age >= 95) return 0.20;
  return RRIF_TABLE[age] ?? 0.20;
}
function cppAdjust(startAge) {
  if (startAge < 65) return 1 - 0.006 * (65 - startAge) * 12;
  if (startAge > 65) return 1 + 0.007 * (startAge - 65) * 12;
  return 1;
}
// Rough CPP retirement-pension estimator from an earnings history shape:
// contributions start at 18, run to the CPP start age, with the standard
// 17%-of-months general dropout applied to the lowest-earning months first.
// Years before "high-earning since age X" are treated as $0 pensionable
// earnings (e.g. school years); years from X onward are treated as a flat
// annual earnings level relative to the Year's Maximum Pensionable Earnings
// (YMPE, $74,600 in 2026). This ignores child-rearing/disability dropouts,
// the second (post-2024) earnings tier, and year-by-year YMPE history — it's
// a planning approximation, not a Service Canada Statement of Contributions.
const CPP_YMPE_2026 = 74600;
const CPP_CONTRIB_START_AGE = 18;
function estimateCppMonthlyAt65(cppStartAge, highEarningSinceAge, annualEarnings, retireAge = 65) {
  const end = Math.min(cppStartAge, Math.max(65, retireAge));
  const totalMonths = Math.max(0, (end - CPP_CONTRIB_START_AGE) * 12);
  if (totalMonths === 0) return 0;
  const dropoutMonths = Math.round(0.17 * totalMonths);
  const zeroMonths = Math.max(0, Math.min(totalMonths, (highEarningSinceAge - CPP_CONTRIB_START_AGE + Math.max(0, end - Math.max(retireAge, highEarningSinceAge))) * 12));
  const droppedZero = Math.min(zeroMonths, dropoutMonths);
  const remainingZero = zeroMonths - droppedZero;
  const countedMonths = totalMonths - dropoutMonths;
  const highEarningMonthsCounted = Math.max(0, countedMonths - remainingZero);
  const earningsRatio = Math.min(1, annualEarnings / CPP_YMPE_2026);
  const avgRatio = countedMonths > 0 ? (highEarningMonthsCounted / countedMonths) * earningsRatio : 0;
  return CPP_MAX_65_MONTHLY * avgRatio;
}
function oasAdjust(startAge) {
  if (startAge > 65) return 1 + 0.006 * (startAge - 65) * 12;
  return 1;
}
function fmt(n) {
  return n.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
}
function fmt2(n) {
  return n.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 2 });
}

/* Tax for one spouse given taxable income + eligible-pension amount (post split) */
function spouseTax(taxableIncome, age, eligiblePension, fedIdx = 1, bcIdx = 1) {
  // Brackets, basic/age amounts and credit thresholds are indexed; the $2,000 federal
  // and $1,000 BC pension amounts are fixed in law.
  const fT = taxableIncome / fedIdx;
  const fedBase = bracketTax(fT, FEDERAL_BRACKETS) * fedIdx;
  const fedCredits = ((fedBPA(fT) + fedAge(age, fT)) * fedIdx +
    Math.min(FED_PENSION_CREDIT_BASE, eligiblePension)) * FED_CREDIT_RATE;
  const bT = taxableIncome / bcIdx;
  const bcBase = bracketTax(bT, BC_BRACKETS) * bcIdx;
  const bcCredits = ((BC_BPA + bcAge(age, bT)) * bcIdx +
    Math.min(BC_PENSION_CREDIT_BASE, eligiblePension)) * BC_CREDIT_RATE;
  const trc = Math.max(0, BC_TRC_MAX - BC_TRC_RATE * Math.max(0, bT - BC_TRC_THRESH)) * bcIdx;
  const fedTax = Math.max(0, fedBase - fedCredits);
  const bcTax = Math.max(0, bcBase - bcCredits - trc);
  return { fedTax, bcTax, totalTax: fedTax + bcTax };
}
// CPP at 65 in today's dollars, either typed in or estimated from earnings
function effectiveCppAt65(s) {
  return s.cppMode === "earnings"
    ? estimateCppMonthlyAt65(s.cppStartAge, s.cppHighEarningSinceAge, s.salary, s.retireAge)
    : s.cppMonthlyAt65;
}

// RRSP savings plan. Contributions rise with inflation; withdrawals start at retirement and rise with inflation too.
const RRSP_LIMIT_2026 = 33810;
function rrspPlan(s, inflPct, returnPct = s.rrspReturnRate) {
  const g = inflPct / 100, r = returnPct / 100;
  const stop = Math.min(s.retireAge, 71);
  const n = Math.max(0, Math.min(100, stop - s.currentAge));
  const drawYears = Math.max(1, Math.min(60, s.lifeExpectancy - Math.max(stop, s.currentAge) + 1));
  let grown = s.rrspBalance, balance = s.rrspBalance, factor = 0, unit = 0;
  for (let y = 0; y < n; y++) {
    grown *= 1 + r;
    balance = balance * (1 + r) + s.rrspMonthlyContribution * 12 * Math.pow(1 + g, y);
    factor = factor * (1 + r) + Math.pow(1 + g, y);
  }
  for (let k = 0; k < drawYears; k++) unit += Math.pow((1 + g) / (1 + r), k);
  const today = Math.pow(1 + g, n);
  const needed = s.rrspTargetMonthly * 12 * today * unit;
  const annualNeeded = factor > 0 ? Math.max(0, needed - grown) / factor : null;
  const pct = (x) => (s.salary > 0 ? (x / s.salary) * 100 : null);
  return {
    n, balance, balanceToday: balance / today, needed, annualNeeded,
    monthlyIncomeToday: balance / today / unit / 12,
    currentPct: pct(s.rrspMonthlyContribution * 12),
    neededPct: annualNeeded === null ? null : pct(annualNeeded),
    overLimit: annualNeeded > Math.min(RRSP_LIMIT_2026, 0.18 * s.salary),
  };
}

function RrspResults({ s, infl }) {
  const p = rrspPlan(s, infl), low = rrspPlan(s, infl, s.rrspReturnRate - 1);
  const g = infl / 100, rr = s.rrspReturnRate / 100, left = Math.max(1, 72 - Math.max(s.currentAge, Math.min(s.retireAge, 71)));
  const first = (rr === 0 ? p.balance / left : (p.balance * rr) / (1 + rr) / (1 - Math.pow(1 + rr, -left))) / 12 / Math.pow(1 + g, p.n);
  const chosen = s.rrspDesiredMonthly > 0 || s.rrspTargetMonthly > 0;
  const pc = (v) => (v === null ? "–" : `${v.toFixed(1)}%`);
  return (
    <div className="rl-field-wide rl-note" aria-live="polite">
      Saving now: <strong>{fmt(s.rrspMonthlyContribution)}/mo</strong> ({pc(p.currentPct)} of earnings).<br />
      Expected at retirement ({p.n} years away): <strong>{fmt(p.balance)}</strong>, or {fmt(p.balanceToday)} in today's dollars. <br />{chosen ? <>Anything left at 71 becomes a RRIF, with minimum withdrawals from age 72.</> : <>No withdrawal chosen, so the plan empties it by age 71: about <strong>{fmt(first)}/mo</strong> at the start (today's dollars), and no RRIF.</>}
      {s.rrspTargetMonthly > 0 && (p.annualNeeded === null ? <><br />You are at or past retirement age, so there are no saving years left.</> : <>
        <br />To get {fmt(s.rrspTargetMonthly)}/mo you need {fmt(p.needed)} at retirement: save <strong>{fmt(p.annualNeeded / 12)}/mo ({pc(p.neededPct)} of earnings)</strong> each year.
        <br />If growth is 1% lower: {fmt(low.annualNeeded / 12)}/mo ({pc(low.neededPct)}).
        {p.overLimit && <><br />This is above your yearly RRSP limit (18% of earnings, up to {fmt(RRSP_LIMIT_2026)}), unless you have unused room.</>}
      </>)}
    </div>
  );
}

// Employer (defined-benefit) pension. If the amount is in today's dollars it is grown by inflation
// until the pension starts; after it starts it grows by the yearly increase (0% = stays flat).
function dbMonthlyAtStart(s) {
  const wait = Math.max(0, s.dbPensionStartAge - s.currentAge);
  return s.dbPensionMonthly * (s.dbValueBasis === "today" ? Math.pow(1 + s.dbInflationRate / 100, wait) : 1);
}

// TFSA savings plan: tax-free, so it never touches income tax, OAS clawback or GIS.
const TFSA_LIMIT_2026 = 7000;
function tfsaPlan(s, inflPct) {
  const g = inflPct / 100, r = s.tfsaReturnRate / 100;
  const n = Math.max(0, Math.min(100, s.retireAge - s.currentAge));
  let balance = s.tfsaBalance;
  for (let y = 0; y < n; y++) balance = balance * (1 + r) + s.tfsaMonthlyContribution * 12 * Math.pow(1 + g, y);
  const today = Math.pow(1 + g, n);
  return { n, balance, balanceToday: balance / today };
}

function TfsaResults({ s, infl }) {
  const p = tfsaPlan(s, infl);
  return (
    <div className="rl-field-wide rl-note" aria-live="polite">
      {s.tfsaBalance > 0 || s.tfsaMonthlyContribution > 0
        ? <>Expected at retirement ({p.n} years away): <strong>{fmt(p.balance)}</strong>, or {fmt(p.balanceToday)} in today's dollars. </>
        : <>Enter a balance or a monthly amount to see what your TFSA could grow to. </>}
      TFSA money is tax-free.
    </div>
  );
}

const defaultSpouse = (name) => ({
  salary: 65000,
  retireAge: 65,
  rrspMonthlyContribution: 0,
  rrspTargetMonthly: 0,
  name,
  currentAge: 60,
  lifeExpectancy: 95,
  dbPensionMonthly: 0,
  dbPensionStartAge: 65,
  dbValueBasis: "future", // "future" = amount paid when it starts, "today" = in today's dollars
  dbInflationRate: 2.5,
  dbIndexRate: 0,
  cppMode: "manual", // "manual" | "earnings"
  cppMonthlyAt65: 1200,
  cppHighEarningSinceAge: 25,
  cppAnnualEarnings: 65000,
  cppStartAge: 65,
  oasYearsResidence: 40,
  oasStartAge: 65,
  rrspBalance: 0,
  rrspReturnRate: 5,
  rrspDesiredMonthly: 0,
  tfsaBalance: 0,
  tfsaMonthlyContribution: 0,
  tfsaReturnRate: 5,
  tfsaMonthlyWithdrawal: 0,
  otherIncomeMonthly: 0,
});

function runProjection(household, s1, s2) {
  const years = Math.min(121, Math.max(s1.lifeExpectancy - s1.currentAge, s2.lifeExpectancy - s2.currentAge) + 1);
  const infl = household.inflationRate / 100;
  let bal1 = { rrsp: s1.rrspBalance, tfsa: s1.tfsaBalance };
  let bal2 = { rrsp: s2.rrspBalance, tfsa: s2.tfsaBalance };
  const rows = [];

  for (let y = 0; y < years; y++) {
    const idxFactor = Math.pow(1 + infl, y);
    const year = CURRENT_YEAR + y;
    // Federal brackets/credits are indexed each year. BC pauses indexation for 2027-2030 (resumes 2031).
    const fedIdx = household.indexTax ? Math.pow(1 + infl, y) : 1;
    const bcIdx = household.indexTax ? Math.pow(1 + infl, Math.max(0, y - 4)) : 1;

    const buildSpouse = (s, bal) => {
      const age = s.currentAge + y;
      const alive = age <= s.lifeExpectancy;
      if (!alive) return { age, alive, gross: {}, rrsp: 0, eligiblePension: 0, taxableIncome: 0, balances: bal };

      const dbPension = age >= s.dbPensionStartAge
        ? dbMonthlyAtStart(s) * 12 * Math.pow(1 + s.dbIndexRate / 100, age - Math.max(s.dbPensionStartAge, s.currentAge))
        : 0;

      const cppMonthlyAt65Effective = effectiveCppAt65(s);
      const cppBase = cppMonthlyAt65Effective * 12 * cppAdjust(s.cppStartAge);
      const cpp = age >= s.cppStartAge ? cppBase * idxFactor : 0;

      const oasBase = OAS_MAX_65_74_MONTHLY * 12 * (s.oasYearsResidence / 40) * oasAdjust(s.oasStartAge);
      let oasGross = age >= s.oasStartAge ? oasBase * idxFactor : 0;
      if (age >= 75 && oasGross > 0) oasGross *= OAS_75_BUMP;

      // RRSP / RRIF
      const rrspStart = bal.rrsp;
      // RRSP must become a RRIF by Dec 31 of the year you turn 71; minimums start the next year,
      // using the age you were on Jan 1 of that year.
      const rrifMin = age >= 72 ? rrspStart * rrifFactor(age - 1) : 0;
      const retired = age >= Math.min(s.retireAge, 71);
      const r = s.rrspReturnRate / 100, left = 72 - age;
      const emptyBy71 = !s.rrifInstead && !(s.rrspDesiredMonthly > 0) && !(s.rrspTargetMonthly > 0) && left >= 1;
      const planned = !retired ? 0 : emptyBy71 ? (r === 0 ? rrspStart / left : (rrspStart * r) / (1 + r) / (1 - Math.pow(1 + r, -left))) : s.rrspDesiredMonthly > 0 ? s.rrspDesiredMonthly * 12 : s.rrspTargetMonthly * 12 * idxFactor;
      const rrspWithdrawal = Math.min(rrspStart, Math.max(planned, rrifMin));
      const contribution = retired ? 0 : s.rrspMonthlyContribution * 12 * idxFactor;
      const rrspEnd = Math.max(0, (rrspStart - rrspWithdrawal) * (1 + s.rrspReturnRate / 100) + contribution);

      // TFSA: tax-free in, tax-free growth, tax-free out. Kept out of taxable income on purpose.
      const tfsaStart = bal.tfsa;
      const tfsaWithdrawal = retired ? Math.min(tfsaStart, s.tfsaMonthlyWithdrawal * 12 * idxFactor) : 0;
      const tfsaContribution = retired ? 0 : s.tfsaMonthlyContribution * 12 * idxFactor;
      const tfsaEnd = Math.max(0, (tfsaStart - tfsaWithdrawal) * (1 + s.tfsaReturnRate / 100) + tfsaContribution);

      const other = s.otherIncomeMonthly * 12 * idxFactor;

      const eligiblePension = dbPension + (age >= 65 ? rrspWithdrawal : 0);
      const taxableIncome = dbPension + cpp + oasGross + rrspWithdrawal + other;

      return {
        age, alive,
        dbPension, cpp, oasGross, rrspWithdrawal, tfsaWithdrawal, other,
        eligiblePension, taxableIncome,
        balances: { rrsp: rrspEnd, tfsa: tfsaEnd },
      };
    };

    const r1 = buildSpouse(s1, bal1);
    const r2 = buildSpouse(s2, bal2);
    bal1 = r1.balances; bal2 = r2.balances;

    // Pension income splitting (T1032 election): up to 50% of eligible pension income
    // (DB pension at any age; RRIF income at 65+) can be allocated to the spouse.
    const taxFor = (row, taxable, elig) => row.alive ? spouseTax(taxable, row.age, elig, fedIdx, bcIdx) : { fedTax: 0, bcTax: 0, totalTax: 0 };
    const clawFor = (row, taxable) => row.alive
      ? Math.max(0, Math.min(row.oasGross, OAS_CLAWBACK_RATE * Math.max(0, taxable - OAS_CLAWBACK_THRESHOLD * fedIdx)))
      : 0;
    const evalSplit = (dir, frac) => { // dir 1 = s1 gives to s2, 2 = s2 gives to s1, 0 = none
      const from = dir === 1 ? r1 : r2;
      const transfer = dir !== 0 && r1.alive && r2.alive ? from.eligiblePension * frac : 0;
      const give1 = dir === 1 ? transfer : 0, give2 = dir === 2 ? transfer : 0;
      const t1 = r1.taxableIncome - give1 + give2;
      const t2 = r2.taxableIncome - give2 + give1;
      const e1 = r1.eligiblePension - give1 + give2;
      const e2 = r2.eligiblePension - give2 + give1;
      const tax1 = taxFor(r1, t1, e1), tax2 = taxFor(r2, t2, e2);
      const c1 = clawFor(r1, t1), c2 = clawFor(r2, t2);
      return { dir, frac, transfer, t1, t2, tax1, tax2, c1, c2, taxSum: tax1.totalTax + tax2.totalTax, clawSum: c1 + c2, cost: tax1.totalTax + tax2.totalTax + c1 + c2 };
    };
    const none = evalSplit(0, 0);
    const autoFracs = [0.1, 0.2, 0.3, 0.4, 0.5];
    let bestAuto = none;
    for (const f of autoFracs) for (const d of [1, 2]) {
      const c = evalSplit(d, f);
      if (c.cost < bestAuto.cost - 0.5) bestAuto = c;
    }
    let best = none;
    if (household.splittingEnabled) {
      if (household.splitMode === "manual") {
        const f = Math.max(0, Math.min(0.5, household.manualSplitFrac));
        best = f > 0 ? [1, 2].map((d) => evalSplit(d, f)).sort((a, b) => a.cost - b.cost)[0] : none;
      } else best = bestAuto;
    }
    const bestFrac = best.dir === 0 ? 0 : best.frac;
    const splitTransfer = best.transfer;
    const potentialSavings = Math.max(0, none.cost - bestAuto.cost);
    // Money saved vs. doing nothing special
    const splitTaxSaved = none.taxSum - best.taxSum;
    const splitOasKept = none.clawSum - best.clawSum;
    const noCredTax = (row, taxable) => row.alive ? spouseTax(taxable, 0, 0, fedIdx, bcIdx).totalTax : 0;
    const seniorCreditSaved = Math.max(0, noCredTax(r1, best.t1) + noCredTax(r2, best.t2) - best.taxSum);

    const finalize = (row, taxable, tax, claw, splitAmount) => {
      if (!row.alive) return { ...row, taxableIncomeFinal: 0, splitAmount: 0, tax: { fedTax: 0, bcTax: 0, totalTax: 0 }, oasClawback: 0, oasNet: 0 };
      return { ...row, taxableIncomeFinal: taxable, splitAmount, tax, oasClawback: claw, oasNet: row.oasGross - claw };
    };
    let s1Final = finalize(r1, best.t1, best.tax1, best.c1, best.dir === 1 ? -best.transfer : best.dir === 2 ? best.transfer : 0);
    let s2Final = finalize(r2, best.t2, best.tax2, best.c2, best.dir === 2 ? -best.transfer : best.dir === 1 ? best.transfer : 0);

    // GIS is tested on COMBINED household income excluding OAS and excluding
    // This is invariant to how income is split between
    // spouses (splitting moves income, not the household total), so pension
    // splitting alone cannot create GIS eligibility — only lowering total
    // household taxable income (e.g. smaller RRIF withdrawals) can.
    const s1OasEligible = s1Final.alive && r1.age >= s1.oasStartAge;
    const s2OasEligible = s2Final.alive && r2.age >= s2.oasStartAge;
    const combinedIncomeExclOAS =
      (s1Final.alive ? s1Final.taxableIncomeFinal - s1Final.oasGross : 0) +
      (s2Final.alive ? s2Final.taxableIncomeFinal - s2Final.oasGross : 0);
    // GIS maximums and income cut-offs are indexed each year; scaling them up
    // is equivalent to deflating this year's income back to today's dollars.
    const gisIdx = Math.pow(1 + household.gisIndexRate / 100, y);
    const gisBase = household.gisEnabled
      ? computeGIS(combinedIncomeExclOAS / gisIdx, s1OasEligible, s2OasEligible)
      : { gis1: 0, gis2: 0 };
    const gis1 = gisBase.gis1 * gisIdx;
    const gis2 = gisBase.gis2 * gisIdx;
    s1Final = { ...s1Final, gis: s1Final.alive ? gis1 : 0 };
    s2Final = { ...s2Final, gis: s2Final.alive ? gis2 : 0 };

    const netAnnual = (sp) => sp.alive
      ? sp.dbPension + sp.cpp + sp.oasNet + sp.rrspWithdrawal + sp.tfsaWithdrawal + sp.other + sp.gis - sp.tax.totalTax
      : 0;

    const householdNetAnnual = netAnnual(s1Final) + netAnnual(s2Final);
    const householdTax = s1Final.tax.totalTax + s2Final.tax.totalTax;
    const householdClawback = s1Final.oasClawback + s2Final.oasClawback;
    const householdGis = s1Final.gis + s2Final.gis;
    const householdTfsa = (s1Final.alive ? s1Final.tfsaWithdrawal : 0) + (s2Final.alive ? s2Final.tfsaWithdrawal : 0);
    const householdGross = (s1Final.alive ? s1Final.taxableIncome : 0) +
      (s2Final.alive ? s2Final.taxableIncome : 0);

    rows.push({
      year, y,
      s1: s1Final, s2: s2Final,
      splitFrac: bestFrac,
      householdNetAnnual, householdTax, householdClawback, householdGis, householdGross, householdTfsa,
      combinedIncomeExclOAS, gisIdx, splitTransfer, potentialSavings, splitTaxSaved, splitOasKept, seniorCreditSaved, noSplitCost: none.cost, splitDir: best.dir, fedIdx, bcIdx,
      gisMode: s1OasEligible && s2OasEligible ? "both" : (s1OasEligible || s2OasEligible ? "one" : "none"),
      householdNetMonthly: householdNetAnnual / 12,
    });
  }
  return rows;
}


/* ---------------------------- Persistence ---------------------------- */
const STORE_KEY = "retirement-ledger-inputs-v2";
const memStore = {};
function loadSaved() {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* storage unavailable */ }
  return memStore.saved || null;
}
function saveSaved(v) {
  memStore.saved = v;
  try { window.sessionStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) { /* ignore */ }
}
function clearSaved() {
  delete memStore.saved;
  try { window.sessionStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
}
const DEFAULT_HOUSEHOLD = { inflationRate: 2.5, indexTax: true, splittingEnabled: true, splitMode: "auto", manualSplitFrac: 0.5, gisEnabled: true, gisIndexRate: 2, spendingTarget: 0 };
const DEFAULT_S1 = { ...defaultSpouse("Spouse 1"), cppMode: "earnings", cppHighEarningSinceAge: 25, cppAnnualEarnings: 65000 };
const DEFAULT_S2 = { ...defaultSpouse("Spouse 2"), cppMode: "earnings", cppHighEarningSinceAge: 29, cppAnnualEarnings: 65000 };

/* ---------------------------- Small UI pieces ---------------------------- */
const Field = ({ label, unit, value, onChange, step = 1, min = 0, max, hint }) => {
  const [draft, setDraft] = useState(null);
  return (
    <label className="rl-field">
      <span className="rl-field-label">{label}</span>
      <div className="rl-field-input">
        {unit === "$" && <span className="rl-prefix">$</span>}
        <input
          type="number"
          inputMode="decimal"
          onFocus={(e) => e.target.select()}
          value={draft !== null ? draft : String(value)}
          step={step}
          min={min}
          max={max}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && !Number.isNaN(n)) onChange(n);
          }}
          onBlur={() => setDraft(null)}
        />
        {unit === "%" && <span className="rl-suffix">%</span>}
        {unit === "age" && <span className="rl-suffix">yrs</span>}
      </div>
      {hint && <span className="rl-hint">{hint}</span>}
    </label>
  );
};

const Switch = ({ checked, onChange, label }) => (
  <label className="rl-switch">
    <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span className="rl-slider" />
  </label>
);

const Info = ({ label = "Learn more", children }) => (
  <details className="rl-info"><summary>{label}</summary><div>{children}</div></details>
);

// Collapsible section; open state is kept in the parent so it survives page changes
function Section({ id, title, summary, open, setOpen, level = 1, children }) {
  const isOpen = open[id] ?? (level === 1 || id.endsWith("-about") || id.endsWith("-rrsp"));
  return (
    <div className={`rl-acc rl-acc-${level}`}>
      <button type="button" className="rl-acc-head" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [id]: !isOpen })}>
        <span className="rl-acc-title">{title}</span>
        {!isOpen && summary && <span className="rl-acc-summary">{summary}</span>}
        <span className={`rl-chev ${isOpen ? "up" : ""}`} aria-hidden="true" />
      </button>
      {isOpen && <div className="rl-acc-body">{children}</div>}
    </div>
  );
}

const ModeButtons = ({ options, value, onChange }) => (
  <div className="rl-cpp-mode">
    {options.map(([v, label]) => (
      <button key={v} type="button" className={`rl-mode-btn ${value === v ? "active" : ""}`} aria-pressed={value === v} onClick={() => onChange(v)}>{label}</button>
    ))}
  </div>
);

function spouseSummaries(s) {
  const cpp = effectiveCppAt65(s) * cppAdjust(s.cppStartAge);
  return {
    about: `Age ${s.currentAge}, plan to ${s.lifeExpectancy}`,
    db: s.dbPensionMonthly > 0 ? `${fmt(dbMonthlyAtStart(s))}/mo from age ${s.dbPensionStartAge}` : "None",
    cpp: `${fmt(cpp)}/mo from age ${s.cppStartAge}`,
    oas: `From age ${s.oasStartAge}, ${s.oasYearsResidence} yrs in Canada`,
    rrsp: s.rrspBalance > 0 || s.rrspDesiredMonthly > 0 ? `${fmt(s.rrspBalance)} saved` : "None",
    tfsa: s.tfsaBalance > 0 || s.tfsaMonthlyContribution > 0 ? `${fmt(s.tfsaBalance)} saved` : "None",
    other: s.otherIncomeMonthly > 0 ? `${fmt(s.otherIncomeMonthly)}/mo` : "None",
  };
}

function SpousePanel({ prefix, spouse, setSpouse, open, setOpen, infl }) {
  const upd = (k) => (v) => setSpouse({ ...spouse, [k]: v });
  const sm = spouseSummaries(spouse);
  const O = { open, setOpen, level: 2 };
  return (
    <Section id={`${prefix}`} title={spouse.name} summary={sm.about} open={open} setOpen={setOpen}>
      <Section id={`${prefix}-about`} title="About" summary={sm.about} {...O}>
        <div className="rl-form-grid">
          <label className="rl-field rl-field-wide">
            <span className="rl-field-label">Name</span>
            <div className="rl-field-input"><input type="text" value={spouse.name} onChange={(e) => upd("name")(e.target.value)} /></div>
          </label>
          <Field label="Age today" unit="age" value={spouse.currentAge} onChange={upd("currentAge")} />
          <Field label="Plan to live to" unit="age" value={spouse.lifeExpectancy} onChange={upd("lifeExpectancy")} />
          <Field label="Retire at age" unit="age" value={spouse.retireAge} onChange={upd("retireAge")} />
          <Field label="Yearly earnings before tax" unit="$" value={spouse.salary} onChange={upd("salary")} step={1000} />
        </div>
      </Section>

      <Section id={`${prefix}-db`} title="Workplace pension" summary={sm.db} {...O}>
        <div className="rl-form-grid">
          <div className="rl-field-wide">
            <ModeButtons value={spouse.dbValueBasis} onChange={upd("dbValueBasis")} options={[["future", "Amount when it starts"], ["today", "Amount in today's dollars"]]} />
          </div>
          <Field label="Monthly pension" unit="$" hint={spouse.dbValueBasis === "today" ? "Statement amount if you retired today, before tax." : "Monthly amount when it starts, before tax."} value={spouse.dbPensionMonthly} onChange={upd("dbPensionMonthly")} step={50} />
          <Field label="Starts at age" unit="age" value={spouse.dbPensionStartAge} onChange={upd("dbPensionStartAge")} />
          {spouse.dbValueBasis === "today" && (
            <Field label="Yearly inflation until it starts" unit="%" value={spouse.dbInflationRate} onChange={upd("dbInflationRate")} step={0.1} />
          )}
          <Field label="Yearly increase once it starts" unit="%" hint="0 = no yearly increase" value={spouse.dbIndexRate} onChange={upd("dbIndexRate")} step={0.1} />
          {spouse.dbPensionMonthly > 0 && (
            <div className="rl-field-wide rl-note" aria-live="polite">
              {spouse.dbValueBasis === "today"
                ? <>Worth about <strong>{fmt(dbMonthlyAtStart(spouse))}/mo</strong> when it starts at age {spouse.dbPensionStartAge} ({Math.max(0, spouse.dbPensionStartAge - spouse.currentAge)} years from now, in {CURRENT_YEAR + Math.max(0, spouse.dbPensionStartAge - spouse.currentAge)}). That is the same buying power as {fmt(spouse.dbPensionMonthly)}/mo today.</>
                : <>Paid as <strong>{fmt(spouse.dbPensionMonthly)}/mo</strong> from age {spouse.dbPensionStartAge}{spouse.dbIndexRate > 0 ? <>, rising {spouse.dbIndexRate}% a year after that</> : <>, staying the same every year</>}.</>}
            </div>
          )}
        </div>
      </Section>

      <Section id={`${prefix}-cpp`} title="Canada Pension Plan (CPP, from the government)" summary={sm.cpp} {...O}>
        <div className="rl-form-grid">
          <div className="rl-field-wide">
            <ModeButtons value={spouse.cppMode} onChange={upd("cppMode")} options={[["manual", "I know my amount"], ["earnings", "Estimate it for me"]]} />
          </div>
          {spouse.cppMode === "manual" ? (
            <Field label="Monthly amount if started at 65" unit="$" value={spouse.cppMonthlyAt65} onChange={upd("cppMonthlyAt65")} step={25} />
          ) : (
            <>
              <Field label="Earning this much or more since age" unit="age" value={spouse.cppHighEarningSinceAge} onChange={upd("cppHighEarningSinceAge")} min={18} max={65} />
              <div className="rl-field-wide rl-note">
                Estimated CPP: <strong>{fmt(effectiveCppAt65(spouse) * cppAdjust(spouse.cppStartAge))}/mo</strong> (today's dollars)
                <Info label="How accurate is this?"><p>Often high, as it assumes these earnings every year since that age. The average new CPP at 65 is under $900. Use your My Service Canada figure if you can.</p></Info>
              </div>
            </>
          )}
          <Field label="Start CPP at age" unit="age" hint="60 to 70" value={spouse.cppStartAge} onChange={upd("cppStartAge")} min={60} max={70} />
        </div>
      </Section>

      <Section id={`${prefix}-oas`} title="Old Age Security (OAS, from the government)" summary={sm.oas} {...O}>
        <div className="rl-form-grid">
          <Field label="Years lived in Canada after age 18" unit="age" hint="40+ = full amount" value={spouse.oasYearsResidence} onChange={upd("oasYearsResidence")} max={40} />
          <Field label="Start OAS at age" unit="age" hint="65 to 70" value={spouse.oasStartAge} onChange={upd("oasStartAge")} min={65} max={70} />
        </div>
      </Section>

      <Section id={`${prefix}-rrsp`} title="RRSP / RRIF (retirement savings)" summary={sm.rrsp} {...O}>
        <div className="rl-form-grid">
          <Field label="Current RRSP balance" unit="$" value={spouse.rrspBalance} onChange={upd("rrspBalance")} step={1000} />
          <Field label="Monthly contribution now" unit="$" hint="Include any employer match." value={spouse.rrspMonthlyContribution} onChange={upd("rrspMonthlyContribution")} step={50} />
          <Field label="Expected rate of return" unit="%" value={spouse.rrspReturnRate} onChange={upd("rrspReturnRate")} step={0.25} />
          <Field label="Monthly RRSP income you want (optional)" unit="$" hint="Before tax, today's dollars." value={spouse.rrspTargetMonthly} onChange={upd("rrspTargetMonthly")} step={100} />
          <Field label="Fixed monthly withdrawal (optional)" unit="$" value={spouse.rrspDesiredMonthly} onChange={upd("rrspDesiredMonthly")} step={50} />
          <RrspResults s={spouse} infl={infl} />
          <div className="rl-field-wide"><Info label="What is an RRSP or RRIF?"><p>A retirement savings account. At 71 it becomes a RRIF with a yearly minimum withdrawal, which the app applies for you.</p></Info></div>
        </div>
      </Section>

      <Section id={`${prefix}-tfsa`} title="TFSA (tax-free savings)" summary={sm.tfsa} {...O}>
        <div className="rl-form-grid">
          <Field label="Current TFSA balance" unit="$" value={spouse.tfsaBalance} onChange={upd("tfsaBalance")} step={1000} />
          <Field label="Monthly contribution now" unit="$" hint={`2026 limit: ${fmt(TFSA_LIMIT_2026)} plus unused room`} value={spouse.tfsaMonthlyContribution} onChange={upd("tfsaMonthlyContribution")} step={50} />
          <Field label="Expected rate of return" unit="%" value={spouse.tfsaReturnRate} onChange={upd("tfsaReturnRate")} step={0.25} />
          <Field label="Monthly amount to take out once retired" unit="$" hint="Today's dollars" value={spouse.tfsaMonthlyWithdrawal} onChange={upd("tfsaMonthlyWithdrawal")} step={50} />
          <TfsaResults s={spouse} infl={infl} />
        </div>
      </Section>

      <Section id={`${prefix}-other`} title="Other taxable income" summary={sm.other} {...O}>
        <div className="rl-form-grid">
          <Field label="Monthly amount" unit="$" value={spouse.otherIncomeMonthly} onChange={upd("otherIncomeMonthly")} step={50} />
        </div>
      </Section>
    </Section>
  );
}

function HouseholdPanel({ household, setHousehold, open, setOpen }) {
  const set = (k) => (v) => setHousehold({ ...household, [k]: v });
  const sum = `${household.inflationRate}% inflation, splitting ${household.splittingEnabled ? "on" : "off"}`;
  return (
    <Section id="hh" title="Household settings" summary={sum} open={open} setOpen={setOpen}>
      <div className="rl-form-grid">
        <Field label="Yearly price increases (inflation)" unit="%" value={household.inflationRate} onChange={set("inflationRate")} step={0.1} />
        <Field label="Monthly spending you want in retirement" unit="$" hint="After tax, both of you" value={household.spendingTarget} onChange={set("spendingTarget")} step={100} />
        <Field label="Yearly rise in the GIS income limit" unit="%" value={household.gisIndexRate} onChange={set("gisIndexRate")} step={0.1} />
      </div>
      <div className="rl-toggle-row">
        <div>
          <div className="rl-toggle-label">Tax limits rise with prices</div>
          <div className="rl-toggle-desc">BC pauses this 2027 to 2030.</div>
        </div>
        <Switch label="Tax limits rise with prices" checked={household.indexTax} onChange={set("indexTax")} />
      </div>
      <div className="rl-toggle-row">
        <div>
          <div className="rl-toggle-label">Pension income splitting</div>
          <div className="rl-toggle-desc">Shares pension on tax returns to lower total tax.</div>
        </div>
        <Switch label="Pension income splitting" checked={household.splittingEnabled} onChange={set("splittingEnabled")} />
      </div>
      {household.splittingEnabled && (
        <div className="rl-sub">
          <ModeButtons value={household.splitMode} onChange={set("splitMode")} options={[["auto", "Pick the best split each year"], ["manual", "I'll choose the percent"]]} />
          {household.splitMode === "manual" && (
            <div className="rl-year-picker" style={{ marginTop: 12 }}>
              <input type="range" aria-label="Percent of pension moved" min={0} max={0.5} step={0.01} value={household.manualSplitFrac} onChange={(e) => set("manualSplitFrac")(Number(e.target.value))} />
              <span className="rl-year-val">{Math.round(household.manualSplitFrac * 100)}% moved</span>
            </div>
          )}
        </div>
      )}
      <div className="rl-toggle-row">
        <div>
          <div className="rl-toggle-label">Guaranteed Income Supplement (GIS)</div>
          <div className="rl-toggle-desc">Tax-free top-up for low-income seniors.</div>
        </div>
        <Switch label="Guaranteed Income Supplement" checked={household.gisEnabled} onChange={set("gisEnabled")} />
      </div>
    </Section>
  );
}

/* ---------------------------- Plain-language strategies ---------------------------- */
const sumBy = (rows, f) => rows.reduce((a, r) => a + f(r), 0);

function buildStrategies(household, s1, s2, rows) {
  const out = [];
  const active = rows.filter((r) => r.householdGross > 0);
  const yrs = active.length;

  // 1. Pension splitting
  const potential = sumBy(rows, (r) => r.potentialSavings);
  const splitYears = rows.filter((r) => r.potentialSavings > 50).length;
  if (potential > 500) {
    out.push({
      tone: household.splittingEnabled ? "good" : "look",
      title: household.splittingEnabled ? "Splitting your pension is saving you tax" : "Split your pension income to pay less tax",
      simple: "When one of you has a bigger pension, you can move up to half of it onto the other person's tax return. The cash still goes to the original person. Only the tax changes. If one of you is in a lower tax bracket, the family pays less overall.",
      numbers: `About ${fmt(potential)} less tax over your retirement (${splitYears} years where it helps). That is roughly ${fmt(potential / Math.max(1, splitYears))} in each of those years.${household.splittingEnabled ? "" : " Splitting is switched off right now."}`,
      todo: ["Each year, ask your accountant or tax software to include the pension-split form (CRA form T1032) with both tax returns.", "Workplace pension income can be split at any age. RRIF income can be split from age 65.", "CPP and OAS cannot be split this way."],
    });
  } else {
    out.push({
      tone: "good",
      title: "Pension splitting would not change much for you",
      simple: "Splitting only helps when one spouse has much more pension income than the other. Your incomes look fairly even, or there is little pension income to move.",
      numbers: "Estimated saving is under $500 over your retirement.",
      todo: ["Check again if your pension amounts change."],
    });
  }

  // 2. OAS clawback
  const clawYears = rows.filter((r) => r.householdClawback > 1);
  if (clawYears.length) {
    const total = sumBy(rows, (r) => r.householdClawback);
    out.push({
      tone: "heads",
      title: "The government would take back some of your OAS",
      simple: "If one person's income is above about $95,000 (in 2026), the government takes back 15 cents of every extra dollar of OAS. This is called the OAS recovery tax. All of it is taken back at about $155,000 if you are 65 to 74, or about $161,000 if you are 75 or older. It comes out of your monthly OAS payments, from July to the next June, based on your income from the year before.",
      numbers: `${clawYears.length} year(s) are affected, starting in ${clawYears[0].year}. Total OAS lost: about ${fmt(total)}.`,
      todo: ["Keep each person's income under about $95,000 by taking RRSP money out evenly instead of in big amounts.", "Think about waiting to start OAS if one of you has high income.", "Splitting pension income between you can pull the higher earner under the limit."],
    });
  } else {
    out.push({
      tone: "good",
      title: "You keep all of your OAS",
      simple: "OAS is taken back when one person's income is above about $95,000 (in 2026). Neither of you reaches that in this plan.",
      numbers: "OAS clawback: $0 in every year.",
      todo: ["Check again if you plan to take large RRSP withdrawals."],
    });
  }

  // 3. GIS
  const gisYears = rows.filter((r) => r.householdGis > 1);
  if (gisYears.length) {
    out.push({
      tone: "good",
      title: "You may qualify for the Guaranteed Income Supplement",
      simple: "GIS is extra tax-free money for seniors with low income. It looks at both of your incomes added together, not each person alone. Moving income between you does not change it.",
      numbers: `You could receive GIS in ${gisYears.length} year(s), starting in ${gisYears[0].year}. The most in one year is about ${fmt(Math.max(...gisYears.map((r) => r.householdGis)))}.`,
      todo: ["You must apply for GIS. It does not start by itself.", "GIS is based on last year's income, so apply with your tax return filed."],
    });
  } else {
    out.push({
      tone: "look",
      title: "GIS is probably out of reach",
      simple: "GIS is only paid when your combined income, not counting OAS, is quite low. At about $33,000 for a couple in 2026 it stops completely. Your income is above that.",
      numbers: "GIS in this plan: $0. Splitting pension income will not change this, because GIS uses both incomes together.",
      todo: ["Do not plan around GIS unless your income will be much lower."],
    });
  }

  // 4. CPP / OAS start age
  const c1 = effectiveCppAt65(s1), c2 = effectiveCppAt65(s2);
  const bothEarly = s1.cppStartAge <= 65 && s2.cppStartAge <= 65;
  out.push({
    tone: "look",
    title: "When you start CPP and OAS matters",
    simple: "You can start CPP between 60 and 70 and OAS between 65 and 70. Each month you wait makes the payment bigger for life. Starting earlier means smaller payments for more years.",
    numbers: `CPP: ${s1.name} gets about ${fmt(c1)}/mo at 65, or ${fmt(c1 * 1.42)}/mo at 70. ${s2.name} gets about ${fmt(c2)}/mo at 65, or ${fmt(c2 * 1.42)}/mo at 70. OAS grows 36% if you wait until 70.`,
    todo: [bothEarly ? "If you have other savings to live on, waiting can give more safe income later in life." : "You have already chosen a different start age for at least one of you.", "If one of you may not live long, starting earlier can come out ahead. This is a personal choice."],
  });

  // 5. RRSP
  const rrspTotal = s1.rrspBalance + s2.rrspBalance;
  if (rrspTotal > 0) {
    out.push({
      tone: "look",
      title: "Take RRSP money out slowly, not all at once",
      simple: "Every dollar from your RRSP or RRIF is taxed as income. Big withdrawals push you into higher tax brackets. After you turn 71 the government forces you to take a minimum each year, which can push your income up later.",
      numbers: `You have about ${fmt(rrspTotal)} saved. Taking some out each year in your lower-income years can mean less tax overall than leaving it all until later.`,
      todo: ["Try a monthly amount in the RRSP section and watch your yearly tax in the Year by year section.", "Take less in years when you also get CPP and OAS."],
    });
  }

  // 6. Pension credit for spouse without pension
  const noPension = (s) => s.dbPensionMonthly <= 0 && s.rrspBalance <= 0;
  if (noPension(s1) !== noPension(s2)) {
    out.push({
      tone: "look",
      title: "Make sure each of you uses the pension tax credit",
      simple: "At 65 or older, the first $2,000 of pension income (not CPP or OAS) gives a federal tax credit, and the first $1,000 gives a BC credit. A spouse with no pension income misses it.",
      numbers: "The credit is worth up to about $280 federal plus about $56 BC each year, per person.",
      todo: ["Splitting a pension to the other spouse can also unlock this credit.", "Ask your advisor whether turning some RRSP into a RRIF at 65 makes sense."],
    });
  }

  // 7. General
  out.push({
    tone: "good",
    title: "Other ways to keep more of your money",
    simple: "These are not part of this calculator, but they can matter.",
    numbers: `Your plan covers about ${yrs} years of income.`,
    todo: ["A TFSA lets money grow and come out tax-free. It does not count toward OAS clawback or GIS.", "Keep receipts for medical costs. They can earn a tax credit.", "Each year, check that both returns claim the age amount at 65."],
  });
  return out;
}

/* ---------------------------- App ---------------------------- */
const PAGES = [
  ["inputs", "Your plan"],
  ["summary", "Results"],
];

const KEEP = new Set(["year", "y", "age", "splitFrac", "gisIdx_", "fedIdx", "bcIdx", "splitDir"]);
const deflate = (o, d) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, KEEP.has(k) ? v : typeof v === "number" ? v / d : v && typeof v === "object" ? deflate(v, d) : v]));

export default function RetirementLedger() {
  const saved = useMemo(() => loadSaved(), []);
  const [page, setPage] = useState(PAGES.some(([id]) => id === saved?.page) ? saved.page : "inputs");
  const [open, setOpen] = useState(saved?.open || {});
  const [household, setHousehold] = useState({ ...DEFAULT_HOUSEHOLD, ...(saved?.household || {}) });
  const [s1, setS1] = useState({ ...DEFAULT_S1, ...(saved?.s1 || {}) });
  const [s2, setS2] = useState({ ...DEFAULT_S2, ...(saved?.s2 || {}) });
  const [yearSel, setYearSel] = useState(saved?.yearSel ?? -1);

  useEffect(() => { saveSaved({ page, open, household, s1, s2, yearSel }); }, [page, open, household, s1, s2, yearSel]);
  const resetAll = () => {
    if (!window.confirm("Clear everything you typed?")) return;
    clearSaved();
    setHousehold(DEFAULT_HOUSEHOLD); setS1(DEFAULT_S1); setS2(DEFAULT_S2); setYearSel(-1); setOpen({});
  };
  const go = (p) => { setPage(p); if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0 }); };

  const rows = useMemo(() => runProjection(household, s1, s2), [household, s1, s2]);
  const firstIncome = Math.max(0, rows.findIndex((r) => r.householdGross > 0));
  const yearIdx = Math.min(yearSel < 0 ? firstIncome : yearSel, rows.length - 1);
  const [today, setToday] = useState(true);
  const dollars = (list) => (today ? list.map((x) => deflate(x, Math.pow(1 + household.inflationRate / 100, x.y))) : list);
  const view = dollars(rows);
  const selected = view[yearIdx];

  const savedThisYear = selected ? Math.max(0, selected.splitTaxSaved + selected.splitOasKept + selected.seniorCreditSaved) : 0;
  const planSplitTax = sumBy(view, (r) => r.splitTaxSaved);
  const planOasKept = sumBy(view, (r) => r.splitOasKept);
  const planCredits = sumBy(view, (r) => r.seniorCreditSaved);
  const planGis = sumBy(view, (r) => r.householdGis);
  const savedSplitPlan = planSplitTax + planOasKept;
  const savedPlan = Math.max(0, savedSplitPlan + planCredits);
  const potentialPlan = sumBy(view, (r) => r.potentialSavings);
  const strategies = useMemo(() => buildStrategies(household, s1, s2, rows), [household, s1, s2, rows]);

  const allOpen = (v) => {
    const o = { hh: v };
    ["s1", "s2"].forEach((p) => { o[p] = true; ["about", "db", "cpp", "oas", "rrsp", "other"].forEach((k) => { o[`${p}-${k}`] = v; }); });
    setOpen(o);
  };

  const sumSav = (r) => r.s1.balances.rrsp + r.s1.balances.tfsa + r.s2.balances.rrsp + r.s2.balances.tfsa;
  const savingsNow = selected ? sumSav(selected) : 0;
  const savingsNominal = rows[yearIdx] ? sumSav(rows[yearIdx]) : 0;
  const savingsToday = rows[yearIdx] ? savingsNominal / Math.pow(1 + household.inflationRate / 100, rows[yearIdx].y) : 0;
  const savingsData = view.map((r) => ({
    year: r.year,
    "RRSP / RRIF": Math.round(r.s1.balances.rrsp + r.s2.balances.rrsp),
    TFSA: Math.round(r.s1.balances.tfsa + r.s2.balances.tfsa),
  }));
  const chartData = view.map((r) => ({
    year: r.year,
    "Take-home each month": Math.round(r.householdNetMonthly),
    "Income before tax": Math.round(r.householdGross / 12),
  }));

  const yearPicker = () => (
    <div className="rl-year-picker">
      <span className="rl-year-label">Year</span>
      <input type="range" aria-label="Choose a year" min={0} max={rows.length - 1} value={yearIdx} onChange={(e) => setYearSel(Number(e.target.value))} />
      <span className="rl-year-val">{selected?.year}, ages {selected?.s1.alive ? selected.s1.age : "–"} and {selected?.s2.alive ? selected.s2.age : "–"}</span>
    </div>
  );

  const titles = { inputs: "Your plan", summary: "Results", years: "Year by year", strategy: "Tax strategy" };

  return (
    <div className="rl-root">
      <style>{CSS}</style>

      <nav className="rl-nav" aria-label="Pages">
        <div className="rl-nav-inner">
          <span className="rl-brand">Retirement Income Planner</span>
          <div className="rl-nav-links">
            {PAGES.map(([id, label]) => (
              <button key={id} type="button" className={`rl-nav-link ${page === id ? "active" : ""}`} onClick={() => go(id)} aria-current={page === id ? "page" : undefined}>{label}</button>
            ))}
          </div>
          <button type="button" className="rl-nav-reset" onClick={resetAll}>Reset</button>
        </div>
      </nav>

      <div className="rl-subnav">
        <div className="rl-subnav-inner">
          <span className="rl-subnav-title">{titles[page]}</span>
          <span className="rl-subnav-live">
            <span>{selected?.year} take-home <strong>{fmt(selected?.householdNetMonthly || 0)}/mo</strong></span>
            <span className="rl-hide-sm">Money saved <strong>{fmt(savedThisYear)}</strong></span>
          </span>
        </div>
      </div>

      {page === "inputs" && (
        <>
          
          <section className="rl-tile parch">
            <div className="rl-tile-inner">
              <div className="rl-panel"><HouseholdPanel household={household} setHousehold={setHousehold} open={open} setOpen={setOpen} /></div>
              <div className="rl-two">
                <div className="rl-panel"><SpousePanel infl={household.inflationRate} prefix="s1" spouse={s1} setSpouse={setS1} open={open} setOpen={setOpen} /></div>
                <div className="rl-panel"><SpousePanel infl={household.inflationRate} prefix="s2" spouse={s2} setSpouse={setS2} open={open} setOpen={setOpen} /></div>
              </div>
              <div className="rl-cta-row" style={{ marginTop: 40 }}>
                <button type="button" className="rl-btn-primary" onClick={() => go("summary")}>See my results</button>
              </div>
            </div>
          </section>
        </>
      )}

      {page === "summary" && selected && (
        <>
          <section className="rl-tile dark">
            <div className="rl-tile-inner center">
              {yearPicker()}
              <div className="rl-hero-label">You take home</div>
              <div className="rl-hero-number">{fmt(selected.householdNetMonthly)}<span className="rl-hero-unit"> a month</span></div>
              <p className="rl-lead on-dark">{fmt(selected.householdNetAnnual)} a year after tax</p>
              <label className="rl-today"><input type="checkbox" checked={today} onChange={(e) => setToday(e.target.checked)} /> Show all amounts in today's dollars</label>
              <div className="rl-minis">
                <div className="rl-mini"><div className="rl-mini-label">Income tax</div><div className="rl-mini-value">{fmt(selected.householdTax)}</div></div>
                <div className="rl-mini"><div className="rl-mini-label">Money saved</div><div className="rl-mini-value sky">{fmt(savedThisYear)}</div></div>
                <div className="rl-mini"><div className="rl-mini-label">OAS taken back</div><div className="rl-mini-value">{selected.householdClawback > 1 ? fmt(selected.householdClawback / 12) + "/mo" : "None"}</div>{selected.householdClawback > 1 && <div className="rl-mini-sub">{fmt(selected.householdClawback)} a year</div>}</div>
                <div className="rl-mini"><div className="rl-mini-label">GIS top-up</div><div className="rl-mini-value">{selected.householdGis > 1 ? fmt(selected.householdGis) : "None"}</div></div>
              </div>
            </div>
          </section>

          <section className="rl-tile parch">
            <div className="rl-tile-inner">
              <div className="rl-two rl-row2">
                <div className="rl-panel rl-block">
                  <h3 className="rl-tagline">Monthly income over the years</h3>
                  <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={chartData} margin={{ left: -10, right: 10 }}>
                    <CartesianGrid stroke="#e6eaf2" vertical={false} />
                    <XAxis dataKey="year" tick={{ fontSize: 12, fill: "#566179" }} minTickGap={28} />
                    <YAxis tick={{ fontSize: 12, fill: "#566179" }} tickFormatter={(v) => `$${+(v / 1000).toFixed(1)}k`} />
                    <Tooltip formatter={(v) => fmt(v)} contentStyle={{ fontSize: 13, borderRadius: 8, border: "1px solid #d3dae6" }} />
                    <Legend wrapperStyle={{ fontSize: 13 }} />
                    <Line type="monotone" dataKey="Income before tax" stroke="#8a9bb8" strokeDasharray="4 3" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                    <Line type="monotone" dataKey="Take-home each month" stroke="#1d5fd0" dot={false} strokeWidth={3} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
                </div>
                <div className="rl-panel rl-block">
                  <h3 className="rl-tagline">RRSP and TFSA savings</h3>
                  {savingsData.some((d) => d["RRSP / RRIF"] + d.TFSA > 0) ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={savingsData} margin={{ left: -10, right: 10 }}>
                      <CartesianGrid stroke="#e6eaf2" vertical={false} />
                      <XAxis dataKey="year" tick={{ fontSize: 12, fill: "#566179" }} minTickGap={28} />
                      <YAxis tick={{ fontSize: 12, fill: "#566179" }} tickFormatter={(v) => v >= 1000000 ? `$${(v / 1000000).toFixed(1)}M` : `$${Math.round(v / 1000)}k`} />
                      <Tooltip formatter={(v) => fmt(v)} contentStyle={{ fontSize: 13, borderRadius: 8, border: "1px solid #d3dae6" }} />
                      <Legend wrapperStyle={{ fontSize: 13 }} />
                      <Line type="monotone" dataKey="RRSP / RRIF" stroke="#1d5fd0" dot={false} strokeWidth={3} isAnimationActive={false} />
                      <Line type="monotone" dataKey="TFSA" stroke="#12a05c" dot={false} strokeWidth={3} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  ) : (
                    <div className="rl-empty"><p>No RRSP or TFSA savings entered yet.</p><button type="button" className="rl-btn-secondary" onClick={() => go("inputs")}>Add savings</button></div>
                  )}
                </div>
              </div>
              <div className="rl-two rl-row2">
                <div className="rl-panel rl-block">
                  <h3 className="rl-tagline">Balances at the end of {selected.year}</h3>
                  <table className="rl-table">
                    <thead><tr><th></th><th>{s1.name}</th><th>{s2.name}</th><th>Both</th></tr></thead>
                    <tbody>
                      <tr><td>RRSP / RRIF</td><td>{fmt(selected.s1.balances.rrsp)}</td><td>{fmt(selected.s2.balances.rrsp)}</td><td>{fmt(selected.s1.balances.rrsp + selected.s2.balances.rrsp)}</td></tr>
                      <tr><td>TFSA</td><td>{fmt(selected.s1.balances.tfsa)}</td><td>{fmt(selected.s2.balances.tfsa)}</td><td>{fmt(selected.s1.balances.tfsa + selected.s2.balances.tfsa)}</td></tr>
                      <tr className="rl-total"><td>Total savings</td><td>{fmt(selected.s1.balances.rrsp + selected.s1.balances.tfsa)}</td><td>{fmt(selected.s2.balances.rrsp + selected.s2.balances.tfsa)}</td><td>{fmt(savingsNow)}</td></tr>
                    </tbody>
                  </table>
                  <p className="rl-desc" style={{ marginTop: 12 }}>Total in {selected.year} dollars: {fmt(savingsNominal)}. In today's dollars: {fmt(savingsToday)}.</p>
                </div>
                <div className="rl-panel rl-block">
                  <h3 className="rl-tagline">OAS and GIS in {selected.year}</h3>
                  <table className="rl-table">
                <thead><tr><th></th><th>{s1.name}</th><th>{s2.name}</th></tr></thead>
                <tbody>
                  <tr><td>OAS before any amount is taken back</td><td>{selected.s1.alive ? fmt(selected.s1.oasGross / 12) + "/mo" : "–"}</td><td>{selected.s2.alive ? fmt(selected.s2.oasGross / 12) + "/mo" : "–"}</td></tr>
                  <tr><td>OAS taken back each month</td><td className={selected.s1.oasClawback > 1 ? "rl-flag" : ""}>{selected.s1.oasClawback > 1 ? fmt(selected.s1.oasClawback / 12) + "/mo" : "–"}</td><td className={selected.s2.oasClawback > 1 ? "rl-flag" : ""}>{selected.s2.oasClawback > 1 ? fmt(selected.s2.oasClawback / 12) + "/mo" : "–"}</td></tr>
                  <tr><td>OAS taken back over the year</td><td>{selected.s1.oasClawback > 1 ? fmt(selected.s1.oasClawback) + "/yr" : "–"}</td><td>{selected.s2.oasClawback > 1 ? fmt(selected.s2.oasClawback) + "/yr" : "–"}</td></tr>
                  <tr><td>OAS you receive</td><td>{selected.s1.alive ? fmt(selected.s1.oasNet / 12) + "/mo" : "–"}</td><td>{selected.s2.alive ? fmt(selected.s2.oasNet / 12) + "/mo" : "–"}</td></tr>
                  <tr className="rl-total"><td>GIS (tax-free)</td><td>{selected.s1.gis > 1 ? fmt(selected.s1.gis / 12) + "/mo" : "$0"}</td><td>{selected.s2.gis > 1 ? fmt(selected.s2.gis / 12) + "/mo" : "$0"}</td></tr>
                </tbody>
              </table>
                  <Info label="About OAS and GIS">
                    <p>If income is high, some OAS is taken back. GIS is tax-free money for low-income seniors, based on your combined income.</p>
                    <p className="rl-desc" style={{ marginTop: 16 }}>
                {selected.gisMode === "none" ? "Neither of you has started OAS yet this year, so there is no GIS." : <>Income counted for GIS: <strong>{fmt(selected.combinedIncomeExclOAS)}</strong>. GIS stops at about <strong>{fmt(selected.gisIdx * (selected.gisMode === "both" ? (GIS_COUPLE_BOTH_OAS_MAX_MONTHLY_EACH * 24) / GIS_REDUCTION_RATE : (GIS_COUPLE_ONE_NO_OAS_MAX_MONTHLY * 12) / 0.25))}</strong> this year.</>}
              </p>
              
                    <p>Real OAS recovery uses the previous year’s income (July to June). This app shows it in the same year.</p>
                  </Info>
                </div>
              </div>
            </div>
          </section>

          <section className="rl-tile light">
            <div className="rl-tile-inner">
              <h2 className="rl-display-md">Each of you in {selected.year}</h2>
              <div className="rl-two">
                {[[s1, selected.s1], [s2, selected.s2]].map(([inp, sd], i) => (
                  <div className="rl-panel rl-block" key={i}>
                    <h3 className="rl-tagline">{inp.name}{sd.alive ? `, age ${sd.age}` : ""}</h3>
                    {sd.alive ? (
                      <table className="rl-table">
                        <tbody>
                          <tr><td>Workplace pension</td><td>{fmt(sd.dbPension / 12)}/mo</td></tr>
                          <tr><td>CPP</td><td>{fmt(sd.cpp / 12)}/mo</td></tr>
                          <tr><td>OAS before any amount is taken back</td><td>{fmt(sd.oasGross / 12)}/mo</td></tr>
                          <tr><td className={sd.oasClawback > 1 ? "rl-flag" : ""}>OAS taken back because of high income</td><td className={sd.oasClawback > 1 ? "rl-flag" : ""}>{sd.oasClawback > 1 ? "−" + fmt(sd.oasClawback / 12) + "/mo" : "None"}</td></tr>
                          <tr><td>OAS you receive</td><td>{fmt(sd.oasNet / 12)}/mo</td></tr>
                          <tr><td>RRSP / RRIF</td><td>{fmt(sd.rrspWithdrawal / 12)}/mo</td></tr>
                          <tr><td>Other income</td><td>{fmt(sd.other / 12)}/mo</td></tr>
                          {sd.tfsaWithdrawal > 1 && <tr><td>TFSA withdrawal (tax-free)</td><td>{fmt(sd.tfsaWithdrawal / 12)}/mo</td></tr>}
                          {sd.gis > 1 && <tr><td>GIS (tax-free)</td><td>{fmt(sd.gis / 12)}/mo</td></tr>}
                          {Math.abs(sd.splitAmount) > 1 && <tr><td className="rl-split">{sd.splitAmount < 0 ? "Pension split away (tax only)" : "Pension split in (tax only)"}</td><td className="rl-split">{sd.splitAmount < 0 ? "−" : "+"}{fmt(Math.abs(sd.splitAmount))}/yr</td></tr>}
                          <tr><td>Income taxed after splitting</td><td>{fmt(sd.taxableIncomeFinal)}/yr</td></tr>
                          <tr className="rl-total"><td>Income tax (federal + BC)</td><td>{fmt(sd.tax.totalTax)}/yr</td></tr>
                        </tbody>
                      </table>
                    ) : <p className="rl-desc">Not part of the plan in this year.</p>}
                  </div>
                ))}
              </div>
            </div>
          </section>
          <section className="rl-tile light">
            <div className="rl-tile-inner">
              <div className="rl-panel rl-block">
              {household.spendingTarget > 0 && (() => {
                const row = rows.find((x) => x.s1.age >= s1.retireAge && x.s2.age >= s2.retireAge);
                if (!row) return null;
                const have = row.householdNetMonthly / Math.pow(1 + household.inflationRate / 100, row.y);
                const gap = household.spendingTarget - have;
                return <div className="rl-callout" style={{ margin: "0 0 32px" }}>Once you are both retired ({row.year}), take-home is about <strong>{fmt(have)}/mo</strong> in today's dollars. {gap > 0 ? <>That is <strong>{fmt(gap)}/mo short</strong> of what you want to spend.</> : "That covers what you want to spend."}</div>;
              })()}
              {[s1, s2].some((x) => (x.rrspBalance > 0 || x.rrspMonthlyContribution > 0) && !(x.rrspDesiredMonthly > 0) && !(x.rrspTargetMonthly > 0)) && (() => {
                const alt = dollars(runProjection(household, { ...s1, rrifInstead: true }, { ...s2, rrifInstead: true }));
                const cost = (l) => sumBy(l, (x) => x.householdTax + x.householdClawback);
                const end = alt[alt.length - 1];
                return <div className="rl-callout" style={{ margin: "0 0 32px" }}>Emptying the RRSP by 71: <strong>{fmt(cost(view))}</strong> lifetime tax and OAS taken back. RRIF minimums: <strong>{fmt(cost(alt))}</strong>, leaving {fmt(end.s1.balances.rrsp + end.s2.balances.rrsp)} unspent (not yet taxed).</div>;
              })()}
              <h2 className="rl-display-md">Money you save</h2>
                            <table className="rl-table">
                <thead><tr><th></th><th>{selected.year}</th><th>Whole plan</th></tr></thead>
                <tbody>
                  <tr><td>Less income tax because of pension splitting</td><td>{fmt(selected.splitTaxSaved)}</td><td>{fmt(planSplitTax)}</td></tr>
                  <tr><td>OAS you keep because of pension splitting</td><td>{fmt(selected.splitOasKept)}</td><td>{fmt(planOasKept)}</td></tr>
                  <tr><td>Senior tax credits (age and pension), applied for you</td><td>{fmt(selected.seniorCreditSaved)}</td><td>{fmt(planCredits)}</td></tr>
                  <tr className="rl-total"><td>Total money saved</td><td>{fmt(savedThisYear)}</td><td>{fmt(savedPlan)}</td></tr>
                  <tr><td>Extra money from the government (GIS top-up)</td><td>{fmt(selected.householdGis)}</td><td>{fmt(planGis)}</td></tr>
                </tbody>
              </table>
              {!household.splittingEnabled && potentialPlan > 500 && (
                <div className="rl-callout">Pension splitting is switched off. Turning it on could save you about <strong>{fmt(potentialPlan)}</strong> over your plan.</div>
              )}
              {household.splittingEnabled && household.splitMode === "manual" && savedSplitPlan < potentialPlan - 500 && (
                <div className="rl-callout">You chose the split yourself. Letting the app pick the best split each year could save about <strong>{fmt(potentialPlan - savedSplitPlan)}</strong> more.</div>
              )}
              </div>
            </div>
          </section>

        </>
      )}

      {page === "summary" && (
        <details className="rl-more"><summary>Year by year</summary>
          <section className="rl-tile parch">
            <div className="rl-tile-inner">
              <p className="rl-desc">Yearly amounts unless marked. Tap a row to select that year.</p>
              <div className="rl-panel rl-block">
                <div className="rl-scroll">
                  <table className="rl-table">
                    <thead><tr><th>Year</th><th>Ages</th><th>Income before tax</th><th>Pension moved</th><th>Income tax</th><th>OAS taken back (per month)</th><th>GIS</th><th>Take-home per month</th></tr></thead>
                    <tbody>
                      {view.map((r) => (
                        <tr key={r.year} className={r.y === yearIdx ? "rl-row-sel" : "rl-row"} onClick={() => setYearSel(r.y)} tabIndex={0} aria-selected={r.y === yearIdx} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setYearSel(r.y); } }}>
                          <td>{r.year}</td>
                          <td>{r.s1.alive ? r.s1.age : "–"} / {r.s2.alive ? r.s2.age : "–"}</td>
                          <td>{fmt(r.householdGross)}</td>
                          <td className={r.splitTransfer > 1 ? "rl-split" : ""}>{r.splitTransfer > 1 ? `${fmt(r.splitTransfer)} to ${r.s1.splitAmount > 0 ? s1.name : s2.name}` : "–"}</td>
                          <td>{fmt(r.householdTax)}</td>
                          <td className={r.householdClawback > 1 ? "rl-flag" : ""}>{r.householdClawback > 1 ? `${fmt(r.householdClawback / 12)}/mo` : "–"}</td>
                          <td>{r.householdGis > 1 ? fmt(r.householdGis) : "–"}</td>
                          <td>{fmt(r.householdNetMonthly)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        </details>
      )}

      {page === "summary" && (
        <details className="rl-more"><summary>Tax strategy</summary>
          <section className="rl-tile light">
            <div className="rl-tile-inner">
              <p className="rl-desc">Possible savings over your plan: <strong>{fmt(savedPlan)}</strong></p>
            </div>
          </section>
          <section className="rl-tile parch">
            <div className="rl-tile-inner">
              <div className="rl-cards">
                {strategies.map((t, i) => (
                  <div className={`rl-card tone-${t.tone}`} key={i}>
                    <div className={`rl-card-tag tone-${t.tone}`}>{t.tone === "good" ? "Good news" : t.tone === "heads" ? "Watch this" : "Worth a look"}</div>
                    <h2 className="rl-card-title">{t.title}</h2>
                    <p className="rl-card-numbers">{t.numbers}</p>
                    <Info label="Why and what to do"><p>{t.simple}</p><ul className="rl-card-todo">{t.todo.map((x, k) => <li key={k}>{x}</li>)}</ul></Info>
                  </div>
                ))}
              </div>
              <p className="rl-fine center-text">These are general ideas, not personal tax advice. Talk to an accountant before acting on them.</p>
            </div>
          </section>
        </details>
      )}

      <footer className="rl-footer">
        <div className="rl-tile-inner">
          These are estimates using 2026 federal and BC rules. Rates change over time. This tool is for planning only. It is not tax or financial advice.
        </div>
      </footer>
    </div>
  );
}

/* ---------------------------- Styles (NerdWallet design system tokens, colourful) ---------------------------- */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap');
.rl-root {
  --brand: #1d5fd0; --deep: #174da8; --navy: #0f2a52; --pale: #e8f0fd; 
  --tint50: #f5f8fe; --tint100: #edf3fd; --tint200: #cfdcf3; --soft: #f5f7fa;
  --hair: #e6eaf2; --hair2: #d3dae6; --ink: #111a2b; --body: #37425a; --muted: #566179; --link: #1d5fd0; --info: #5b84c4; --red: #c22f2f;
  font-family: "Gotham", "Montserrat", system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 16px; font-weight: 400; line-height: 1.55; color: var(--body); background: #fff;
  font-variant-numeric: tabular-nums; min-height: 100%; overflow-x: hidden;
}
.rl-root * { box-sizing: border-box; }
.rl-root strong { font-weight: 600; color: var(--ink); }
.rl-root button { font-family: inherit; }
.rl-root button:focus-visible, .rl-root input:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .rl-root * { transition: none !important; } }

/* top bar: white, green wordmark, green underline on the current page */
.rl-nav { background: #fff; border-bottom: 1px solid var(--hair2); position: sticky; top: 0; z-index: 30; }
.rl-nav-inner { max-width: 1240px; margin: 0 auto; height: 60px; padding: 0 20px; display: flex; align-items: center; gap: 24px; }
.rl-brand { color: var(--brand); font-size: 20px; font-weight: 600; white-space: nowrap; }
.rl-nav-links { display: flex; gap: 4px; flex: 1; overflow-x: auto; }
.rl-nav-link { font-size: 14px; font-weight: 600; color: var(--ink); background: none; border: none; border-bottom: 3px solid transparent; cursor: pointer; padding: 0 14px; min-height: 60px; white-space: nowrap; }
.rl-nav-link:hover { color: var(--brand); }
.rl-nav-link.active { color: var(--brand); border-bottom-color: var(--brand); }
.rl-nav-reset { font-size: 14px; font-weight: 600; color: var(--brand); background: #fff; border: 1px solid var(--hair2); border-radius: 8px; padding: 10px 16px; min-height: 44px; cursor: pointer; }

/* mint live bar */
.rl-subnav { position: sticky; top: 60px; z-index: 29; background: var(--tint100); border-bottom: 1px solid var(--tint200); }
.rl-subnav-inner { max-width: 1240px; margin: 0 auto; min-height: 48px; padding: 6px 20px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.rl-subnav-title { font-size: 16px; font-weight: 600; color: var(--navy); }
.rl-subnav-live { display: flex; gap: 24px; font-size: 14px; color: var(--body); }
@media (max-width: 640px) { .rl-hide-sm { display: none; } }

/* bands: green hero, then light canvas, mint and soft grey in turn */
.rl-tile { padding: 64px 0; }
@media (max-width: 640px) { .rl-tile { padding: 40px 0; } }
.rl-tile.light { background: #fff; }
.rl-tile.parch { background: var(--soft); }
.rl-tile.dark { background: var(--brand); color: #fff; }
.rl-tile-inner { max-width: 1240px; margin: 0 auto; padding: 0 20px; }
.rl-tile-inner.narrow { max-width: 860px; }
.rl-tile-inner.center, .center-text { text-align: center; }
.rl-tile-inner.center .rl-lead { margin-left: auto; margin-right: auto; }

.rl-display { font-size: 48px; font-weight: 600; line-height: 1.15; margin: 0 0 16px; color: var(--ink); }
.rl-display.on-dark { color: #fff; }
.rl-display-md { font-size: 32px; font-weight: 600; line-height: 1.2; margin: 0 0 12px; color: var(--ink); }
@media (max-width: 640px) { .rl-display { font-size: 32px; } .rl-display-md { font-size: 26px; } }
.rl-tagline { font-size: 20px; font-weight: 600; line-height: 1.3; margin: 0 0 12px; color: var(--ink); }
.rl-lead { font-size: 18px; line-height: 1.5; color: var(--body); max-width: 720px; margin: 0 0 24px; }
.rl-lead.on-dark { color: #fff; }
.rl-desc { font-size: 14px; line-height: 1.5; color: var(--body); margin: 0 0 12px; }

.rl-cta-row { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
.rl-btn-primary { font-size: 14px; font-weight: 600; color: #fff; background: var(--brand); border: none; border-radius: 2px; padding: 16px 28px; min-height: 48px; cursor: pointer; }
.rl-btn-primary:hover { background: var(--deep); }
.rl-btn-secondary { font-size: 14px; font-weight: 600; color: var(--brand); background: #fff; border: 1px solid var(--hair2); border-radius: 8px; padding: 14px 20px; min-height: 48px; cursor: pointer; }
.rl-btn-secondary:hover { background: var(--tint50); }

/* steps */
.rl-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 40px; text-align: left; }
@media (max-width: 760px) { .rl-steps { grid-template-columns: 1fr; } }
.rl-step { display: flex; gap: 14px; background: var(--tint50); border: 1px solid var(--tint200); border-radius: 16px; padding: 18px 20px; font-size: 14px; line-height: 1.45; color: var(--body); }
.rl-step strong { font-size: 16px; }
.rl-step-n { width: 34px; height: 34px; border-radius: 9999px; background: var(--brand); color: #fff; font-weight: 600; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }

/* panels and accordions */
.rl-panel { background: #fff; border: 1px solid var(--hair2); border-radius: 8px; overflow: hidden; text-align: left; }
.rl-block { padding: 24px; }
.rl-two { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 24px; align-items: start; }
@media (max-width: 900px) { .rl-two { grid-template-columns: 1fr; } }
.rl-acc-head { width: 100%; display: flex; align-items: center; gap: 12px; text-align: left; color: var(--ink); background: none; border: none; cursor: pointer; padding: 14px 24px; min-height: 52px; }
.rl-acc-head:hover { background: var(--tint50); }
.rl-acc-1 > .rl-acc-head { padding: 20px 24px; background: var(--tint50); }
.rl-acc-1 > .rl-acc-head .rl-acc-title { font-size: 20px; font-weight: 600; }
.rl-acc-2 { border-top: 1px solid var(--hair); }
.rl-acc-2 > .rl-acc-head .rl-acc-title { font-size: 16px; font-weight: 600; }
.rl-acc-title { flex-shrink: 0; }
.rl-acc-summary { flex: 1 1 100%; order: 3; text-align: left; font-size: 14px; color: var(--muted); }
.rl-acc-head .rl-chev:last-child { margin-left: auto; }
.rl-acc-summary + .rl-chev { margin-left: 0; }
.rl-chev { width: 8px; height: 8px; border-right: 3px solid var(--brand); border-bottom: 3px solid var(--brand); transform: rotate(45deg); margin: 0 4px 3px 4px; transition: transform .2s; flex-shrink: 0; }
.rl-chev.up { transform: rotate(225deg); margin-top: 6px; }
.rl-acc-body { padding-bottom: 8px; }
.rl-acc-1 > .rl-acc-body { border-top: 1px solid var(--tint200); }

/* form */
.rl-form-grid { padding: 8px 24px 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 560px) { .rl-form-grid { grid-template-columns: 1fr; } }
.rl-field { display: flex; flex-direction: column; gap: 6px; }
.rl-field-wide { grid-column: 1 / -1; }
.rl-field-label { font-size: 14px; font-weight: 600; color: var(--ink); }
.rl-hint { font-size: 12px; color: var(--muted); line-height: 1.4; }
.rl-field-input { display: flex; align-items: center; border: 1px solid var(--hair2); border-radius: 2px; background: #fff; padding: 0 14px; height: 48px; }
.rl-field-input:focus-within { border-color: var(--brand); box-shadow: 0 0 0 1px var(--brand); }
.rl-field-input input { border: none; background: none; outline: none; width: 100%; height: 100%; font-family: inherit; font-size: 16px; font-weight: 600; color: var(--ink); }
.rl-field-input input:focus-visible { outline: none; }
.rl-prefix, .rl-suffix { color: var(--muted); font-size: 14px; }
.rl-note { font-size: 14px; color: var(--body); line-height: 1.5; background: var(--pale); border-radius: 8px; padding: 12px 16px; }
.rl-cpp-mode { display: flex; gap: 8px; flex-wrap: wrap; }
.rl-mode-btn { font-size: 14px; font-weight: 600; padding: 10px 18px; min-height: 44px; border-radius: 8px; border: 1px solid var(--hair2); background: #fff; color: var(--brand); cursor: pointer; }
.rl-mode-btn.active { background: var(--brand); color: #fff; border-color: var(--brand); }
.rl-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 24px; border-top: 1px solid var(--hair); }
.rl-toggle-label { font-size: 16px; font-weight: 600; color: var(--ink); }
.rl-toggle-desc { font-size: 14px; color: var(--muted); margin-top: 2px; line-height: 1.45; max-width: 560px; }
.rl-sub { padding: 0 24px 16px; }
.rl-switch { position: relative; width: 52px; height: 30px; flex-shrink: 0; }
.rl-switch input { opacity: 0; width: 100%; height: 100%; position: absolute; inset: 0; margin: 0; cursor: pointer; z-index: 1; }
.rl-slider { position: absolute; inset: 0; background: var(--hair2); border-radius: 9999px; transition: .2s; }
.rl-slider:before { content: ""; position: absolute; width: 24px; height: 24px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: .2s; }
input:checked + .rl-slider { background: var(--brand); }
input:checked + .rl-slider:before { transform: translateX(22px); }
input:focus-visible + .rl-slider { outline: 2px solid var(--link); outline-offset: 2px; }
input[type=range] { accent-color: #1d5fd0; }
.rl-tile.dark input[type=range] { accent-color: #cfe0ff; }
.rl-year-picker { display: flex; align-items: center; gap: 12px; margin: 0 auto 28px; max-width: 640px; }
.rl-year-picker input[type=range] { flex: 1; min-height: 44px; }
.rl-year-label { font-size: 14px; font-weight: 600; }
.rl-year-val { font-size: 14px; font-weight: 600; min-width: 150px; text-align: right; }
.rl-tile.dark .rl-year-val, .rl-tile.dark .rl-year-label { color: #fff; }
.rl-tile-inner.narrow .rl-year-picker { margin-left: 0; max-width: none; }

/* summary hero */
.rl-hero-label { font-size: 18px; font-weight: 600; color: var(--pale); }
.rl-hero-number { font-size: 76px; font-weight: 600; line-height: 1.05; margin: 8px 0 12px; color: #fff; }
.rl-hero-number.sky { color: var(--pale); }
.rl-hero-unit { font-size: 26px; font-weight: 400; color: #fff; }
@media (max-width: 640px) { .rl-hero-number { font-size: 48px; } .rl-hero-unit { font-size: 18px; } }
.rl-minis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 40px auto 0; max-width: 960px; }
@media (max-width: 760px) { .rl-minis { grid-template-columns: repeat(2, 1fr); } }
.rl-mini { background: var(--deep); border-radius: 8px; padding: 18px 16px; text-align: left; }
.rl-mini-label { font-size: 13px; color: #fff; margin-bottom: 4px; opacity: .9; }
.rl-mini-value { font-size: 26px; font-weight: 600; line-height: 1.2; color: #fff; }
.rl-mini-value.sky { color: var(--pale); }

/* tables */
.rl-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.rl-table th { text-align: right; font-weight: 600; font-size: 12px; color: var(--body); padding: 10px 12px; border-bottom: 1px solid var(--hair2); }
.rl-table th:first-child, .rl-table td:first-child { text-align: left; }
.rl-table td { text-align: right; padding: 12px; border-bottom: 1px solid var(--hair); font-weight: 600; }
.rl-table td:first-child { font-weight: 400; }
.rl-table tr.rl-total td { font-weight: 600; color: var(--ink); background: var(--pale); border-bottom: none; }
.rl-row { cursor: pointer; }
.rl-row:hover td { background: var(--tint50); }
.rl-row-sel td { background: var(--tint100); cursor: pointer; }
.rl-scroll { max-height: 560px; overflow: auto; border: 1px solid var(--hair2); border-radius: 8px; }
.rl-scroll .rl-table th { position: sticky; top: 0; background: #fff; }
.rl-flag { color: var(--red); font-weight: 600; }
.rl-split { color: var(--brand); font-weight: 600; }
.rl-callout { background: var(--pale); border-radius: 8px; padding: 16px 20px; margin-top: 24px; font-size: 16px; color: var(--ink); }

/* strategy cards, coloured by tone */
.rl-cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; }
@media (max-width: 900px) { .rl-cards { grid-template-columns: 1fr; } }
.rl-card { background: #fff; border: 1px solid var(--hair2); border-top: 6px solid var(--link); border-radius: 8px; padding: 24px 28px 28px; }
.rl-card.tone-good { border-top-color: var(--brand); background: var(--tint50); }
.rl-card.tone-look { border-top-color: var(--info); }
.rl-card.tone-heads { border-top-color: var(--red); }
.rl-card-tag { font-size: 13px; font-weight: 600; margin-bottom: 6px; }
.rl-card-tag.tone-good { color: var(--brand); }
.rl-card-tag.tone-look { color: var(--link); }
.rl-card-tag.tone-heads { color: var(--red); }
.rl-card-title { font-size: 22px; font-weight: 600; line-height: 1.3; margin: 0 0 12px; color: var(--ink); }
.rl-card-simple { margin: 0 0 14px; font-size: 16px; line-height: 1.55; }
.rl-card-numbers { margin: 0 0 14px; font-size: 16px; font-weight: 600; color: var(--ink); line-height: 1.4; background: var(--pale); border-radius: 8px; padding: 12px 16px; }
.rl-card-todo { margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.65; }
.rl-fine { font-size: 12px; color: var(--muted); margin: 32px 0 0; }
.rl-acc-title { flex-shrink: 1; min-width: 0; }
.rl-acc-summary { min-width: 0; }
@media (max-width: 760px) {
  .rl-nav-inner { height: 52px; padding: 0 16px; justify-content: space-between; gap: 12px; }
  .rl-brand { font-size: 17px; overflow: hidden; text-overflow: ellipsis; }
  .rl-nav-links { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; gap: 0; background: #fff; border-top: 1px solid var(--hair2); padding-bottom: env(safe-area-inset-bottom, 0px); }
  .rl-nav-link { flex: 1; min-height: 56px; padding: 0 4px; font-size: 13px; white-space: normal; border-bottom: none; border-top: 3px solid transparent; }
  .rl-nav-link.active { border-top-color: var(--brand); }
  .rl-subnav { top: 52px; }
  .rl-subnav-inner { padding: 6px 16px; }
  .rl-tile { padding: 24px 0; }
  .rl-tile-inner { padding: 0 12px; }
  .rl-steps { display: none; }
  .rl-cta-row button { flex: 1 1 140px; }
  .rl-cta-row .rl-btn-primary { flex-basis: 100%; }
  .rl-acc-head, .rl-acc-1 > .rl-acc-head { padding: 14px 16px; flex-wrap: wrap; row-gap: 2px; }
  .rl-acc-title { flex: 1; }
  .rl-acc-summary { order: 3; flex-basis: 100%; text-align: left; white-space: normal; }
  .rl-acc-summary + .rl-chev { margin-left: auto; }
  .rl-form-grid, .rl-toggle-row { padding-left: 16px; padding-right: 16px; }
  .rl-block { padding: 16px 12px; }
  .rl-card { padding: 20px 16px; }
  .rl-year-picker { flex-wrap: wrap; row-gap: 0; }
  .rl-year-val { flex-basis: 100%; text-align: center; }
  .rl-table td, .rl-table th { padding-left: 8px; padding-right: 8px; }
  .rl-scroll { max-height: 70vh; }
  .rl-scroll td, .rl-scroll th { white-space: nowrap; }
  .rl-footer { padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px)); }
}
.rl-scroll td:first-child { position: sticky; left: 0; background: #fff; }
.rl-scroll th:first-child { left: 0; z-index: 2; }
.rl-scroll .rl-row-sel td:first-child { background: var(--tint100); }
.rl-footer { background: var(--navy); padding: 40px 0 56px; font-size: 13px; color: #fff; line-height: 1.5; text-align: center; }
/* blue theme: quiet surfaces, one strong band for take-home pay */
.rl-tile.dark { background: var(--navy); }
.rl-mini { background: #1b3b6d; }
.rl-hero-label, .rl-hero-number.sky, .rl-mini-value.sky { color: #a9c7ff; }
.rl-card, .rl-card.tone-good, .rl-card.tone-look, .rl-card.tone-heads { border-top: 1px solid var(--hair2); background: #fff; }
.rl-card-numbers { font-weight: 400; }
.rl-btn-primary, .rl-btn-secondary, .rl-field-input { border-radius: 8px; }
.rl-panel, .rl-card, .rl-step { border-radius: 12px; }
.rl-switch { height: 44px; }
.rl-slider { top: 7px; bottom: 7px; }
.rl-hint { font-size: 13px; }
.rl-row:focus-visible td { background: var(--tint100); }
.rl-row:focus-visible { outline: 2px solid var(--link); outline-offset: -2px; }
.rl-more { border-top: 1px solid var(--hair2); }
.rl-more > summary { cursor: pointer; font-size: 20px; font-weight: 600; color: var(--ink); max-width: 1240px; margin: 0 auto; padding: 18px 20px; }
.rl-more .rl-tile { padding: 24px 0; }
.rl-today { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; font-size: 14px; }

.rl-mini-sub { font-size: 12px; color: #cdd7ec; margin-top: 2px; }
.rl-acc-head { flex-wrap: wrap; row-gap: 2px; }
.rl-acc-head .rl-chev:last-child { order: 2; }
.rl-acc-title { order: 1; }
/* quiet SaaS look */
.rl-root { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 14px; background: #f7f8fa; }
.rl-root strong, .rl-nav-link, .rl-nav-reset, .rl-field-label, .rl-field-input input, .rl-toggle-label, .rl-mode-btn, .rl-table td, .rl-split, .rl-flag, .rl-year-label, .rl-year-val { font-weight: 500; }
.rl-table td:first-child { font-weight: 400; }
.rl-brand { font-size: 16px; }
.rl-subnav { background: #fff; border-bottom-color: var(--hair2); }
.rl-tile, .rl-more .rl-tile { padding: 12px 0; }
.rl-tile.parch, .rl-tile.light, .rl-tile.dark { background: transparent; color: var(--body); }
.rl-display-md, .rl-tagline, .rl-card-title, .rl-more > summary, .rl-acc-1 > .rl-acc-head .rl-acc-title { font-size: 16px; font-weight: 600; }
.rl-acc-2 > .rl-acc-head .rl-acc-title { font-size: 14px; font-weight: 500; }
.rl-acc-1 > .rl-acc-head, .rl-table tr.rl-total td { background: #f7f8fa; }
.rl-lead { font-size: 14px; margin-bottom: 12px; }
.rl-lead.on-dark, .rl-hero-label, .rl-tile.dark .rl-year-val, .rl-tile.dark .rl-year-label { color: var(--muted); font-weight: 400; }
.rl-hero-label { font-size: 13px; }
.rl-hero-number, .rl-hero-number.sky { font-size: 40px; color: var(--ink); margin: 2px 0; }
.rl-hero-unit { font-size: 16px; color: var(--muted); }
.rl-mini { background: #fff; border: 1px solid var(--hair2); padding: 12px 14px; }
.rl-mini-label, .rl-mini-sub { color: var(--muted); font-size: 12px; }
.rl-mini-value, .rl-mini-value.sky { color: var(--ink); font-size: 20px; font-weight: 600; }
.rl-minis { margin-top: 12px; max-width: none; }
.rl-panel, .rl-card { border-radius: 10px; border-color: var(--hair); box-shadow: 0 1px 2px rgba(16,24,40,.05); }
.rl-two { gap: 16px; margin-top: 16px; }
.rl-row2 { align-items: stretch; }
.rl-two > * { min-width: 0; }
.rl-row2 .rl-block { overflow-x: auto; }
.rl-note, .rl-callout, .rl-card-numbers { background: #f7f8fa; border: 1px solid var(--hair); font-size: 13px; }
.rl-toggle-desc { font-size: 13px; }
.rl-info { font-size: 13px; color: var(--muted); margin-top: 8px; }
.rl-info > summary { cursor: pointer; color: var(--link); }
.rl-tile.dark input[type=range] { accent-color: #1d5fd0; }
/* blue accents */
.rl-root { background: #f4f7fd; }
.rl-nav { border-top: 3px solid var(--brand); }
.rl-subnav { background: var(--pale); border-bottom-color: var(--tint200); }
.rl-tile.dark .rl-tile-inner { max-width: 1200px; margin: 0 auto; padding: 0; }
.rl-tile.dark { padding: 16px 20px 0; }
.rl-tile.dark .rl-tile-inner { background: linear-gradient(135deg, var(--navy), var(--brand)); border-radius: 14px; padding: 20px; color: #fff; }
.rl-tile.dark .rl-year-val, .rl-tile.dark .rl-year-label, .rl-tile.dark .rl-hero-label, .rl-tile.dark .rl-lead.on-dark { color: #dbe7ff; }
.rl-tile.dark .rl-hero-number, .rl-tile.dark .rl-hero-unit { color: #fff; }
.rl-tile.dark input[type=range], .rl-tile.dark .rl-today input { accent-color: #a9c7ff; }
.rl-tile.dark button:focus-visible, .rl-tile.dark input:focus-visible { outline-color: #fff; }
.rl-mini { border-color: transparent; }
.rl-panel { border-color: var(--tint200); }
.rl-block > .rl-tagline, .rl-display-md { color: var(--deep); }
.rl-table th { color: var(--deep); background: var(--tint100); }
.rl-table tr.rl-total td { background: var(--pale); color: var(--navy); }
.rl-empty { min-height: 260px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted); }
.rl-more { border: 1px solid var(--tint200); border-radius: 10px; background: #fff; max-width: 1200px; margin: 12px auto; }
.rl-more > summary { color: var(--deep); padding: 14px 20px; }
@media (max-width: 1240px) { .rl-more { margin-left: 20px; margin-right: 20px; } }
@media (max-width: 760px) { .rl-tile.dark { padding: 12px 12px 0; } .rl-more { margin-left: 12px; margin-right: 12px; } }
`;
