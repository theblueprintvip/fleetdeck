  // ---- Plans and payments (Stripe Checkout via the backend) ----
  const PRICE_TEXT = {
    en: 'Scans are free: the score, every flag and the first safe rewrite, plus one full review a month. Another full review with every rewrite and a counter-offer is $9. Pro is $12 a month billed yearly ($144), or $19 month to month, for unlimited full reviews.',
    es: 'El análisis es gratis: la puntuación, cada alerta y la primera redacción segura, más una revisión completa al mes. Cada revisión completa adicional, con todas las redacciones y una contraoferta, cuesta 9 $. Pro cuesta 12 $ al mes con pago anual (144 $) o 19 $ mes a mes, ilimitado.',
    fr: 'L’analyse est gratuite : le score, chaque alerte et la première réécriture, plus une revue complète par mois. Chaque revue complète supplémentaire, avec toutes les réécritures et une contre-proposition, coûte 9 $. Pro : 12 $ par mois en paiement annuel (144 $) ou 19 $ au mois, en illimité.',
    de: 'Der Scan ist kostenlos: Risikowert, jede Warnung und die erste sichere Formulierung, dazu eine vollständige Prüfung pro Monat. Jede weitere vollständige Prüfung mit allen Formulierungen und Gegenangebot kostet 9 $. Pro: 12 $ im Monat bei jährlicher Zahlung (144 $) oder 19 $ monatlich, unbegrenzt.',
    pt: 'A análise é grátis: a nota, cada alerta e a primeira redação segura, mais uma revisão completa por mês. Cada revisão completa extra, com todas as redações e contraproposta, custa US$ 9. Pro: US$ 12 por mês no plano anual (US$ 144) ou US$ 19 mês a mês, ilimitado.',
    it: 'L’analisi è gratuita: punteggio, ogni avviso e la prima riformulazione, più una revisione completa al mese. Ogni revisione completa in più, con tutte le riformulazioni e una controproposta, costa 9 $. Pro: 12 $ al mese con pagamento annuale (144 $) o 19 $ mese per mese, illimitato.',
    nl: 'Scannen is gratis: de score, elke waarschuwing en de eerste veilige herformulering, plus één volledige review per maand. Elke extra volledige review met alle herformuleringen en een tegenvoorstel kost $9. Pro: $12 per maand bij jaarlijkse betaling ($144) of $19 per maand, onbeperkt.',
    ar: 'الفحص مجاني: الدرجة وكل تنبيه وأول صياغة آمنة، مع مراجعة كاملة واحدة شهريًا. كل مراجعة كاملة إضافية مع كل الصياغات والعرض المضاد بـ 9 دولارات. Pro بـ 12 دولارًا شهريًا عند الدفع السنوي (144 دولارًا) أو 19 دولارًا شهريًا، بلا حدود.',
    zh: '扫描免费：风险分、每个提示和第一条安全改写，另外每月一次免费完整审阅。之后每次完整审阅（全部改写和还价邮件）9 美元。Pro 按年付费每月 12 美元（144 美元/年），或按月 19 美元，不限次数。',
    ja: 'スキャンは無料：スコア、すべての警告、最初の安全な書き換えに加え、毎月1回のフルレビュー。追加のフルレビュー（全書き換えと対案メール付き）は 9 ドル。Pro は年払いで月 12 ドル（年 144 ドル）、月払いなら 19 ドルで無制限。',
  };
  Object.keys(PRICE_TEXT).forEach(k => { if (L[k]) L[k].price = PRICE_TEXT[k]; });

  function showPlans(msg) {
    const note = document.getElementById('planNote');
    note.textContent = msg;
    note.hidden = false;
    document.getElementById('pricing').scrollIntoView({ behavior: 'smooth' });
  }

  async function buy(product) {
    const cloud = window.RedlineCloud;
    if (!cloud) return;
    if (!cloud.user) {
      store.set('rl-buy', product);
      cloud.signIn().catch(() => {});
      return;
    }
    try {
      const r = await cloud.checkout(product);
      location.href = r.url;
    } catch (e) {
      showPlans(errMsg(e));
    }
  }
  document.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => buy(b.dataset.buy)));

  async function unlockReview(d) {
    const cloud = window.RedlineCloud;
    if (!cloud || !cloud.user || !d.scan_id) {
      showPlans('Sign in and pick a plan to unlock every safe rewrite and the counter-offer.');
      return;
    }
    try {
      const full = await cloud.unlock(d.scan_id);
      renderCloud({ ...full, benchmarks: d.benchmarks, signed_in: true }, lastCloud.text, full.name || full.title || 'Contract');
    } catch (e) {
      if (e && e.response && e.response.status === 402) showPlans('You’ve used this month’s free full review. Buy one for $9 or go Pro to unlock this one.');
      else showPlans(errMsg(e));
    }
  }

  let billingChecked = false;
  async function billingInit() {
    const cloud = window.RedlineCloud;
    if (!cloud || !cloud.ready) return;
    const qs = new URLSearchParams(location.search);
    if (!billingChecked && cloud.user && qs.get('checkout') === 'success' && qs.get('session_id')) {
      billingChecked = true;
      try {
        const r = await cloud.confirm(qs.get('session_id'));
        showPlans(r.pro ? 'Welcome to Redline Pro. Every review is now unlocked.' : `Payment received. You have ${r.credits} full review${r.credits === 1 ? '' : 's'} to use.`);
      } catch (e) {
        showPlans(errMsg(e));
      }
      history.replaceState(null, '', location.pathname + '#pricing');
    }
    if (cloud.user && store.get('rl-buy')) {
      const pending = store.get('rl-buy');
      store.set('rl-buy', null);
      buy(pending);
      return;
    }
    try {
      const b = await cloud.billing();
      const status = document.getElementById('planStatus');
      if (b.paywall && cloud.user) {
        status.textContent = b.pro ? 'You’re on Redline Pro.' : `Full reviews left: ${b.credits + (b.free_left || 0)}${b.free_left ? ' (includes this month’s free one)' : ''}.`;
        status.hidden = false;
      } else {
        status.hidden = true;
      }
      document.getElementById('manageBilling').hidden = !b.can_manage;
    } catch {
      // Plans still work without the status line.
    }
  }
  addEventListener('redline:cloud', billingInit);
  billingInit();

  document.getElementById('manageBilling').addEventListener('click', async () => {
    try {
      const r = await window.RedlineCloud.portal();
      location.href = r.url;
    } catch (e) {
      showPlans(errMsg(e));
    }
  });

