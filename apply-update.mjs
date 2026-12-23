// Run once from the repository root: node apply-update.mjs
import fs from "node:fs";
const file = "src/App.jsx";
let src = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const edits = [];
const sub = (find, repl) => edits.push([find, repl]);
const after = (find, add) => sub(find, find + add);
const before = (find, add) => sub(find, add + find);

after(`} from "recharts";\n`, `import { TFSA_DOLLAR_LIMIT, sanitizeSpouse, pensionAtStart, pensionInYear, tfsaYear, tfsaProjection, oasRecovery } from "./calc/retirement.js";\n`);
after(`  dbIndexRate: 0,\n`, `  dbPreRate: 2.5,\n  dbBasis: "today",\n  tfsaBalance: 0,\n  tfsaContribution: 0,\n  tfsaReturnRate: 5,\n  tfsaYearsToRetire: 5,\n  tfsaDesiredMonthly: 0,\n`);
before(`  const years = Math.min(121,`, `  s1 = sanitizeSpouse(s1); s2 = sanitizeSpouse(s2);\n`);
sub(`let bal1 = { rrsp: s1.rrspBalance };\n  let bal2 = { rrsp: s2.rrspBalance };`, `let bal1 = { rrsp: s1.rrspBalance, tfsa: s1.tfsaBalance };\n  let bal2 = { rrsp: s2.rrspBalance, tfsa: s2.tfsaBalance };`);
sub(`const dbPension = age >= s.dbPensionStartAge ? s.dbPensionMonthly * 12 * Math.pow(1 + s.dbIndexRate / 100, y) : 0;`, `const dbPension = pensionInYear(s, y);\n      const tfsa = tfsaYear(bal.tfsa, s, y);`);
sub(`        balances: { rrsp: rrspEnd },\n`, `        tfsaWithdrawal: tfsa.withdrawal, tfsaStart: bal.tfsa, rrspStart,\n        balances: { rrsp: rrspEnd, tfsa: tfsa.end },\n`);
// OAS recovery is deducted before income tax
sub(`      ? Math.max(0, Math.min(row.oasGross, OAS_CLAWBACK_RATE * Math.max(0, taxable - OAS_CLAWBACK_THRESHOLD * fedIdx)))`, `      ? oasRecovery(taxable, row.oasGross, OAS_CLAWBACK_THRESHOLD * fedIdx, OAS_CLAWBACK_RATE).recovery`);
sub(`      const tax1 = taxFor(r1, t1, e1), tax2 = taxFor(r2, t2, e2);\n      const c1 = clawFor(r1, t1), c2 = clawFor(r2, t2);`, `      const c1 = clawFor(r1, t1), c2 = clawFor(r2, t2);\n      const tax1 = taxFor(r1, t1 - c1, e1), tax2 = taxFor(r2, t2 - c2, e2);`);
sub(`noCredTax(r1, best.t1) + noCredTax(r2, best.t2)`, `noCredTax(r1, best.t1 - best.c1) + noCredTax(r2, best.t2 - best.c2)`);
sub(`const autoFracs = [0.1, 0.2, 0.3, 0.4, 0.5];`, `const autoFracs = Array.from({ length: 50 }, (_, i) => (i + 1) / 100);`);
// A surviving spouse is single for GIS: 50% reduction, not 25%
sub(`function computeGIS(combinedIncomeExclOAS, s1Eligible, s2Eligible) {`, `function computeGIS(combinedIncomeExclOAS, s1Eligible, s2Eligible, single = false) {`);
sub(`maxTotal - 0.25 * Math.max`, `maxTotal - (single ? 0.5 : 0.25) * Math.max`);
sub(`s1OasEligible, s2OasEligible)\n      :`, `s1OasEligible, s2OasEligible, !s1Final.alive || !s2Final.alive)\n      :`);
sub(`sp.rrspWithdrawal + sp.other + sp.gis`, `sp.rrspWithdrawal + sp.tfsaWithdrawal + sp.other + sp.gis`);
sub(`combinedIncomeExclOAS, gisIdx, splitTransfer,`, `combinedIncomeExclOAS, gisIdx, splitTransfer,\n      single: !s1Final.alive || !s2Final.alive,`);
sub(`/ 0.25))}</strong> this year.`, `/ (selected.single ? 0.5 : 0.25)))}</strong> this year.`);

// Inputs
sub(`function SpousePanel({ prefix, spouse, setSpouse, open, setOpen }) {`, `function SpousePanel({ prefix, spouse, setSpouse, open, setOpen, inflation }) {\n  const clean = sanitizeSpouse(spouse);\n  const pen = pensionAtStart(clean, inflation);\n  const tf = tfsaProjection(clean, inflation);`);
for (const p of ["s1", "s2"]) sub(`<SpousePanel prefix="${p}"`, `<SpousePanel inflation={household.inflationRate} prefix="${p}"`);
sub(`<Field label="Yearly increase" unit="%" hint="Use 0 if your pension stays the same every year." value={spouse.dbIndexRate} onChange={upd("dbIndexRate")} step={0.1} />`, `<div className="rl-field-wide"><ModeButtons value={spouse.dbBasis} onChange={upd("dbBasis")} options={[["today", "Amount is in today's dollars"], ["future", "Amount is what it will pay at the start"]]} /></div>
          {spouse.dbBasis !== "future" && <Field label="Yearly increase before it starts" unit="%" value={spouse.dbPreRate} onChange={upd("dbPreRate")} step={0.1} />}
          <Field label="Yearly increase after it starts" unit="%" hint="Use 0 if the pension is not indexed." value={spouse.dbIndexRate} onChange={upd("dbIndexRate")} step={0.1} />
          {spouse.dbPensionMonthly > 0 && <div className="rl-field-wide rl-note">At age {spouse.dbPensionStartAge} (in {pen.years} years): <strong>{fmt(pen.monthly)}/mo</strong>, {fmt(pen.annual)}/yr in future dollars. That buys about {fmt(pen.monthlyTodayDollars)}/mo at today's prices.</div>}`);
before(`      <Section id={\`\${prefix}-other\`}`, `      <Section id={\`\${prefix}-tfsa\`} title="TFSA (tax-free savings)" summary={spouse.tfsaBalance > 0 ? \`\${fmt(spouse.tfsaBalance)} saved\` : "None"} {...O}>
        <div className="rl-form-grid">
          <Field label="Balance today" unit="$" value={spouse.tfsaBalance} onChange={upd("tfsaBalance")} step={1000} />
          <Field label="Yearly contribution" unit="$" hint={\`Annual limit: \${fmt(TFSA_DOLLAR_LIMIT[2027])} in 2027. Going over is only allowed with unused room.\`} value={spouse.tfsaContribution} onChange={upd("tfsaContribution")} step={500} />
          <Field label="Expected yearly growth" unit="%" value={spouse.tfsaReturnRate} onChange={upd("tfsaReturnRate")} step={0.25} />
          <Field label="Years until retirement" value={spouse.tfsaYearsToRetire} onChange={upd("tfsaYearsToRetire")} />
          <Field label="Monthly withdrawal once retired" unit="$" value={spouse.tfsaDesiredMonthly} onChange={upd("tfsaDesiredMonthly")} step={50} />
          <div className="rl-field-wide rl-note">At retirement: <strong>{fmt(tf.balance)}</strong> ({fmt(tf.todayDollars)} in today's dollars). Could pay about <strong>{fmt(tf.monthly)}/mo</strong> ({fmt(tf.monthlyTodayDollars)} today's) to age {spouse.lifeExpectancy}. Tax-free.</div>
          {tf.schedule.length > 0 && <details className="rl-field-wide"><summary>Growth by year</summary><table className="rl-table"><thead><tr><th>Year</th><th>Growth</th><th>Balance</th></tr></thead><tbody>{tf.schedule.map((r) => <tr key={r.y}><td>{r.y}</td><td>{fmt(r.growth)}</td><td>{fmt(r.balance)}</td></tr>)}</tbody></table></details>}
        </div>
      </Section>

`);
sub(`["about", "db", "cpp", "oas", "rrsp", "other"]`, `["about", "db", "cpp", "oas", "rrsp", "tfsa", "other"]`);

// Results
sub(`<tr><td>OAS (after any amount taken back)</td><td>{fmt(sd.oasNet / 12)}/mo</td></tr>`, `<tr><td>OAS before recovery tax</td><td>{fmt(sd.oasGross / 12)}/mo</td></tr>
                          <tr><td>OAS recovery tax</td><td>−{fmt(sd.oasClawback / 12)}/mo</td></tr>
                          <tr><td>OAS received</td><td>{fmt(sd.oasNet / 12)}/mo</td></tr>`);
after(`<tr><td>RRSP / RRIF</td><td>{fmt(sd.rrspWithdrawal / 12)}/mo</td></tr>`, `\n                          <tr><td>TFSA (tax-free)</td><td>{fmt(sd.tfsaWithdrawal / 12)}/mo</td></tr>`);
before(`              <div className="rl-two">\n                {[[s1, selected.s1]`, `              <div className="rl-panel rl-block">
                <h3 className="rl-tagline">Household</h3>
                <table className="rl-table"><tbody>
                  {[["OAS before recovery tax", (p) => p.oasGross / 12, "/mo"], ["OAS recovery tax", (p) => p.oasClawback / 12, "/mo"], ["OAS received", (p) => p.oasNet / 12, "/mo"], ["RRSP / RRIF balance", (p) => p.rrspStart, ""], ["TFSA balance", (p) => p.tfsaStart, ""]].map(([label, f, unit]) => (
                    <tr key={label}><td>{label}</td><td>{fmt([selected.s1, selected.s2].reduce((a, p) => a + (p.alive ? f(p) : 0), 0))}{unit}</td></tr>
                  ))}
                </tbody></table>
              </div>
`);
sub(`<th>OAS taken back</th><th>GIS</th>`, `<th>OAS recovery per month</th><th>GIS</th>`);
sub(`{r.householdClawback > 1 ? fmt(r.householdClawback) : "–"}`, `{r.householdClawback > 1 ? fmt(r.householdClawback / 12) : "–"}`);
sub(`fmt(selected.s1.oasClawback) + "/yr"`, `fmt(selected.s1.oasClawback / 12) + "/mo"`);
sub(`fmt(selected.s2.oasClawback) + "/yr"`, `fmt(selected.s2.oasClawback / 12) + "/mo"`);
// Year slider was remounted on every change, which broke dragging
for (let i = 0; i < 2; i++) edits.push(["<YearPicker />", "{YearPicker()}", true]);

const bad = [];
for (const [find, repl, repeated] of edits) {
  const n = src.split(find).length - 1;
  if (repeated ? n < 1 : n !== 1) bad.push(`${n} matches: ${find.slice(0, 70)}`);
  else src = src.replace(find, () => repl);
}
if (bad.length) { console.error("Nothing changed.\n" + bad.join("\n")); process.exit(1); }
fs.writeFileSync(file, src);
console.log(`Applied ${edits.length} edits.`);
