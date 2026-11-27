'use strict';
/* Le mie vendite – report di fatturato netto e commissione (giorno / settimana / mese).
   Caricato DOPO app.js: usa store, esc, call, flash, go, render, renderMain di app.js.
   Riceve dal server (Provvigioni.gs) solo importi già calcolati; qui non si calcola nulla. */
const Vendite = (() => {
  const KV = { cfg: 'rv_vcfg', rep: 'rv_vrep' };
  let vcfg = store.get(KV.cfg, null);          // { url, token } – server dei report, diverso da quello delle visite
  let rep = store.get(KV.rep, null);           // ultimo report scaricato (per l'uso offline)
  const st = { tab: 'mese', loading: false, err: '', tutti: false, tentato: 0 };

  const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const MM = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const ok = n => typeof n === 'number' && Number.isFinite(n) && Math.round(n) === n;

  // 424792 -> "4.247,92" (da fils interi, senza passare da numeri decimali)
  const aed = f => {
    if (!ok(f)) return '—';
    const a = Math.abs(f), i = Math.floor(a / 100), d = ('0' + (a % 100)).slice(-2);
    return (f < 0 ? '−' : '') + String(i).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d;
  };
  const perc = bp => ok(bp) ? String(bp / 100).replace('.', ',') + '%' : '—';
  const dl = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${GG[d.getUTCDay()]} ${d.getUTCDate()} ${MM[d.getUTCMonth()]}`; };
  const dlShort = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${d.getUTCDate()} ${MM[d.getUTCMonth()]}`; };
  const meseL = m => { const [y, mo] = m.split('-'); return `${MESI_L[+mo - 1][0].toUpperCase()}${MESI_L[+mo - 1].slice(1)} ${y}`; };
  const meseS = m => { const [y, mo] = m.split('-'); return `${MM[+mo - 1][0].toUpperCase()}${MM[+mo - 1].slice(1)} ${y}`; };
  const addD = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const valido = r => r && r.ok === true && Array.isArray(r.mensile) && Array.isArray(r.settimanale) && Array.isArray(r.giornaliero);

  /* ---------- scaricamento ---------- */
  async function carica(manuale) {
    if (!vcfg || st.loading) return;
    if (!navigator.onLine) { if (manuale) st.err = 'Sei offline: vedi l\'ultimo report scaricato.'; return redraw(); }
    st.loading = true; st.err = ''; st.tentato = Date.now(); redraw();
    try {
      const j = await call(vcfg.url, { method: 'POST', body: JSON.stringify({ token: vcfg.token, action: 'report' }) });
      if (!valido(j)) throw new Error('Risposta del server non riconosciuta. Avvisa Alberto.');
      rep = { ...j, scaricatoIl: new Date().toISOString() };
      store.set(KV.rep, rep);
    } catch (e) { st.err = e.message; }
    finally { st.loading = false; redraw(); }
  }
  function redraw() { if (typeof ui !== 'undefined' && ui.view === 'vendite') renderMain(); }

  async function collega() {
    const url = $('#vs_url').value.trim(), token = $('#vs_tok').value.trim(), err = $('#vs_err');
    const mostra = t => { err.hidden = false; err.textContent = t; };
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(url)) return mostra('L\'indirizzo deve iniziare con https://script.google.com/macros/s/ e finire con /exec.');
    if (!token) return mostra('Inserisci il codice.');
    if (!navigator.onLine) return mostra('Serve la connessione per il primo collegamento.');
    $('#vs_go').disabled = true; $('#vs_go').textContent = 'Collegamento…';
    try {
      const j = await call(url, { method: 'POST', body: JSON.stringify({ token, action: 'report' }) });
      if (!valido(j)) throw new Error('Risposta del server non riconosciuta.');
      vcfg = { url, token }; store.set(KV.cfg, vcfg);
      rep = { ...j, scaricatoIl: new Date().toISOString() }; store.set(KV.rep, rep);
      st.err = ''; renderMain();
    } catch (e) { mostra(e.message); $('#vs_go').disabled = false; $('#vs_go').textContent = 'Collega'; }
  }
  function scollega() { vcfg = null; rep = null; store.set(KV.cfg, null); store.set(KV.rep, null); st.err = ''; renderMain(); }

  /* ---------- schermate ---------- */
  function setupHTML() {
    return `<div class="setup"><h1>Le mie vendite</h1>
    <p>Per vedere fatturato e commissioni inserisci l'indirizzo del server dei report e il tuo codice. Te li dà Alberto. Serve farlo una volta sola, con la connessione attiva.</p>
    <form id="vs_f" novalidate style="margin-top:16px">
     <label>Indirizzo del server dei report (finisce con /exec)<input type="url" id="vs_url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
     <label>Codice<input type="password" id="vs_tok" autocomplete="off"></label>
     <p class="err" id="vs_err" hidden></p>
     <button class="btn primary" type="submit" id="vs_go">Collega</button> <button class="btn ghost" type="button" data-act="dash">Indietro</button>
    </form></div>`;
  }

  function prossimaFascia(net, fasce) {
    const t = (fasce && fasce.scaglioni || []).find(s => ok(s.from) && s.from > net);
    return t ? { da: t.from, bp: t.bp, manca: t.from - net } : null;
  }

  function cardMese(r) {
    const m = (r.mensile || []).find(x => x.provvisoria) || r.mensile[0];
    if (!m) return '';
    const nx = m.provvisoria ? prossimaFascia(m.netFils, r.fasce) : null;
    return `<section class="vcard" aria-label="Mese in corso">
      <h2>${esc(meseL(m.mese))}${m.provvisoria ? ' · in corso' : ''}</h2>
      <div class="vbig"><div><span>Fatturato netto</span><b>${aed(m.netFils)} <small>AED</small></b></div>
      <div><span>${m.provvisoria ? 'Commissione maturata (provvisoria)' : 'Commissione'}</span><b>${aed(m.commFils)} <small>AED</small></b></div></div>
      <p class="vsub">Fascia raggiunta: <b>${perc(m.rateBp)}</b> su tutto il fatturato del mese${m.capped ? ' · <b>tetto mensile raggiunto</b>' : ''}.${nx ? ` Prossima fascia: ${perc(nx.bp)} da ${aed(nx.da)} AED (mancano ${aed(nx.manca)}).` : ''}</p>
    </section>`;
  }

  function righeGiorno(r) {
    const lista = r.giornaliero.filter(d => st.tutti || d.netFils !== 0 || d.date === r.oggi);
    if (!lista.length) return '<p class="empty">Nessuna vendita negli ultimi giorni.</p>';
    return `<table class="vt"><caption class="vh">Fatturato netto e quota di commissione per giorno</caption>
      <thead><tr><th scope="col">Giorno</th><th scope="col" class="n">Fatturato netto</th><th scope="col" class="n">Commissione*</th></tr></thead><tbody>
      ${lista.map(d => `<tr${d.netFils === 0 ? ' class="zero"' : ''}><th scope="row">${esc(dl(d.date))}${d.date === r.oggi ? ' <span class="tag">oggi</span>' : ''}</th><td class="n">${aed(d.netFils)}</td><td class="n">${aed(d.commFils)}</td></tr>`).join('')}
      </tbody></table>
      <button class="btn ghost" type="button" data-vact="tutti">${st.tutti ? 'Nascondi i giorni senza vendite' : 'Mostra anche i giorni senza vendite'}</button>`;
  }

  function righeSettimana(r) {
    const sett = r.settimanale.filter(s => st.tutti || s.netFils !== 0 || s.al === r.oggi);
    if (!sett.length) return '<p class="empty">Nessuna vendita nelle ultime settimane.</p>';
    return `<table class="vt"><caption class="vh">Fatturato netto e quota di commissione per settimana (lunedì–domenica)</caption>
      <thead><tr><th scope="col">Settimana</th><th scope="col" class="n">Fatturato netto</th><th scope="col" class="n">Commissione*</th></tr></thead><tbody>
      ${sett.map(s => {
        const dom = addD(s.settimana, 6);
        const note = s.al === r.oggi && s.al < dom ? 'in corso' : (s.dal !== s.settimana || s.al !== dom) ? 'a cavallo di due mesi' : '';
        return `<tr><th scope="row"><span class="nw">${esc(dlShort(s.dal))} – ${esc(dlShort(s.al))}</span>${note ? `<span class="vs">${note}</span>` : ''}</th><td class="n">${aed(s.netFils)}</td><td class="n">${aed(s.commFils)}</td></tr>`;
      }).join('')}</tbody></table>
      <button class="btn ghost" type="button" data-vact="tutti">${st.tutti ? 'Nascondi le settimane senza vendite' : 'Mostra anche le settimane senza vendite'}</button>`;
  }

  function righeMese(r) {
    if (!r.mensile.length) return '<p class="empty">Nessun mese disponibile.</p>';
    return `<table class="vt"><caption class="vh">Fatturato netto e commissione per mese</caption>
      <thead><tr><th scope="col">Mese</th><th scope="col" class="n">Fatturato netto</th><th scope="col" class="n">Commissione</th></tr></thead><tbody>
      ${r.mensile.map(m => `<tr><th scope="row">${esc(meseS(m.mese))}<span class="vs">${m.provvisoria ? 'provvisoria' : 'definitiva'} · fascia ${perc(m.rateBp)}${m.capped ? ' · tetto' : ''}</span></th><td class="n">${aed(m.netFils)}</td><td class="n">${aed(m.commFils)}</td></tr>`).join('')}
      </tbody></table>`;
  }

  function html() {
    if (!vcfg) return setupHTML();
    if (!rep && !st.loading && Date.now() - st.tentato > 60000) setTimeout(() => carica(false), 0);
    else if (rep && !st.loading && navigator.onLine && Date.now() - st.tentato > 60000 && Date.now() - new Date(rep.scaricatoIl).getTime() > 5 * 60000) setTimeout(() => carica(false), 0);
    const r = rep;
    const testa = `<div class="dash-head"><div><h1>Le mie vendite</h1>
      <div class="meta">Fatturato netto emesso, IVA esclusa, al netto di note di credito e resi.</div></div>
      <div class="d-actions"><button class="btn" type="button" data-vact="aggiorna"${st.loading ? ' disabled' : ''}>${st.loading ? 'Aggiorno…' : 'Aggiorna'}</button><button class="btn" type="button" data-act="dash">Indietro</button></div></div>`;
    if (!r) return `${testa}${st.err ? `<div class="msg err" role="alert">${esc(st.err)}</div>` : ''}<p class="empty">${st.loading ? 'Scarico il report…' : 'Report non ancora scaricato.'}</p>`;
    const stato = [
      r.aggiornato ? `Dati di QuickBooks aggiornati al <b>${esc(r.aggiornato)}</b> (si aggiornano ogni notte)` : 'Dati non ancora sincronizzati',
      !navigator.onLine ? ' · sei offline, vedi l\'ultimo report scaricato' : ''
    ].join('');
    return `${testa}
    ${st.err ? `<div class="msg err" role="alert">${esc(st.err)} Vedi l'ultimo report scaricato.</div>` : ''}
    ${r.obsoleto ? '<div class="msg warn" role="status"><b>I dati non si aggiornano da più di 36 ore.</b> I numeri qui sotto potrebbero essere indietro: avvisa Alberto.</div>' : ''}
    <p class="vsub">${stato}.</p>
    ${cardMese(r)}
    <div class="vtabs" role="group" aria-label="Periodo">${[['giorno', 'Giorno'], ['settimana', 'Settimana'], ['mese', 'Mese']].map(([k, t]) => `<button type="button" data-vtab="${k}" aria-pressed="${st.tab === k}">${t}</button>`).join('')}</div>
    <div class="vbody">${st.tab === 'giorno' ? righeGiorno(r) : st.tab === 'settimana' ? righeSettimana(r) : righeMese(r)}</div>
    ${st.tab !== 'mese' ? '<p class="vnote">* La commissione di un giorno o di una settimana è la quota che quel periodo aggiunge alla commissione del mese: sommando le quote del mese si ottiene la commissione del mese. È <b>provvisoria</b> fino a fine mese, perché la percentuale dipende dal fatturato totale del mese.</p>' : '<p class="vnote">La commissione del mese in corso è <b>provvisoria</b>: la cifra finale si conosce solo a fine mese. La percentuale della fascia raggiunta si applica a tutto il fatturato del mese.</p>'}
    <p class="vnote"><button class="btn ghost" type="button" data-vact="scollega">Cambia server o codice</button></p>`;
  }

  function bind() {
    const f = $('#vs_f'); if (f) f.onsubmit = e => { e.preventDefault(); collega(); };
    document.querySelectorAll('#main [data-vtab]').forEach(b => b.onclick = () => { st.tab = b.dataset.vtab; renderMain(); });
    document.querySelectorAll('#main [data-vact]').forEach(b => b.onclick = () => {
      const a = b.dataset.vact;
      if (a === 'aggiorna') carica(true); else if (a === 'tutti') { st.tutti = !st.tutti; renderMain(); } else if (a === 'scollega') scollega();
    });
  }
  return { html, bind, _aed: aed, _perc: perc };
})();
