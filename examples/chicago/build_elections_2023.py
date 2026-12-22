"""Build data/results.json: 2023 Chicago alderperson results for every ward.

Usage: uv run examples/chicago/build_elections_2023.py [--wikitext FILE]

Reads the results tables (the "Election box" templates) from the Wikipedia article
"2023 Chicago aldermanic election". The article cites the Chicago Board of Election
Commissioners' canvass proclamations for the Feb 28 general election and the Apr 4
runoff. The Board's own site refuses automated downloads, so the article is the
source the script can read.

Checks every ward's percentages against its vote counts and stops if they disagree.
"""

import argparse, json, re, sys, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TITLE = "2023 Chicago aldermanic election"
API = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
    {"action": "parse", "page": TITLE, "prop": "wikitext|revid", "format": "json", "formatversion": 2})


def templates(text, prefix):
    """Every {{prefix...}} template in text, with nested templates kept inside."""
    out, i = [], 0
    while (i := text.find("{{" + prefix, i)) != -1:
        depth, j = 0, i
        while j < len(text):
            if text.startswith("{{", j):
                depth += 1; j += 2
            elif text.startswith("}}", j):
                depth -= 1; j += 2
                if depth == 0:
                    break
            else:
                j += 1
        out.append((i, text[i:j]))
        i = j
    return out


def params(tpl):
    body = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", tpl[2:-2], flags=re.S)
    # Hide the pipes inside [[link|text]] and nested templates so they don't split fields.
    body = re.sub(r"\[\[[^\]]*\]\]", lambda m: m.group(0).replace("|", "\x00"), body)
    body = re.sub(r"\{\{[^{}]*\}\}", lambda m: m.group(0).replace("|", "\x00"), body)
    out = {}
    for part in body.split("|")[1:]:
        part = part.replace("\x00", "|")
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def clean_name(s):
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)  # [[link|text]] -> text
    s = re.sub(r"'''?|<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def number(s):
    s = re.sub(r"[,%\s]", "", s or "")
    return float(s) if s else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wikitext", help="read the article's wikitext from this file instead of downloading it")
    args = ap.parse_args()
    if args.wikitext:
        text, revid = Path(args.wikitext).read_text(), None
    else:
        req = urllib.request.Request(API, headers={"User-Agent": "endorsement-committee-app/1.0 (data refresh script)"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                page = json.load(r)["parse"]
        except urllib.error.HTTPError as e:
            if e.code == 429:
                sys.exit("Wikipedia is limiting requests right now. Try again in a few minutes, or save the "
                         "article's wikitext to a file and pass it with --wikitext.")
            raise
        text, revid = page["wikitext"], page["revid"]

    heads = [(m.start(), int(m.group(1))) for m in re.finditer(r"^===\s*(?:\[\[[^|\]]*\|)?Ward (\d+)(?:\]\])?\s*===\s*$", text, re.M)]
    wards, problems = {}, []
    for n, (start, ward) in enumerate(heads):
        section = text[start: heads[n + 1][0] if n + 1 < len(heads) else len(text)]
        rounds = {}
        boxes = [p for p, _ in templates(section, "Election box begin")]
        for b, begin in enumerate(boxes):
            end = boxes[b + 1] if b + 1 < len(boxes) else len(section)
            chunk = section[begin:end]
            title = params(templates(chunk, "Election box begin")[0][1]).get("title", "")
            kind = "runoff" if re.search(r"runoff", title, re.I) else "general"
            rows = []
            for _, tpl in templates(chunk, "Election box"):
                name = tpl[2:].split("|", 1)[0].strip().lower()
                if "candidate" not in name:
                    continue
                p = params(tpl)
                cand = clean_name(p.get("candidate", ""))
                rows.append({
                    "name": re.sub(r"\s*\(incumbent\)", "", cand, flags=re.I),
                    "incumbent": bool(re.search(r"\(incumbent\)", cand, re.I)),
                    "votes": int(number(p.get("votes")) or 0),
                    "pct": number(p.get("percentage")),
                })
            if rows:
                rounds[kind] = rows
        if "general" not in rounds:
            problems.append(f"Ward {ward}: no general election table")
            continue
        for kind, rows in rounds.items():
            total = sum(r["votes"] for r in rows)
            for r in rows:
                if r["pct"] is None:
                    r["pct"] = round(100 * r["votes"] / total, 2)
                elif abs(100 * r["votes"] / total - r["pct"]) > 0.15:
                    problems.append(f"Ward {ward} {kind}: {r['name']} {r['votes']} votes but {r['pct']}%")
        wards[str(ward)] = {"general": rounds["general"], "runoff": rounds.get("runoff")}

    if len(wards) != 50:
        problems.append(f"Found {len(wards)} wards, expected 50")
    if problems:
        sys.exit("\n".join(problems))

    url = "https://en.wikipedia.org/wiki/" + TITLE.replace(" ", "_")
    def rounds_of(r):
        out = [{"title": "General election, Feb 28, 2023", "rows": r["general"]}]
        return out + ([{"title": "Runoff, Apr 4, 2023", "rows": r["runoff"]}] if r["runoff"] else [])

    out = {
        "title": "2023 election results",
        "note": "The 2023 election used today’s ward map. A runoff was held where no candidate won more than half the vote.",
        "source": "Chicago Board of Election Commissioners canvass, as tabulated on Wikipedia",
        "sourceUrl": url + (f"?oldid={revid}" if revid else ""),
        "races": {w: rounds_of(r) for w, r in wards.items()},
    }
    (ROOT / "data" / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    runoffs = [w for w, r in wards.items() if r["runoff"]]
    print(f"50 wards; runoffs in wards {', '.join(runoffs)}")


if __name__ == "__main__":
    main()
