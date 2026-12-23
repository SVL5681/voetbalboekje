/* Maakt competities.js opnieuw aan uit de zoekfunctie van Voetbal Vlaanderen / KBVB. Eén keer per seizoenshelft volstaat.
   Gebruik: node maak-competities.js            (haalt alles op, ongeveer 50 vragen)
            node maak-competities.js lijst.json (gebruikt een bewaarde lijst van [id, naam]) */
const fs = require("fs");
const PROV = [["Antwerpen", /antw|\bANT\b|^BvA/i], ["Limburg", /limb|^BvL/i], ["Oost-Vlaanderen", /ovl|^BvO/i], ["Vlaams-Brabant", /brab|^BvB|\bBAL\b/i], ["West-Vlaanderen", /wvl/i]];
const BONDEN = {Nationale:"Nationaal", FFA:"Wallonië en Brussel (FFA)", "Brabant Wallon/Bruxelles":"Waals-Brabant en Brussel", Hainaut:"Henegouwen", Liege:"Luik", Luxembourg:"Luxemburg", Namur:"Namen"};
const ORDE = ["Nationaal", "Vlaanderen", ...PROV.map(p => p[0]), "Jeugd", ...Object.values(BONDEN).slice(1)];
function plaats(bond, n){                        // geeft [groep, deel, onderdeel]
  const u = /U ?(\d{1,2})\b/.exec(n) || /^\d?-(\d\d) Interprov/.exec(n) || /^(?:U)?(\d{1,2})[A-Z]?\b.*IP/.exec(n) || /\((?:W?U)?(\d{1,2})[A-Z]/.exec(n), leeftijd = u && +u[1] >= 5 && +u[1] <= 23 ? "U" + u[1] : "";
  if (bond === "Voetbal Vlaanderen" && leeftijd) {
    const helft = /^2?-/.test(n) ? "vanaf januari" : "tot december", niveau = /meisjes/i.test(n) ? "Meisjes" : /interprov/i.test(n) ? "Interprovinciaal" : /provin/i.test(n) ? "Provinciaal" : "Gewestelijk";
    return ["Jeugd", leeftijd, `${niveau}, ${helft}`];
  }
  const groep = BONDEN[bond] || PROV.find(p => p[1].test(n))?.[0] || "Vlaanderen";
  if (leeftijd) return [groep, leeftijd, ""];
  return [groep, /g-voetbal/i.test(n) ? "G-voetbal" : /recr|v[eé]t[eé]ran|a-side|wandel|corpo/i.test(n) ? "Recreatief en veteranen" : /beker|^bek |^b ?v ?[a-z]|cup|coupe|poule/i.test(n) ? "Bekers" : /r[eé]serv|\bres\b|\bres\./i.test(n) ? "Reserven" : /vrouw|women|dames|filles/i.test(n) ? "Vrouwen" : "Eerste elftallen", ""];
}
(async () => {
  let ruw;
  if (process.argv[2]) ruw = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  else {
    const m = new Map(), q = 'query($f:SearchFilter!,$o:Int){search(first:100,offset:$o,filter:$f,language:nl,channel:voetbalvlaanderen,location:""){results{... on SeriesSearchResult{id seriesName}}}}';
    for (let o = 0; o < 9000; o += 100) {
      const r = await fetch("https://www.voetbalvlaanderen.be/graphql", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({query:q, variables:{f:{query:"Voetbal", type:"competition"}, o}})});
      const l = (await r.json()).data?.search?.results; if (!l) throw new Error("Geen antwoord bij " + o); if (!l.length) break;
      l.forEach(x => m.set(x.id, x.seriesName));
    }
    ruw = [...m];
  }
  const boom = new Map(ORDE.map(g => [g, new Map()])), nr = s => s.replace(/\d+/g, x => x.padStart(4, "0")); let n = 0;
  for (const [id, vol] of ruw) {
    const m = /^Voetbal : (.+?) - (.+)$/.exec(vol); if (!m || !/^[A-Z]{2,5}_\d+$/.test(id)) continue;       // geen zaal- of minivoetbal
    const naam = m[2].replace(/ - Heren$/, "").replace(/ - Dames$/, / vrouwen|dames|women/i.test(" " + m[2].slice(0, -8)) ? "" : " (vrouwen)").replace(/^-12 /, "2-12 ").trim(), [g, d, o] = plaats(m[1], m[2]);
    const s = d + "|" + o, k = boom.get(g); if (!k) throw new Error("Onbekende groep " + g); if (!k.has(s)) k.set(s, []); k.get(s).push([id, naam]); n++;
  }
  /* Letters: A tot Z, dan AA tot ZZ */
  const sleutel = x => nr(x.replace(/\b([A-Z]{1,2})$/, (_, l) => l.padStart(3, " ")));
  const DELEN = ["Eerste elftallen", "Vrouwen", "Reserven"], rang = s => { const d = s.split("|")[0], i = DELEN.indexOf(d); return i >= 0 ? i : /^U/.test(d) ? 100 - +d.slice(1) : 200; };
  const uit = [...boom].filter(([, k]) => k.size).map(([g, k]) => [g, [...k].sort((a, b) => g === "Jeugd" ? rang(b[0]) - rang(a[0]) : rang(a[0]) - rang(b[0])).map(([s, l]) => [...s.split("|"), l.sort((a, b) => sleutel(a[1]) < sleutel(b[1]) ? -1 : 1).map(x => x[0].replace("CHP_", "") + " " + x[1]).join("\n")])]);
  fs.writeFileSync("competities.js", "/* Bron: zoekfunctie Voetbal Vlaanderen / KBVB. Gemaakt met maak-competities.js */\nwindow.COMPETITIES=" + JSON.stringify({datum:new Intl.DateTimeFormat("nl-BE", {day:"numeric", month:"long", year:"numeric"}).format(new Date()), groepen:uit}) + ";\n");
  console.log(n, "competities"); for (const [g, k] of uit) console.log(g, k.map(x => `${x[0]}${x[1] && "/" + x[1]}:${x[2].split("\n").length}`).join(", "));
})();
