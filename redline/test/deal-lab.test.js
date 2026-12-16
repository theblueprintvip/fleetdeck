import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { scan } from '../api/_lib/scan.js';

// deal-lab.js is a plain browser script; run it without a page to get the engine.
const ctx = {};
vm.runInNewContext(readFileSync(new URL('../deal-lab.js', import.meta.url), 'utf8'), ctx);
const D = ctx.DealLab;

const base = { cash: '5,000', taxRate: 30, saveRate: 40, payees: [{ name: 'M', type: 'pct', amount: 15, basis: 'top' }, { name: 'E', type: 'flat', amount: 500 }] };
const con = (risk, issues = [], missing = []) => ({ risk, issues, missing, label: 'Test', sample: false });
const low = con(12);
const crit = con(49, [{ id: 'perp', label: 'Perpetuity', sev: 'critical' }]);
const high = con(25, [{ id: 'noncomp', label: 'Broad non-compete', sev: 'high' }]);

test('worked example: $5,000 leaves $2,625, $1,575 to spend', () => {
  const s = D.split(base);
  assert.deepEqual([s.payouts, s.tax, s.yours, s.save, s.spend], [1250, 1125, 2625, 1050, 1575]);
});

test('reverse: $3,000 to spend needs $9,000', () => assert.equal(D.cashNeeded(base, 3000), 9000));

test('reverse always reaches the target, and $50 less does not', () => {
  for (let i = 0; i < 500; i++) {
    const r = Math.random;
    const d = { taxRate: r() * 50, saveRate: r() * 80, goods: r() * 5000, expenses: r() * 900, payees: [{ type: 'pct', amount: r() * 40, basis: 'top' }, { type: 'pct', amount: r() * 40, basis: 'after' }, { type: 'flat', amount: r() * 900 }] };
    const g = 100 + r() * 9000, c = D.cashNeeded(d, g);
    assert.ok(D.split({ ...d, cash: c }).spend >= g);
    assert.ok(D.split({ ...d, cash: c - 50 }).spend < g);
  }
});

test('the parts add up to the cash offer', () => {
  for (let i = 0; i < 500; i++) {
    const r = Math.random;
    const s = D.split({ cash: r() * 20000, goods: r() * 3000, expenses: r() * 500, taxRate: r() * 50, saveRate: r() * 90, payees: [{ type: 'pct', amount: r() * 30, basis: 'top' }, { type: 'pct', amount: r() * 30, basis: 'after' }] });
    assert.ok(Math.abs(s.payouts + s.expenses + s.tax + s.save + s.spend - s.cash) < 0.011);
  }
});

test('after-costs cuts come off what is left', () => {
  const s = D.split({ cash: 1000, expenses: 200, taxRate: 0, saveRate: 0, payees: [{ type: 'pct', amount: 10, basis: 'after' }] });
  assert.equal(s.payouts, 80);
});

test('product is taxed but is not cash', () => {
  const s = D.split({ cash: 0, goods: 5000, taxRate: 30, saveRate: 40 });
  assert.equal(s.yours, -1500);
  assert.equal(s.save, 0);
  assert.equal(D.check({ cash: 0, goods: 5000, taxRate: 30 }, low).verdict, 'negotiate');
});

test('an impossible target has no asking price', () => assert.equal(D.cashNeeded({ payees: [{ type: 'pct', amount: 100, basis: 'top' }] }, 500), null));

test('verdicts', () => {
  const ok = { ...base, target: 1000, days: 30 };
  assert.equal(D.check(ok, low).verdict, 'solid');
  assert.equal(D.check(ok, null).verdict, 'incomplete');
  assert.equal(D.check({ ...ok, target: '' }, low).verdict, 'incomplete');
  assert.equal(D.check(ok, high).verdict, 'negotiate');
  assert.equal(D.check(ok, crit).verdict, 'review');
  assert.equal(D.check({ ...ok, minor: true }, low).verdict, 'review');
  assert.equal(D.check({ ...ok, target: 3000 }, low).verdict, 'negotiate');
  assert.equal(D.check({ ...ok, days: 90 }, low).verdict, 'negotiate');
  assert.equal(D.check({}, low).verdict, 'incomplete');
  for (const v of ['review', 'negotiate', 'solid', 'incomplete']) assert.ok(!/safe to sign/i.test(D.check(ok, low).label + v));
});

test('the counter shows the asking price, never the minimum', () => {
  const m = D.counter({ ...base, target: 3000 }, crit);
  assert.ok(m.includes('$9,000'));
  assert.ok(!m.includes('3,000'));
  assert.ok(m.includes('end when the agreement ends'));
  assert.equal(D.counter({ ...base, target: 1000 }, low), '');
});

test('dollar amounts in a contract', () => {
  assert.deepEqual([...D.moneyIn('pay $2,500 per post, $10k bonus, $2,500 again, $5 fee')], [2500, 10000]);
});

// ---- Fixes for Redline's current results ----

test('quick-scan traps map to severities and real counter asks', () => {
  const r = scan('Brand may use the content in perpetuity. Creator shall not compete with any similar business for two years. '
    + 'The courts of Delaware have exclusive jurisdiction. Brand pays $4,000 within 30 days of each invoice. Either party may terminate on notice. '
    + 'Each party’s total liability is capped at the fees paid. This is the entire agreement and can be changed only in writing.');
  const c = D.fromScan(r, 'Brand deal');
  assert.deepEqual(c.issues.map(i => `${i.id}:${i.sev}`), ['perp:critical', 'noncomp:high', 'venue:medium']);
  assert.equal(D.check({ ...base, target: 1000, days: 30 }, c).verdict, 'review');
  const msg = D.counter({ ...base, target: 1000 }, c);
  assert.ok(msg.includes('Rights that end when the agreement ends'));
  assert.ok(msg.includes('Remove the non-compete'));
  assert.ok(!/undefined/.test(msg));
});

test('missing key protections mean negotiate and go into the counter', () => {
  const c = con(20, [], [{ id: 'exit', name: 'No way out' }, { id: 'writing', name: 'No “in writing” rule' }]);
  const res = D.check({ ...base, target: 1000, days: 30 }, c);
  assert.equal(res.verdict, 'negotiate');
  assert.ok(res.terms.some(t => /Missing from the contract: way out, in writing rule/.test(t)));
  assert.ok(D.counter({ ...base, target: 1000 }, c).includes('either side can end the agreement'));
  const minorGap = con(20, [], [{ id: 'writing', name: 'No “in writing” rule' }]);
  assert.equal(D.check({ ...base, target: 1000, days: 30 }, minorGap).verdict, 'solid');
});

test('full AI review findings use their own labels', () => {
  const c = D.fromReview({ risk: 40, title: 'NIL deal', findings: [{ library_id: 'nil_exclusivity', clause: 'Exclusivity window', risk: 'high' }], missing: [] });
  assert.equal(D.check({ ...base, target: 1000, days: 30 }, c).verdict, 'negotiate');
  assert.ok(D.counter({ ...base, target: 1000 }, c).includes('A change to the exclusivity window clause'));
});

test('free users see the shortfall but not the asking price', () => {
  const free = D.check({ ...base, target: 3000 }, low, false);
  assert.ok(free.money.some(m => /short of your minimum/.test(m)));
  assert.ok(!free.money.join(' ').includes('9,000'));
  assert.ok(D.check({ ...base, target: 3000 }, low, true).money.join(' ').includes('$9,000'));
});

test('shown only for money or creator, athlete and booking deals', () => {
  assert.equal(D.relevant('Tenant pays rent on the first of each month.', 'rental'), false);
  assert.equal(D.relevant('Fee: $2,000 per video.', 'other'), true);
  assert.equal(D.relevant('', 'athlete_nil'), true);
});
