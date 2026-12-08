import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const C = window.BIERKASSE_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseAnonKey);
const main = document.getElementById("main");
const GRUPPEN = ["Bursch", "Fuchs", "Philister", "Gast"];
const GRUPPEN_PL = { Bursch: "Burschen", Fuchs: "Füchse", Philister: "Philister", Gast: "Gäste" };
const TYPEN = { striche: "Striche", einzahlung: "Einzahlung", zinsen: "Zinsen", uebertrag: "Übertrag", druck: "Druck", sonstiges: "Sonstiges" };

let rolle = "keine", meinMitglied = null, preise = [];

// ---------- Hilfen ----------
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = (n) => (Number(n) || 0).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const cls = (n) => (Number(n) < 0 ? "neg" : "pos");
const dat = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("de-DE") : "");
const heute = () => new Date().toISOString().slice(0, 10);
const r2 = (n) => Math.round(n * 100) / 100;
const darfBuchen = () => rolle === "admin" || rolle === "kassier";
const msg = (text, err = false) => `<div class="msg ${err ? "err" : ""}">${esc(text)}</div>`;
const anzeigeName = (m) => m.name + (m.biername && !m.name.includes(m.biername) ? ` (${m.biername})` : "");

function preisAm(datum) {
  const p = preise.filter((p) => p.gueltig_ab <= datum).sort((a, b) => (a.gueltig_ab < b.gueltig_ab ? 1 : -1))[0];
  return p || preise[preise.length - 1] || { bier: 1.1, andere: 0.6 };
}

async function alle(query) {
  // Supabase liefert max. 1000 Zeilen pro Abfrage, daher seitenweise laden
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await query().range(i, i + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function check(p) {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}

// ---------- Konto per persönlichem Link (ohne Anmeldung) ----------
async function linkKonto(code) {
  document.getElementById("nav").innerHTML = "";
  const { data: k, error } = await sb.rpc("konto_per_code", { code });
  if (error || !k) { main.innerHTML = msg("Dieser Konto-Link ist ungültig oder wurde erneuert. Bitte beim Bierkassier nachfragen.", true); return; }
  let lauf = 0;
  const zeilen = k.buchungen.map((b) => { lauf = r2(lauf + Number(b.betrag)); return { ...b, lauf }; }).reverse();
  const bank = k.bank || {};
  main.innerHTML = `
    <h1>${esc(anzeigeName(k))}</h1>
    <div class="stats">
      <div class="stat">Kontostand<b class="${cls(k.saldo)}">${eur(k.saldo)}</b></div>
      <div class="stat">Gruppe<b>${esc(k.gruppe)}</b></div>
    </div>
    ${Number(k.saldo) < 0 && bank.iban ? `<div class="card">Bitte überweise auf: <b>${esc(bank.kontoinhaber)}</b>, IBAN ${esc(bank.iban)}, BIC ${esc(bank.bic)} (${esc(bank.bank)}), Verwendungszweck „Bierkasse ${esc(k.name)}“.</div>` : ""}
    <div class="card"><h2>Überweisung melden</h2>
      <p class="muted">Du hast überwiesen? Trag es hier ein. Der Bierkassier bestätigt es, sobald das Geld auf dem Konto ist. Erst dann ändert sich dein Kontostand.</p>
      <form id="mf" class="row"><input type="date" id="md" value="${heute()}" required>
        <input type="number" id="mb" step="0.01" min="0.01" max="2000" placeholder="Betrag €" style="width:110px" required>
        <input id="mn" placeholder="Notiz (optional)" maxlength="200" style="flex:1"><button>Melden</button></form>
      <div id="mout"></div>
      ${(k.meldungen || []).length ? `<table><tr><th>Überwiesen am</th><th class="num">Betrag</th><th>Status</th></tr>
        ${k.meldungen.map((x) => `<tr><td>${dat(x.datum)}</td><td class="num">${eur(x.betrag)}</td><td>${{ offen: "⏳ wartet auf Bestätigung", bestaetigt: "✓ gebucht", abgelehnt: "✕ nicht gefunden, bitte beim Bierkassier melden" }[x.status]}</td></tr>`).join("")}</table>` : ""}
    </div>
    <div class="card"><h2>Buchungen</h2><table>
      <tr><th>Datum</th><th>Art</th><th class="num">Bier</th><th class="num">Andere</th><th>Text</th><th class="num">Betrag</th><th class="num">Saldo</th></tr>
      ${zeilen.map((b) => `<tr><td>${dat(b.datum)}</td><td>${TYPEN[b.typ] || ""}</td><td class="num">${b.bier || ""}</td><td class="num">${b.andere || ""}</td><td>${esc(b.text)}</td>
        <td class="num ${cls(b.betrag)}">${eur(b.betrag)}</td><td class="num">${eur(b.lauf)}</td></tr>`).join("")}
    </table></div>
    <p class="muted">Dies ist dein persönlicher Link. Bitte nicht weitergeben. Tipp: Lesezeichen setzen oder zum Home-Bildschirm hinzufügen.</p>`;
  document.getElementById("mf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button"); btn.disabled = true;
    const { error } = await sb.rpc("melde_ueberweisung", { code, datum: document.getElementById("md").value, betrag: Number(document.getElementById("mb").value), notiz: document.getElementById("mn").value });
    if (error) { document.getElementById("mout").innerHTML = msg(error.message, true); btn.disabled = false; return; }
    linkKonto(code);
  };
}

// ---------- Login ----------
async function start() {
  const code = new URLSearchParams(location.search).get("k");
  if (code) return linkKonto(code);
  const { data: { session } } = await sb.auth.getSession();
  // Nur neu laden, wenn sich der Anmeldestatus wirklich ändert (sonst Endlosschleife)
  sb.auth.onAuthStateChange((ev, s) => {
    if ((ev === "SIGNED_IN" && !session && s) || (ev === "SIGNED_OUT" && session)) location.replace(location.pathname);
  });
  if (!session) return loginSeite();
  if (location.hash.includes("access_token")) history.replaceState(null, "", location.pathname);
  rolle = (await sb.rpc("meine_rolle")).data || "keine";
  meinMitglied = (await sb.rpc("mein_mitglied")).data;
  preise = (await sb.from("preise").select("*").order("gueltig_ab")).data || [];
  ((await sb.from("einstellungen").select("*")).data || []).forEach((e) => (C[e.schluessel] = e.wert));
  document.getElementById("who").innerHTML = `${esc(session.user.email)} · ${esc(rolle)} <button class="sec" id="logout">Abmelden</button>`;
  document.getElementById("logout").onclick = async () => { await sb.auth.signOut(); location.replace(location.pathname); };
  baueNav();
  window.addEventListener("hashchange", route);
  route();
}

function loginSeite() {
  main.innerHTML = `<div class="card" style="max-width:420px;margin:40px auto">
    <img src="img/logo.jpg" alt="Rhaetia Bierkasse" class="logo-gross">
    <h1>Anmelden</h1>
    <p class="muted">Bundesbrüder: Öffnet einfach euren persönlichen Konto-Link vom Bierkassier. Die Anmeldung hier ist nur für Kassiere.</p>
    <form id="f" class="row"><input type="email" id="mail" required placeholder="name@beispiel.de" style="flex:1"><button>Link senden</button></form>
    <div id="out"></div></div>`;
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithOtp({ email: document.getElementById("mail").value.trim(), options: { emailRedirectTo: location.href.split("#")[0] } });
    document.getElementById("out").innerHTML = error ? msg(error.message, true) : msg("Link verschickt. Schau in dein Postfach.");
  };
}

// ---------- Navigation ----------
const SEITEN = {
  konto: ["Mein Konto", () => true, kontoSeite],
  uebersicht: ["Übersicht", darfBuchen, uebersichtSeite],
  striche: ["Striche erfassen", darfBuchen, stricheSeite],
  einzahlungen: ["Einzahlungen", darfBuchen, einzahlungSeite],
  abrechnungen: ["Couleur & Events", darfBuchen, abrechnungSeite],
  druck: ["Bierliste drucken", darfBuchen, druckSeite],
  zinsen: ["Mahnung & Zinsen", darfBuchen, zinsSeite],
  links: ["Konto-Links", darfBuchen, linkSeite],
  rechnung: ["Rechnung", darfBuchen, rechnungSeite],
  verwaltung: ["Verwaltung", () => rolle === "admin", verwaltungSeite],
};

function baueNav() {
  document.getElementById("nav").innerHTML = Object.entries(SEITEN)
    .filter(([k, [, ok]]) => ok() && k !== "rechnung" && !(k === "konto" && !meinMitglied))
    .map(([k, [t]]) => `<a href="#${k}" data-k="${k}">${esc(t)}</a>`).join("");
}

async function route() {
  const [seite, param] = location.hash.slice(1).split("/");
  let key = seite in SEITEN && SEITEN[seite][1]() ? seite : darfBuchen() ? "uebersicht" : "konto";
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.k === key));
  if (rolle === "keine") { main.innerHTML = msg("Deine E-Mail-Adresse ist keinem Mitglied zugeordnet. Bitte melde dich beim Bierkassier.", true); return; }
  main.innerHTML = "<p>Lade …</p>";
  try { await SEITEN[key][2](param); } catch (e) { main.innerHTML = msg("Fehler: " + (e.message || e), true); }
}

// ---------- Konto (eigenes oder fremdes) ----------
async function kontoSeite(id) {
  id = Number(id) || meinMitglied;
  if (!id) { main.innerHTML = msg("Kein Konto zugeordnet.", true); return; }
  const m = await check(sb.from("salden").select("*").eq("id", id).single());
  const bs = await alle(() => sb.from("buchungen").select("*").eq("mitglied_id", id).order("datum").order("id"));
  let lauf = 0;
  const zeilen = bs.map((b) => { lauf = r2(lauf + Number(b.betrag)); return { ...b, lauf }; }).reverse();
  main.innerHTML = `
    <h1>${esc(anzeigeName(m))}</h1>
    <div class="stats">
      <div class="stat">Kontostand<b class="${cls(m.saldo)}">${eur(m.saldo)}</b></div>
      <div class="stat">Gruppe<b>${esc(m.gruppe)}</b></div>
      <div class="stat">Letzte Buchung<b>${dat(m.letzte_buchung)}</b></div>
    </div>
    ${Number(m.saldo) < 0 ? `<div class="card">Bitte überweise auf: <b>${esc(C.kontoinhaber)}</b>, IBAN ${esc(C.iban)}, BIC ${esc(C.bic)} (${esc(C.bank)}), Verwendungszweck „Bierkasse ${esc(m.name)}“.</div>` : ""}
    ${darfBuchen() ? `<div class="card"><h2>Buchung hinzufügen</h2>
      <form id="nb" class="row">
        <input type="date" id="d" value="${heute()}" required>
        <select id="t">${Object.entries(TYPEN).filter(([k]) => k !== "striche").map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <input type="number" step="0.01" id="b" placeholder="Betrag" style="width:110px" required>
        <input id="x" placeholder="Text (z. B. Überweisung)" style="flex:1">
        <button>Buchen</button></form>
      <p class="muted">Einzahlung positiv eingeben. Kosten (z. B. Wein) negativ.</p></div>` : ""}
    <div class="card"><h2>Buchungen</h2><table>
      <tr><th>Datum</th><th>Art</th><th class="num">Bier</th><th class="num">Andere</th><th>Text</th><th class="num">Betrag</th><th class="num">Saldo</th>${darfBuchen() ? "<th></th>" : ""}</tr>
      ${zeilen.map((b) => `<tr><td>${dat(b.datum)}</td><td>${TYPEN[b.typ]}</td><td class="num">${b.bier || ""}</td><td class="num">${b.andere || ""}</td><td>${esc(b.text)}</td>
        <td class="num ${cls(b.betrag)}">${eur(b.betrag)}</td><td class="num">${eur(b.lauf)}</td>
        ${darfBuchen() ? `<td><button class="sec" data-del="${b.id}" title="Löschen">✕</button></td>` : ""}</tr>`).join("")}
    </table></div>`;
  if (!darfBuchen()) return;
  document.getElementById("nb").onsubmit = async (e) => {
    e.preventDefault();
    let betrag = Number(document.getElementById("b").value), typ = document.getElementById("t").value;
    if (typ === "zinsen" && betrag > 0) betrag = -betrag;
    await check(sb.from("buchungen").insert({ mitglied_id: id, datum: document.getElementById("d").value, typ, betrag, text: document.getElementById("x").value || TYPEN[typ] }));
    kontoSeite(id);
  };
  main.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("Buchung wirklich löschen?")) return;
    await check(sb.from("buchungen").delete().eq("id", b.dataset.del));
    kontoSeite(id);
  });
}

// ---------- Übersicht ----------
async function uebersichtSeite() {
  const ms = await check(sb.from("salden").select("*").eq("aktiv", true).order("name"));
  const summe = (f) => r2(ms.filter(f).reduce((s, m) => s + Number(m.saldo), 0));
  main.innerHTML = `<h1>Übersicht</h1>
    <div class="stats">
      ${GRUPPEN.map((g) => `<div class="stat">${GRUPPEN_PL[g]}<b class="${cls(summe((m) => m.gruppe === g))}">${eur(summe((m) => m.gruppe === g))}</b>
        <span class="muted">Schulden ${eur(summe((m) => m.gruppe === g && m.saldo < 0))}</span></div>`).join("")}
      <div class="stat">Gesamt<b>${eur(summe(() => true))}</b></div>
    </div>
    <div class="row"><input id="q" placeholder="Suchen …" style="flex:1"><select id="g"><option value="">Alle Gruppen</option>${GRUPPEN.map((g) => `<option>${g}</option>`).join("")}</select>
      <label><input type="checkbox" id="nur"> nur Schulden</label></div>
    <table id="t"></table>`;
  const zeichne = () => {
    const q = document.getElementById("q").value.toLowerCase(), g = document.getElementById("g").value, nur = document.getElementById("nur").checked;
    const liste = ms.filter((m) => (!g || m.gruppe === g) && (!nur || m.saldo < 0) && (m.name + " " + (m.biername || "")).toLowerCase().includes(q));
    document.getElementById("t").innerHTML = `<tr><th>Name</th><th>Gruppe</th><th>E-Mail</th><th class="num">Saldo</th></tr>` +
      liste.map((m) => `<tr><td><a href="#konto/${m.id}">${esc(anzeigeName(m))}</a></td><td>${esc(m.gruppe)}</td><td class="muted">${esc(m.email)}</td><td class="num ${cls(m.saldo)}">${eur(m.saldo)}</td></tr>`).join("");
  };
  ["q", "g", "nur"].forEach((i) => (document.getElementById(i).oninput = zeichne));
  zeichne();
}

// ---------- Striche erfassen ----------
async function stricheSeite() {
  const ms = await check(sb.from("mitglieder").select("*").eq("aktiv", true).order("name"));
  main.innerHTML = `<h1>Striche erfassen</h1>
    <div class="card"><div class="row">
      <label>Datum der Strichliste <input type="date" id="d" value="${heute()}"></label>
      <select id="g"><option value="">Alle Gruppen</option>${GRUPPEN.map((g) => `<option>${g}</option>`).join("")}</select>
      <span class="muted" id="p"></span></div>
    <p class="muted">Nur Zeilen mit Strichen werden gebucht. Mit Tab springst du zum nächsten Feld.</p>
    <table id="t"></table>
    <div class="row" style="margin-top:12px"><button id="s">Alle buchen</button><span id="sum" class="muted"></span></div></div><div id="out"></div>`;
  const werte = {};
  const preisInfo = () => { const p = preisAm(document.getElementById("d").value); document.getElementById("p").textContent = `Preise: Bier ${eur(p.bier)}, andere ${eur(p.andere)}`; return p; };
  const summe = () => {
    const p = preisInfo(); let b = 0, a = 0;
    Object.values(werte).forEach((w) => { b += w.bier || 0; a += w.andere || 0; });
    document.getElementById("sum").textContent = `${b} Bier, ${a} andere = ${eur(b * p.bier + a * p.andere)}`;
  };
  const zeichne = () => {
    const g = document.getElementById("g").value;
    document.getElementById("t").innerHTML = `<tr><th>Name</th><th>Gruppe</th><th class="num">Bier</th><th class="num">Andere</th></tr>` +
      ms.filter((m) => !g || m.gruppe === g).map((m) => `<tr><td>${esc(anzeigeName(m))}</td><td>${esc(m.gruppe)}</td>
        <td class="num"><input type="number" min="0" data-id="${m.id}" data-k="bier" value="${werte[m.id]?.bier || ""}"></td>
        <td class="num"><input type="number" min="0" data-id="${m.id}" data-k="andere" value="${werte[m.id]?.andere || ""}"></td></tr>`).join("");
    main.querySelectorAll("#t input").forEach((i) => (i.oninput = () => { (werte[i.dataset.id] ??= {})[i.dataset.k] = Number(i.value) || 0; summe(); }));
  };
  document.getElementById("g").oninput = zeichne;
  document.getElementById("d").oninput = summe;
  zeichne(); summe();
  document.getElementById("s").onclick = async () => {
    const datum = document.getElementById("d").value, p = preisAm(datum);
    const rows = Object.entries(werte).filter(([, w]) => (w.bier || 0) + (w.andere || 0) > 0)
      .map(([id, w]) => ({ mitglied_id: Number(id), datum, typ: "striche", bier: w.bier || 0, andere: w.andere || 0, betrag: -r2((w.bier || 0) * p.bier + (w.andere || 0) * p.andere) }));
    if (!rows.length) return;
    if (!confirm(`${rows.length} Buchungen zum ${dat(datum)} anlegen?`)) return;
    await check(sb.from("buchungen").insert(rows));
    Object.keys(werte).forEach((k) => delete werte[k]);
    zeichne(); summe();
    document.getElementById("out").innerHTML = msg(`${rows.length} Buchungen angelegt.`);
  };
}

// ---------- Einzahlungen (mehrere auf einmal, z. B. vom Kontoauszug) ----------
async function einzahlungSeite() {
  const ms = await check(sb.from("mitglieder").select("id,name,biername").order("name"));
  const mel = await check(sb.from("meldungen").select("*").eq("status", "offen").order("datum"));
  const nameVon = (id) => { const m = ms.find((x) => x.id === id); return m ? anzeigeName(m) : "?"; };
  main.innerHTML = `<h1>Einzahlungen</h1>
    <div class="card"><h2>Gemeldete Überweisungen (${mel.length})</h2>
    ${mel.length ? `<p class="muted">Mit dem Kontoauszug abgleichen. „Bestätigen“ bucht die Einzahlung.</p><table>
      <tr><th>Überwiesen am</th><th>Mitglied</th><th class="num">Betrag</th><th>Notiz</th><th></th></tr>
      ${mel.map((x) => `<tr><td>${dat(x.datum)}</td><td>${esc(nameVon(x.mitglied_id))}</td><td class="num">${eur(x.betrag)}</td><td>${esc(x.text)}</td>
        <td><button data-ok="${x.id}">Bestätigen</button> <button class="sec" data-nein="${x.id}">Nicht gefunden</button></td></tr>`).join("")}</table>`
      : '<p class="muted">Keine offenen Meldungen.</p>'}</div>
    <h2>Einzahlungen selbst erfassen</h2>
    <div class="card"><p class="muted">Eine Zeile pro Überweisung aus dem Kontoauszug.</p>
    <datalist id="ml">${ms.map((m) => `<option value="${esc(anzeigeName(m))}">`).join("")}</datalist>
    <table id="t"><tr><th>Datum</th><th>Mitglied</th><th class="num">Betrag</th><th>Text</th></tr></table>
    <div class="row" style="margin-top:12px"><button class="sec" id="plus">+ Zeile</button><button id="s">Alle buchen</button></div></div><div id="out"></div>`;
  const plus = () => document.getElementById("t").insertAdjacentHTML("beforeend",
    `<tr><td><input type="date" value="${heute()}"></td><td><input list="ml" style="width:100%"></td><td class="num"><input type="number" step="0.01" style="width:100px"></td><td><input value="Überweisung"></td></tr>`);
  main.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = async () => { b.disabled = true;
    const { error } = await sb.rpc("bestaetige_meldung", { mid: Number(b.dataset.ok) }); if (error) { alert(error.message); b.disabled = false; return; } einzahlungSeite(); }));
  main.querySelectorAll("[data-nein]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Als nicht gefunden markieren? Der Bundesbruder sieht das in seinem Konto.")) return;
    await check(sb.from("meldungen").update({ status: "abgelehnt" }).eq("id", b.dataset.nein)); einzahlungSeite(); }));
  for (let i = 0; i < 5; i++) plus();
  document.getElementById("plus").onclick = plus;
  document.getElementById("s").onclick = async () => {
    const rows = [], fehler = [];
    main.querySelectorAll("#t tr").forEach((tr, i) => {
      const inp = tr.querySelectorAll("input"); if (!inp.length || !inp[1].value) return;
      const m = ms.find((m) => anzeigeName(m) === inp[1].value);
      if (!m || !Number(inp[2].value)) { fehler.push(i); return; }
      rows.push({ mitglied_id: m.id, datum: inp[0].value, typ: "einzahlung", betrag: Math.abs(Number(inp[2].value)), text: inp[3].value });
    });
    if (fehler.length) { document.getElementById("out").innerHTML = msg(`Zeile ${fehler.join(", ")}: Mitglied oder Betrag fehlt.`, true); return; }
    if (!rows.length) return;
    await check(sb.from("buchungen").insert(rows));
    einzahlungSeite().then(() => (document.getElementById("out").innerHTML = msg(`${rows.length} Einzahlungen gebucht.`)));
  };
}

// ---------- Couleurbesuche & Events ----------
async function abrechnungSeite(art = "couleur") {
  const liste = await check(sb.from("abrechnungen").select("*").eq("art", art).order("datum", { ascending: false }));
  const offen = (a) => r2(Number(a.betrag) + Number(a.ueberwiesen || 0));
  const p = preisAm(heute());
  main.innerHTML = `<h1>${art === "couleur" ? "Couleurbesuche" : "Kneipen & Events"}</h1>
    <div class="row"><a href="#abrechnungen/couleur">Couleurbesuche</a> · <a href="#abrechnungen/event">Kneipen & Events</a></div>
    <div class="stats"><div class="stat">Offen (nicht überwiesen)<b class="neg">${eur(liste.reduce((s, a) => s + Math.min(0, offen(a)), 0))}</b></div>
      <div class="stat">Ohne Rechnung<b>${liste.filter((a) => !a.rechnung_am).length}</b></div></div>
    <div class="card"><h2 id="fh">Neu</h2><form id="f" class="row">
      <input type="date" id="d" value="${heute()}" required>
      <input id="n" placeholder="${art === "couleur" ? "Verbindung / Chargenfahrt" : "Veranstaltung"}" required style="flex:1">
      <label>Bier <input type="number" id="b" min="0" value="0"></label><label>Andere <input type="number" id="a" min="0" value="0"></label>
      ${art === "event" ? `<label>Fässer <input type="number" id="fz" min="0" value="0"></label><label>à € <input type="number" step="0.01" id="fp" value="68" style="width:80px"></label><input id="ft" placeholder="Fass-Bezeichnung, z. B. 30L Fass Tegernseer" style="width:260px">` : ""}
      <label>Sonstiges € <input type="number" step="0.01" id="so" value="0" style="width:90px"></label>
      <button id="fb">Anlegen</button><button type="button" class="sec" id="fc" style="display:none">Abbrechen</button></form>
      <p class="muted">Betrag = Bier × ${eur(p.bier)} + Andere × ${eur(p.andere)}${art === "event" ? " + Fässer" : ""}. ${art === "couleur" ? "Rechnung geht an den Aktiven-Kassier." : ""}</p></div>
    <table><tr><th>Datum</th><th>Name</th><th class="num">Bier</th><th class="num">Andere</th><th class="num">Betrag</th><th>Rechnung am</th><th>Überwiesen</th><th>Anmerkung</th><th></th></tr>
    ${liste.map((a) => `<tr data-id="${a.id}"><td>${dat(a.datum)}</td><td>${esc(a.name)}</td><td class="num">${a.bier}</td><td class="num">${a.andere}</td>
      <td class="num ${cls(offen(a))}">${eur(a.betrag)}</td>
      <td><input type="date" data-k="rechnung_am" value="${a.rechnung_am || ""}"></td>
      <td><input type="number" step="0.01" data-k="ueberwiesen" value="${a.ueberwiesen ?? ""}" style="width:90px"> <input type="date" data-k="ueberwiesen_am" value="${a.ueberwiesen_am || ""}"></td>
      <td><input data-k="anmerkung" value="${esc(a.anmerkung)}"></td><td style="white-space:nowrap"><button class="sec" data-save>Speichern</button> <button class="sec" data-edit="${a.id}">Bearbeiten</button> <button class="sec" data-del="${a.id}" title="Löschen">✕</button> <a class="sec" href="#rechnung/${a.id}">Rechnung${a.rechnung_nr ? " Nr. " + a.rechnung_nr : ""}</a></td></tr>`).join("")}</table>`;
  let editId = null;
  const fass = art === "event";
  const setForm = (a) => {
    editId = a ? a.id : null;
    const pr = preisAm(a?.datum || heute());
    document.getElementById("fh").textContent = a ? `Bearbeiten: ${a.name}` : "Neu";
    document.getElementById("fb").textContent = a ? "Änderungen speichern" : "Anlegen";
    document.getElementById("fc").style.display = a ? "" : "none";
    document.getElementById("d").value = a?.datum || heute();
    document.getElementById("n").value = a?.name || "";
    document.getElementById("b").value = a?.bier || 0;
    document.getElementById("a").value = a?.andere || 0;
    let fz = 0, fp = 68, ft = "";
    if (fass && a) {
      if (a.fass_anzahl) { fz = a.fass_anzahl; fp = Number(a.fass_preis); ft = a.fass_text || ""; }
      else if (Number(a.faesser)) { fz = 1; fp = Number(a.faesser); ft = "Fässer"; }
    }
    if (fass) { document.getElementById("fz").value = fz; document.getElementById("fp").value = fp; document.getElementById("ft").value = ft; }
    const extra = a ? r2(-Number(a.betrag) - ((a.bier || 0) * pr.bier + (a.andere || 0) * pr.andere + fz * fp)) : 0;
    document.getElementById("so").value = Math.abs(extra) < 0.005 ? 0 : extra;
    if (a) document.getElementById("f").scrollIntoView({ behavior: "smooth" });
  };
  document.getElementById("fc").onclick = () => setForm(null);
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const datum = document.getElementById("d").value, pr = preisAm(datum);
    const bier = Number(document.getElementById("b").value) || 0, andere = Number(document.getElementById("a").value) || 0;
    const fz = fass ? Number(document.getElementById("fz").value) || 0 : 0;
    const fp = fass ? Number(document.getElementById("fp").value) || 0 : 0;
    const so = Number(document.getElementById("so").value) || 0;
    const faesser = fz ? r2(fz * fp) : null;
    const row = { art, datum, name: document.getElementById("n").value, bier, andere, faesser,
      fass_anzahl: fz || null, fass_preis: fz ? fp : null, fass_text: fz ? (document.getElementById("ft").value || "Fass") : null,
      betrag: -r2(bier * pr.bier + andere * pr.andere + (faesser || 0) + so) };
    if (editId) await check(sb.from("abrechnungen").update(row).eq("id", editId));
    else await check(sb.from("abrechnungen").insert(row));
    abrechnungSeite(art);
  };
  main.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => setForm(liste.find((a) => a.id === Number(b.dataset.edit)))));
  main.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    const a = liste.find((x) => x.id === Number(b.dataset.del));
    if (!confirm(`„${a.name}“ vom ${dat(a.datum)} wirklich löschen?`)) return;
    await check(sb.from("abrechnungen").delete().eq("id", a.id));
    abrechnungSeite(art);
  }));
  main.querySelectorAll("[data-save]").forEach((b) => b.onclick = async () => {
    const tr = b.closest("tr"), upd = {};
    tr.querySelectorAll("[data-k]").forEach((i) => (upd[i.dataset.k] = i.value === "" ? null : i.value));
    await check(sb.from("abrechnungen").update(upd).eq("id", tr.dataset.id));
    b.textContent = "✓";
  });
}

// ---------- Rechnung für Veranstaltung / Couleurbesuch ----------
async function rechnungSeite(id) {
  id = Number(id);
  const nr = await check(sb.rpc("rechnungsnummer", { aid: id }));
  const a = await check(sb.from("abrechnungen").select("*").eq("id", id).single());
  const p = preisAm(a.datum);
  const zeilen = [];
  if (a.bier) zeilen.push(["Bier", a.bier, Number(p.bier)]);
  if (a.andere) zeilen.push(["Alkoholfrei", a.andere, Number(p.andere)]);
  if (a.fass_anzahl) zeilen.push([a.fass_text || "Fass", a.fass_anzahl, Number(a.fass_preis)]);
  else if (Number(a.faesser)) zeilen.push(["Fässer", 1, Number(a.faesser)]);
  const rest = r2(-Number(a.betrag) - zeilen.reduce((x, z) => x + z[1] * z[2], 0));
  if (Math.abs(rest) >= 0.005) zeilen.push([zeilen.length ? "Sonstiges" : a.name, 1, rest]);
  const summe = r2(zeilen.reduce((x, z) => x + z[1] * z[2], 0));
  const datum = dat(heute());
  const unterschrift = C.unterschrift || "";
  const empf = (C.rechnung_empfaenger || "").split(",").map((x) => x.trim()).filter(Boolean);
  const anlass = `${a.name}${a.datum ? " am " + dat(a.datum) : ""}`;
  const fmt = (n) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  // Mail: nur Begrüßungstext, die Rechnung kommt als PDF-Anhang
  const gruss = `Sehr geehrte Kassiere,\nanbei die Abrechnung für die ${a.name} mit Bitte um Überweisung auf die Bierkasse.\n\nMit besten bundesbrüderlichen Grüßen cfv!\n${unterschrift}`;
  const dateiname = `Rechnung_${nr}_${a.name}`.replace(/[^\wäöüÄÖÜß-]+/g, "_") + ".pdf";
  const pdfBlob = async () => {
    await ladeJsPdf();
    const doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    const L = 25, R = 185;
    let y = 30;
    doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("Rechnung Bierkasse", L, y);
    doc.setFontSize(12); doc.text(`Nr. ${nr}`, R, y - 4, { align: "right" }); doc.text(datum, R, y + 2, { align: "right" });
    y = 48; doc.setFontSize(11); doc.text("An:", L, y);
    doc.setFont("helvetica", "normal"); doc.text(["Kassier (Philisterium)", "Kassier (Aktivitas)"], L + 15, y);
    y = 68; doc.setFont("helvetica", "bold"); doc.text("Anlass:", L, y);
    doc.setFont("helvetica", "normal"); const an = doc.splitTextToSize(anlass, R - L - 18); doc.text(an, L + 18, y);
    y += 6 * an.length + 14;
    doc.setFont("helvetica", "bold"); doc.text(doc.splitTextToSize(a.name, R - L)[0], L, y); y += 4;
    const sp = [L, 105, 130, 157, R], h = 8;
    const zeile = (cells, fett) => {
      doc.setFont("helvetica", fett ? "bold" : "normal");
      for (let i = 0; i < 4; i++) {
        doc.rect(sp[i], y, sp[i + 1] - sp[i], h);
        if (cells[i] === "") continue;
        if (i === 0) doc.text(doc.splitTextToSize(String(cells[i]), sp[1] - sp[0] - 4)[0], sp[0] + 2, y + 5.5);
        else doc.text(String(cells[i]), sp[i + 1] - 2, y + 5.5, { align: "right" });
      }
      y += h;
    };
    zeile(["Art", "Anzahl", "Preis", "Gesamt"], true);
    zeilen.forEach((z) => zeile([z[0], z[1], fmt(z[2]), fmt(z[1] * z[2])]));
    zeile(["Summe", "", "", fmt(summe)], true);
    y += 18;
    doc.setFont("helvetica", "bold"); doc.text("Anmerkung:", L, y);
    doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize(`Preise pro Flasche (${fmt(Number(p.bier))} Bier / ${fmt(Number(p.andere))} alkoholfrei) bzw. pro Fass.`, R - L - 25), L + 25, y);
    y += 14; doc.text("Bitte um Überweisung von der Aktivenkasse an die Bierkasse.", L, y);
    y += 16; doc.text(["Mit bundesbrüderlichen Grüßen,", "c.f.v.!", unterschrift, "Bierkassier"], L, y, { lineHeightFactor: 1.5 });
    return doc.output("blob");
  };
  const mailto = `mailto:${empf.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(a.name)}`;
  main.innerHTML = `
    <div class="row noprint"><a href="#abrechnungen/${a.art}">← zurück</a>
      <button onclick="window.print()">Drucken / PDF</button>
      <button class="sec" id="mail">PDF + Mail</button>
      <button class="sec" id="teilen" style="display:none">PDF teilen…</button>
      <span class="muted">An: ${esc(empf.join(", ") || "keine Empfänger hinterlegt (Verwaltung)")}</span></div>
    <div id="mailhinweis" class="msg noprint" style="display:none">Das PDF <b>${esc(dateiname)}</b> liegt jetzt in deinen Downloads und die Mail ist geöffnet. Zieh das PDF in die Mail (oder Büroklammer → Downloads) und schick sie ab.</div>
    ${a.rechnung_am ? `<p class="muted noprint">Rechnung bereits verschickt am ${dat(a.rechnung_am)}.</p>` : ""}
    <div class="print rechnung">
      <div class="rkopf"><h1>Rechnung Bierkasse</h1><div class="rnr">Nr. ${nr}<br>${datum}</div></div>
      <table class="radr"><tr><td><b>An:</b></td><td>Kassier (Philisterium)<br>Kassier (Aktivitas)</td></tr></table>
      <p><b>Anlass:</b> ${esc(anlass)}</p>
      <p style="margin-top:40px"><b>${esc(a.name)}</b></p>
      <table class="rtab"><tr><th>Art</th><th class="num">Anzahl</th><th class="num">Preis</th><th class="num">Gesamt</th></tr>
        ${zeilen.map((z) => `<tr><td>${esc(z[0])}</td><td class="num">${z[1]}</td><td class="num">${fmt(z[2])}</td><td class="num">${fmt(z[1] * z[2])}</td></tr>`).join("")}
        <tr><th>Summe</th><th></th><th></th><th class="num">${fmt(summe)}</th></tr></table>
      <p style="margin-top:48px"><b>Anmerkung:</b> Preise pro Flasche (${fmt(Number(p.bier))} Bier / ${fmt(Number(p.andere))} alkoholfrei) bzw. pro Fass.</p>
      <p>Bitte um Überweisung von der <b>Aktivenkasse</b> an die <b>Bierkasse</b>.</p>
      <p style="margin-top:32px">Mit bundesbrüderlichen Grüßen,</p><p>c.f.v.!</p><p>${esc(unterschrift)}<br>Bierkassier</p>
    </div>`;
  const markiere = async () => { if (!a.rechnung_am) await sb.from("abrechnungen").update({ rechnung_am: heute() }).eq("id", id); };
  document.getElementById("mail").onclick = async () => {
    const url = URL.createObjectURL(await pdfBlob());
    const dl = document.createElement("a");
    dl.href = url; dl.download = dateiname; document.body.appendChild(dl); dl.click(); dl.remove();
    document.getElementById("mailhinweis").style.display = "";
    setTimeout(() => { location.href = mailto + "&body=" + encodeURIComponent(gruss); }, 800);
    await markiere();
  };
  // iPhone/iPad/Mac-Safari: PDF direkt über das Teilen-Menü an Mail geben
  const testDatei = new File([""], "x.pdf", { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [testDatei] })) {
    const t = document.getElementById("teilen");
    t.style.display = "";
    t.onclick = async () => {
      const datei = new File([await pdfBlob()], dateiname, { type: "application/pdf" });
      try { await navigator.clipboard.writeText(empf.join(", ")); } catch (e) {}
      try { await navigator.share({ files: [datei], title: a.name, text: gruss }); await markiere(); } catch (e) {}
    };
  }
}

let jsPdfLaden;
function ladeJsPdf() {
  if (window.jspdf) return Promise.resolve();
  return (jsPdfLaden ??= new Promise((ok, fehler) => {
    const sc = document.createElement("script");
    sc.src = "lib/jspdf.umd.min.js"; sc.onload = ok; sc.onerror = () => fehler(new Error("PDF-Bibliothek konnte nicht geladen werden"));
    document.head.appendChild(sc);
  }));
}

// ---------- Bierliste drucken ----------
async function druckSeite() {
  const monat = new Date().toISOString().slice(0, 7);
  main.innerHTML = `<h1 class="noprint">Bierliste drucken</h1>
    <div class="card noprint"><div class="row">
      <label>Monat <input type="month" id="m" value="${monat}"></label>
      <select id="art"><option value="aufhang">Strichliste zum Aufhängen (mit Kontostand)</option><option value="bericht">Monatsabrechnung (Verbrauch &amp; Einzahlungen)</option></select>
      <select id="g"><option value="">Alle Gruppen (je Seite eine)</option>${GRUPPEN.map((g) => `<option>${g}</option>`).join("")}</select>
      <button id="go">Anzeigen</button><button class="sec" onclick="window.print()">Drucken / PDF</button></div></div>
    <div id="liste"></div>`;
  const zeige = async () => {
    const [j, mo] = document.getElementById("m").value.split("-").map(Number);
    const von = `${j}-${String(mo).padStart(2, "0")}-01`, bis = new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
    const monName = new Date(j, mo - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    const gs = document.getElementById("g").value ? [document.getElementById("g").value] : GRUPPEN;
    const ms = await check(sb.from("salden").select("*").eq("aktiv", true).order("name"));
    const p = preisAm(bis);
    let html = "";
    if (document.getElementById("art").value === "aufhang") {
      html = gs.map((g) => `<div class="print pagebreak"><h1>Getränkeliste ${GRUPPEN_PL[g]} · ${monName}</h1>
        <p>Bier (auch alkoholfrei): ${eur(p.bier)} · Andere Getränke: ${eur(p.andere)} · Stand: ${dat(heute())}</p>
        <table><tr><th style="width:30%">Name</th><th class="num" style="width:12%">Kontostand</th><th>Bier</th><th>Andere Getränke</th></tr>
        ${ms.filter((m) => m.gruppe === g).map((m) => `<tr><td>${esc(anzeigeName(m))}</td><td class="num ${cls(m.saldo)}">${eur(m.saldo)}</td><td class="box"></td><td class="box"></td></tr>`).join("")}
        ${Array(4).fill('<tr><td style="height:34px"></td><td></td><td class="box"></td><td class="box"></td></tr>').join("")}</table></div>`).join("");
    } else {
      const bs = await alle(() => sb.from("buchungen").select("mitglied_id,typ,bier,andere,betrag").gte("datum", von).lte("datum", bis));
      const agg = {};
      bs.forEach((b) => { const a = (agg[b.mitglied_id] ??= { bier: 0, andere: 0, kosten: 0, ein: 0, sonst: 0 });
        if (b.typ === "striche") { a.bier += b.bier; a.andere += b.andere; a.kosten += Number(b.betrag); }
        else if (b.typ === "einzahlung") a.ein += Number(b.betrag); else a.sonst += Number(b.betrag); });
      html = gs.map((g) => { const l = ms.filter((m) => m.gruppe === g); const t = { bier: 0, andere: 0, kosten: 0, ein: 0 };
        return `<div class="print pagebreak"><h1>Bierabrechnung ${GRUPPEN_PL[g]} · ${monName}</h1>
        <table><tr><th>Name</th><th class="num">Bier</th><th class="num">Andere</th><th class="num">Verbrauch</th><th class="num">Einzahlungen</th><th class="num">Sonstiges</th><th class="num">Kontostand heute</th></tr>
        ${l.map((m) => { const a = agg[m.id] || { bier: 0, andere: 0, kosten: 0, ein: 0, sonst: 0 }; t.bier += a.bier; t.andere += a.andere; t.kosten += a.kosten; t.ein += a.ein;
          return `<tr><td>${esc(anzeigeName(m))}</td><td class="num">${a.bier || ""}</td><td class="num">${a.andere || ""}</td><td class="num">${a.kosten ? eur(a.kosten) : ""}</td><td class="num">${a.ein ? eur(a.ein) : ""}</td><td class="num">${a.sonst ? eur(a.sonst) : ""}</td><td class="num ${cls(m.saldo)}">${eur(m.saldo)}</td></tr>`; }).join("")}
        <tr><th>Summe</th><th class="num">${t.bier}</th><th class="num">${t.andere}</th><th class="num">${eur(t.kosten)}</th><th class="num">${eur(t.ein)}</th><th></th><th class="num">${eur(l.reduce((s, m) => s + Number(m.saldo), 0))}</th></tr></table></div>`; }).join("");
    }
    document.getElementById("liste").innerHTML = html;
  };
  document.getElementById("go").onclick = zeige;
  zeige();
}

// ---------- Mahnung & Zinsen ----------
function mailText(m, zinsen) {
  const z = zinsen
    ? `dein Bierkonto wurde mit ${C.zinsProzent} % Zinsen (${eur(zinsen)}) beaufschlagt. Dein Kontostand beträgt jetzt ${eur(Number(m.saldo) - zinsen)}.`
    : `dein Kontostand der Bierkasse beträgt: ${eur(m.saldo)}.\n\nIch bitte dich hiermit einzuzahlen, um deine Schulden zu begleichen. Andernfalls erfolgt gemäß der Bierlistenordnung ein Zinsaufschlag von ${C.zinsProzent} %.`;
  return `Servus ${m.biername || m.name},\n\n${z}\n\nBitte innerhalb der nächsten 7 Tage einen ausreichenden Betrag auf folgende Kontoverbindung überweisen:\n\n    ${C.kontoinhaber}\n    IBAN: ${C.iban}\n    BIC: ${C.bic}\n    ${C.bank}\n\nMit bundesbrüderlichen Grüßen`;
}

async function zinsSeite() {
  const ms = (await check(sb.from("salden").select("*").lt("saldo", 0).order("saldo"))).filter((m) => m.aktiv);
  const zins = (m) => r2(Number(m.saldo) * C.zinsProzent / 100);
  main.innerHTML = `<h1>Mahnung & Zinsen</h1>
    <div class="card"><p>${ms.length} Mitglieder mit negativem Kontostand, zusammen ${eur(ms.reduce((s, m) => s + Number(m.saldo), 0))}.</p>
    <div class="row"><button id="z">${C.zinsProzent} % Zinsen für alle ausgewählten buchen</button></div>
    <p class="muted">Die Mail-Links öffnen dein Mailprogramm mit fertigem Text. Bitte das richtige Absenderkonto wählen.</p></div>
    <table><tr><th><input type="checkbox" id="all" checked></th><th>Name</th><th class="num">Saldo</th><th class="num">Zinsen</th><th>Mail</th></tr>
    ${ms.map((m) => `<tr><td><input type="checkbox" data-id="${m.id}" checked></td><td><a href="#konto/${m.id}">${esc(anzeigeName(m))}</a></td>
      <td class="num neg">${eur(m.saldo)}</td><td class="num">${eur(zins(m))}</td>
      <td>${m.email ? `<a href="mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent("Bierschulden")}&body=${encodeURIComponent(mailText(m))}">Mahnung</a> ·
        <a href="mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent("Bierschulden - Zinsen")}&body=${encodeURIComponent(mailText(m, zins(m)))}">Zinsmail</a>` : '<span class="muted">keine E-Mail</span>'}</td></tr>`).join("")}</table>`;
  document.getElementById("all").onchange = (e) => main.querySelectorAll("[data-id]").forEach((c) => (c.checked = e.target.checked));
  document.getElementById("z").onclick = async () => {
    const ids = [...main.querySelectorAll("[data-id]:checked")].map((c) => Number(c.dataset.id));
    const rows = ms.filter((m) => ids.includes(m.id)).map((m) => ({ mitglied_id: m.id, datum: heute(), typ: "zinsen", betrag: zins(m), text: `ZINSEN ${C.zinsProzent} %` }));
    if (!rows.length || !confirm(`Zinsen für ${rows.length} Mitglieder buchen (${eur(rows.reduce((s, r) => s + r.betrag, 0))})?`)) return;
    await check(sb.from("buchungen").insert(rows));
    zinsSeite();
  };
}

// ---------- Konto-Links verteilen ----------
const linkUrl = (code) => location.origin + location.pathname + "?k=" + code;
function qrSvg(text) {
  const q = window.qrcode(0, "M"); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
}
async function linkSeite() {
  const ms = await check(sb.from("mitglieder").select("id,name,biername,gruppe,email,zugangscode,link_zuerst,link_zuletzt,link_aufrufe").eq("aktiv", true).order("name"));
  main.innerHTML = `<h1 class="noprint">Konto-Links</h1>
    <div class="card noprint"><p>Jeder Bundesbruder sieht über seinen Link nur sein eigenes Konto, ohne Anmeldung. Wer den Link hat, sieht das Konto. Deshalb nur an die Person selbst geben. Bei Verlust auf „Neuer Link“ klicken, dann ist der alte ungültig.</p>
    <div class="row"><select id="g"><option value="">Alle Gruppen</option>${GRUPPEN.map((g) => `<option>${g}</option>`).join("")}</select>
    <button class="sec" onclick="window.print()">QR-Karten drucken</button></div></div>
    <div id="liste"></div>
    <div class="card noprint"><h2>Wer hat seinen Link geöffnet?</h2><p class="muted">Gezählt ab 8.12.2026. Frühere Aufrufe sind nicht erfasst.</p><div id="aufrufe"></div></div>`;
  const zeit = (t) => new Date(t).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  const offen = ms.filter((m) => m.link_zuletzt).sort((a, b) => b.link_zuletzt.localeCompare(a.link_zuletzt));
  document.getElementById("aufrufe").innerHTML = offen.length
    ? `<p>${offen.length} von ${ms.length} haben ihren Link geöffnet.</p><table><tr><th>Name</th><th>Gruppe</th><th>Erstmals</th><th>Zuletzt</th><th class="num">Aufrufe</th></tr>
      ${offen.map((m) => `<tr><td>${esc(anzeigeName(m))}</td><td>${esc(m.gruppe)}</td><td>${zeit(m.link_zuerst)}</td><td>${zeit(m.link_zuletzt)}</td><td class="num">${m.link_aufrufe}</td></tr>`).join("")}</table>`
    : "<p>Noch niemand.</p>";
  const zeichne = () => {
    const g = document.getElementById("g").value;
    const l = ms.filter((m) => !g || m.gruppe === g);
    document.getElementById("liste").innerHTML = `<div class="qrgrid">` + l.map((m) => `
      <div class="qrcard" data-id="${m.id}">
        <div class="qr">${window.qrcode ? qrSvg(linkUrl(m.zugangscode)) : ""}</div>
        <div><b>${esc(anzeigeName(m))}</b><div class="muted">Dein Bierkonto: QR-Code scannen</div>
        <div class="row noprint" style="margin-top:6px">
          <button class="sec" data-copy="${esc(linkUrl(m.zugangscode))}">Link kopieren</button>
          ${m.email ? `<a class="sec" href="mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent("Dein Bierkonto")}&body=${encodeURIComponent("Servus " + (m.biername || m.name) + ",\n\nhier ist dein persönlicher Link zu deinem Bierkonto:\n" + linkUrl(m.zugangscode) + "\n\nBitte nicht weitergeben.\n\nMit bundesbrüderlichen Grüßen")}">Per Mail</a>` : ""}
          <button class="sec" data-neu="${m.id}">Neuer Link</button></div></div>
      </div>`).join("") + `</div>`;
    main.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "✓ kopiert"; }));
    main.querySelectorAll("[data-neu]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Neuen Link erzeugen? Der alte Link funktioniert dann nicht mehr.")) return;
      const { data, error } = await sb.rpc("neuer_zugangscode", { mid: Number(b.dataset.neu) });
      if (error) { alert(error.message); return; }
      ms.find((m) => m.id === Number(b.dataset.neu)).zugangscode = data; zeichne();
    }));
  };
  document.getElementById("g").oninput = zeichne;
  zeichne();
}

// ---------- Verwaltung (nur Bierkassier) ----------
async function verwaltungSeite() {
  const [ms, rs] = await Promise.all([check(sb.from("mitglieder").select("*").order("name")), check(sb.from("rollen").select("*").order("email"))]);
  main.innerHTML = `<h1>Verwaltung</h1>
    <div class="card"><h2>Sicherung</h2><p class="muted">Speichert alle Daten (Mitglieder, Buchungen, Abrechnungen, Preise, Meldungen, Einstellungen) als eine Datei in deinen Downloads.</p>
      <button id="sicherung">Sicherung herunterladen</button> <span id="sichinfo" class="muted"></span></div>
    <div class="card"><h2>Preise</h2><table><tr><th>Gültig ab</th><th class="num">Bier</th><th class="num">Andere</th></tr>
      ${preise.slice().reverse().map((p) => `<tr><td>${dat(p.gueltig_ab)}</td><td class="num">${eur(p.bier)}</td><td class="num">${eur(p.andere)}</td></tr>`).join("")}</table>
      <form id="pf" class="row" style="margin-top:8px"><input type="date" id="pd" required><label>Bier <input type="number" step="0.01" id="pb" required></label><label>Andere <input type="number" step="0.01" id="pa" required></label><button>Neuer Preis</button></form></div>
    <div class="card"><h2>Einstellungen</h2>
      <table>${[["rechnung_empfaenger", "Rechnungs-Empfänger (mit Komma getrennt)"], ["unterschrift", "Unterschrift auf Rechnungen"], ["kontoinhaber", "Kontoinhaber"], ["iban", "IBAN"], ["bic", "BIC"], ["bank", "Bank"]]
        .map(([k, t]) => `<tr><td>${t}</td><td><input data-e="${k}" value="${esc(C[k])}" style="width:100%"></td></tr>`).join("")}</table>
      <button id="es" style="margin-top:8px">Einstellungen speichern</button></div>
    <div class="card"><h2>Rollen</h2><p class="muted">Wer sich einmal angemeldet hat, erscheint hier. „kassier“ darf buchen, „admin“ zusätzlich Preise und Rollen ändern.</p>
      <table>${rs.map((r) => `<tr><td>${esc(r.email)}</td><td><select data-u="${r.user_id}">${["mitglied", "kassier", "admin"].map((x) => `<option ${x === r.rolle ? "selected" : ""}>${x}</option>`).join("")}</select></td></tr>`).join("")}</table></div>
    <div class="card"><h2>Mitglieder</h2>
      <form id="mf" class="row"><input id="mn" placeholder="Nachname, Vorname" required><input id="mb" placeholder="Biername"><input id="me" type="email" placeholder="E-Mail"><select id="mg">${GRUPPEN.map((g) => `<option>${g}</option>`).join("")}</select><button>Hinzufügen</button></form>
      <table><tr><th>Name</th><th>Biername</th><th>E-Mail</th><th>Gruppe</th><th>Aktiv</th><th></th></tr>
      ${ms.map((m) => `<tr data-id="${m.id}"><td><input data-k="name" value="${esc(m.name)}"></td><td><input data-k="biername" value="${esc(m.biername)}"></td><td><input data-k="email" value="${esc(m.email)}"></td>
        <td><select data-k="gruppe">${GRUPPEN.map((g) => `<option ${g === m.gruppe ? "selected" : ""}>${g}</option>`).join("")}</select></td>
        <td><input type="checkbox" data-k="aktiv" ${m.aktiv ? "checked" : ""}></td><td><button class="sec" data-save>Speichern</button></td></tr>`).join("")}</table></div>`;
  document.getElementById("pf").onsubmit = async (e) => { e.preventDefault();
    await check(sb.from("preise").insert({ gueltig_ab: document.getElementById("pd").value, bier: Number(document.getElementById("pb").value), andere: Number(document.getElementById("pa").value) }));
    location.reload(); };
  document.getElementById("es").onclick = async () => {
    const rows = [...main.querySelectorAll("[data-e]")].map((i) => ({ schluessel: i.dataset.e, wert: i.value.trim() }));
    await check(sb.from("einstellungen").upsert(rows));
    rows.forEach((r) => (C[r.schluessel] = r.wert));
    document.getElementById("es").textContent = "✓ gespeichert";
  };
  main.querySelectorAll("[data-u]").forEach((s) => (s.onchange = async () => { await check(sb.from("rollen").update({ rolle: s.value }).eq("user_id", s.dataset.u)); }));
  document.getElementById("mf").onsubmit = async (e) => { e.preventDefault();
    await check(sb.from("mitglieder").insert({ name: document.getElementById("mn").value, biername: document.getElementById("mb").value || null, email: document.getElementById("me").value.toLowerCase() || null, gruppe: document.getElementById("mg").value }));
    verwaltungSeite(); };
  main.querySelectorAll("[data-save]").forEach((b) => (b.onclick = async () => {
    const tr = b.closest("tr"), upd = {};
    tr.querySelectorAll("[data-k]").forEach((i) => (upd[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value || null));
    if (upd.email) upd.email = upd.email.toLowerCase();
    await check(sb.from("mitglieder").update(upd).eq("id", tr.dataset.id));
    b.textContent = "✓";
  }));
  document.getElementById("sicherung").onclick = async () => {
    const info = document.getElementById("sichinfo");
    info.textContent = "lädt …";
    const tabellen = ["mitglieder", "buchungen", "abrechnungen", "preise", "einstellungen", "meldungen", "rollen"];
    const daten = { erstellt: new Date().toISOString(), version: 1 };
    const schluessel = { einstellungen: "schluessel", rollen: "user_id", preise: "gueltig_ab" };
    for (const t of tabellen) daten[t] = await alle(() => sb.from(t).select("*").order(schluessel[t] || "id"));
    const blob = new Blob([JSON.stringify(daten, null, 1)], { type: "application/json" });
    const dl = document.createElement("a");
    dl.href = URL.createObjectURL(blob); dl.download = `bierkasse-sicherung-${heute()}.json`;
    document.body.appendChild(dl); dl.click(); dl.remove();
    info.textContent = `gespeichert: ${tabellen.map((t) => `${daten[t].length} ${t}`).join(", ")}`;
  };
}

start();
