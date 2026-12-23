export const TFSA_DOLLAR_LIMIT = { 2026: 7000, 2027: 7500 };

const num = (v, lo, hi, d = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function sanitizeSpouse(s) {
  const currentAge = num(s.currentAge, 18, 110, 60);
  const out = { ...s, currentAge, lifeExpectancy: num(s.lifeExpectancy, currentAge, 120, 95) };
  for (const k of ["dbPensionMonthly", "rrspBalance", "rrspDesiredMonthly", "otherIncomeMonthly",
    "tfsaBalance", "tfsaContribution", "tfsaDesiredMonthly", "tfsaYearsToRetire"]) out[k] = num(s[k], 0, 1e9);
  for (const k of ["dbIndexRate", "rrspReturnRate", "tfsaReturnRate"]) out[k] = num(s[k], -10, 20, 0);
  out.dbPreRate = num(s.dbPreRate, -10, 20, 2.5);
  return out;
}

// basis "today": amount grows at dbPreRate until it starts. basis "future": amount is already
// the figure at the start date, so no pre-start growth (avoids double counting).
export function pensionAtStart(s, inflationRate = 0) {
  const years = Math.max(0, s.dbPensionStartAge - s.currentAge);
  const growth = s.dbBasis === "future" ? 1 : Math.pow(1 + (s.dbPreRate ?? 2.5) / 100, years);
  const monthly = s.dbPensionMonthly * growth;
  return { years, monthly, annual: monthly * 12, monthlyTodayDollars: monthly / Math.pow(1 + inflationRate / 100, years) };
}

export function pensionInYear(s, y) {
  if (s.currentAge + y < s.dbPensionStartAge) return 0;
  const p = pensionAtStart(s);
  return p.annual * Math.pow(1 + s.dbIndexRate / 100, y - p.years);
}

// Withdrawal at the start of the year, growth on the remainder, contribution at year end.
export function tfsaYear(balance, s, y, inflationFactor = 1) {
  const retired = y >= s.tfsaYearsToRetire;
  const withdrawal = retired ? Math.min(balance, s.tfsaDesiredMonthly * 12 * inflationFactor) : 0;
  const growth = (balance - withdrawal) * (s.tfsaReturnRate / 100);
  const contribution = retired ? 0 : s.tfsaContribution * inflationFactor;
  return { withdrawal, growth, contribution, end: Math.max(0, balance - withdrawal + growth + contribution) };
}

export function tfsaProjection(s, inflationRate) {
  let balance = s.tfsaBalance;
  const schedule = [];
  for (let y = 0; y < s.tfsaYearsToRetire; y++) {
    const r = tfsaYear(balance, s, y, Math.pow(1 + inflationRate / 100, y));
    schedule.push({ y: y + 1, growth: r.growth, balance: r.end });
    balance = r.end;
  }
  // Level monthly amount the balance could pay from retirement to the plan-to age.
  const n = Math.max(1, s.lifeExpectancy - (s.currentAge + s.tfsaYearsToRetire) + 1);
  const i = s.tfsaReturnRate / 100;
  const annual = i === 0 ? balance / n : (balance * i) / ((1 - Math.pow(1 + i, -n)) * (1 + i));
  const deflate = Math.pow(1 + inflationRate / 100, s.tfsaYearsToRetire);
  return { balance, todayDollars: balance / deflate, monthly: annual / 12, monthlyTodayDollars: annual / 12 / deflate, schedule };
}

// The OAS repayment is deducted from income before tax is calculated (line 23500).
export function oasRecovery(netIncome, oasGross, threshold, rate = 0.15) {
  const recovery = Math.max(0, Math.min(oasGross, rate * (netIncome - threshold)));
  return { recovery, net: oasGross - recovery, taxableIncome: netIncome - recovery };
}
