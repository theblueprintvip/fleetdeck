  // ---- Plans and payments (Stripe Checkout via the backend) ----
  const PRICE_TEXT = {
    en: 'Redline is free to use: every scan, flag and safe rewrite, shown as a watermarked preview. A clean copy you can print, download or send is $1.99, or $4.99 for 3 and $12.99 for 10. Pro is $9.99 a month or $19.99 a year for unlimited clean copies.',
    es: 'Redline es gratis: cada análisis, alerta y redacción segura, como vista previa con marca de agua. Una copia limpia para imprimir, descargar o enviar cuesta 1,99 $, o 4,99 $ por 3 y 12,99 $ por 10. Pro cuesta 9,99 $ al mes o 19,99 $ al año, con copias limpias ilimitadas.',
    fr: 'Redline est gratuit : chaque analyse, alerte et réécriture, en aperçu filigrané. Une copie propre à imprimer, télécharger ou envoyer coûte 1,99 $, ou 4,99 $ les 3 et 12,99 $ les 10. Pro : 9,99 $ par mois ou 19,99 $ par an, copies propres illimitées.',
    de: 'Redline ist kostenlos: jeder Scan, jede Warnung und jede sichere Formulierung als Vorschau mit Wasserzeichen. Eine saubere Kopie zum Drucken, Herunterladen oder Senden kostet 1,99 $, 3 Stück 4,99 $, 10 Stück 12,99 $. Pro: 9,99 $ im Monat oder 19,99 $ im Jahr, unbegrenzt saubere Kopien.',
    pt: 'O Redline é grátis: cada análise, alerta e redação segura, como prévia com marca d’água. Uma cópia limpa para imprimir, baixar ou enviar custa US$ 1,99, ou US$ 4,99 por 3 e US$ 12,99 por 10. Pro: US$ 9,99 por mês ou US$ 19,99 por ano, cópias limpas ilimitadas.',
    it: 'Redline è gratuito: ogni analisi, avviso e riformulazione, in anteprima con filigrana. Una copia pulita da stampare, scaricare o inviare costa 1,99 $, oppure 4,99 $ per 3 e 12,99 $ per 10. Pro: 9,99 $ al mese o 19,99 $ all’anno, copie pulite illimitate.',
    nl: 'Redline is gratis: elke scan, waarschuwing en veilige herformulering, als voorbeeld met watermerk. Een schone kopie om te printen, downloaden of versturen kost $1,99, of $4,99 voor 3 en $12,99 voor 10. Pro: $9,99 per maand of $19,99 per jaar, onbeperkt schone kopieën.',
    ar: 'Redline مجاني: كل فحص وتنبيه وصياغة آمنة كمعاينة بعلامة مائية. النسخة النظيفة للطباعة أو التنزيل أو الإرسال بـ 1.99 دولار، أو 4.99 لثلاث نسخ و12.99 لعشر. Pro بـ 9.99 دولار شهريًا أو 19.99 دولارًا سنويًا لنسخ نظيفة بلا حدود.',
    zh: 'Redline 免费使用：每次扫描、每个提示和安全改写都以带水印的预览显示。可打印、下载或发送的干净版本每份 1.99 美元，3 份 4.99 美元，10 份 12.99 美元。Pro 每月 9.99 美元或每年 19.99 美元，干净版本不限次数。',
    ja: 'Redline は無料：すべてのスキャン、警告、安全な書き換えを透かし入りプレビューで表示。印刷・ダウンロード・送信できるクリーン版は 1.99 ドル、3 件 4.99 ドル、10 件 12.99 ドル。Pro は月 9.99 ドルまたは年 19.99 ドルでクリーン版が無制限。',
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
      showPlans('Sign in and pick a plan to get a clean copy you can print, download or send.');
      return;
    }
    try {
      const full = await cloud.unlock(d.scan_id);
      await billingInit();
      renderCloud({ ...full, benchmarks: d.benchmarks, signed_in: true }, lastCloud.text, full.name || full.title || 'Contract');
    } catch (e) {
      if (e && e.response && e.response.status === 402) showPlans('You’re out of clean copies. Get one for $1.99, a pack, or go Pro.');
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
        showPlans(r.pro ? 'Welcome to Redline Pro. Every copy is now clean.' : `Payment received. You have ${r.credits} clean cop${r.credits === 1 ? 'y' : 'ies'} to use.`);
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
      bill = b;
      document.dispatchEvent(new CustomEvent('redline:access', { detail: { clean: isClean() } }));
      const status = document.getElementById('planStatus');
      if (b.paywall && cloud.user) {
        status.textContent = b.pro ? 'You’re on Redline Pro. Every copy is clean.' : `Clean copies left: ${b.credits}.`;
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

