#!/usr/bin/env python3
"""Holt öffentliche LAAX-Livedaten (Schneehöhe, Snowparks, Schneefall-Prognose)
von der Karten-Schnittstelle, die auch laax.com verwendet, und schreibt eine
kleine JSON-Datei für das Küchendisplay. Nur Standardbibliothek, nur lesend."""
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone

BASIS = "https://www.xplores.ch/api/public/maps/b09f74b0-e9e6-4683-91fe-1d97efcb104b"
PARK_NAME = re.compile(r"park|pipe|kicker|p60", re.I)


def hole(pfad):
    req = urllib.request.Request(BASIS + pfad, headers={"User-Agent": "kuechendisplay-datenabruf"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def objekte(x, aus):
    if isinstance(x, dict):
        if "publicId" in x and "name" in x and "type" in x:
            aus.append(x)
        for v in x.values():
            objekte(v, aus)
    elif isinstance(x, list):
        for v in x:
            objekte(v, aus)
    return aus


def text(t, std=""):
    if isinstance(t, dict):
        return str(t.get("de") or t.get("en") or std)[:120]
    return str(t or std)[:120]


def zahl(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def main(ziel):
    wetter = hole("/weather?locale=de")
    betrieb = hole("/operations?includeMachineTranslations=1")
    inhalt = hole("/content?includeTimeZone=1")
    pub_pfad = None
    # Die Publikation (Namen der Anlagen) ist versioniert; Version aus den Betriebsdaten
    version = betrieb.get("publicationVersion")
    karte = urllib.request.urlopen(urllib.request.Request(
        "https://www.laax.com/de/map", headers={"User-Agent": "kuechendisplay-datenabruf"}), timeout=60).read().decode("utf-8", "replace")
    m = re.search(r"/api/public/maps/b09f74b0-e9e6-4683-91fe-1d97efcb104b(/publications/%s/[0-9a-f]+[^\"\\]*)" % version, karte)
    if m:
        pub_pfad = m.group(1)
    status = {s.get("resortObjectPublicId"): s.get("effective") or {} for s in betrieb.get("operatingStates", [])}

    parks = []
    if pub_pfad:
        for o in objekte(hole(pub_pfad), []):
            if o.get("type") == "slope" and PARK_NAME.search(text(o.get("name"))):
                e = status.get(o["publicId"], {})
                parks.append({"name": text(o.get("name")), "status": str(e.get("status") or "unbekannt")[:20],
                              "info": text(e.get("message"))})
    parks.sort(key=lambda p: (p["status"] != "open", p["name"]))

    stationen = []
    for s in (wetter.get("weather") or {}).get("stations", []):
        sn = s.get("snow") or {}
        stationen.append({"id": str(s.get("id"))[:40], "name": text(s.get("label")), "hoehe": zahl(s.get("elevationMeters")),
                          "schnee": zahl(sn.get("height")), "neu24h": zahl(sn.get("new24h")), "art": str(sn.get("kind") or "")[:20],
                          "ort": text((sn.get("place") or {}).get("label")), "verlauf": [
                              {"tag": str(r.get("day"))[:10], "schnee": zahl(r.get("height"))} for r in (sn.get("recent") or [])][-8:]})

    prognose = {}
    for f in wetter.get("forecast", []):
        if f.get("id") == "crap-sogn-gion":
            prognose = {"tage": [{"datum": str(d.get("date"))[:10], "schnee": round(zahl(d.get("snowfallCentimeters")) or 0, 1),
                                  "min": zahl(d.get("minTemperature")), "max": zahl(d.get("maxTemperature"))} for d in f.get("days", [])],
                        "stunden": [round(zahl(h.get("snowfallCentimeters")) or 0, 1) for h in f.get("hours", [])]}
    zusammen = wetter.get("summary") or {}
    daten = {
        "stand": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "quelle": "LAAX / infosnow / SLF via xplores.ch",
        "parks": parks,
        "parksOffen": zahl((zusammen.get("snowParks") or {}).get("open")),
        "parksTotal": zahl((zusammen.get("snowParks") or {}).get("total")),
        "lifteOffen": zahl((zusammen.get("lifts") or {}).get("open")),
        "lifteTotal": zahl((zusammen.get("lifts") or {}).get("total")),
        "pistenOffen": zahl((zusammen.get("slopesOpen") or {}).get("open")),
        "pistenTotal": zahl((zusammen.get("slopesOpen") or {}).get("total")),
        "stationen": stationen,
        "prognose": prognose,
        "verfuegbar": bool((inhalt.get("content") or {}).get("available", True)),
    }
    with open(ziel, "w", encoding="utf-8") as f:
        json.dump(daten, f, ensure_ascii=False, separators=(",", ":"))
    print("Parks:", len(parks), "Stationen:", len(stationen))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "laax.json")
