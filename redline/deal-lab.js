/* Redline Deal Lab: what a deal really pays, next to the contract scan.
 *
 * Load before Redline's main script: <script src="./deal-lab.js"></script>, with <section id="deal" hidden></section> on the page.
 * Redline tells it about each scan with:
 *   document.dispatchEvent(new CustomEvent('redline:result', { detail: { contract, text, type, clean } }))
 *   contract = DealLab.fromScan(quickScanResult, label, sample) or DealLab.fromReview(fullReview, label)
 *   clean    = true when this result is a paid clean copy (or the paywall is off)
 * and about the account with 'redline:access' { clean }. It asks for a clean copy with 'redline:want-clean'.
 *
 * Free: the breakdown and the verdict. Clean copy or Pro: the asking price and the counter message.
 * All math is in the pure functions below. Nothing is sent anywhere; inputs stay in localStorage under redline.deal.
 */
(function (root) {
  'use strict';

  /* ===== ENGINE ===== */
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
  const pct = v => Math.min(100, num(v));
  const cents = n => Math.round(n * 100) / 100;
  function fmt(n) {
    const v = Math.abs(n);
    const s = v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
    return (n < 0 ? '−$' : '$') + s;
  }

  // Payouts: "top" percentages come off the full cash offer; "after" percentages come off what is
  // left after top cuts, flat fees and costs.
  function split(d) {
    const cash = num(d.cash), goods = num(d.goods), expenses = num(d.expenses);
    const people = (d.payees || []).filter(p => num(p.amount) > 0);
    let top = expenses;
    const lines = people.map(p => {
      if (p.type === 'flat') { const a = num(p.amount); top += a; return { name: p.name || 'Payout', amount: a, how: 'flat fee' }; }
      if (p.basis === 'after') return { name: p.name || 'Payout', rate: pct(p.amount), how: pct(p.amount) + '% after costs' };
      const a = cents(cash * pct(p.amount) / 100);
      top += a;
      return { name: p.name || 'Payout', amount: a, how: pct(p.amount) + '% of the full offer' };
    });
    const rest = Math.max(0, cash - top);
    lines.forEach(l => { if (l.rate != null) l.amount = cents(rest * l.rate / 100); });
    const payouts = cents(lines.reduce((s, l) => s + l.amount, 0));
    const taxable = Math.max(0, cash + goods - payouts - expenses);
    const tax = cents(taxable * pct(d.taxRate) / 100);
    const yours = cents(cash - payouts - expenses - tax);
    const save = cents(Math.max(0, yours) * pct(d.saveRate) / 100);
    return { cash, goods, expenses, lines, payouts, tax, yours, save, spend: cents(yours - save) };
  }

  // Smallest cash offer, rounded up to $25, that leaves `target` to spend on the same terms. null if none can.
  function cashNeeded(d, target) {
    target = num(target);
    if (!target) return null;
    const at = c => split(Object.assign({}, d, { cash: c })).spend;
    let lo = 0, hi = 1e8;
    if (at(hi) < target) return null;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (at(m) >= target) hi = m; else lo = m; }
    let c = Math.ceil((hi - 0.01) / 25) * 25;
    if (at(c) < target) c += 25;
    return c;
  }

  // ---- Contract input, from Redline's two result shapes ----
  // Quick scan: traps carry a weight (18 = critical, 10-14 = high, below = medium).
  function fromScan(r, label, sample) {
    return {
      risk: r.risk,
      issues: (r.traps || []).map(t => ({ id: t.id, label: t.label, sev: t.weight >= 18 ? 'critical' : t.weight >= 10 ? 'high' : 'medium' })),
      missing: (r.missing || []).map(m => ({ id: m.id, name: m.name })),
      label: label || 'Scanned contract',
      sample: !!sample,
    };
  }
  // Full AI review: findings rated high, medium or low.
  function fromReview(d, label) {
    return {
      risk: d.risk,
      issues: (d.findings || []).map(f => ({ id: f.library_id || '', label: f.clause, sev: f.risk === 'high' ? 'high' : f.risk === 'low' ? 'low' : 'medium' })),
      missing: (d.missing || []).map(m => ({ id: m.id, name: m.name })),
      label: label || d.title || 'Scanned contract',
      sample: false,
    };
  }

  // Missing protections that on their own mean "negotiate".
  const KEY_GAPS = ['exit', 'pay', 'cap'];
  const gapName = m => m.name.replace(/^No /, '').replace(/[“”"]/g, '').toLowerCase();
  const LABEL = { review: 'Get it reviewed', negotiate: 'Negotiate', solid: 'Looks solid', incomplete: 'Not enough to judge yet' };

  // paid: whether to show the asking price. Never changes the verdict.
  function check(d, contract, paid) {
    const s = split(d), money = [], terms = [], todo = [];
    const target = num(d.target), need = cashNeeded(d, target);
    let review = false, negotiate = false;
    if (!s.cash && !s.goods) return { verdict: 'incomplete', label: LABEL.incomplete, split: s, need: null, money, terms, todo: ['Enter the deal amount.'] };
    if (s.yours <= 0) { negotiate = true; money.push('After payouts and taxes, this deal leaves you with no cash.'); }
    if (target && s.spend < target) {
      negotiate = true;
      if (!need) money.push('No cash amount can reach your minimum with these payouts. Change the splits first.');
      else money.push(`It falls ${fmt(target - s.spend)} short of your minimum. ` + (paid ? `You would need about ${fmt(need)} in cash.` : 'Get a clean copy to see the asking price that closes the gap.'));
    } else if (target) money.push('It meets your minimum.');
    else todo.push('Add the least you’d accept so we can tell you if the money works.');
    if (s.goods > s.cash) { negotiate = true; money.push('More than half of the value is product. Product can be taxed, but it can’t pay the tax bill.'); }
    const days = num(d.days);
    if (days > 45) { negotiate = true; money.push(`You wait ${days} days to get paid. Ask for 15 to 30.`); }
    if (s.cash && s.payouts + s.expenses > s.cash * 0.5) { negotiate = true; money.push('More than half of the cash goes to other people and costs.'); }
    if (d.minor) { review = true; terms.push('The signer is under 18. A parent or guardian and a lawyer should look at this first.'); }
    if (contract) {
      const crit = contract.issues.filter(t => t.sev === 'critical'), high = contract.issues.filter(t => t.sev === 'high');
      const keyGaps = contract.missing.filter(m => KEY_GAPS.includes(m.id));
      if (crit.length || contract.risk >= 70) review = true;
      else if (high.length || keyGaps.length || contract.risk >= 35) negotiate = true;
      const main = crit.concat(high);
      if (main.length) terms.push(`Contract risk is ${contract.risk}/100. Biggest issues: ${main.slice(0, 3).map(t => t.label.toLowerCase()).join(', ')}.`);
      else terms.push(`Contract risk is ${contract.risk}/100, with no major traps found. Still read every line.`);
      if (contract.missing.length) terms.push(`Missing from the contract: ${contract.missing.map(gapName).join(', ')}.`);
    } else todo.push('Scan the contract. Good money can come with bad terms.');
    const verdict = review ? 'review' : negotiate ? 'negotiate' : todo.length ? 'incomplete' : 'solid';
    return { verdict, label: LABEL[verdict], split: s, need, money, terms, todo };
  }

  // What to ask for, by Redline trap and missing-protection id.
  const ASK = {
    perp: 'Rights that end when the agreement ends',
    auto: 'No automatic renewal; any renewal agreed in writing',
    indem: 'Indemnity that applies equally to both sides, with a cap',
    amend: 'Changes only in writing, signed by both sides',
    noncomp: 'Remove the non-compete',
    ip: 'I keep ownership of my work, with a license for the agreed use',
    ld: 'Remove the penalties; liability only for actual, proven losses',
    term: 'Either side can end the agreement with 30 days’ notice',
    liab: 'A liability cap that applies equally to both sides',
    arb: 'Remove forced arbitration',
    venue: 'Disputes handled where I live',
    conf: 'Confidentiality that is mutual, time-limited and lets me talk to my advisors and family',
    fees: 'Late fees no higher than the statutory rate',
    assign: 'No transfer of the agreement without my written consent',
    exit: 'Add: either side can end the agreement with 30 days’ notice, with earned fees paid',
    cap: 'Add: a liability cap for both sides, at the fees paid',
    pay: 'Add: payment within 15 days of each invoice',
    dispute: 'Add: which law applies and where disputes are handled',
    end: 'Add: a clear start date and end date',
    writing: 'Add: this is the entire agreement, and changes need both signatures',
  };
  const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

  // The counter message. Shows the asking price, never the minimum or savings.
  function counter(d, contract) {
    const c = check(d, contract, true), asks = [];
    if (c.need && c.need > c.split.cash) asks.push(`A cash fee of ${fmt(c.need)}`);
    const slowPay = num(d.days) > 45;
    if (slowPay) asks.push('Payment within 30 days of each invoice');
    if (contract) {
      contract.issues.slice().sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]).slice(0, 5)
        .forEach(t => asks.push(ASK[t.id] || `A change to the ${t.label.toLowerCase()} clause`));
      contract.missing.filter(m => !(m.id === 'pay' && slowPay)).slice(0, 3)
        .forEach(m => asks.push(ASK[m.id] || `Add: ${gapName(m)}`));
    }
    if (!asks.length) return '';
    return 'Hi,\n\nThank you for the offer. I’d like to make this work. Before I can move forward, I’d like to change the following:\n\n'
      + asks.map(a => '• ' + a).join('\n')
      + '\n\nIf these work for you, please send an updated agreement. I’m happy to talk it through.\n\nThank you';
  }

  // Dollar amounts in contract text, largest-first order kept as written; at most 4.
  function moneyIn(text) {
    const out = [], re = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?:\s?(k|thousand|million)\b)?/gi;
    let m;
    while ((m = re.exec(String(text || ''))) && out.length < 4) {
      const n = num(m[1]) * ({ k: 1e3, thousand: 1e3, million: 1e6 }[(m[2] || '').toLowerCase()] || 1);
      if (n >= 50 && !out.includes(n)) out.push(n);
    }
    return out;
  }

  // Worth showing: the contract names money, or it is a creator, athlete or booking deal.
  const DEAL_TYPES = ['creator', 'athlete_nil', 'entertainer'];
  const relevant = (text, type) => moneyIn(text).length > 0 || DEAL_TYPES.includes(type);

  const DealLab = { split, cashNeeded, check, counter, moneyIn, fmt, fromScan, fromReview, relevant };
  root.DealLab = DealLab;
  if (typeof document === 'undefined') return;

  /* ===== SCREEN ===== */
  const mount = document.getElementById('deal');
  if (!mount) return;
  const KEY = 'redline.deal';
  const SAMPLE = { cash: '5,000', goods: '', expenses: '', taxRate: '30', saveRate: '40', target: '3,000', days: '30', pays: '1', minor: false, payees: [{ name: 'Manager', type: 'pct', amount: '15', basis: 'top' }, { name: 'Video editor', type: 'flat', amount: '500', basis: 'top' }] };
  const BLANK = { cash: '', goods: '', expenses: '', taxRate: '30', saveRate: '40', target: '', days: '', pays: '1', minor: false, payees: [] };
  const copyOf = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let deal, isSample = true, contract = null, contractClean = null, accountClean = false, edited = false;
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (v && Array.isArray(v.payees)) { deal = Object.assign(copyOf(BLANK), v); isSample = false; }
  } catch (e) { /* storage blocked: start from the sample */ }
  deal = deal || copyOf(SAMPLE);

  mount.classList.add('dark');
  mount.innerHTML = `<div class="wrap">
 <div class="head">
  <p class="eyebrow">Deal Lab</p>
  <h2 style="margin-top:12px">What does this deal really pay you?</h2>
  <p>Deal Lab takes out what you owe your team and what to set aside for taxes, then puts the money next to your contract scan.</p>
 </div>
 <div class="dl-grid">
  <div class="dl-card">
   <div class="dl-row"><h3>The deal</h3><button type="button" class="btn ghost sm" id="dlClear">Start my own</button></div>
   <p class="dl-note" id="dlSampleNote">You’re looking at a sample deal. Change any number to make it yours.</p>
   <div class="dl-found" id="dlFound" hidden></div>
   <div class="dl-two">
    <label>Cash offer, total<small>US dollars, all payments added up</small><input id="dl-cash" data-k="cash" inputmode="decimal" placeholder="5,000" autocomplete="off"></label>
    <label>Free product, value<small>What it would cost to buy</small><input id="dl-goods" data-k="goods" inputmode="decimal" placeholder="0" autocomplete="off"></label>
    <label>Days until they pay<small>After you deliver or invoice</small><input id="dl-days" data-k="days" inputmode="numeric" placeholder="30" autocomplete="off"></label>
    <label>Number of payments<small>Split evenly</small><input id="dl-pays" data-k="pays" inputmode="numeric" placeholder="1" autocomplete="off"></label>
   </div>
   <h4>Who gets paid from it?</h4>
   <div id="dlPayees"></div>
   <button type="button" class="btn ghost sm" id="dlAdd" style="margin-top:12px">Add a person</button>
   <div class="dl-two">
    <label>Your costs<small>Travel, gear, props</small><input id="dl-expenses" data-k="expenses" inputmode="decimal" placeholder="0" autocomplete="off"></label>
    <label>Set aside for taxes, %<small>30 is a placeholder; ask a tax pro</small><input id="dl-tax" data-k="taxRate" inputmode="decimal" autocomplete="off"></label>
    <label>Save, %<small>Of what’s yours after taxes</small><input id="dl-save" data-k="saveRate" inputmode="decimal" autocomplete="off"></label>
    <label>Least you’d accept<small>Money to spend, after saving</small><input id="dl-target" data-k="target" inputmode="decimal" placeholder="3,000" autocomplete="off"></label>
   </div>
   <label class="dl-check"><input type="checkbox" id="dl-minor"> The person signing is under 18</label>
   <p class="dl-note">Your numbers stay on this device. The counter message shows your asking price, never your minimum or savings.</p>
  </div>
  <div class="dl-card">
   <div id="dlOut" aria-live="polite"></div>
   <div id="dlCounterWrap" hidden>
    <h4>Your counter message</h4>
    <textarea id="dlCounter" rows="12" aria-label="Counter message"></textarea>
   </div>
   <div class="dl-lock" id="dlLock" hidden>
    <p><b>Asking price and counter message</b>Get a clean copy of this contract’s review, or go Pro, to see the price to ask for and a counter message covering the money and the terms.</p>
    <button type="button" class="btn sm" id="dlUnlock">Get a clean copy &middot; $1.99</button>
   </div>
   <div class="dl-row" style="justify-content:flex-start;margin-top:16px">
    <button type="button" class="btn sm" id="dlCopyCounter">Copy counter</button>
    <button type="button" class="btn ghost sm" id="dlCopyBreakdown">Copy breakdown</button>
   </div>
   <p class="dl-note" id="dlMsg" role="status"></p>
   <p class="dl-note">Estimates only, not tax or legal advice. Student athletes should check state, school and agent rules before signing or countering.</p>
  </div>
 </div>
</div>`;

  const $ = s => mount.querySelector(s);
  // A sample scan only pairs with the sample deal, and a real scan only with a real deal.
  const activeContract = () => (contract && contract.sample === isSample ? contract : null);
  const paid = () => (activeContract() && contractClean != null ? contractClean : accountClean);

  function fill() {
    mount.querySelectorAll('[data-k]').forEach(i => { i.value = deal[i.dataset.k] || ''; });
    $('#dl-minor').checked = !!deal.minor;
    rows();
  }
  function rows() {
    $('#dlPayees').innerHTML = deal.payees.map((p, i) => `<div class="dl-pay" data-i="${i}">
      <label>Who<input id="dl-p${i}-name" data-p="name" value="${esc(p.name || '')}" placeholder="Manager" autocomplete="off"></label>
      <label>${p.type === 'flat' ? 'Amount, $' : 'Percent, %'}<input id="dl-p${i}-amount" data-p="amount" inputmode="decimal" value="${esc(p.amount || '')}" placeholder="${p.type === 'flat' ? '500' : '15'}" autocomplete="off"></label>
      <label>Paid by<select id="dl-p${i}-type" data-p="type"><option value="pct"${p.type !== 'flat' ? ' selected' : ''}>Percent</option><option value="flat"${p.type === 'flat' ? ' selected' : ''}>Flat fee</option></select></label>
      <label${p.type === 'flat' ? ' hidden' : ''}>Taken from<select id="dl-p${i}-basis" data-p="basis"><option value="top"${p.basis !== 'after' ? ' selected' : ''}>Full offer</option><option value="after"${p.basis === 'after' ? ' selected' : ''}>After costs</option></select></label>
      <button type="button" class="dl-x" data-rm="${i}">Remove ${esc(p.name || 'person')}</button></div>`).join('')
      || '<p class="dl-note" style="margin:0">No one yet. Add a manager, agent, editor or partner.</p>';
  }
  const payments = () => Math.max(1, Math.min(24, Math.round(num(deal.pays)) || 1));

  function draw() {
    const con = activeContract(), isPaid = paid(), c = check(deal, con, isPaid), s = c.split, n = payments();
    $('#dlSampleNote').hidden = !isSample;
    const seg = [['#8C5A2B', s.payouts + s.expenses], ['#D6402A', s.tax], ['#2F6B4F', s.save], ['#C9A86A', Math.max(0, s.spend)]];
    const sum = seg.reduce((a, x) => a + x[1], 0) || 1;
    const row = (name, how, amt, color, strong) => `<tr${strong ? ' class="dl-strong"' : ''}><th scope="row">${color ? `<span class="dl-dot" style="background:${color}"></span>` : ''}${esc(name)}${how ? `<small>${esc(how)}</small>` : ''}</th><td>${fmt(amt)}</td>${n > 1 ? `<td>${fmt(cents(amt / n))}</td>` : ''}</tr>`;
    const lead = {
      review: 'Have a lawyer or trusted advisor look before you sign.',
      negotiate: 'Ask for changes before you say yes.',
      solid: 'The money and the contract scan both check out. Read every line before you sign.',
      incomplete: c.todo[0] || '',
    }[c.verdict];
    const list = (t, a) => (a.length ? `<h4>${t}</h4><ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    $('#dlOut').innerHTML = `<div class="dl-verdict is-${c.verdict}"><b>${c.label}</b><span>${esc(lead)}</span></div>`
      + (s.cash || s.goods ? `<p class="dl-big">${fmt(s.yours)}</p><p style="margin:0">is yours after payouts and taxes, from a ${fmt(s.cash)} cash offer${s.goods ? ` plus ${fmt(s.goods)} in product` : ''}.</p>
      <div class="dl-bar" aria-hidden="true">${seg.map(x => `<i style="width:${x[1] / sum * 100}%;background:${x[0]}"></i>`).join('')}</div>
      <table><thead><tr><th>Where it goes</th><th>Whole deal</th>${n > 1 ? `<th>Each of ${n}</th>` : ''}</tr></thead><tbody>
      ${s.lines.map(l => row(l.name, l.how, l.amount, '#8C5A2B')).join('')}${s.expenses ? row('Your costs', '', s.expenses, '#8C5A2B') : ''}
      ${row('Set aside for taxes', pct(deal.taxRate) + '%' + (s.goods ? ', product included' : ''), s.tax, '#D6402A')}${row('Save', pct(deal.saveRate) + '%', s.save, '#2F6B4F')}${row('Yours to spend', '', s.spend, '#C9A86A', true)}</tbody></table>` : '')
      + list('The money', c.money)
      + list(con ? (con.sample ? 'The contract (sample)' : 'The contract: ' + con.label) : 'The contract', c.terms)
      + list('Still needed', c.verdict === 'incomplete' ? c.todo.slice(1) : c.todo);
    const msg = counter(deal, con);
    if (!isPaid) $('#dlCounter').value = '';
    else if (!edited) $('#dlCounter').value = msg;
    $('#dlCounterWrap').hidden = $('#dlCopyCounter').hidden = !isPaid || !$('#dlCounter').value;
    $('#dlLock').hidden = isPaid || !msg;
  }
  function changed() {
    isSample = false;
    edited = false;
    try { localStorage.setItem(KEY, JSON.stringify(deal)); } catch (e) { /* stays in memory */ }
    draw();
  }
  mount.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'dlCounter') { edited = true; return; }
    if (t.dataset.k) deal[t.dataset.k] = t.value;
    else if (t.id === 'dl-minor') deal.minor = t.checked;
    else if (t.dataset.p) {
      deal.payees[+t.closest('[data-i]').dataset.i][t.dataset.p] = t.value;
      if (t.dataset.p === 'type') { const id = t.id; rows(); document.getElementById(id).focus(); }
    } else return;
    changed();
  });
  mount.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rm) { deal.payees.splice(+b.dataset.rm, 1); rows(); changed(); $('#dlAdd').focus(); }
    else if (b.id === 'dlAdd') { deal.payees.push({ name: '', type: 'pct', amount: '', basis: 'top' }); rows(); changed(); $(`#dl-p${deal.payees.length - 1}-name`).focus(); }
    else if (b.id === 'dlClear') { deal = copyOf(BLANK); fill(); changed(); $('#dl-cash').focus(); }
    else if (b.dataset.use) {
      if (isSample) deal = copyOf(BLANK);
      deal.cash = Number(b.dataset.use).toLocaleString('en-US');
      fill(); changed(); $('#dlFound').hidden = true;
    }
    else if (b.id === 'dlUnlock') document.dispatchEvent(new CustomEvent('redline:want-clean'));
    else if (b.id === 'dlCopyCounter') copy($('#dlCounter').value, 'Counter copied. Read it over before you send it.');
    else if (b.id === 'dlCopyBreakdown') copy(breakdown(), 'Breakdown copied. It shows your real numbers, so share it only with people you trust.');
  });
  function breakdown() {
    const s = split(deal), c = check(deal, activeContract(), false);
    return ['Deal breakdown (estimate)', `Cash offer: ${fmt(s.cash)}`]
      .concat(s.goods ? [`Product: ${fmt(s.goods)}`] : [], s.lines.map(l => `${l.name} (${l.how}): ${fmt(l.amount)}`), s.expenses ? [`Costs: ${fmt(s.expenses)}`] : [],
        [`Set aside for taxes: ${fmt(s.tax)}`, `Yours after payouts and taxes: ${fmt(s.yours)}`, `Save: ${fmt(s.save)}`, `Yours to spend: ${fmt(s.spend)}`, `Result: ${c.label}`, '', 'Made with Redline Deal Lab. Not tax or legal advice.'])
      .join('\n');
  }
  async function copy(text, ok) {
    const m = $('#dlMsg');
    try { await navigator.clipboard.writeText(text); m.textContent = ok; } catch (e) { m.textContent = 'Your browser blocked copying. Select the text and copy it by hand.'; }
  }

  document.addEventListener('redline:access', e => { accountClean = !!(e.detail && e.detail.clean); draw(); });
  document.addEventListener('redline:result', e => {
    const d = e.detail || {};
    if (!d.contract) return;
    contract = d.contract;
    contractClean = d.clean == null ? null : !!d.clean;
    edited = false;
    // A real scan replaces the sample deal with a blank one, so the two can be judged together.
    if (!contract.sample && isSample) { deal = copyOf(BLANK); isSample = false; fill(); }
    mount.hidden = !relevant(d.text, d.type);
    const found = contract.sample ? [] : moneyIn(d.text), box = $('#dlFound');
    box.hidden = !found.length;
    box.innerHTML = found.length ? `We found ${found.length > 1 ? 'these amounts' : 'this amount'} in your contract. Check whether it’s per post or the total, then tap to use it.<div>${found.map(n => `<button type="button" class="btn ghost sm" data-use="${n}">${fmt(n)}</button>`).join('')}</div>` : '';
    draw();
  });
  fill();
  draw();
})(typeof window !== 'undefined' ? window : globalThis);
