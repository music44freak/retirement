import test from "node:test";
import assert from "node:assert/strict";
import { pensionAtStart, pensionInYear, tfsaYear, tfsaProjection, oasRecovery, sanitizeSpouse } from "../src/calc/retirement.js";
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);
const s = { currentAge: 60, lifeExpectancy: 90, dbPensionMonthly: 1000, dbPensionStartAge: 65, dbPreRate: 2, dbIndexRate: 1,
  dbBasis: "today", tfsaBalance: 10000, tfsaContribution: 1000, tfsaReturnRate: 5, tfsaYearsToRetire: 2, tfsaDesiredMonthly: 100 };

test("pension inflation", () => {
  near(pensionAtStart(s).monthly, 1000 * 1.02 ** 5);
  assert.equal(pensionInYear(s, 4), 0);
  near(pensionInYear(s, 6), 12000 * 1.02 ** 5 * 1.01);
  near(pensionAtStart({ ...s, dbBasis: "future" }).monthly, 1000);
  near(pensionAtStart({ ...s, dbPreRate: 2.5 }, 2.5).monthlyTodayDollars, 1000);
  near(pensionInYear({ ...s, currentAge: 70 }, 2), 12000 * 1.01 ** 2);
  near(pensionInYear({ ...s, dbBasis: "future" }, 5), 12000);
});
test("TFSA", () => {
  near(tfsaProjection(s, 0).balance, (10000 * 1.05 + 1000) * 1.05 + 1000);
  const indexedProjection = tfsaProjection(s, 2.5);
  near(indexedProjection.balance, (10000 * 1.05 + 1000) * 1.05 + 1025);
  near(indexedProjection.todayDollars, indexedProjection.balance / (1.025 ** 2));
  assert.equal(tfsaYear(500, s, 2).withdrawal, 500);
  assert.equal(tfsaYear(500, s, 0).withdrawal, 0);
  const indexed = tfsaYear(1000, { ...s, tfsaYearsToRetire: 2, tfsaContribution: 1000, tfsaDesiredMonthly: 0 }, 1, 1.025);
  near(indexed.contribution, 1025);
  near(indexed.end, 1000 * 1.05 + 1025);
  near(tfsaProjection({ ...s, tfsaReturnRate: 0, tfsaYearsToRetire: 0 }, 0).monthly, 10000 / 31 / 12);
});
test("OAS recovery", () => {
  near(oasRecovery(100000, 9000, 95323).recovery, 701.55);
  near(oasRecovery(100000, 9000, 95323).taxableIncome, 99298.45);
  assert.equal(oasRecovery(95323, 9000, 95323).recovery, 0);
  assert.equal(oasRecovery(500000, 9000, 95323).net, 0);
  assert.equal(oasRecovery(500000, 0, 95323).recovery, 0);
});
test("bad input", () => {
  const c = sanitizeSpouse({ currentAge: 80, lifeExpectancy: 70, rrspBalance: -5, tfsaReturnRate: NaN });
  assert.deepEqual([c.lifeExpectancy, c.rrspBalance, c.tfsaReturnRate], [80, 0, 0]);
});
