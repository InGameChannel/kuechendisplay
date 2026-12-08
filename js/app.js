/* Küchendisplay – Hauptprogramm.
   Bewusst ohne Frameworks und ohne Sprachfunktionen, die Safari 12 nicht kennt
   (kein ?. / ??, kein flex-gap). Externe Texte werden nur über textContent
   eingesetzt, nie als HTML. */
(function () {
  'use strict';

  /* ---------- Einstellungen ---------- */
  var BUS_STATION_ID = '8509786'; // Laax GR, posta (SBB-Didok)
  var BUS_STATION_NAME = 'Laax GR, posta';
  var TALSTATION = /Bergbahnen/; // Haltestelle «Laax GR, Bergbahnen» = Talstation Laax Murschetg
  var WETTER = { name: 'Crap Sogn Gion', hoehe: 2228, lat: 46.8395, lon: 9.2245 };
  var WEBCAMS = [
    { id: 44, name: 'Crap Sogn Gion Park', start: 0.08, zoom: 1.9, hoch: 0.95, archiv: 'https://storage4.roundshot.com/53a99501edd533.09911744/' },
    { id: 42, name: 'Talstation Flims', start: 0.5, archiv: 'https://storage4.roundshot.com/53a99192aeeba9.80818547/' },
    { id: 2018, name: 'Cassons', start: 0.5, archiv: 'https://storage4.roundshot.com/68cc112a47a582.22074518/' }
  ];
  // Grobe Preisfaktoren je Abteilung auf die Basispreise in daten.js (Schätzung).
  var LAEDEN = {
    coop: { name: 'Coop', faktor: { 'Fleisch & Fisch': 1.25, 'Milchprodukte & Eier': 1.12, 'Gemüse & Früchte': 1.15, 'Tiefkühl': 1.15, 'Konserven': 1.1, 'Vorrat & Teigwaren': 1.1, 'Kühlregal': 1.12, 'Brot': 1.15, 'Vorrat & Gewürze': 1.1 } },
    lidl: { name: 'Lidl', faktor: { 'Fleisch & Fisch': 0.9, 'Milchprodukte & Eier': 0.95, 'Gemüse & Früchte': 0.95, 'Tiefkühl': 0.9, 'Konserven': 0.9, 'Vorrat & Teigwaren': 0.9, 'Kühlregal': 0.92, 'Brot': 0.9, 'Vorrat & Gewürze': 0.9 } }
  };
  var PROTEIN = { vegan: 'Vegan', vegi: 'Vegetarisch', fisch: 'Fisch', gefluegel: 'Poulet', fleisch: 'Fleisch' };
  var BASIS = { pasta: 'Teigwaren', reis: 'Reis', kartoffel: 'Kartoffeln', brot: 'Brot/Teig', getreide: 'Getreide', huelsen: 'Hülsenfrüchte' };
  // Ungefähres Gewicht von Stück-Gemüse für die Gemüse-Bewertung (g)
  var STUECK_G = { zwiebeln: 100, peperoni: 150, gurke: 350, salat: 200, fruehlingszwiebeln: 80, aubergine: 300 };

  /* ---------- Hilfsfunktionen ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kinder) {
    var e = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!attrs.hasOwnProperty(k)) continue;
        var v = attrs[k];
        if (k === 'text') e.textContent = v;
        else if (k === 'cls') e.className = v;
        else if (k === 'style') e.style.cssText = v; // CSSOM statt Attribut (erlaubt durch CSP)
        else if (k === 'on') { for (var ev in v) e.addEventListener(ev, v[ev]); }
        else e.setAttribute(k, v);
      }
    }
    if (kinder) {
      for (var i = 0; i < kinder.length; i++) {
        var c = kinder[i];
        if (c === null || c === undefined || c === false) continue;
        e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return e;
  }
  function leeren(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function zwei(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(d) { return zwei(d.getHours()) + ':' + zwei(d.getMinutes()); }
  function chf(x) { return 'CHF ' + x.toFixed(2); }
  var TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  function datumLang(d) { return TAGE[d.getDay()] + ', ' + d.getDate() + '. ' + MONATE[d.getMonth()]; }
  function heuteSchluessel() { var d = new Date(); return d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate()); }

  function speichern(k, v) { try { localStorage.setItem('kd_' + k, JSON.stringify(v)); } catch (e) { /* privat-Modus */ } }
  function laden(k, std) {
    try { var v = localStorage.getItem('kd_' + k); return v ? JSON.parse(v) : std; } catch (e) { return std; }
  }

  // fetch mit Zeitlimit; nur JSON
  function holeJson(url, ms) {
    return new Promise(function (ok, fehler) {
      var fertig = false;
      var t = setTimeout(function () { if (!fertig) { fertig = true; fehler(new Error('Zeitüberschreitung')); } }, ms || 15000);
      fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        if (!fertig) { fertig = true; clearTimeout(t); ok(j); }
      }).catch(function (e) {
        if (!fertig) { fertig = true; clearTimeout(t); fehler(e); }
      });
    });
  }

  // Datum mit "+0100" (ohne Doppelpunkt) – Safari 12 kann das nicht selbst
  function parseZeit(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?([+-])(\d\d):?(\d\d)$/.exec(s);
    if (!m) { var d = new Date(s); return isNaN(d.getTime()) ? null : d; }
    var utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    var off = (+m[8] * 60 + +m[9]) * (m[7] === '+' ? 1 : -1);
    return new Date(utc - off * 60000);
  }

  // Zufallszahlen mit Startwert (gleiche Vorschläge den ganzen Tag)
  function zufall(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ---------- Rezept-Berechnungen ---------- */
  var REZEPT_NACH_ID = {};
  REZEPTE.forEach(function (r) { REZEPT_NACH_ID[r.id] = r; });

  function zutatInfo(key) {
    var z = ZUTATEN[key];
    if (!z) return { name: key, einheit: '', preis: 0, abteilung: 'Diverses', vorrat: false };
    return { name: z[0], einheit: z[1], preis: z[2], abteilung: z[3], vorrat: !!z[4] };
  }

  /* Preise: Einkauf = ganze Packungen (ohne Vorrat wie Öl, Gewürze, Mehl),
     Verbrauch = anteilig, was im Rezept tatsächlich gebraucht wird. */
  function packPreis(key, laden) {
    var z = zutatInfo(key), p = PACKUNGEN[key];
    if (!p) return 0;
    var f = LAEDEN[laden].faktor[z.abteilung] || 1;
    return Math.max(0.05, Math.round(z.preis * p[0] * f * 20) / 20);
  }
  function anzahlPackungen(key, menge) {
    var p = PACKUNGEN[key];
    // 3 % Toleranz: 800 g aus 3 Dosen à 265 g reicht in der Küche
    return p ? Math.max(1, Math.ceil(menge / p[0] - 0.03)) : 0;
  }
  // Menge in der Grundeinheit der Zutat (EL/TL-Angaben bei g-Zutaten umrechnen)
  function grundMenge(key, menge, notiz) {
    var z = zutatInfo(key);
    if ((notiz === 'EL' || notiz === 'TL') && z.einheit !== notiz) return menge * (notiz === 'EL' ? 12 : 4);
    return menge;
  }
  function bedarf(r, portionen) {
    var b = {};
    r.i.forEach(function (x) {
      if (x[1] === 'salz_pfeffer') return;
      b[x[1]] = (b[x[1]] || 0) + grundMenge(x[1], x[0], x[2]) * portionen / 4;
    });
    return b;
  }
  function einkaufFuerBedarf(b, laden) {
    var summe = 0;
    for (var k in b) {
      if (!b.hasOwnProperty(k) || zutatInfo(k).vorrat) continue;
      summe += anzahlPackungen(k, b[k]) * packPreis(k, laden);
    }
    return summe;
  }
  function verbrauchFuerBedarf(b, laden) {
    var summe = 0;
    for (var k in b) {
      if (!b.hasOwnProperty(k) || !PACKUNGEN[k]) continue;
      summe += b[k] / PACKUNGEN[k][0] * packPreis(k, laden);
    }
    return summe;
  }
  function preis(r, laden, portionen) {
    var b = bedarf(r, portionen || 4);
    return { einkauf: einkaufFuerBedarf(b, laden), verbrauch: verbrauchFuerBedarf(b, laden) };
  }
  function gemueseProPortion(r) {
    var g = 0;
    r.i.forEach(function (x) {
      var z = zutatInfo(x[1]);
      var istGemuese = z.abteilung === 'Gemüse & Früchte' || /_tk$/.test(x[1]) && x[1] !== 'lachs_tk' && x[1] !== 'fisch_tk' ||
        x[1] === 'tomaten_dose' || x[1] === 'passata' || x[1] === 'kidney' || x[1] === 'kichererbsen' || x[1] === 'weisse_bohnen' || x[1] === 'mais';
      if (!istGemuese || /^(aepfel|bananen|zitrone)$/.test(x[1])) return;
      if (z.einheit === 'g') g += x[0];
      else if (STUECK_G[x[1]]) g += x[0] * STUECK_G[x[1]];
    });
    return g / 4;
  }

  function halb(x) { var g = Math.floor(x); return x - g >= 0.5 ? (g ? g : '') + '½' : String(g); }
  function mengeText(menge, einheit, notiz) {
    var t;
    if (einheit === 'g' || einheit === 'ml') {
      var gross = einheit === 'g' ? 'kg' : 'l';
      if (menge >= 1000) t = (Math.round(menge / 100) / 10).toString().replace('.', ',') + ' ' + gross;
      else t = (menge >= 100 ? Math.round(menge / 10) * 10 : Math.max(5, Math.round(menge / 5) * 5)) + ' ' + einheit;
    } else if (einheit === 'Stk') {
      t = halb(Math.ceil(menge * 2) / 2);
    } else if (einheit === 'EL' || einheit === 'TL') {
      var e = Math.round(menge * 2) / 2;
      t = (e < 0.5 ? 'etwas' : halb(e) + ' ' + einheit);
    } else t = String(menge);
    if (notiz && /^(EL|TL)$/.test(notiz)) t = Math.round(menge) + ' ' + notiz;
    return t;
  }

  // Zutatenzeilen eines Rezepts für n Portionen
  function zutatenZeilen(r, portionen) {
    return r.i.map(function (x) {
      var z = zutatInfo(x[1]);
      var notiz = x[2] || '';
      var menge = x[0] * portionen / 4;
      var mengeT = x[1] === 'salz_pfeffer' ? '' : mengeText(menge, z.einheit, notiz);
      var zusatz = notiz && !/^(EL|TL)$/.test(notiz) ? ' (' + notiz + ')' : '';
      return { key: x[1], menge: menge, grund: grundMenge(x[1], menge, notiz), einheit: (notiz === 'EL' || notiz === 'TL') ? notiz : z.einheit, mengeText: mengeT, name: z.name + zusatz, abteilung: z.abteilung, vorrat: z.vorrat };
    });
  }

  /* ---------- Tagesvorschläge ---------- */
  var SLOTS = [
    { name: 'Vegan', passt: function (r) { return r.p === 'vegan'; } },
    { name: 'Vegetarisch', passt: function (r) { return r.p === 'vegi'; } },
    { name: 'Fisch', passt: function (r) { return r.p === 'fisch'; } },
    { name: 'Poulet oder Fleisch', passt: function (r) { return r.p === 'gefluegel' || r.p === 'fleisch'; } },
    { name: 'Viel Gemüse', passt: function (r) { return gemueseProPortion(r) >= 180; } }
  ];
  function tagesVorschlaege(runde) {
    var rnd = zufall(hash(heuteSchluessel() + '#' + runde));
    var gewaehlt = [], basen = {};
    SLOTS.forEach(function (slot) {
      var kandidaten = REZEPTE.filter(function (r) {
        return slot.passt(r) && gewaehlt.indexOf(r) < 0;
      });
      // Gleiche Basis (z. B. zweimal Pasta) möglichst vermeiden
      var ohneDoppelt = kandidaten.filter(function (r) { return !basen[r.b]; });
      if (ohneDoppelt.length) kandidaten = ohneDoppelt;
      if (!kandidaten.length) return;
      // Günstige Rezepte werden bevorzugt
      var gewichte = kandidaten.map(function (r) { var p = preis(r, 'lidl', 4).einkauf / 4; return 1 / Math.pow(Math.max(p, 1), 2); });
      var summe = gewichte.reduce(function (a, b) { return a + b; }, 0);
      var ziel = rnd() * summe, wahl = kandidaten[kandidaten.length - 1];
      for (var i = 0; i < kandidaten.length; i++) { ziel -= gewichte[i]; if (ziel <= 0) { wahl = kandidaten[i]; break; } }
      gewaehlt.push(wahl); basen[wahl.b] = true;
      wahl._slot = slot.name;
    });
    return gewaehlt.map(function (r) { return { r: r, slot: r._slot }; });
  }

  /* ---------- Einkaufsliste ---------- */
  // Eintrag: {key, name, einheit, menge, abteilung, vorrat, erledigt, rezepte:[namen]}
  var liste = laden('liste', []);
  function listeSpeichern() { speichern('liste', liste); aktualisiereListenZaehler(); }
  function zurListe(r, portionen) {
    zutatenZeilen(r, portionen).forEach(function (z) {
      if (z.key === 'salz_pfeffer') return;
      var schl = z.key + '|' + z.einheit;
      var vorhanden = null;
      for (var i = 0; i < liste.length; i++) if (liste[i].schl === schl && !liste[i].erledigt) { vorhanden = liste[i]; break; }
      if (vorhanden) {
        vorhanden.menge += z.menge;
        vorhanden.grund = (vorhanden.grund || 0) + z.grund;
        if (vorhanden.rezepte.indexOf(r.n) < 0) vorhanden.rezepte.push(r.n);
      } else {
        liste.push({ schl: schl, key: z.key, name: zutatInfo(z.key).name, einheit: z.einheit, menge: z.menge, grund: z.grund, abteilung: z.abteilung, vorrat: z.vorrat, erledigt: false, rezepte: [r.n] });
      }
    });
    listeSpeichern();
  }
  function zurListeOnline(m) {
    m.zutaten.forEach(function (z) {
      liste.push({ schl: 'online|' + z.name + '|' + Math.random(), key: '', name: z.name, einheit: '', menge: 0, frei: z.menge, abteilung: 'Online-Rezept', vorrat: false, erledigt: false, rezepte: [m.name] });
    });
    listeSpeichern();
  }
  function eintragMenge(e) {
    if (e.frei !== undefined) return e.frei;
    return mengeText(e.menge, e.einheit);
  }
  function eintragGrund(e) { return e.grund !== undefined ? e.grund : e.menge; }
  // "1× Beutel 1 kg" – was man im Laden tatsächlich kauft
  function kaufText(e) {
    if (!e.key || !PACKUNGEN[e.key] || e.vorrat) return '';
    return anzahlPackungen(e.key, eintragGrund(e)) + '× ' + PACKUNGEN[e.key][1];
  }
  function listenText(eintraege, titel) {
    var gruppen = {}, reihenfolge = [];
    eintraege.forEach(function (e) {
      var g = e.vorrat ? 'Vorrat (falls nicht zu Hause)' : e.abteilung;
      if (!gruppen[g]) { gruppen[g] = []; reihenfolge.push(g); }
      gruppen[g].push(e);
    });
    reihenfolge.sort(function (a, b) { return (a.indexOf('Vorrat (') === 0) - (b.indexOf('Vorrat (') === 0); });
    var t = titel + '\n';
    reihenfolge.forEach(function (g) {
      t += '\n' + g + '\n';
      gruppen[g].forEach(function (e) {
        var m = eintragMenge(e), k = kaufText(e);
        t += '• ' + (k ? k + ' ' + e.name + ' (brauchst ' + m + ')' : (m ? m + ' ' : '') + e.name) + '\n';
      });
    });
    return t;
  }
  function listeKosten(eintraege, laden) {
    var b = {};
    eintraege.forEach(function (e) { if (e.key) b[e.key] = (b[e.key] || 0) + eintragGrund(e); });
    return einkaufFuerBedarf(b, laden);
  }

  // Teilen: iOS-Teilen-Menü (AirDrop, Nachrichten, …), sonst Text zum Kopieren
  function teilen(titel, text) {
    if (navigator.share) {
      navigator.share({ title: titel, text: text }).catch(function () { /* abgebrochen */ });
      return;
    }
    var ta = el('textarea', { cls: 'teilen-text', readonly: 'readonly' });
    ta.value = text;
    oeffneEbene(titel, [
      el('p', { cls: 'leise', text: 'Das Teilen-Menü ist auf diesem Gerät nicht verfügbar. Text antippen, alles markieren und kopieren.' }),
      ta
    ]);
    setTimeout(function () { ta.focus(); ta.select(); }, 100);
  }

  /* ---------- Ebene (Vollbild-Detail) ---------- */
  function oeffneEbene(titel, inhalt) {
    var eb = $('ebene');
    leeren(eb);
    eb.appendChild(el('div', { cls: 'ebene-kopf' }, [
      el('button', { cls: 'zurueck', type: 'button', text: '‹ Zurück', on: { click: schliesseEbene } }),
      el('h1', { text: titel })
    ]));
    inhalt.forEach(function (c) { eb.appendChild(c); });
    eb.classList.remove('versteckt');
    eb.scrollTop = 0;
  }
  function schliesseEbene() { $('ebene').classList.add('versteckt'); leeren($('ebene')); if (aktiverTab === 'rezepte') zeichneRezepte(); }

  /* ---------- Rezepte-Ansicht ---------- */
  var rezeptModus = 'vorschlaege';
  var suchText = '', suchFilter = 'alle';
  var onlineErgebnisse = null, onlineStatus = '';

  function preisBoxen(r, portionen) {
    var c = preis(r, 'coop', portionen).einkauf, l = preis(r, 'lidl', portionen).einkauf;
    return el('div', { cls: 'preise' }, [
      el('div', { cls: 'preis coop' }, [el('b', { text: chf(c) }), 'Coop · ' + chf(c / portionen).replace('CHF ', '') + '/Port.']),
      el('div', { cls: 'preis lidl' }, [el('b', { text: chf(l) }), 'Lidl · ' + chf(l / portionen).replace('CHF ', '') + '/Port.'])
    ]);
  }
  function etiketten(r) {
    var e = [el('span', { cls: 'etikett' + (r.p === 'vegan' || r.p === 'vegi' ? ' gruen' : ''), text: PROTEIN[r.p] }),
      el('span', { cls: 'etikett', text: '⏱ ' + r.z + ' Min' }),
      el('span', { cls: 'etikett', text: '≈ ' + r.k + ' kcal' })];
    if (gemueseProPortion(r) >= 180) e.push(el('span', { cls: 'etikett gruen', text: '🥦 viel Gemüse' }));
    return el('div', { cls: 'etiketten' }, e);
  }
  function rezeptKarte(r, slot) {
    return el('button', { cls: 'rezept-karte', type: 'button', on: { click: function () { zeigeRezept(r); } } }, [
      slot ? el('div', { cls: 'slot', text: slot }) : null,
      el('div', { cls: 'titel', text: r.n }),
      etiketten(r),
      preisBoxen(r, 4)
    ]);
  }

  function aktualisiereListenZaehler() {
    var b = document.querySelector('[data-modus="liste"]');
    if (b) { var n = liste.filter(function (e) { return !e.erledigt; }).length; b.textContent = 'Einkaufsliste' + (n ? ' (' + n + ')' : ''); }
  }

  function zeichneRezepte() {
    var v = $('ansicht-rezepte');
    leeren(v);
    var seg = el('div', { cls: 'segmente' });
    [['vorschlaege', 'Vorschläge'], ['suche', 'Alle Rezepte'], ['liste', 'Einkaufsliste']].forEach(function (m) {
      seg.appendChild(el('button', { type: 'button', 'data-modus': m[0], cls: rezeptModus === m[0] ? 'aktiv' : '', text: m[1],
        on: { click: function () { rezeptModus = m[0]; zeichneRezepte(); } } }));
    });
    v.appendChild(seg);
    aktualisiereListenZaehler();
    if (rezeptModus === 'vorschlaege') zeichneVorschlaege(v);
    else if (rezeptModus === 'suche') zeichneSuche(v);
    else zeichneListe(v);
  }

  function zeichneVorschlaege(v) {
    var st = laden('vorschlag', {});
    if (st.tag !== heuteSchluessel()) st = { tag: heuteSchluessel(), runde: 0 };
    var vs = tagesVorschlaege(st.runde);
    v.appendChild(el('div', { cls: 'zeile' }, [
      el('div', { cls: 'wachsen' }, [el('h1', { text: '5 Vorschläge für heute' }),
        el('div', { cls: 'leise', text: 'Ausgewogen gemischt und günstig im Einkauf · Einkaufspreis für 4 Portionen in ganzen Packungen, ohne Vorrat (Öl, Gewürze, Mehl …)' })])
    ]));
    var raster = el('div', { cls: 'raster', style: 'margin-top:14px' });
    vs.forEach(function (x) { raster.appendChild(rezeptKarte(x.r, x.slot)); });
    v.appendChild(raster);
    var gesamt = {};
    vs.forEach(function (x) { var b = bedarf(x.r, 4); for (var k in b) if (b.hasOwnProperty(k)) gesamt[k] = (gesamt[k] || 0) + b[k]; });
    var sc = einkaufFuerBedarf(gesamt, 'coop'), sl = einkaufFuerBedarf(gesamt, 'lidl');
    v.appendChild(el('div', { cls: 'karte', style: 'margin-top:14px' }, [
      el('div', { text: 'Alle 5 Rezepte zusammen einkaufen (je 4 Portionen, angebrochene Packungen werden weiterverwendet):' }),
      el('div', { cls: 'preise' }, [
        el('div', { cls: 'preis coop' }, [el('b', { text: chf(sc) }), 'bei Coop']),
        el('div', { cls: 'preis lidl' }, [el('b', { text: chf(sl) }), 'bei Lidl'])
      ])
    ]));
    v.appendChild(el('div', { style: 'margin-top:6px' }, [
      el('button', { cls: 'knopf', type: 'button', text: '🔄 Andere Vorschläge', on: { click: function () { st.runde++; speichern('vorschlag', st); zeichneRezepte(); } } }),
      el('button', { cls: 'knopf primaer', type: 'button', text: '🛒 Alle 5 auf die Einkaufsliste', on: { click: function () {
        vs.forEach(function (x) { zurListe(x.r, 4); }); rezeptModus = 'liste'; zeichneRezepte();
      } } })
    ]));
  }

  function normal(s) { return s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u'); }

  function zeichneSuche(v) {
    var feld = el('input', { cls: 'suchfeld', type: 'search', placeholder: 'Rezept oder Zutat suchen, z. B. Kürbis', autocomplete: 'off', autocorrect: 'off' });
    feld.value = suchText;
    v.appendChild(feld);
    var filter = el('div', { cls: 'filter' });
    var FILTER = [['alle', 'Alle'], ['vegan', 'Vegan'], ['vegi', 'Vegetarisch'], ['fisch', 'Fisch'], ['gefluegel', 'Poulet'], ['fleisch', 'Fleisch'], ['schnell', '≤ 30 Min'], ['guenstig', 'Günstig']];
    FILTER.forEach(function (f) {
      filter.appendChild(el('button', { type: 'button', cls: suchFilter === f[0] ? 'aktiv' : '', text: f[1], on: { click: function () { suchFilter = f[0]; zeichneRezepte(); } } }));
    });
    v.appendChild(filter);
    var ergebnis = el('div');
    v.appendChild(ergebnis);

    function zeigen() {
      leeren(ergebnis);
      var q = normal(suchText.trim());
      var treffer = REZEPTE.filter(function (r) {
        if (suchFilter === 'schnell' && r.z > 30) return false;
        if (suchFilter === 'guenstig' && preis(r, 'lidl', 4).einkauf / 4 > 3.5) return false;
        if (PROTEIN[suchFilter] && r.p !== suchFilter) return false;
        if (!q) return true;
        if (normal(r.n).indexOf(q) >= 0) return true;
        return r.i.some(function (x) { return normal(zutatInfo(x[1]).name).indexOf(q) >= 0; });
      });
      treffer.sort(function (a, b) { return a.n.localeCompare(b.n, 'de'); });
      ergebnis.appendChild(el('div', { cls: 'leise', style: 'margin-bottom:10px', text: treffer.length + ' eigene Rezepte' + (q ? ' für «' + suchText.trim() + '»' : '') }));
      var raster = el('div', { cls: 'raster' });
      treffer.forEach(function (r) { raster.appendChild(rezeptKarte(r)); });
      ergebnis.appendChild(raster);

      ergebnis.appendChild(el('h2', { text: '🌍 Online-Rezepte (englisch, TheMealDB)' }));
      if (!q) { ergebnis.appendChild(el('div', { cls: 'leise', text: 'Suchbegriff eingeben (am besten auf Englisch, z. B. «chicken», «soup», «pasta») und unten suchen.' })); }
      ergebnis.appendChild(el('button', { cls: 'knopf', type: 'button', text: 'Online suchen', on: { click: function () { onlineSuche(suchText.trim(), zeigen); } } }));
      if (onlineStatus) ergebnis.appendChild(el('div', { cls: 'leise', text: onlineStatus }));
      if (onlineErgebnisse && onlineErgebnisse.length) {
        var r2 = el('div', { cls: 'raster', style: 'margin-top:10px' });
        onlineErgebnisse.forEach(function (m) {
          r2.appendChild(el('button', { cls: 'rezept-karte', type: 'button', on: { click: function () { zeigeOnlineRezept(m); } } }, [
            m.bild ? el('img', { cls: 'online-bild', src: m.bild + '/preview', alt: '' }) : null,
            el('div', { cls: 'titel', text: m.name }),
            el('div', { cls: 'leise', text: [m.kategorie, m.herkunft].filter(Boolean).join(' · ') })
          ]));
        });
        ergebnis.appendChild(r2);
      }
    }
    var timer = null;
    feld.addEventListener('input', function () { suchText = feld.value; clearTimeout(timer); timer = setTimeout(zeigen, 250); });
    zeigen();
  }

  function onlineSuche(q, danach) {
    if (!q) { onlineStatus = 'Bitte zuerst einen Suchbegriff eingeben.'; danach(); return; }
    onlineStatus = 'Suche läuft …'; onlineErgebnisse = null; danach();
    holeJson('https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(q.slice(0, 60))).then(function (j) {
      var meals = (j && j.meals) || [];
      onlineErgebnisse = meals.slice(0, 30).map(function (m) {
        var zut = [];
        for (var i = 1; i <= 20; i++) {
          var n = (m['strIngredient' + i] || '').trim();
          if (n) zut.push({ name: n, menge: (m['strMeasure' + i] || '').trim() });
        }
        var bild = typeof m.strMealThumb === 'string' && m.strMealThumb.indexOf('https://www.themealdb.com/') === 0 ? m.strMealThumb : '';
        return { name: String(m.strMeal || ''), kategorie: String(m.strCategory || ''), herkunft: String(m.strArea || ''), bild: bild,
          anleitung: String(m.strInstructions || ''), zutaten: zut };
      });
      onlineStatus = onlineErgebnisse.length ? onlineErgebnisse.length + ' Online-Rezepte gefunden' : 'Keine Online-Rezepte gefunden. Tipp: englische Begriffe verwenden.';
      danach();
    }).catch(function () { onlineStatus = 'Online-Suche nicht erreichbar. Internetverbindung prüfen.'; danach(); });
  }

  // Erkennt "10 Minuten" in einem Schritt und bietet einen Timer an
  function schrittMitTimer(text, rezeptName) {
    var li = el('li', null, [text]);
    var re = /(\d+)(?:\s*[–-]\s*(\d+))?\s*Minuten/g, m;
    while ((m = re.exec(text))) {
      (function (min) {
        li.appendChild(el('button', { cls: 'schritt-timer', type: 'button', text: '⏱ ' + min + ' Min', on: { click: function () {
          starteTimer(min * 60, rezeptName); zeigeHinweis('Timer ' + min + ' Min gestartet');
        } } }));
      })(+(m[2] || m[1]));
    }
    return li;
  }

  function zeigeRezept(r) {
    var portionen = laden('portionen', 4);
    var links = el('div', { cls: 'spalte-l' });
    var rechts = el('div', { cls: 'spalte-r' });

    function zeichnen() {
      leeren(links); leeren(rechts);
      links.appendChild(etiketten(r));
      links.appendChild(el('div', { cls: 'leise', text: 'Basis: ' + BASIS[r.b] + ' · ca. ' + Math.round(gemueseProPortion(r)) + ' g Gemüse/Hülsenfrüchte pro Portion' }));
      links.appendChild(el('div', { cls: 'portionen' }, [
        el('button', { type: 'button', text: '−', on: { click: function () { if (portionen > 1) { portionen--; speichern('portionen', portionen); zeichnen(); } } } }),
        el('span', { text: portionen + (portionen === 1 ? ' Portion' : ' Portionen') }),
        el('button', { type: 'button', text: '+', on: { click: function () { if (portionen < 12) { portionen++; speichern('portionen', portionen); zeichnen(); } } } })
      ]));
      var pc = preis(r, 'coop', portionen), pl = preis(r, 'lidl', portionen);
      links.appendChild(el('table', { cls: 'preistabelle' }, [
        el('tr', null, [el('th', { text: 'Geschätzter Preis' }), el('th', { text: 'Coop' }), el('th', { text: 'Lidl' })]),
        el('tr', null, [el('td', { text: 'Einkauf (ganze Packungen)' }), el('td', null, [el('b', { text: chf(pc.einkauf) })]), el('td', null, [el('b', { text: chf(pl.einkauf) })])]),
        el('tr', null, [el('td', { text: 'pro Portion' }), el('td', { text: chf(pc.einkauf / portionen) }), el('td', { text: chf(pl.einkauf / portionen) })]),
        el('tr', null, [el('td', { text: 'davon verbraucht' }), el('td', { text: chf(pc.verbrauch) }), el('td', { text: chf(pl.verbrauch) })])
      ]));
      links.appendChild(el('div', { cls: 'leise', style: 'margin-bottom:12px', text: 'Einkauf = was an der Kasse bezahlt wird (Vorrat wie Öl, Gewürze und Mehl nicht eingerechnet). «Davon verbraucht» = Wert der Mengen im Rezept, der Rest bleibt für später. Geschätzte Preise, keine offiziellen Coop-/Lidl-Daten.' }));
      var ul = el('ul', { cls: 'zutaten' });
      var zeilen = zutatenZeilen(r, portionen);
      zeilen.forEach(function (z) {
        var k = z.key !== 'salz_pfeffer' ? kaufText({ key: z.key, grund: z.grund, vorrat: z.vorrat }) : '';
        ul.appendChild(el('li', null, [el('span', { cls: 'menge', text: z.mengeText }),
          el('span', { cls: 'wachsen' }, [z.name, k ? el('div', { cls: 'leise', text: 'kaufen: ' + k }) : (z.vorrat ? el('div', { cls: 'leise', text: 'Vorrat' }) : null)])]));
      });
      links.appendChild(el('h2', { text: 'Zutaten' }));
      links.appendChild(ul);
      links.appendChild(el('div', { style: 'margin-top:14px' }, [
        el('button', { cls: 'knopf primaer', type: 'button', text: '🛒 Auf die Einkaufsliste', on: { click: function () { zurListe(r, portionen); zeigeHinweis('Zur Einkaufsliste hinzugefügt'); } } }),
        el('button', { cls: 'knopf', type: 'button', text: '📤 Liste senden (AirDrop)', on: { click: function () {
          var eintraege = zeilen.filter(function (z) { return z.key !== 'salz_pfeffer'; }).map(function (z) { return { name: zutatInfo(z.key).name, menge: z.menge, grund: z.grund, einheit: z.einheit, abteilung: z.abteilung, vorrat: z.vorrat, key: z.key }; });
          teilen('Einkaufsliste', listenText(eintraege, 'Einkaufsliste: ' + r.n + ' (' + portionen + ' Portionen)\nCa. ' + chf(preis(r, 'coop', portionen).einkauf) + ' (Coop) / ' + chf(preis(r, 'lidl', portionen).einkauf) + ' (Lidl)'));
        } } })
      ]));
      rechts.appendChild(el('h2', { text: 'Zubereitung', style: 'margin-top:4px' }));
      var ol = el('ol', { cls: 'schritte' });
      r.s.forEach(function (s) { ol.appendChild(schrittMitTimer(s, r.n)); });
      rechts.appendChild(ol);
    }
    zeichnen();
    oeffneEbene(r.n, [el('div', { cls: 'spalten' }, [links, rechts])]);
  }

  function zeigeOnlineRezept(m) {
    var ul = el('ul', { cls: 'zutaten' });
    m.zutaten.forEach(function (z) { ul.appendChild(el('li', null, [el('span', { cls: 'menge', text: z.menge }), el('span', { text: z.name })])); });
    var schritte = el('ol', { cls: 'schritte' });
    m.anleitung.split(/\r?\n+/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 2 && !/^step\s*\d+$/i.test(s); })
      .forEach(function (s) { schritte.appendChild(el('li', { text: s })); });
    oeffneEbene(m.name, [el('div', { cls: 'spalten' }, [
      el('div', { cls: 'spalte-l' }, [
        m.bild ? el('img', { cls: 'online-bild', src: m.bild + '/preview', alt: '', style: 'height:220px' }) : null,
        el('div', { cls: 'leise', text: 'Online-Rezept auf Englisch, ohne Preisangaben.' }),
        el('h2', { text: 'Zutaten' }), ul,
        el('div', { style: 'margin-top:14px' }, [
          el('button', { cls: 'knopf primaer', type: 'button', text: '🛒 Auf die Einkaufsliste', on: { click: function () { zurListeOnline(m); zeigeHinweis('Zur Einkaufsliste hinzugefügt'); } } }),
          el('button', { cls: 'knopf', type: 'button', text: '📤 Liste senden (AirDrop)', on: { click: function () {
            teilen('Einkaufsliste', 'Einkaufsliste: ' + m.name + '\n\n' + m.zutaten.map(function (z) { return '• ' + (z.menge ? z.menge + ' ' : '') + z.name; }).join('\n'));
          } } })
        ])
      ]),
      el('div', { cls: 'spalte-r' }, [el('h2', { text: 'Zubereitung', style: 'margin-top:4px' }), schritte])
    ])]);
  }

  function zeichneListe(v) {
    var offen = liste.filter(function (e) { return !e.erledigt; });
    v.appendChild(el('h1', { text: 'Einkaufsliste' }));
    if (!liste.length) {
      v.appendChild(el('div', { cls: 'karte', text: 'Die Liste ist leer. Öffne ein Rezept und tippe auf «Auf die Einkaufsliste».' }));
      return;
    }
    var c = listeKosten(offen, 'coop'), l = listeKosten(offen, 'lidl');
    v.appendChild(el('div', { cls: 'preise', style: 'margin-bottom:12px' }, [
      el('div', { cls: 'preis coop' }, [el('b', { text: chf(c) }), 'ca. bei Coop']),
      el('div', { cls: 'preis lidl' }, [el('b', { text: chf(l) }), 'ca. bei Lidl'])
    ]));
    v.appendChild(el('div', null, [
      el('button', { cls: 'knopf primaer', type: 'button', text: '📤 Senden (AirDrop)', on: { click: function () {
        var rezepte = [];
        offen.forEach(function (e) { e.rezepte.forEach(function (n) { if (rezepte.indexOf(n) < 0) rezepte.push(n); }); });
        teilen('Einkaufsliste', listenText(offen, 'Einkaufsliste' + (rezepte.length ? ' für: ' + rezepte.join(', ') : '') + '\nCa. ' + chf(c) + ' (Coop) / ' + chf(l) + ' (Lidl)'));
      } } }),
      el('button', { cls: 'knopf', type: 'button', text: 'Erledigte entfernen', on: { click: function () { liste = liste.filter(function (e) { return !e.erledigt; }); listeSpeichern(); zeichneRezepte(); } } }),
      el('button', { cls: 'knopf gefahr', type: 'button', text: 'Liste leeren', on: { click: function () { if (window.confirm('Ganze Einkaufsliste löschen?')) { liste = []; listeSpeichern(); zeichneRezepte(); } } } })
    ]));
    var gruppen = {}, namen = [];
    liste.forEach(function (e) {
      var g = e.vorrat ? 'Vorrat (falls nicht zu Hause)' : e.abteilung;
      if (!gruppen[g]) { gruppen[g] = []; namen.push(g); }
      gruppen[g].push(e);
    });
    namen.sort(function (a, b) { return (a.indexOf('Vorrat (') === 0) - (b.indexOf('Vorrat (') === 0) || a.localeCompare(b, 'de'); });
    namen.forEach(function (g) {
      var box = el('div', { cls: 'liste-gruppe' }, [el('h3', { text: g })]);
      gruppen[g].forEach(function (e) {
        var m = eintragMenge(e), kt = kaufText(e);
        box.appendChild(el('button', { cls: 'liste-eintrag' + (e.erledigt ? ' erledigt' : ''), type: 'button', on: { click: function () { e.erledigt = !e.erledigt; listeSpeichern(); zeichneRezepte(); } } }, [
          el('span', { cls: 'haken', text: e.erledigt ? '✓' : '' }),
          el('span', { cls: 'wachsen' }, [kt ? kt + ' ' + e.name : (m ? m + ' ' : '') + e.name,
            el('div', { cls: 'leise', text: (kt ? 'brauchst ' + m + ' · ' : '') + e.rezepte.join(', ') })])
        ]));
      });
      v.appendChild(box);
    });
  }

  /* ---------- Bus ---------- */
  var busDaten = null, busFehler = '', busStand = null;
  function ladeBus() {
    return holeJson('https://transport.opendata.ch/v1/stationboard?id=' + BUS_STATION_ID + '&limit=40').then(function (j) {
      busDaten = ((j && j.stationboard) || []).map(function (s) {
        var plan = s.stop && s.stop.departureTimestamp ? new Date(s.stop.departureTimestamp * 1000) : null;
        var prog = s.stop && s.stop.prognosis ? parseZeit(s.stop.prognosis.departure) : null;
        var delay = s.stop && typeof s.stop.delay === 'number' ? s.stop.delay : 0;
        var echt = prog || (plan && delay ? new Date(plan.getTime() + delay * 60000) : plan);
        // Hält dieser Kurs bei der Talstation? Dann Ankunftszeit dort merken.
        var tal = null;
        (s.passList || []).forEach(function (h, i) {
          if (!tal && i > 0 && h && h.station && TALSTATION.test(h.station.name || '')) {
            tal = h.arrivalTimestamp ? new Date(h.arrivalTimestamp * 1000) : (parseZeit(h.arrival) || parseZeit(h.departure) || true);
          }
        });
        return { plan: plan, echt: echt || plan, delay: delay, linie: String(s.number || s.category || ''), kat: String(s.category || ''),
          ziel: String(s.to || ''), tal: tal, gleis: s.stop && s.stop.platform ? String(s.stop.platform) : '', betreiber: String(s.operator || '') };
      }).filter(function (x) { return x.plan; });
      busFehler = ''; busStand = new Date();
    }).catch(function (e) { busFehler = 'Fahrplan gerade nicht erreichbar (' + e.message + ').'; });
  }
  var nurTal = false;
  function busZeile(b, min) {
    var talZeit = b.tal && b.tal !== true ? hhmm(b.tal) : '';
    return el('div', { cls: 'abfahrt' + (min < 0 ? ' weg' : '') + (b.tal ? ' tal' : '') }, [
      el('div', { cls: 'zeit' }, [hhmm(b.plan)]),
      el('div', { cls: 'linie', text: (b.kat === 'B' ? '' : b.kat + ' ') + b.linie }),
      el('div', { cls: 'ziel' }, [b.ziel,
        b.tal ? el('small', { cls: 'tal-text', text: '🚡 hält bei der Talstation Laax Murschetg' + (talZeit ? ' · an ' + talZeit : '') })
              : el('small', { text: (b.kat === 'B' ? 'Bus' : b.kat) + (b.betreiber ? ' · ' + b.betreiber : '') + (b.gleis ? ' · Kante ' + b.gleis : '') })]),
      el('div', { cls: 'bald' }, [
        min <= 0 ? 'jetzt' : (min < 60 ? min + "'" : hhmm(b.echt)),
        b.delay > 0 ? el('span', { cls: 'verspaetung', text: '+' + b.delay }) : null
      ])
    ]);
  }
  function minutenBis(d) { return Math.round((d.getTime() - Date.now()) / 60000); }
  function zeichneBus() {
    var v = $('ansicht-bus');
    leeren(v);
    v.appendChild(el('div', { cls: 'zeile' }, [
      el('div', { cls: 'wachsen' }, [el('h1', { text: '🚌 Abfahrten ' + BUS_STATION_NAME }),
        el('div', { cls: 'leise', text: 'Live-Fahrplandaten der SBB (opentransportdata.swiss) · aktualisiert alle 30 Sekunden' + (busStand ? ' · Stand ' + hhmm(busStand) : '') })]),
      el('button', { cls: 'knopf', type: 'button', text: '⟳', on: { click: function () { ladeBus().then(zeichneBus); } } })
    ]));
    if (busFehler) v.appendChild(el('div', { cls: 'fehler', text: busFehler + (busDaten ? ' Angezeigt wird der letzte Stand.' : '') }));
    if (!busDaten) { v.appendChild(el('div', { cls: 'leise', text: 'Lade Abfahrten …' })); return; }
    var kommend = busDaten.filter(function (b) { return minutenBis(b.echt) >= -1; });
    var zurTal = kommend.filter(function (b) { return b.tal && minutenBis(b.echt) >= 0; });
    // Priorisiert: die nächsten Busse zur Talstation zuoberst
    if (zurTal.length) {
      var top = el('div', { cls: 'karte tal-karte' }, [el('div', { cls: 'tal-titel', text: '🚡 Nächste Busse zur Talstation Laax Murschetg (Haltestelle Laax GR, Bergbahnen)' })]);
      zurTal.slice(0, 3).forEach(function (b) { top.appendChild(busZeile(b, minutenBis(b.echt))); });
      v.appendChild(top);
    }
    v.appendChild(el('div', { cls: 'filter' }, [
      el('button', { type: 'button', cls: !nurTal ? 'aktiv' : '', text: 'Alle Abfahrten', on: { click: function () { nurTal = false; zeichneBus(); } } }),
      el('button', { type: 'button', cls: nurTal ? 'aktiv' : '', text: '🚡 Nur zur Talstation', on: { click: function () { nurTal = true; zeichneBus(); } } })
    ]));
    var liste2 = el('div', { cls: 'karte', style: 'padding:4px 12px' });
    var gezeigt = 0;
    kommend.forEach(function (b) {
      if (nurTal && !b.tal) return;
      gezeigt++;
      liste2.appendChild(busZeile(b, minutenBis(b.echt)));
    });
    if (!gezeigt) liste2.appendChild(el('div', { cls: 'leise', style: 'padding:12px 0', text: 'Keine Abfahrten in nächster Zeit.' }));
    v.appendChild(liste2);
  }
  function busKurzinfo() {
    var b = $('info-bus');
    if (!busDaten) { b.textContent = ''; return; }
    var reihe = busDaten.filter(function (x) { return x.tal; }).concat(busDaten.filter(function (x) { return !x.tal; }));
    for (var i = 0; i < reihe.length; i++) {
      var min = minutenBis(reihe[i].echt);
      if (min >= 0 && reihe[i].tal) { b.textContent = '🚡 Talstation: ' + reihe[i].linie + ' ' + (min === 0 ? 'jetzt' : 'in ' + min + "'"); return; }
    }
    for (i = 0; i < busDaten.length; i++) {
      min = minutenBis(busDaten[i].echt);
      if (min >= 0) { b.textContent = '🚌 ' + busDaten[i].linie + ' → ' + busDaten[i].ziel.split(',')[0] + ' ' + (min === 0 ? 'jetzt' : 'in ' + min + "'"); return; }
    }
    b.textContent = '';
  }

  /* ---------- Wetter ---------- */
  var WMO = {
    0: ['☀️', 'Klar'], 1: ['🌤', 'Überwiegend klar'], 2: ['⛅️', 'Teilweise bewölkt'], 3: ['☁️', 'Bedeckt'],
    45: ['🌫', 'Nebel'], 48: ['🌫', 'Reifnebel'], 51: ['🌦', 'Leichter Niesel'], 53: ['🌦', 'Niesel'], 55: ['🌧', 'Starker Niesel'],
    56: ['🌧', 'Gefrierender Niesel'], 57: ['🌧', 'Gefrierender Niesel'], 61: ['🌦', 'Leichter Regen'], 63: ['🌧', 'Regen'], 65: ['🌧', 'Starker Regen'],
    66: ['🌧', 'Gefrierender Regen'], 67: ['🌧', 'Gefrierender Regen'], 71: ['🌨', 'Leichter Schneefall'], 73: ['🌨', 'Schneefall'], 75: ['❄️', 'Starker Schneefall'],
    77: ['🌨', 'Schneegriesel'], 80: ['🌦', 'Regenschauer'], 81: ['🌧', 'Regenschauer'], 82: ['⛈', 'Heftige Schauer'], 85: ['🌨', 'Schneeschauer'], 86: ['❄️', 'Starke Schneeschauer'],
    95: ['⛈', 'Gewitter'], 96: ['⛈', 'Gewitter mit Hagel'], 99: ['⛈', 'Gewitter mit Hagel']
  };
  function wmo(c) { return WMO[c] || ['❔', 'Unbekannt']; }
  function istSchneeCode(c) { return c >= 71 && c <= 77 || c === 85 || c === 86; }
  var RICHTUNG = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  var wetterDaten = null, wetterFehler = '', wetterStand = null;
  var laaxDaten = null, laaxFehler = '';
  function ladeWetter() {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + WETTER.lat + '&longitude=' + WETTER.lon + '&elevation=' + WETTER.hoehe +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day,snowfall' +
      '&hourly=snowfall,snow_depth,freezing_level_height' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset' +
      '&timezone=Europe%2FZurich&forecast_days=6';
    return holeJson(url).then(function (j) {
      if (!j || !j.current) throw new Error('keine Daten');
      wetterDaten = j; wetterFehler = ''; wetterStand = new Date();
    }).catch(function (e) { wetterFehler = 'Wetterdaten gerade nicht erreichbar (' + e.message + ').'; });
  }
  // LAAX-Livedaten (Snowparks, gemessene Schneehöhe, Schneefall-Prognose),
  // alle 15 Minuten von einer GitHub-Aktion aus der LAAX-Karte übernommen
  function ladeLaax() {
    return holeJson('https://raw.githubusercontent.com/InGameChannel/kuechendisplay/daten/laax.json?t=' + Math.floor(Date.now() / 300000)).then(function (j) {
      if (!j || !j.stationen) throw new Error('keine Daten');
      laaxDaten = j; laaxFehler = '';
    }).catch(function (e) { laaxFehler = 'LAAX-Livedaten gerade nicht erreichbar (' + e.message + ').'; });
  }
  function laaxStation(id) {
    if (!laaxDaten) return null;
    for (var i = 0; i < laaxDaten.stationen.length; i++) if (laaxDaten.stationen[i].id === id) return laaxDaten.stationen[i];
    return null;
  }
  // Open-Meteo liefert Ortszeit ohne Zone ("2026-12-08T14:00")
  function ortsZeit(s) { var m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null; }
  function rund(x) { return x === null || x === undefined ? '–' : String(Math.round(x)); }
  function tagName(d, n) { return n === 0 ? 'Heute' : (n === 1 ? 'Morgen' : TAGE[d.getDay()].slice(0, 2) + ', ' + d.getDate() + '.'); }

  // Schneefall der nächsten 48 Stunden: Summe, Beginn, Höchstwert
  function schneefallBald() {
    var jetzt = new Date(), stunden = null, start = null;
    if (laaxDaten && laaxDaten.prognose && laaxDaten.prognose.stunden && laaxDaten.prognose.stunden.length) {
      stunden = laaxDaten.prognose.stunden;
      var heute = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate());
      var erster = laaxDaten.prognose.tage && laaxDaten.prognose.tage[0] ? laaxDaten.prognose.tage[0].datum : '';
      var m = /^(\d+)-(\d+)-(\d+)/.exec(erster);
      if (m) heute = new Date(+m[1], +m[2] - 1, +m[3]);
      start = Math.floor((jetzt.getTime() - heute.getTime()) / 3600000);
      return auswerten(stunden, start, heute);
    }
    if (wetterDaten && wetterDaten.hourly && wetterDaten.hourly.snowfall) {
      var h = wetterDaten.hourly, i0 = 0;
      for (var i = 0; i < h.time.length; i++) { var t = ortsZeit(h.time[i]); if (t && t.getTime() <= jetzt.getTime()) i0 = i; }
      return auswerten(h.snowfall, i0, ortsZeit(h.time[0]));
    }
    return null;
    function auswerten(werte, ab, nullUhr) {
      var summe = 0, beginn = null, jetztSchnee = (werte[ab] || 0) >= 0.1;
      for (var k = ab; k < Math.min(werte.length, ab + 48); k++) {
        var w = werte[k] || 0;
        summe += w;
        if (beginn === null && w >= 0.2) beginn = new Date(nullUhr.getTime() + k * 3600000);
      }
      return { summe: summe, beginn: beginn, jetzt: jetztSchnee };
    }
  }

  function zeichneWetter() {
    var v = $('ansicht-wetter');
    leeren(v);
    v.appendChild(el('h1', { text: '⛰ ' + WETTER.name + ' · ' + WETTER.hoehe + ' m' }));
    if (wetterFehler && !wetterDaten) v.appendChild(el('div', { cls: 'fehler', text: wetterFehler }));
    // Fehlen die LAAX-Daten, zeigt die Seite Modellwerte (kein Fehlerkasten)
    if (!wetterDaten && !laaxDaten) { v.appendChild(el('div', { cls: 'leise', text: 'Lade Wetter …' })); return; }
    var c = wetterDaten ? wetterDaten.current : null, h = wetterDaten ? wetterDaten.hourly : null, d = wetterDaten ? wetterDaten.daily : null;

    // 1) Schneehöhe – gross
    var csg = laaxStation('crap-sogn-gion');
    var schnee = csg && csg.schnee !== null ? csg.schnee : null, schneeText = 'gemessen' + (csg && csg.ort ? ' (' + csg.ort + ')' : '') + ' · LAAX/SLF';
    if (schnee === null && h && h.snow_depth) {
      var idx = 0, jetzt = Date.now();
      for (var i = 0; i < h.time.length; i++) { var t = ortsZeit(h.time[i]); if (t && t.getTime() <= jetzt) idx = i; }
      if (h.snow_depth[idx] !== null && h.snow_depth[idx] !== undefined) { schnee = Math.round(h.snow_depth[idx] * 100); schneeText = 'Modellwert (keine Messung verfügbar)'; }
    }
    var trend = '';
    if (csg && csg.verlauf && csg.verlauf.length > 1 && csg.verlauf[0].schnee !== null) {
      var diff = schnee - csg.verlauf[0].schnee;
      trend = (diff > 0 ? '+' : '') + diff + ' cm seit ' + csg.verlauf[0].tag.slice(8, 10) + '.' + csg.verlauf[0].tag.slice(5, 7) + '.';
    }
    var andere = [];
    ['vorab', 'plaun', 'laax'].forEach(function (id) {
      var st = laaxStation(id);
      if (st && st.schnee !== null) andere.push(el('div', { cls: 'wert' }, [el('small', { text: st.name + (st.hoehe ? ' · ' + st.hoehe + ' m' : '') }), el('b', { text: st.schnee + ' cm' })]));
    });
    v.appendChild(el('div', { cls: 'karte schnee-karte' }, [
      el('div', { cls: 'schnee-titel', text: '❄️ Schneehöhe Crap Sogn Gion' }),
      el('div', { cls: 'schnee-zahl' }, [schnee !== null ? String(schnee) : '–', el('span', { text: ' cm' })]),
      el('div', { cls: 'leise', text: schneeText + (csg && csg.neu24h ? ' · Neuschnee 24 h: ' + csg.neu24h + ' cm' : '') + (trend ? ' · ' + trend : '') }),
      andere.length ? el('div', { cls: 'werte' }, andere) : null
    ]));

    // 2) Schneefall – deutlich hervorgehoben
    var sb = schneefallBald();
    if (sb && (sb.jetzt || sb.summe >= 1)) {
      var wann = sb.jetzt ? 'Es schneit gerade!' : 'Schneefall ab ' + (sb.beginn ? tagName(sb.beginn, Math.round((new Date(sb.beginn.getFullYear(), sb.beginn.getMonth(), sb.beginn.getDate()) - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 86400000)) + ' ' + zwei(sb.beginn.getHours()) + ' Uhr' : 'bald');
      v.appendChild(el('div', { cls: 'karte schneefall-banner' }, [
        el('div', { cls: 'sf-sym', text: '🌨' }),
        el('div', { cls: 'wachsen' }, [el('div', { cls: 'sf-titel', text: wann }),
          el('div', { cls: 'sf-menge', text: 'ca. ' + Math.round(sb.summe) + ' cm Neuschnee in den nächsten 48 Stunden' })])
      ]));
    } else if (sb) {
      v.appendChild(el('div', { cls: 'karte leise', text: '☀️ Kein nennenswerter Schneefall in den nächsten 48 Stunden.' }));
    }

    // 3) Jetzt: Temperatur, Wind (wichtig), Nullgradgrenze, Sonne
    if (c) {
      var w = wmo(c.weather_code);
      var sym = (!c.is_day && c.weather_code <= 1) ? '🌙' : w[0];
      var nullgrad = null;
      if (h && h.freezing_level_height) {
        var j0 = 0;
        for (var k = 0; k < h.time.length; k++) { var tk = ortsZeit(h.time[k]); if (tk && tk.getTime() <= Date.now()) j0 = k; }
        nullgrad = h.freezing_level_height[j0];
      }
      var windStark = c.wind_gusts_10m >= 60;
      v.appendChild(el('div', { cls: 'karte' }, [
        el('div', { cls: 'wetter-jetzt' }, [
          el('div', { cls: 'wetter-sym', text: sym }),
          el('div', { cls: 'wachsen' }, [el('div', { cls: 'wetter-temp', text: Math.round(c.temperature_2m) + '°' }),
            el('div', { style: 'font-size:20px;margin-top:4px', text: w[1] + ' · gefühlt ' + Math.round(c.apparent_temperature) + '°' })]),
          el('div', { cls: 'wind-gross' + (windStark ? ' stark' : '') }, [
            el('small', { text: '💨 Wind' }),
            el('b', { text: Math.round(c.wind_speed_10m) + ' km/h' }),
            el('div', { text: RICHTUNG[Math.round(c.wind_direction_10m / 45) % 8] + ' · Böen ' + Math.round(c.wind_gusts_10m) + ' km/h' })
          ])
        ]),
        el('div', { cls: 'werte' }, [
          nullgrad !== null && nullgrad !== undefined ? wert('Nullgradgrenze', Math.round(nullgrad / 50) * 50 + ' m') : null,
          d && d.sunrise ? wert('☀️ Sonne', hhmm(ortsZeit(d.sunrise[0])) + ' – ' + hhmm(ortsZeit(d.sunset[0]))) : null,
          d ? wert('Wind heute max.', rund(d.wind_speed_10m_max[0]) + ' km/h, Böen ' + rund(d.wind_gusts_10m_max[0])) : null
        ])
      ]));
    }

    // 4) Snowparks
    if (laaxDaten && laaxDaten.parks) {
      var parkBox = el('div', { cls: 'karte' }, [
        el('div', { cls: 'zeile' }, [el('h2', { cls: 'wachsen', style: 'margin:2px 0 8px', text: '🏂 Snowparks: ' + (laaxDaten.parksOffen !== null ? laaxDaten.parksOffen : '?') + ' von ' + (laaxDaten.parksTotal || laaxDaten.parks.length) + ' offen' }),
          el('div', { cls: 'leise', text: 'Lifte ' + rund(laaxDaten.lifteOffen) + '/' + rund(laaxDaten.lifteTotal) + ' · Pisten ' + rund(laaxDaten.pistenOffen) + '/' + rund(laaxDaten.pistenTotal) })])
      ]);
      var pl = el('div', { cls: 'parks' });
      laaxDaten.parks.forEach(function (p) {
        var cls = p.status === 'open' ? 'offen' : (p.status === 'soon' || p.status === 'preparing' || p.status === 'scheduled' ? 'bald' : 'zu');
        var txt = cls === 'offen' ? 'Offen' : (cls === 'bald' ? (p.info || 'Öffnet bald') : 'Geschlossen');
        pl.appendChild(el('div', { cls: 'park ' + cls }, [el('span', { cls: 'punkt' }), el('span', { cls: 'wachsen', text: p.name }), el('small', { text: txt })]));
      });
      parkBox.appendChild(pl);
      var stand = laaxDaten.stand ? new Date(laaxDaten.stand) : null;
      parkBox.appendChild(el('div', { cls: 'leise', style: 'margin-top:8px', text: 'Live-Status von LAAX' + (stand && !isNaN(stand) ? ' · Stand ' + hhmm(stand) : '') }));
      v.appendChild(parkBox);
    }

    // 5) Die nächsten Tage – Schnee hervorgehoben
    if (d || (laaxDaten && laaxDaten.prognose && laaxDaten.prognose.tage)) {
      v.appendChild(el('h2', { text: 'Die nächsten Tage' }));
      var tage = el('div', { cls: 'karte', style: 'padding:4px 14px' });
      var lt = laaxDaten && laaxDaten.prognose && laaxDaten.prognose.tage ? laaxDaten.prognose.tage : [];
      var anzahl = d ? d.time.length : lt.length;
      for (var n = 0; n < anzahl; n++) {
        var dt = d ? ortsZeit(d.time[n] + 'T12:00') : ortsZeit(lt[n].datum + 'T12:00');
        var cm = lt[n] && lt[n].schnee !== null ? lt[n].schnee : (d ? d.snowfall_sum[n] : 0);
        var code = d ? d.weather_code[n] : (cm >= 1 ? 73 : 2);
        tage.appendChild(el('div', { cls: 'tag' + (cm >= 1 ? ' schneetag' : '') }, [
          el('div', { cls: 'name', text: tagName(dt, n) }),
          el('div', { cls: 's', text: wmo(code)[0] }),
          el('div', { cls: 'mm' }, [cm >= 1 ? el('span', { cls: 'schnee-cm', text: '❄️ ' + Math.round(cm) + ' cm' }) : (d ? wmo(code)[1] : ''),
            d ? el('span', { cls: 'leise', text: ' · Wind bis ' + rund(d.wind_speed_10m_max[n]) + ' km/h' }) : null]),
          d ? el('div', { cls: 't' }, [el('span', { cls: 'min', text: rund(d.temperature_2m_min[n]) + '°' }), el('b', { text: rund(d.temperature_2m_max[n]) + '°' })]) : null
        ]));
      }
      v.appendChild(tage);
    }
    v.appendChild(el('div', { cls: 'leise', style: 'margin-top:10px', text: 'Schneehöhe, Parks und Schneeprognose: LAAX (infosnow, SLF, MeteoNews). Wetter und Wind: Open-Meteo (u. a. MeteoSchweiz-Modelle).' }));
  }
  function wert(titel, inhalt) { return el('div', { cls: 'wert' }, [el('small', { text: titel }), el('b', { text: inhalt })]); }
  function wetterKurzinfo() {
    var b = $('info-wetter');
    var csg = laaxStation('crap-sogn-gion');
    var teile = [];
    if (csg && csg.schnee !== null) teile.push('❄️ ' + csg.schnee + ' cm');
    if (wetterDaten) teile.push((teile.length ? '' : wmo(wetterDaten.current.weather_code)[0] + ' ') + Math.round(wetterDaten.current.temperature_2m) + '°');
    b.textContent = teile.length ? teile.join(' · ') + ' Crap Sogn Gion' : '';
  }

  /* ---------- Webcam ---------- */
  var camIndex = laden('cam', 0);
  if (!WEBCAMS[camIndex]) camIndex = 0;
  var camGeladen = null, camTimer = null, camMittag = false;
  // Bild von 12:00 Uhr (heute, oder gestern falls es noch nicht Mittag ist)
  function mittagsBild(cam) {
    var d = new Date();
    if (d.getHours() < 13) d = new Date(d.getTime() - 86400000);
    var tag = d.getFullYear() + '-' + zwei(d.getMonth() + 1) + '-' + zwei(d.getDate());
    return { url: cam.archiv + tag + '/12-00-00/' + tag + '-12-00-00_default.jpg', text: (d.getDate() === new Date().getDate() ? 'heute' : 'gestern') + ' 12:00 Uhr' };
  }
  function zeichneWebcam() {
    var v = $('ansicht-webcam');
    leeren(v);
    var cam = WEBCAMS[camIndex];
    var auswahl = el('div', { cls: 'cam-auswahl filter' });
    WEBCAMS.forEach(function (c, i) {
      auswahl.appendChild(el('button', { type: 'button', cls: i === camIndex ? 'aktiv' : '', text: c.name, on: { click: function () { camIndex = i; speichern('cam', i); zeichneWebcam(); } } }));
    });
    var stunde = new Date().getHours();
    if (stunde >= 17 || stunde < 8) {
      auswahl.appendChild(el('button', { type: 'button', cls: camMittag ? 'aktiv' : '', text: camMittag ? '🌙 Live-Bild' : '☀️ Tagesbild 12:00',
        on: { click: function () { camMittag = !camMittag; zeichneWebcam(); } } }));
    } else camMittag = false;
    v.appendChild(auswahl);
    var rahmen = el('div', { cls: 'cam-rahmen' });
    var img = el('img', { alt: 'Webcam ' + cam.name });
    var fuss = el('div', { cls: 'cam-fuss leise', text: 'Lade Bild …' });
    img.addEventListener('load', function () {
      camGeladen = new Date();
      fuss.textContent = cam.name + (camMittag ? ' · Bild von ' + mittagsBild(cam).text : '') + ' · Panorama mit dem Finger verschieben · geladen ' + hhmm(camGeladen) + ' · aktualisiert alle 5 Minuten · Bild: LAAX / Roundshot';
      // Ausschnitt: vergrössert und nach unten verschoben (Park/Pisten statt Berge)
      var zoom = cam.zoom || 1, hb = rahmen.clientHeight;
      img.style.height = Math.round(hb * zoom) + 'px';
      img.style.marginTop = -Math.round(hb * (zoom - 1) * (cam.hoch === undefined ? 0.5 : cam.hoch)) + 'px';
      if (!img._positioniert) { rahmen.scrollLeft = Math.max(0, img.offsetWidth * cam.start - rahmen.clientWidth * 0.1); img._positioniert = true; }
    });
    img.addEventListener('error', function () { fuss.textContent = 'Webcam-Bild gerade nicht erreichbar.'; });
    function neu() {
      img.src = camMittag ? mittagsBild(cam).url : 'https://laax.roundshot.com/cams/' + cam.id + '/default?t=' + Math.floor(Date.now() / 300000);
    }
    neu();
    rahmen.appendChild(img);
    v.appendChild(rahmen);
    v.appendChild(fuss);
    clearInterval(camTimer);
    camTimer = setInterval(function () { if (aktiverTab === 'webcam') neu(); }, 300000);
  }

  /* ---------- Timer ---------- */
  var timers = laden('timer', []); // {id, name, dauer, ende, pause(ms Rest)|null, klingelt}
  var eigeneMin = laden('eigeneMin', 10);
  var alarmTon = null, alarmAktiv = null, blinkTimer = null;

  // Signalton als WAV erzeugen (spielt über <audio>, damit er auch bei
  // Stummschalter auf iOS hörbar ist – Lautstärke am iPad muss aufgedreht sein)
  function erzeugeTon() {
    var rate = 22050, dauer = 1.6, n = Math.floor(rate * dauer);
    var buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    function s(o, t) { for (var i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); }
    s(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    s(36, 'data'); dv.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var t = i / rate, an = (t % 0.4) < 0.2 && t < 1.2;
      var v = an ? Math.sin(2 * Math.PI * 880 * t) * 0.6 * Math.min(1, ((t % 0.4) * 50)) : 0;
      dv.setInt16(44 + i * 2, v * 32767, true);
    }
    var a = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
    a.loop = true; a.preload = 'auto';
    return a;
  }
  // iOS erlaubt Ton nur nach einer Berührung: einmal stumm "entsperren"
  function tonEntsperren() {
    if (!alarmTon) alarmTon = erzeugeTon();
    alarmTon.muted = true;
    var p = alarmTon.play();
    var stop = function () { if (!alarmAktiv) { alarmTon.pause(); alarmTon.currentTime = 0; } alarmTon.muted = false; };
    if (p && p.then) p.then(stop).catch(function () { alarmTon.muted = false; }); else stop();
    document.removeEventListener('touchend', tonEntsperren);
    document.removeEventListener('click', tonEntsperren);
  }
  document.addEventListener('touchend', tonEntsperren);
  document.addEventListener('click', tonEntsperren);

  function timerSpeichern() { speichern('timer', timers); }
  function starteTimer(sekunden, name) {
    timers.push({ id: Date.now() + Math.random(), name: name || '', dauer: sekunden * 1000, ende: Date.now() + sekunden * 1000, pause: null, klingelt: false });
    timerSpeichern();
    if (aktiverTab === 'timer') zeichneTimer();
    timerTick();
  }
  function restMs(t) { return t.pause !== null ? t.pause : t.ende - Date.now(); }
  function dauerText(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sek = s % 60;
    return (h ? h + ':' + zwei(m) : m) + ':' + zwei(sek);
  }
  function klingeln(t) {
    t.klingelt = true; timerSpeichern();
    alarmAktiv = t;
    $('alarm-text').textContent = (t.name ? t.name + ' – ' : '') + 'Timer abgelaufen';
    $('alarm').classList.remove('versteckt');
    if (!alarmTon) alarmTon = erzeugeTon();
    alarmTon.muted = false; alarmTon.currentTime = 0;
    var p = alarmTon.play(); if (p && p.catch) p.catch(function () { /* Ton gesperrt */ });
    clearInterval(blinkTimer);
    blinkTimer = setInterval(function () { $('alarm').classList.toggle('blink'); }, 600);
  }
  function alarmStopp() {
    if (alarmAktiv) { var id = alarmAktiv.id; timers = timers.filter(function (x) { return x.id !== id; }); timerSpeichern(); }
    alarmAktiv = null;
    if (alarmTon) { alarmTon.pause(); alarmTon.currentTime = 0; }
    clearInterval(blinkTimer);
    $('alarm').classList.add('versteckt');
    if (aktiverTab === 'timer') zeichneTimer();
    timerTick();
  }
  $('alarm-stopp').addEventListener('click', alarmStopp);

  var timerAnzeigen = {};
  function timerTick() {
    var naechster = null;
    timers.forEach(function (t) {
      var r = restMs(t);
      if (r <= 0 && t.pause === null && !t.klingelt && !alarmAktiv) klingeln(t);
      if (r > 0 && (!naechster || r < restMs(naechster))) naechster = t;
      var a = timerAnzeigen[t.id];
      if (a) {
        a.rest.textContent = dauerText(r);
        a.balken.style.width = Math.min(100, 100 * (1 - Math.max(0, r) / t.dauer)) + '%';
      }
    });
    // Falls ein zweiter Timer abgelaufen ist, während einer klingelt
    if (!alarmAktiv) { for (var i = 0; i < timers.length; i++) if (timers[i].klingelt) { klingeln(timers[i]); break; } }
    var chip = $('info-timer');
    if (naechster) { chip.textContent = '⏱ ' + (naechster.name ? naechster.name + ' ' : '') + dauerText(restMs(naechster)) + (naechster.pause !== null ? ' ⏸' : ''); chip.classList.remove('versteckt'); }
    else chip.classList.add('versteckt');
  }
  function zeichneTimer() {
    var v = $('ansicht-timer');
    leeren(v);
    timerAnzeigen = {};
    v.appendChild(el('h1', { text: '⏱ Timer' }));
    if (timers.length) {
      timers.forEach(function (t) {
        var rest = el('div', { cls: 'rest', text: dauerText(restMs(t)) });
        var balken = el('div');
        timerAnzeigen[t.id] = { rest: rest, balken: balken };
        v.appendChild(el('div', { cls: 'lauf' + (restMs(t) <= 0 ? ' fertig' : '') }, [
          el('div', { cls: 'zeile' }, [el('div', { cls: 'wachsen' }, [el('div', { cls: 'leise', text: (t.name || 'Timer') + ' · ' + dauerText(t.dauer) }), rest])]),
          el('div', { cls: 'balken' }, [balken]),
          el('button', { cls: 'knopf', type: 'button', text: '+1 Min', on: { click: function () { if (t.pause !== null) t.pause += 60000; else t.ende += 60000; t.dauer += 60000; timerSpeichern(); timerTick(); } } }),
          el('button', { cls: 'knopf', type: 'button', text: t.pause !== null ? '▶ Weiter' : '⏸ Pause', on: { click: function () {
            if (t.pause !== null) { t.ende = Date.now() + t.pause; t.pause = null; } else { t.pause = Math.max(0, t.ende - Date.now()); }
            timerSpeichern(); zeichneTimer();
          } } }),
          el('button', { cls: 'knopf gefahr', type: 'button', text: '✕ Löschen', on: { click: function () { timers = timers.filter(function (x) { return x.id !== t.id; }); timerSpeichern(); zeichneTimer(); timerTick(); } } })
        ]));
      });
    }
    v.appendChild(el('h2', { text: 'Neuer Timer' }));
    var name = el('input', { type: 'text', placeholder: 'Name (optional), z. B. Nudeln', maxlength: '30', autocomplete: 'off' });
    var anzeige = el('span', { text: eigeneMin + ' Min' });
    function aendern(d) { eigeneMin = Math.max(1, Math.min(240, eigeneMin + d)); anzeige.textContent = eigeneMin + ' Min'; speichern('eigeneMin', eigeneMin); }
    v.appendChild(el('div', { cls: 'eigener' }, [
      name,
      el('div', { cls: 'stepper' }, [
        el('button', { type: 'button', text: '−', on: { click: function () { aendern(-1); } } }), anzeige,
        el('button', { type: 'button', text: '+', on: { click: function () { aendern(1); } } })
      ]),
      el('button', { cls: 'knopf primaer', type: 'button', text: '▶ Start', on: { click: function () { starteTimer(eigeneMin * 60, name.value.trim()); } } })
    ]));
    v.appendChild(el('h2', { text: 'Schnellwahl' }));
    var vw = el('div', { cls: 'vorwahl' });
    [[1, ''], [3, 'Ei weich'], [5, ''], [8, 'Ei hart'], [10, 'Pasta'], [12, ''], [15, ''], [20, 'Reis'], [25, ''], [30, ''], [45, ''], [60, '']].forEach(function (p) {
      vw.appendChild(el('button', { type: 'button', on: { click: function () { starteTimer(p[0] * 60, name.value.trim() || p[1]); } } }, [p[0] + ' Min', p[1] ? el('small', { text: p[1] }) : null]));
    });
    v.appendChild(vw);
    v.appendChild(el('div', { cls: 'leise', text: 'Tipp: Das iPad nicht sperren und die Lautstärke aufdrehen, damit der Alarm zu hören ist.' }));
    timerTick();
  }

  /* ---------- Hinweis-Einblendung ---------- */
  var hinweisEl = null, hinweisTimer = null;
  function zeigeHinweis(t) {
    if (!hinweisEl) {
      hinweisEl = el('div', { style: 'position:fixed;left:50%;bottom:108px;-webkit-transform:translateX(-50%);transform:translateX(-50%);background:#2e7d4a;color:#fff;padding:12px 20px;border-radius:14px;z-index:40;font-size:18px' });
      document.body.appendChild(hinweisEl);
    }
    hinweisEl.textContent = t; hinweisEl.style.display = 'block';
    clearTimeout(hinweisTimer); hinweisTimer = setTimeout(function () { hinweisEl.style.display = 'none'; }, 2200);
  }

  /* ---------- Navigation ---------- */
  var aktiverTab = null;
  var ZEICHNER = { rezepte: zeichneRezepte, bus: zeichneBus, wetter: zeichneWetter, webcam: zeichneWebcam, timer: zeichneTimer };
  function zeigeTab(tab) {
    if (!ZEICHNER[tab]) tab = 'rezepte';
    if (!$('ebene').classList.contains('versteckt')) { $('ebene').classList.add('versteckt'); leeren($('ebene')); }
    aktiverTab = tab;
    var bs = document.querySelectorAll('#leiste button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('aktiv', bs[i].getAttribute('data-tab') === tab);
    var vs = document.querySelectorAll('.ansicht');
    for (var j = 0; j < vs.length; j++) vs[j].classList.toggle('aktiv', vs[j].id === 'ansicht-' + tab);
    if (tab !== 'webcam') clearInterval(camTimer);
    ZEICHNER[tab]();
    speichern('tab', tab);
    if (tab === 'bus') ladeBus().then(function () { busKurzinfo(); if (aktiverTab === 'bus') zeichneBus(); });
  }
  var tabKnoepfe = document.querySelectorAll('[data-tab]');
  for (var t = 0; t < tabKnoepfe.length; t++) {
    tabKnoepfe[t].addEventListener('click', function (e) { zeigeTab(e.currentTarget.getAttribute('data-tab')); });
  }
  $('neu-laden').addEventListener('click', function () { window.location.reload(); });

  /* ---------- Einstellungen ---------- */
  function darstellungAnwenden() { document.body.classList.toggle('einfach', !!laden('einfach', false)); }
  darstellungAnwenden();
  function zeigeEinstellungen() {
    var inhalt = el('div', { cls: 'karte' });
    function schalter(titel, text, an, aendern) {
      return el('button', { type: 'button', cls: 'schalter' + (an ? ' an' : ''), on: { click: function () { aendern(); zeigeEinstellungen(); } } }, [
        el('span', { cls: 'wachsen' }, [titel, el('div', { cls: 'leise', text: text })]), el('span', { cls: 'knebel' })
      ]);
    }
    inhalt.appendChild(schalter('Glaseffekt mit Unschärfe', 'Schöner Liquid-Glass-Look. Falls es auf dem iPad ruckelt, ausschalten.', !laden('einfach', false),
      function () { speichern('einfach', !laden('einfach', false)); darstellungAnwenden(); }));
    oeffneEbene('Einstellungen', [inhalt,
      el('div', { cls: 'leise', text: 'Alle Daten (Einkaufsliste, Timer, Einstellungen) bleiben nur auf diesem iPad gespeichert.' })]);
  }
  $('einstellungen').addEventListener('click', zeigeEinstellungen);

  /* ---------- Uhr & regelmässige Aktualisierung ---------- */
  function uhr() {
    var d = new Date();
    $('uhr-zeit').textContent = hhmm(d);
    $('uhr-datum').textContent = datumLang(d);
  }
  uhr();
  setInterval(function () { uhr(); timerTick(); }, 1000);

  var letzterBus = 0, letztesWetter = 0, letzteMinute = -1;
  function regelmaessig() {
    var jetzt = Date.now();
    var busIntervall = aktiverTab === 'bus' ? 30000 : 120000;
    if (jetzt - letzterBus > busIntervall) {
      letzterBus = jetzt;
      ladeBus().then(function () { busKurzinfo(); if (aktiverTab === 'bus') zeichneBus(); });
    }
    if (jetzt - letztesWetter > 10 * 60000) {
      letztesWetter = jetzt;
      Promise.all([ladeWetter(), ladeLaax()]).then(function () { wetterKurzinfo(); if (aktiverTab === 'wetter') zeichneWetter(); });
    }
    var m = new Date().getMinutes();
    if (m !== letzteMinute) {
      letzteMinute = m; busKurzinfo();
      if (aktiverTab === 'bus') zeichneBus();
      // Um Mitternacht neue Vorschläge
      if (aktiverTab === 'rezepte' && rezeptModus === 'vorschlaege' && new Date().getHours() === 0 && m === 0) zeichneRezepte();
    }
  }
  setInterval(regelmaessig, 5000);

  // Nach dem Aufwachen des iPads sofort aktualisieren
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { letzterBus = 0; regelmaessig(); timerTick(); }
  });

  zeigeTab(laden('tab', 'rezepte'));
  timerTick();
  regelmaessig();

  // Für automatische Tests
  window.__kd = { tagesVorschlaege: tagesVorschlaege, preis: preis, gemueseProPortion: gemueseProPortion, parseZeit: parseZeit };
})();
