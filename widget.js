// VOETBALBOEKJE: widget en meldingen voor je iPhone, voor in de gratis app Scriptable.
// Geef dit script in Scriptable precies deze naam: Voetbalboekje
// Je hoeft hier niets te wijzigen. Je favorieten stuur je door vanuit het Voetbalboekje, bij Meer.
// Alles blijft op je iPhone. Het script haalt enkel de kalender op bij Voetbal Vlaanderen.

const BOND = "https://www.voetbalvlaanderen.be/graphql";
const LOGO = "https://belgianfootball.s3.eu-central-1.amazonaws.com/s3fs-public/rbfa/img/logos/clubs/";
const fm = FileManager.local(), map = fm.documentsDirectory();
const KEUZE = fm.joinPath(map, "voetbalboekje-keuze.json"), STAND = fm.joinPath(map, "voetbalboekje-stand.json");
const VELDEN = "id startTime homeTeam{id name clubId logo} awayTeam{id name clubId logo} outcome{homeTeamGoals awayTeamGoals} series{id name} showScore state ageGroup";
const STATUS = {postponed: "Uitgesteld", cancelled: "Afgelast", canceled: "Afgelast", stopped: "Gestaakt", forfeitByOneTeam: "Forfait", forfeitByBothTeams: "Forfait"};
const UUR = 36e5, MAX_MELDINGEN = 40;

/* ---------- Kleine hulpjes ---------- */
const lees = p => { try { return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : null; } catch (x) { return null; } };
const schrijf = (p, v) => fm.writeString(p, JSON.stringify(v));
const twee = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;
const plus = (s, n) => { const [j, m, d] = s.split("-").map(Number); return iso(new Date(j, m - 1, d + n)); };
const moment = (d, u) => { const [j, m, g] = d.split("-").map(Number), [h, i] = (u || "00:00").split(":").map(Number); return new Date(j, m - 1, g, h, i); };
const DAGEN = ["zo", "ma", "di", "wo", "do", "vr", "za"], MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const kortDag = d => { const x = moment(d); return `${DAGEN[x.getDay()]} ${x.getDate()} ${MAANDEN[x.getMonth()]}`; };
const opMoment = (a, b) => (a.d + a.u).localeCompare(b.d + b.u);

/* ---------- Kalender ophalen ---------- */
async function bond(query, variables) {
  const r = new Request(BOND);
  r.method = "POST"; r.timeoutInterval = 15;
  r.headers = {"Content-Type": "application/json"};
  r.body = JSON.stringify({query, variables});
  const j = JSON.parse(await r.loadString());
  if (!j.data) throw new Error("Geen antwoord van de bond");
  return j.data;
}
function leesMatchen(l) {
  return (l || []).filter(m => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(m.startTime || "")).map(m => {
    const o = m.outcome || {}, toon = m.showScore === true && Number.isInteger(o.homeTeamGoals) && Number.isInteger(o.awayTeamGoals);
    const kant = t => ({id: String(t && t.id || ""), n: String(t && t.name || "Nog niet bekend"), c: String(t && t.clubId || ""), logo: t && String(t.logo || "").startsWith(LOGO) ? t.logo : ""});
    return {id: String(m.id), d: m.startTime.slice(0, 10), u: m.startTime.slice(11, 16), h: kant(m.homeTeam), a: kant(m.awayTeam), st: STATUS[m.state] || "", live: m.state === "live",
      hg: toon ? o.homeTeamGoals : null, ag: toon ? o.awayTeamGoals : null, ri: String(m.series && m.series.id || ""), cat: (/\bU\d+/.exec(m.ageGroup || "") || ["Volwassenen"])[0]};
  });
}
/* De bond geeft een leeg antwoord als de vraag te groot is: dan vragen we twee kleinere stukken */
async function periode(haal, a, b, diep) {
  try { return await haal(a, b); }
  catch (x) {
    if (a >= b || diep > 3) throw x;
    const half = plus(a, Math.floor((moment(b) - moment(a)) / 864e5 / 2));
    return [...await periode(haal, a, half, diep + 1), ...await periode(haal, plus(half, 1), b, diep + 1)];
  }
}
async function haalAlles(k) {
  const van = plus(iso(new Date()), -8), tot = plus(iso(new Date()), 21), uit = new Map(), sl = s => s.split("-").join("/");
  const neem = l => l.filter(m => m.d >= van && m.d <= tot).forEach(m => uit.set(m.id, m));
  for (const c of k.clubs) neem(await periode(async (a, b) => leesMatchen((await bond(`query($c:ID!,$a:String!,$b:String!){clubMatchesAssignations(clubId:$c,language:nl,startDate:$a,endDate:$b,hasLocation:false){${VELDEN}}}`, {c, a: sl(a), b: sl(plus(b, 1))})).clubMatchesAssignations), van, tot, 0));
  for (const s of k.reeksen) neem(await periode(async (a, b) => leesMatchen((await bond(`query($s:ID!,$a:String!,$b:String!){seriesCalendar(seriesId:$s,startDate:$a,endDate:$b,language:nl){${VELDEN}}}`, {s, a: sl(a), b: sl(plus(b, 1))})).seriesCalendar).map(m => ({...m, ri: m.ri || s})), van, tot, 0));
  for (const t of new Set([...k.teams, ...k.los.map(x => x.team)])) neem(leesMatchen((await bond(`query($t:ID!){teamCalendar(teamId:$t,language:nl,sortByDate:asc){${VELDEN}}}`, {t})).teamCalendar));
  return [...uit.values()].filter(m => volgt(k, m)).sort(opMoment);
}
/* Zelfde regels als in de app: sterren, uitgezette wedstrijden en gekozen leeftijden */
const isLos = (k, m) => k.los.some(x => x.id === m.id), isTeam = (k, m) => k.teams.includes(m.h.id) || k.teams.includes(m.a.id);
const volgt = (k, m) => isLos(k, m) || !k.uit.includes(m.id) && (isTeam(k, m) || [m.h, m.a].some(t => k.clubs.includes(t.c) && !(k.weg || []).includes(t.id)) || k.reeksen.includes(m.ri)) && (!k.leeftijd.length || k.leeftijd.includes(m.cat));
const wilMelding = (k, m) => k.meld.wie === "alles" || !!m.eigen || isLos(k, m) || isTeam(k, m);

/* ---------- Het weekend van je club: vrijdag tot en met zondag ---------- */
const vrijdagVan = d => plus(d, -((moment(d).getDay() + 2) % 7));              // de vrijdag op of voor deze dag
const inWeekend = d => [0, 5, 6].includes(moment(d).getDay());
const vanClub = (c, l) => l.filter(m => m.h && inWeekend(m.d) && (m.h.c === c.id || m.a.c === c.id));
const matchen = n => `${n} ${n === 1 ? "match" : "matchen"}`;
function thuisUit(c, l) { const t = l.filter(m => m.h.c === c.id).length; return t === l.length ? "thuis" : !t ? "uit" : `${t} thuis en ${l.length - t} uit`; }
function balans(c, l) {
  const b = {n: 0, w: 0, g: 0, v: 0, vo: 0, te: 0};
  for (const m of l) {
    const thuis = m.h.c === c.id; if (m.hg === null || m.live || thuis && m.a.c === c.id) continue;
    const wij = thuis ? m.hg : m.ag, zij = thuis ? m.ag : m.hg; b.n++; b.vo += wij; b.te += zij; b[wij > zij ? "w" : wij < zij ? "v" : "g"]++;
  }
  return b;
}
function weekends(c, l) {
  const nu = iso(new Date()), x = vanClub(c, l), straks = x.filter(m => m.hg === null && !m.st && m.d >= nu), af = x.filter(m => m.hg !== null && !m.live), zelfde = (y, d) => y.filter(m => vrijdagVan(m.d) === vrijdagVan(d));
  return {straks: straks.length ? zelfde(straks, straks[0].d) : [], af: af.length ? zelfde(af, af[af.length - 1].d) : []};
}
/* Vrijdag om 17 uur: wat staat er dit weekend op het programma? Staat vooraf klaar, zoals de andere herinneringen. */
function clubVooraf(k, l, nu) {
  const uit = [];
  for (const c of k.meld.club ? k.clubinfo : []) {
    const per = new Map(); for (const m of vanClub(c, l)) if (!m.st && m.hg === null) { const v = vrijdagVan(m.d); per.set(v, [...(per.get(v) || []), m]); }
    for (const [v, x] of per) {
      const om = moment(v, "17:00"); if (om <= nu) continue;
      const t = x.filter(m => m.h.c === c.id)[0];
      uit.push({id: `club-${c.id}-${v}`, om, titel: `Dit weekend: ${c.n}`, tekst: `${matchen(x.length)}, ${thuisUit(c, x)}` + (t ? `\nEerste thuismatch ${kortDag(t.d)} om ${t.u}: ${wat(t)}` : "")});
    }
  }
  return uit;
}
/* Vanaf zondag 20 uur tot dinsdagavond: hoe deed de club het? Eén keer per weekend, zodra de widget ververst. */
function clubAchteraf(k, l, gedaan, nu) {
  const uit = [], v = vrijdagVan(iso(nu)), van = moment(plus(v, 2), "20:00"), tot = moment(plus(v, 4), "22:00"); if (!k.meld.club || nu < van || nu > tot) return uit;
  for (const c of k.clubinfo) {
    const id = `rapport-${c.id}-${v}`, b = balans(c, vanClub(c, l).filter(m => vrijdagVan(m.d) === v)); if (gedaan.includes(id) || !b.n) continue;
    uit.push({id, soort: "club", titel: `Weekend van ${c.n}`, tekst: `${b.w} gewonnen, ${b.g} gelijk, ${b.v} verloren\nDoelpunten ${b.vo} - ${b.te}`});
  }
  return uit;
}

/* ---------- Meldingen ---------- */
const wat = m => m.eigen ? m.eigen : `${m.h.n} - ${m.a.n}`;
function melding(id, titel, tekst, wanneer) {
  const n = new Notification();
  n.identifier = "voetbalboekje-" + id; n.threadIdentifier = "voetbalboekje"; n.title = titel; n.body = tekst; n.sound = "default";
  n.openURL = URLScheme.forRunningScript();
  if (wanneer) n.setTriggerDate(wanneer);
  return n.schedule();
}
/* Herinneringen staan vooraf klaar op je iPhone: ze komen ook zonder internet en als alles dicht is */
function herinneringen(k, l, nu) {
  const uit = [], komend = l.filter(m => !m.st && m.hg === null && !m.live && wilMelding(k, m)), dagen = new Map();
  for (const m of komend) dagen.set(m.d, [...(dagen.get(m.d) || []), m]);
  if (k.meld.avond) for (const [d, x] of dagen) {
    const om = moment(plus(d, -1), "18:00"); if (om <= nu) continue;
    uit.push({id: "avond-" + d, om, titel: x.length === 1 ? "Morgen voetbal" : `Morgen ${x.length} wedstrijden`, tekst: x.slice(0, 5).map(m => `${m.samen ? `Samenkomst ${m.samen}, ` : ""}${m.u || "Uur nog niet bekend"}: ${wat(m)}`).join("\n") + (x.length > 5 ? `\nen nog ${x.length - 5}` : "")});
  }
  if (k.meld.kort) for (const m of komend) {
    const start = m.samen || m.u; if (!start) continue;
    const om = new Date(moment(m.d, start) - 2 * UUR); if (om <= nu) continue;
    uit.push({id: "kort-" + m.id, om, titel: m.samen ? `Samenkomst om ${m.samen}` : `Straks om ${m.u}`, tekst: wat(m) + (m.plaats ? `\n${m.plaats}` : "")});
  }
  return [...uit, ...clubVooraf(k, l, nu)].sort((a, b) => a.om - b.om).slice(0, MAX_MELDINGEN);
}
async function zetHerinneringen(k, l) {
  const oud = (await Notification.allPending()).map(n => n.identifier).filter(i => /^voetbalboekje-(avond|kort|club)-/.test(i));
  if (oud.length) await Notification.removePending(oud);
  const nieuw = herinneringen(k, l, new Date());
  for (const x of nieuw) await melding(x.id, x.titel, x.tekst, x.om);
  return nieuw.length;
}
/* Wat is er veranderd sinds de vorige keer? Een match die we nog niet kenden, geeft geen melding. */
function veranderd(k, oud, l) {
  const was = new Map(oud.map(m => [m.id, m])), uit = [], nu = iso(new Date());
  for (const m of l) {
    const o = was.get(m.id); if (!o || !wilMelding(k, m)) continue;
    if (k.meld.uitslag && m.hg !== null && !m.live && (o.hg === null || o.live)) uit.push({id: "uitslag-" + m.id, soort: "uitslag", titel: "Uitslag", tekst: `${m.h.n} ${m.hg} - ${m.ag} ${m.a.n}`});
    if (!k.meld.wijzig || m.d < nu && o.d < nu) continue;
    if (m.st && m.st !== o.st) uit.push({id: "status-" + m.id, soort: "wijzig", titel: m.st, tekst: `${wat(m)}, ${kortDag(m.d)}`});
    else if (!m.st && (m.d !== o.d || m.u !== o.u)) uit.push({id: "moment-" + m.id, soort: "wijzig", titel: "Wedstrijd verplaatst", tekst: `${wat(m)}\nNu ${kortDag(m.d)} om ${m.u}, was ${kortDag(o.d)} om ${o.u}`});
  }
  return uit;
}
async function meldVeranderd(l) {
  const uitslagen = l.filter(x => x.soort === "uitslag"), rest = l.filter(x => x.soort !== "uitslag");
  if (uitslagen.length > 3) await melding("uitslagen-" + Date.now(), `${uitslagen.length} nieuwe uitslagen`, uitslagen.slice(0, 6).map(x => x.tekst).join("\n"));
  else for (const x of uitslagen) await melding(x.id, x.titel, x.tekst);
  for (const x of rest.slice(0, 6)) await melding(x.id, x.titel, x.tekst);
}

/* ---------- Bijwerken ---------- */
async function werkBij(k, dwing) {
  const oud = lees(STAND);
  if (!dwing && oud && oud.k === k.t && Date.now() - oud.t < 9 * 6e4) return {...oud, fout: false};      // de bond niet nodeloos belasten
  let l, fout = false;
  try { l = await haalAlles(k); }
  catch (x) { console.warn(String(x)); fout = true; l = oud ? oud.l : []; }
  if (!fout) {
    const gedaan = oud && oud.rap || [], rapport = clubAchteraf(k, l, gedaan, new Date()), nieuws = [...(oud ? veranderd(k, oud.l, l) : []), ...rapport];
    schrijf(STAND, {t: Date.now(), k: k.t, l, rap: [...gedaan, ...rapport.map(x => x.id)].slice(-12)});                     // eerst bewaren: zo komt een melding nooit twee keer
    try { await meldVeranderd(nieuws); } catch (x) { console.warn(String(x)); }
  }
  let aantal = 0;
  try { aantal = await zetHerinneringen(k, [...l, ...k.events]); } catch (x) { console.warn(String(x)); }
  return {t: fout && oud ? oud.t : Date.now(), l, fout, aantal};
}

/* ---------- Widget tekenen ---------- */
const INKT = Color.dynamic(new Color("#1d2126"), new Color("#f2f4f7")), ZACHT = Color.dynamic(new Color("#5d6470"), new Color("#a9b0bb")), VLAK = Color.dynamic(new Color("#ffffff"), new Color("#1a1d22"));
async function embleem(url) {
  if (!url) return null;
  const p = fm.joinPath(fm.cacheDirectory(), "vb-" + url.split("/").pop().replace(/[^\w.]/g, "_"));
  try {
    if (fm.fileExists(p)) return fm.readImage(p);
    const r = new Request(url); r.timeoutInterval = 8;
    const b = await r.loadImage(); fm.writeImage(p, b); return b;
  } catch (x) { return null; }
}
function tekst(s, t, font, kleur, lijnen) { const x = s.addText(t); x.font = font; x.textColor = kleur; x.lineLimit = lijnen || 1; x.minimumScaleFactor = 0.75; return x; }
function beeld(s, b, n) {
  if (!b) { const x = s.addImage(SFSymbol.named("soccerball").image); x.imageSize = new Size(n, n); x.tintColor = ZACHT; return; }
  const v = s.addStack(); v.size = new Size(n, n); v.backgroundColor = Color.white(); v.cornerRadius = n / 5; v.centerAlignContent();
  const x = v.addImage(b); x.imageSize = new Size(n - 4, n - 4); x.applyFittingContentMode();
}
function kop(w, k, t) {
  const s = w.addStack(); s.backgroundColor = new Color(k.kleur.vlak); s.setPadding(7, 14, 7, 14); s.centerAlignContent();
  tekst(s, t, Font.boldSystemFont(12), new Color(k.kleur.tekst)); s.addSpacer(); return s;
}
const wanneer = m => `${kortDag(m.d)}${m.u ? ` ${m.u}` : ""}`;
const score = m => m.hg !== null ? `${m.hg} - ${m.ag}` : m.st || m.u || "-";
async function rij(s, m) {
  const r = s.addStack(); r.centerAlignContent(); r.spacing = 8;
  beeld(r, m.eigen ? null : await embleem(m.h.logo), 18);
  if (!m.eigen) beeld(r, await embleem(m.a.logo), 18);
  const v = r.addStack(); v.layoutVertically();
  tekst(v, wat(m), Font.semiboldSystemFont(12), INKT);
  tekst(v, m.hg !== null || m.st ? kortDag(m.d) : wanneer(m), Font.systemFont(10), ZACHT);
  r.addSpacer();
  if (m.hg !== null || m.st) tekst(r, score(m), Font.boldSystemFont(12), INKT);
}
async function groot(s, m, breed) {
  if (m.eigen) { tekst(s, m.eigen, Font.boldSystemFont(breed ? 16 : 14), INKT, 2); s.addSpacer(3); tekst(s, wanneer(m), Font.semiboldSystemFont(12), INKT); if (m.plaats) tekst(s, m.plaats, Font.systemFont(11), ZACHT, breed ? 1 : 2); return; }
  for (const t of [m.h, m.a]) {
    const r = s.addStack(); r.centerAlignContent(); r.spacing = 8; beeld(r, await embleem(t.logo), breed ? 24 : 22);
    tekst(r, t.n, Font.semiboldSystemFont(breed ? 14 : 12), INKT, breed ? 1 : 2); r.addSpacer();
    if (m.hg !== null) tekst(r, String(t === m.h ? m.hg : m.ag), Font.boldSystemFont(15), INKT);
    s.addSpacer(4);
  }
  tekst(s, m.live ? "Nu bezig" : wanneer(m), Font.boldSystemFont(12), INKT);
}
/* Een match telt als "volgende" tot twee uur na het startuur */
const kies = (k, l) => {
  const nu = Date.now(), alle = [...l, ...k.events].sort(opMoment);
  return {komend: alle.filter(m => m.live || !m.st && m.hg === null && (m.u ? +moment(m.d, m.u) + 2 * UUR > nu : m.d >= iso(new Date()))), uitslagen: alle.filter(m => m.hg !== null && !m.live).reverse()};
};
/* Regel onderaan de grote widget. Een tik opent de website van de club. */
async function clubRij(s, c, l) {
  const {straks, af} = weekends(c, l), b = balans(c, af), r = s.addStack(); r.centerAlignContent(); r.spacing = 8; if (c.web) r.url = c.web;
  beeld(r, await embleem(clubLogo(c, l)), 18);
  const v = r.addStack(); v.layoutVertically();
  tekst(v, c.n, Font.semiboldSystemFont(12), INKT);
  tekst(v, [straks.length ? `Vanaf ${kortDag(straks[0].d)}: ${matchen(straks.length)}` : "", b.n ? `Laatst: ${b.w}W ${b.g}G ${b.v}V` : ""].filter(Boolean).join(". ") || "Geen matchen gepland", Font.systemFont(10), ZACHT);
  r.addSpacer();
}
const clubLogo = (c, l) => { const m = l.find(x => x.h && (x.h.c === c.id && x.h.logo || x.a.c === c.id && x.a.logo)); return !m ? "" : m.h.c === c.id ? m.h.logo : m.a.logo; };
/* Widget over één club: typ bij Parameter "club", of "club 2" voor je tweede club */
async function clubWidget(w, k, stand, soort, c) {
  const {straks, af} = weekends(c, stand.l), b = balans(c, af), klein = soort === "small"; if (c.web) w.url = c.web;
  kop(w, k, c.n);
  const s = w.addStack(); s.layoutVertically(); s.setPadding(9, 14, 9, 14);
  const deel = (t, x, sub) => { tekst(s, t, Font.systemFont(11), ZACHT); tekst(s, x, Font.boldSystemFont(klein ? 13 : 15), INKT, 2); if (sub) tekst(s, sub, Font.systemFont(11), ZACHT); };
  if (straks.length) deel(`Weekend van ${kortDag(straks[0].d)}`, `${matchen(straks.length)}, ${thuisUit(c, straks)}`); else tekst(s, stand.fout ? "Ophalen is niet gelukt" : "Geen match gepland in de volgende drie weekends", Font.systemFont(12), ZACHT, 3);
  if (b.n) { s.addSpacer(klein ? 5 : 7); deel("Laatste weekend", klein ? `${b.w}W ${b.g}G ${b.v}V` : `${b.w} gewonnen, ${b.g} gelijk, ${b.v} verloren`, `Doelpunten ${b.vo} - ${b.te}`); }
  if (soort === "large") { for (const m of straks.slice(0, 5)) { s.addSpacer(8); await rij(s, m); } }
  w.addSpacer();
  return w;
}
async function maakWidget(k, stand, soort, keuze) {
  const w = new ListWidget(); w.url = URLScheme.forRunningScript();
  const {komend, uitslagen} = k ? kies(k, stand.l) : {komend: [], uitslagen: []}, m = komend[0];
  const bezig = m && Math.abs(moment(m.d, m.u) - Date.now()) < 2 * UUR;
  w.refreshAfterDate = new Date(Date.now() + (bezig ? 10 : 45) * 6e4);
  if (String(soort).startsWith("accessory")) {                    // toegangsscherm
    const t = !k ? "Open Voetbalboekje" : !m ? "Geen match gepland" : wat(m);
    if (soort === "accessoryInline") w.addText(m ? `${wanneer(m)} ${m.eigen || (k.clubs.includes(m.h.c) || k.teams.includes(m.h.id) ? m.a.n : m.h.n)}` : t);
    else if (soort === "accessoryCircular") { w.addAccessoryWidgetBackground = true; const a = w.addText(m ? kortDag(m.d).split(" ").slice(0, 2).join(" ") : "-"), b = w.addText(m ? m.u : ""); for (const x of [a, b]) { x.font = Font.boldSystemFont(12); x.centerAlignText(); x.minimumScaleFactor = 0.6; } }
    else { if (m) w.addText(wanneer(m)).font = Font.boldSystemFont(13); const x = w.addText(t); x.font = Font.systemFont(13); x.lineLimit = 2; x.minimumScaleFactor = 0.8; }
    return w;
  }
  w.backgroundColor = VLAK; w.setPadding(0, 0, 0, 0);
  if (!k) { w.setPadding(14, 14, 14, 14); tekst(w, "Voetbalboekje", Font.boldSystemFont(14), INKT); w.addSpacer(4); tekst(w, "Stuur eerst je favorieten door: open het Voetbalboekje en ga naar Meer.", Font.systemFont(12), ZACHT, 5); return w; }
  const nr = /^\s*club\s*(\d?)\s*$/i.exec(keuze || ""), club = nr && k.clubinfo[(+nr[1] || 1) - 1];
  if (club) return clubWidget(w, k, stand, soort, club);
  kop(w, k, m && m.live ? "Bezig" : m ? "Volgende wedstrijd" : "Voetbalboekje");
  const s = w.addStack(); s.layoutVertically(); s.setPadding(9, 14, 9, 14);
  if (m) await groot(s, m, soort !== "small"); else tekst(s, stand.fout ? "Ophalen is niet gelukt" : "Geen wedstrijd gepland", Font.systemFont(13), ZACHT, 3);
  if (soort === "medium") { const v = komend[1] || uitslagen[0]; if (v) { s.addSpacer(7); await rij(s, v); } }
  if (soort === "large") {
    const c = k.clubinfo[0];
    for (const x of komend.slice(1, c ? 3 : 4)) { s.addSpacer(8); await rij(s, x); }
    if (uitslagen.length) { s.addSpacer(10); tekst(s, "Laatste uitslagen", Font.boldSystemFont(11), ZACHT); for (const x of uitslagen.slice(0, c ? 1 : 2)) { s.addSpacer(6); await rij(s, x); } }
    if (c) { s.addSpacer(10); tekst(s, "Je club", Font.boldSystemFont(11), ZACHT); s.addSpacer(6); await clubRij(s, c, stand.l); }
  }
  w.addSpacer();
  return w;
}

/* ---------- Favorieten uit de app ontvangen ---------- */
function leesKeuze(t) {
  const x = JSON.parse(t), rij = (v, f) => (Array.isArray(v) ? v : []).filter(f), nr = v => /^\d{1,12}$/.test(v), kleur = (v, s) => /^#[0-9a-f]{6}$/i.test(v) ? v : s, s = v => typeof v === "string" ? v.slice(0, 160) : "";
  const g = x.meld || {}, c = x.kleur || {};
  const web = v => /^https?:\/\/[^\s"<>]+$/i.test(v) ? v.slice(0, 300) : "";
  return {t: Date.now(), clubs: rij(x.clubs, nr), clubinfo: rij(x.clubinfo, c => c && nr(c.id)).slice(0, 3).map(c => ({id: c.id, n: s(c.n) || "Je club", web: web(c.web)})), teams: rij(x.teams, nr), reeksen: rij(x.reeksen, v => /^[A-Z]+_\d+$/.test(v)), uit: rij(x.uit, nr), weg: rij(x.weg, nr), leeftijd: rij(x.leeftijd, v => typeof v === "string"),
    los: rij(x.los, v => v && nr(v.id) && nr(v.team)).map(v => ({id: v.id, team: v.team})),
    events: rij(x.events, e => e && /^\d{4}-\d\d-\d\d$/.test(e.d)).map((e, i) => ({id: "eigen" + (s(e.id) || i), d: e.d, u: /^\d\d:\d\d$/.test(e.u) ? e.u : "", samen: /^\d\d:\d\d$/.test(e.s) ? e.s : "", eigen: s(e.t), plaats: s(e.p), hg: null, ag: null, st: "", live: false})),
    kleur: {vlak: kleur(c.vlak, "#0c7a45"), tekst: kleur(c.tekst, "#ffffff")}, meld: {avond: !!g.avond, kort: !!g.kort, uitslag: !!g.uitslag, wijzig: !!g.wijzig, club: !!g.club, wie: g.wie === "alles" ? "alles" : "ploegen"}};
}
async function zeg(titel, t) { const a = new Alert(); a.title = titel; a.message = t; a.addCancelAction("Oké"); await a.present(); }

async function start() {
  const door = !config.runsInWidget && args.queryParameters && args.queryParameters.gegevens;
  if (door) {
    try { schrijf(KEUZE, leesKeuze(door)); }
    catch (x) { return zeg("Dat is niet gelukt", "Stuur je favorieten opnieuw door vanuit het Voetbalboekje."); }
  }
  const k = lees(KEUZE); if (k && !k.clubinfo) k.clubinfo = [];      // bewaard met een ouder script
  if (config.runsInWidget) {
    const w = await maakWidget(k, k ? await werkBij(k) : null, config.widgetFamily || "small", args.widgetParameter);
    return Script.setWidget(w);
  }
  if (!k) return zeg("Bijna klaar", "Open nu het Voetbalboekje, ga naar Meer, Widget en meldingen, en tik op Favorieten doorsturen.");
  const stand = await werkBij(k, true), m = k.meld, aan = m.avond || m.kort || m.uitslag || m.wijzig || m.club;
  if (door) {
    if (aan) try { await melding("proef", "Voetbalboekje", "Je meldingen staan aan.", new Date(Date.now() + 5000)); } catch (x) { console.warn(String(x)); }
    await zeg("Je favorieten zijn binnen", stand.fout ? "De kalender ophalen lukte nu niet. De widget probeert het straks opnieuw." : `${kies(k, stand.l).komend.length} wedstrijden in de volgende drie weken.${aan ? ` ${stand.aantal === 1 ? "1 herinnering staat" : `${stand.aantal} herinneringen staan`} klaar. Over enkele seconden krijg je een proefmelding.` : ""}`);
  }
  await (await maakWidget(k, stand, "large")).presentLarge();
}
await start();
Script.complete();
