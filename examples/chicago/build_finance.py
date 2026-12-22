"""Build data/finance.json: campaign money for each candidate in data/races.json.

For Chicago alderperson races, where each race's id is its ward number ("1" to "50").

Usage: uv run examples/chicago/build_finance.py [--cache DIR] [--offline]

The figures come from the Illinois State Board of Elections bulk files, the same
source Illinois Sunshine (illinoissunshine.org) uses, and match what Sunshine shows:
  - funds available at the end of the committee's latest quarterly report
  - large contributions ($1,000 and up, reported within days on Schedule A-1)
    received since that report
  - money raised, spent and owed in that report, and raised since April 2023
Each committee links to its Illinois Sunshine page.

Candidates are matched to committees by name, through the State Board's candidate
records and then committee names. The script prints every match so they can be
checked. Put corrections in data/finance_overrides.json, as
{"ward": {"candidate name": [committee IDs]}}. The ID is the number in the committee's
Illinois Sunshine link. An empty list means the candidate has no committee.

The contributions file is over 1 GB. It is in filing order, so the script finds
where recent filings start and downloads only the end of it.
"""

import argparse, csv, io, json, re, sys, unicodedata, urllib.request
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = "https://www.elections.il.gov/campaigndisclosuredatafiles/"
SUNSHINE = "https://illinoissunshine.org/committees/{}/"
CYCLE_START = "2023-04-01"  # money raised since the 2023 municipal election
SMALL_FILES = ["Candidates", "CmteCandidateLinks", "Committees", "D2Totals", "FiledDocs"]
UA = {"User-Agent": "endorsement-committee-app/1.0"}

csv.field_size_limit(10**9)


# ---------- downloading ----------

def fetch(url, headers=None):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    return urllib.request.urlopen(req, timeout=600)


def download(name, cache, offline):
    path = cache / f"{name}.txt"
    if offline and path.exists():
        return path
    print(f"Downloading {name}.txt…", file=sys.stderr)
    tmp = path.with_suffix(".part")
    with fetch(BASE + name + ".txt") as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    tmp.replace(path)
    return path


def read_table(path):
    with open(path, encoding="latin-1", newline="") as f:
        return list(csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE))


ROW_START = re.compile(r"^\d+\t\d+\t\d+\t")


def receipts_tail(min_doc_id, cache, offline, margin=4 << 20):
    """Rows of Receipts.txt from filings with ID >= min_doc_id.

    The file is in insertion order, and filing IDs rise with it, so a binary search
    on the FiledDocID column finds where those filings start. A few MB before that
    point are also downloaded, in case the order isn't perfectly strict.
    """
    path = cache / "Receipts-tail.txt"
    meta = cache / "Receipts-tail.json"
    if not (offline and path.exists() and json.loads(meta.read_text())["min_doc_id"] <= min_doc_id):
        url = BASE + "Receipts.txt"
        with fetch(url, {"Range": "bytes=0-0"}) as r:
            size = int(r.headers["Content-Range"].split("/")[1])

        def doc_at(offset):
            with fetch(url, {"Range": f"bytes={offset}-{offset + 16384}"}) as r:
                lines = r.read().decode("latin-1").split("\n")[1:]
            for line in lines:
                if ROW_START.match(line):
                    return int(line.split("\t")[2])
            return None

        lo, hi = 0, size
        while hi - lo > (1 << 20):
            mid = (lo + hi) // 2
            d = doc_at(mid)
            if d is not None and d >= min_doc_id:
                hi = mid
            else:
                lo = mid
        start = max(0, lo - margin)
        print(f"Downloading the last {(size - start) / 1e6:.0f} MB of Receipts.txt…", file=sys.stderr)
        tmp = path.with_suffix(".part")
        with fetch(url, {"Range": f"bytes={start}-"}) as r, open(tmp, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        tmp.replace(path)
        meta.write_text(json.dumps({"min_doc_id": min_doc_id, "start": start}))

    text = path.read_text(encoding="latin-1")
    rows, cur = [], None
    header = ("ID CommitteeID FiledDocID ETransID LastOnlyName FirstName RcvDate Amount AggregateAmount LoanAmount "
              "Occupation Employer Address1 Address2 City State Zip D2Part Description VendorLastOnlyName "
              "VendorFirstName VendorAddress1 VendorAddress2 VendorCity VendorState VendorZip Archived Country "
              "RedactionRequested").split()
    lines = text.split("\n")[1:]  # the first line is cut off by the range
    first_doc = None
    for line in lines:
        line = line.rstrip("\r")
        if ROW_START.match(line):
            if cur is not None:
                rows.append(cur)
            cur = line
        elif cur is not None:
            cur += " " + line  # a description with a line break in it
    if cur is not None:
        rows.append(cur)
    out = []
    for line in rows:
        f = line.split("\t")
        if len(f) < len(header):
            continue
        r = dict(zip(header, f))
        if first_doc is None:
            first_doc = int(r["FiledDocID"])
        out.append(r)
    if first_doc is None or first_doc >= min_doc_id:
        sys.exit("The downloaded part of Receipts.txt starts too late. Raise the margin and run again.")
    return out


# ---------- matching ----------

def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z ]", " ", s.replace("-", " ")).split()


SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}


def name_parts(name):
    """First names (with nicknames), all given names, and the name's tokens."""
    nick = [t for q in re.findall(r"[\"“”]([^\"“”]+)[\"“”]", name) for t in norm(q)]
    toks = [t for t in norm(re.sub(r"[\"“”][^\"“”]+[\"“”]", " ", name)) if t not in SUFFIXES]
    toks = [t for t in toks if len(t) > 1 or t == toks[-1]]
    first = [t for t in toks[:-1] if len(t) > 1][:1] + nick
    return set(first), set(toks[:-1]) | set(nick), toks


def ward_of(district):
    m = re.search(r"\d+", district)
    return m.group(0).lstrip("0") if m else None


def first_ok(first, given, isbe_first, strict):
    """Whether a State Board first name fits the roster name. Loose: same initial
    as the first name or a nickname. Strict: the same name, or one starts the other."""
    f = norm(isbe_first)
    if not f:
        return not strict
    if given & set(f):
        return True
    if strict:
        return any(len(g) >= 3 and (g.startswith(f[0][:3]) or f[0].startswith(g)) for g in first)
    return any(g[0] == f[0][0] for g in first)


NOT_ALDER = re.compile(r"committee ?(person|man|woman)|state rep|senat|congress|judge|mayor|clerk|treasurer", re.I)


def match_candidate(ward, name, cands, links, cmtes):
    first, given, toks = name_parts(name)
    last = toks[-1]
    same, other = [], []
    for r in cands:
        ln = norm(r["LastName"])
        # The roster's last name is in theirs ("Pouw Cunningham"), or theirs is part
        # of the roster's double surname ("Rodriguez" for "Rodríguez Sánchez").
        if not ln or not (last in ln or set(ln) <= set(toks[1:])):
            continue
        w = ward_of(r["District"])
        if w in (ward, None) and first_ok(first, given, r["FirstName"], strict=False):
            same.append(r)
        elif first_ok(first, given, r["FirstName"], strict=True):
            other.append(r)  # usually an incumbent whose ward number changed in the 2023 remap
    how = "candidate record" if same else "candidate record, other ward"
    ids = {c for r in (same or other) for c in links[r["ID"]]}
    found = [cmtes[i] for i in ids if i in cmtes and cmtes[i]["Status"] == "A" and cmtes[i]["TypeOfCommittee"] == "Candidate"]
    if not found:
        how = "committee name"
        for c in cmtes.values():
            if c["Status"] != "A" or c["TypeOfCommittee"] != "Candidate":
                continue
            words = set(norm(c["Name"] + " " + c["Purpose"]))
            if (last in words and first & words and re.search(r"alder|ward", c["Purpose"], re.I)
                    and ward_of(c["Purpose"]) in (ward, None)):
                found.append(c)
    found = [c for c in found if not NOT_ALDER.search(c["Name"] + " " + c["Purpose"])]
    return found, how


# ---------- figures ----------

def money(v):
    try:
        return round(float(v or 0), 2)
    except ValueError:
        return 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(ROOT / ".cache" / "isbe"), help="where to keep the downloaded files")
    ap.add_argument("--offline", action="store_true", help="reuse files already in the cache")
    args = ap.parse_args()
    cache = Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)

    races = json.loads((ROOT / "data" / "races.json").read_text())
    roster = {r["id"]: [c["name"] for c in r["candidates"]] for r in races if r["id"].isdigit()}
    ovr_path = ROOT / "data" / "finance_overrides.json"
    overrides = json.loads(ovr_path.read_text()) if ovr_path.exists() else {}
    t = {n: read_table(download(n, cache, args.offline)) for n in SMALL_FILES}

    cands = [r for r in t["Candidates"] if r["Office"].strip().lower().startswith("alder")]
    links = defaultdict(set)
    for r in t["CmteCandidateLinks"]:
        links[r["CandidateID"]].add(r["CommitteeID"])
    cmtes = {r["ID"]: r for r in t["Committees"]}
    docs = {r["ID"]: r for r in t["FiledDocs"]}

    # Latest version of each report: amendments replace the original for the same period.
    reports = defaultdict(dict)
    for r in t["D2Totals"]:
        d = docs.get(r["FiledDocID"])
        if not d or r.get("Archived") == "True":
            continue
        key = (d["RptPdBegDate"][:10], d["RptPdEndDate"][:10])
        prev = reports[r["CommitteeID"]].get(key)
        if not prev or d["RcvdDateTime"] > prev[0]["RcvdDateTime"]:
            reports[r["CommitteeID"]][key] = (d, r)

    # Match every candidate to committees.
    matched, review = {}, []
    for ward, names in roster.items():
        for name in names:
            if name in overrides.get(ward, {}):
                ids = [str(i) for i in overrides[ward][name]]
                found, how = [cmtes[i] for i in ids if i in cmtes], "override"
            else:
                found, how = match_candidate(ward, name, cands, links, cmtes)
            keep = []
            for c in found:
                reps = sorted(reports.get(c["ID"], {}).values(), key=lambda x: x[0]["RptPdEndDate"])
                last = reps[-1] if reps else None
                if how != "override" and last and (last[0]["DocName"].strip() == "Final" or last[0]["RptPdEndDate"][:10] < "2025-01-01"):
                    review.append((ward, name, f"skipped {c['Name']} ({c['ID']}): last report {last[0]['DocName'].strip()} {last[0]['RptPdEndDate'][:10]}"))
                    continue
                keep.append((c, reps))
            matched[(ward, name)] = keep
            review.append((ward, name, f"[{how}] " + ("; ".join(f"{c['Name']} ({c['ID']})" for c, _ in keep) or "no committee")))

    # Receipts needed: large contributions since each committee's latest report.
    since = {}
    for keep in matched.values():
        for c, reps in keep:
            since[c["ID"]] = reps[-1][0]["RptPdEndDate"][:10] if reps else c["CreationDate"][:10]
    cutoff = min(since.values(), default=str(date.today()))
    floor = str(date.today() - timedelta(days=400))
    if cutoff < floor:
        print(f"Note: large contributions before {floor} aren't counted.", file=sys.stderr)
        cutoff = floor
    min_doc = min(int(d["ID"]) for d in docs.values() if d["RcvdDateTime"][:10] > cutoff)
    a1_docs = {i for i, d in docs.items() if d["DocName"].strip() == "A-1"}
    large = defaultdict(list)
    for r in receipts_tail(min_doc, cache, args.offline):
        cid = r["CommitteeID"]
        if cid in since and r["FiledDocID"] in a1_docs and r["Archived"] != "True" and r["RcvDate"][:10] > max(since[cid], floor):
            donor = " ".join(x.strip() for x in (r["FirstName"], r["LastOnlyName"]) if x.strip())
            if donor == donor.lower():
                donor = donor.title()  # some filers type names in lowercase
            large[cid].append({"donor": donor, "amount": money(r["Amount"]), "date": r["RcvDate"][:10]})

    out = {}
    for (ward, name), keep in matched.items():
        rows = []
        for c, reps in keep:
            entry = {"id": int(c["ID"]), "name": c["Name"].strip(), "url": SUNSHINE.format(c["ID"])}
            if reps:
                d, r = reps[-1]
                entry["report"] = {
                    "type": d["DocName"].strip(),
                    "end": d["RptPdEndDate"][:10],
                    "fundsAvailable": money(r["EndFundsAvail"]),
                    "raised": money(r["TotalReceipts"]),
                    "spent": money(r["TotalExpend"]),
                    "debts": money(r["TotalDebts"]),
                }
                entry["raisedSinceStart"] = round(sum(money(x[1]["TotalReceipts"]) for x in reps if x[0]["RptPdBegDate"][:10] >= CYCLE_START), 2)
            else:
                entry["formed"] = c["CreationDate"][:10]
            gifts = large.get(c["ID"], [])
            by_donor = defaultdict(float)
            for g in gifts:
                by_donor[g["donor"]] += g["amount"]
            entry["largeSince"] = {
                "after": since[c["ID"]],
                "total": round(sum(g["amount"] for g in gifts), 2),
                "count": len(gifts),
                "top": [{"donor": k, "amount": round(v, 2)} for k, v in sorted(by_donor.items(), key=lambda x: -x[1])[:5]],
            }
            rows.append(entry)
        out.setdefault(ward, {})[name] = rows

    newest = max((d["RcvdDateTime"][:10] for d in docs.values()), default="")
    result = {
        "title": "Campaign money, from State Board of Elections filings (the data behind Illinois Sunshine)",
        "asOf": newest,
        "largeLabel": "Large contributions since ($1,000+)",
        "raisedSinceLabel": "Raised since April 2023",
        "note": "“Funds available” is from each committee’s latest quarterly report. Large contributions ($1,000 or more) "
                "must be reported within days, so they show money raised since then; smaller gifts and spending since the "
                "report won’t show until the next quarterly report. A candidate has no committee on file until they raise "
                "or spend more than $5,000. Click a committee for its full donor list on Illinois Sunshine.",
        "races": out,
    }
    (ROOT / "data" / "finance.json").write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")

    for ward, name, note in review:
        print(f"{ward:>3}  {name:<30} {note}")
    n = sum(1 for v in matched.values() if v)
    print(f"\n{n} of {len(matched)} candidates have a committee. Filings through {newest}.")


if __name__ == "__main__":
    main()
