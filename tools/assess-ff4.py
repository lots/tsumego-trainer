#!/usr/bin/env python
"""Assess SGF files against SGF FF[4] syntax/property rules + sgfmill parsing.

Usage: python tools/assess-ff4.py [root-dir]
Default root: problems/  (all *.sgf below it, grouped by top-level folder)
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict

from sgfmill import sgf, sgf_grammar

ROOT = sys.argv[1] if len(sys.argv) > 1 else "problems"
FILES = sorted(glob.glob(os.path.join(ROOT, "**", "*.sgf"), recursive=True))

ROOT_PROPS = {"FF", "GM", "SZ", "CA", "AP", "ST"}
GAMEINFO = {
    "AN", "BR", "BT", "CP", "DT", "EV", "GN", "GC", "ON", "OT", "KM",
    "PB", "PC", "PW", "RE", "RO", "RU", "SO", "TM", "US", "WR", "WT",
}
KNOWN = {
    "B", "W", "KO", "MN", "AB", "AE", "AW", "PL", "C", "DM", "GB", "GW",
    "HO", "N", "UC", "V", "BM", "DO", "IT", "TE", "AR", "CR", "DD", "LB",
    "LN", "MA", "SL", "SQ", "TR", "AP", "CA", "FF", "GM", "ST", "SZ",
    "AN", "BR", "BT", "CP", "DT", "EV", "GN", "GC", "ON", "OT", "KM",
    "PB", "PC", "PW", "RE", "RO", "RU", "SO", "TM", "US", "WR", "WT", "BL",
    "OB", "OW", "WL", "FG", "PM", "VW",
}
SINGLE = {
    "B", "W", "KO", "MN", "PL", "C", "DM", "GB", "GW", "HO", "N", "UC",
    "V", "BM", "DO", "IT", "TE", "AP", "CA", "FF", "GM", "ST", "SZ",
    "AN", "BR", "BT", "CP", "DT", "EV", "GN", "GC", "ON", "OT", "KM", "PB",
    "PC", "PW", "RE", "RO", "RU", "SO", "TM", "US", "WR", "WT", "BL",
    "OB", "OW", "WL", "FG", "PM", "VW",
}

issues = []
counts = Counter()
prop_inventory = Counter()
parse_fail = []
file_count = 0
ggg_count = 0


def add(file, code, detail=""):
    issues.append((file, code, detail))


def scan_nodes(data):
    """Strict-ish token scan: property identifiers, raw values, per-node props.

    sgfmill merges duplicate properties and ignores lowercase identifier
    characters, so the raw scan checks those separately.
    """
    errs = []
    nodes = []
    i, n = 0, len(data)
    while i < n:
        c = data[i]
        if c == 0x3B:  # ;
            nodes.append([])
            i += 1
        elif c == 0x5B:  # [
            j = i + 1
            closed = False
            while j < n:
                if data[j] == 0x5C:  # backslash: next char is verbatim
                    j += 2
                    continue
                if data[j] == 0x5D:  # ]
                    closed = True
                    break
                j += 1
            if not closed:
                errs.append(("unterminated-value", f"byte {i}"))
                break
            raw = data[i + 1:j]
            if not nodes or not nodes[-1]:
                errs.append(("value-without-property", f"byte {i}"))
            else:
                nodes[-1][-1][1].append(raw)
            i = j + 1
        elif 0x41 <= c <= 0x5A:  # A-Z
            j = i
            while j < n and 0x41 <= data[j] <= 0x5A:
                j += 1
            ident = data[i:j].decode("ascii")
            if j < n and (0x61 <= data[j] <= 0x7A or 0x30 <= data[j] <= 0x39):
                errs.append(("bad-property-identifier", f"byte {i}: {data[i:j+8]!r}"))
            if not nodes:
                errs.append(("property-outside-node", f"byte {i}"))
                nodes.append([])
            nodes[-1].append([ident, []])
            i = j
        elif c in (0x28, 0x29, 0x20, 0x09, 0x0A, 0x0D, 0x0B, 0x0C):  # () whitespace
            i += 1
        else:
            errs.append(("unexpected-byte", f"byte {i}: {data[i:i+12]!r}"))
            i += 1
    for nd in nodes:
        for ident, vals in nd:
            if not vals:
                errs.append(("property-without-value", ident))
    return nodes, errs


def pt(raw, size):
    """Parse a Go point. Returns (x, y) or None. Lowercase only for <=26."""
    if len(raw) != 2:
        return None
    x, y = raw[0] - 97, raw[1] - 97
    if x < 0 or y < 0 or x >= size or y >= size:
        return None
    return (x, y)


def parse_point_value(raw, size):
    """A list-of-point value: either a point or a rectangle 'aa:cc'."""
    if b":" in raw:
        a, _, b = raw.partition(b":")
        return ("rect", a, b)
    return ("pt", raw)


# ---------------------------------------------------------------- per file
for file in FILES:
    file_count += 1
    if os.path.basename(os.path.dirname(file)).startswith("ggg-"):
        ggg_count += 1
    rel = os.path.relpath(file, ROOT)
    data = open(file, "rb").read()
    if data.startswith(b"\xef\xbb\xbf"):
        add(rel, "bom", "UTF-8 BOM at start")
        data_scan = data[3:]
    else:
        data_scan = data

    # UTF-8 (the files declare CA[UTF-8]; all should be decodable)
    try:
        data.decode("utf-8")
        counts["utf8_ok"] += 1
    except UnicodeDecodeError as e:
        add(rel, "encoding", str(e))

    # raw scan
    nodes_raw, scan_errs = scan_nodes(data_scan)
    for code, detail in scan_errs:
        add(rel, "scan:" + code, detail)

    # sgfmill parse
    try:
        trees = sgf_grammar.parse_sgf_collection(data)
        counts["parse_ok"] += 1
        if len(trees) != 1:
            add(rel, "trees", f"{len(trees)} game trees")
        else:
            counts["single_tree"] += 1
        game = sgf.Sgf_game.from_bytes(data)
        counts["sgfmill_ok"] += 1
    except Exception as e:  # noqa: BLE001
        parse_fail.append((rel, type(e).__name__, str(e)))
        add(rel, "sgfmill-parse", f"{type(e).__name__}: {e}")
        continue

    if not data_scan.strip().startswith(b"(") or not data_scan.strip().endswith(b")"):
        add(rel, "wrapper", "does not start/end with a game tree")

    # ---- sgfmill tree walk
    all_nodes = []

    def walk(node, path_depth=0, seen=None):
        if seen is None:
            seen = set()
        if id(node) in seen:
            return
        seen.add(id(node))
        all_nodes.append(node)
        for child in node:
            walk(child, path_depth + 1, seen)

    walk(game.root)

    # root properties from sgfmill raw map (root node only)
    rmap = game.root.get_raw_property_map()
    rff = rmap.get("FF", [None])[0]
    rgm = rmap.get("GM", [None])[0]
    rsz = rmap.get("SZ", [None])[0]
    rca = rmap.get("CA", [None])[0]
    counts["root_FF_present"] += "FF" in rmap
    counts["root_FF_4"] += rff == b"4"
    counts["root_GM_1"] += rgm == b"1"
    counts["root_SZ_19"] += rsz == b"19"
    counts["root_CA_present"] += "CA" in rmap
    counts["root_CA_utf8"] += (rca or b"").decode("ascii", "replace").upper().replace("_", "-") == "UTF-8"
    counts["root_AP_present"] += "AP" in rmap
    counts["root_ST_present"] += "ST" in rmap
    counts["root_RU_present"] += "RU" in rmap
    counts["root_KM_present"] += "KM" in rmap
    if rff != b"4":
        add(rel, "root.FF", f"FF={rff!r} (expected b'4')")
    if rgm != b"1":
        add(rel, "root.GM", f"GM={rgm!r} (expected b'1')")
    if "SZ" in rmap and rsz not in (b"19", b"19:19"):
        add(rel, "root.SZ", f"SZ={rsz!r}")
    if rsz == b"19:19":
        add(rel, "root.SZ-compose", "SZ[19:19] is illegal per FF[4] (square board must use a single number)")
    if "ST" in rmap:
        try:
            stv = int(rmap["ST"][0])
            if not 0 <= stv <= 3:
                add(rel, "root.ST-range", f"ST={stv}")
        except Exception:
            add(rel, "root.ST-type", f"ST={rmap['ST']!r}")
    if "AP" in rmap:
        ap = rmap["AP"][0]
        if b":" not in ap:
            add(rel, "root.AP-compose", f"AP={ap!r} (needs name:version)")

    # duplicate props + inventory (raw scan)
    for nd in nodes_raw:
        seen_ids = set()
        for ident, vals in nd:
            prop_inventory[ident] += 1
            if ident in seen_ids:
                add(rel, "duplicate-property", ident)
            seen_ids.add(ident)
            if ident not in KNOWN:
                add(rel, "unknown-property", ident)
            if len(ident) > 2:
                add(rel, "long-property-id", ident)
            if ident in SINGLE and len(vals) != 1:
                add(rel, f"single-value.{ident}", f"{len(vals)} values")
        # raw node type checks
        ids = {i for i, _ in nd}
        if "B" in ids and "W" in ids:
            add(rel, "B-and-W-same-node", "")
        if ("B" in ids or "W" in ids) and (ids & {"AB", "AW", "AE", "PL"}):
            add(rel, "move+setup-mixed", ",".join(sorted(ids & {"AB", "AW", "AE", "PL"})))
        for prop in ("B", "W"):
            for ident, vals in nd:
                if ident != prop:
                    continue
                for v in vals:
                    if v in (b"", b"tt"):
                        continue  # pass (tt allowed for boards <= 19x19)
                    if pt(v, 19) is None:
                        add(rel, f"{prop}-point", repr(v))
        for prop in ("AB", "AW", "AE"):
            vals = []
            for ident, vs in nd:
                if ident == prop:
                    vals += vs
            if prop in ids:
                points = []
                for v in vals:
                    kind, *rest = parse_point_value(v, 19)
                    if kind == "rect":
                        a, b = rest
                        pa, pb = pt(a, 19), pt(b, 19)
                        if pa is None or pb is None:
                            add(rel, f"{prop}-rect", repr(v))
                        elif pa == pb:
                            add(rel, f"{prop}-rect-1x1", repr(v))
                        elif not (pa[0] <= pb[0] and pa[1] <= pb[1]):
                            add(rel, f"{prop}-rect-order", repr(v))
                        else:
                            points += [(x, y) for x in range(pa[0], pb[0] + 1) for y in range(pa[1], pb[1] + 1)]
                    else:
                        p = pt(rest[0], 19)
                        if p is None:
                            add(rel, f"{prop}-point", repr(v))
                        else:
                            points.append(p)
                if len(set(points)) != len(points):
                    add(rel, f"{prop}-duplicate-point", "")
                # cross-property uniqueness among AB/AW/AE in one node
        setup_sets = []
        for prop in ("AB", "AW", "AE"):
            s = set()
            for ident, vs in nd:
                if ident == prop:
                    for v in vs:
                        if b":" not in v:
                            p = pt(v, 19)
                            if p:
                                s.add(p)
            setup_sets.append(s)
        if sum(len(s) for s in setup_sets) != len(set().union(*setup_sets)):
            add(rel, "setup-overlap", "same point in AB/AW/AE")
        for ident, vals in nd:
            if ident == "LB":
                seen_pts = set()
                for v in vals:
                    if b":" not in v:
                        add(rel, "LB-compose", repr(v))
                        continue
                    p0, _, label = v.partition(b":")
                    p = pt(p0, 19)
                    if p is None:
                        add(rel, "LB-point", repr(v))
                    elif p in seen_pts:
                        add(rel, "LB-duplicate-point", repr(v))
                    else:
                        seen_pts.add(p)
            if ident in ("TR", "CR", "MA", "SL", "SQ"):
                seen_pts = set()
                for v in vals:
                    if b":" in v:
                        # compressed point lists are allowed for list-of-point
                        a, _, b = v.partition(b":")
                        pa, pb = pt(a, 19), pt(b, 19)
                        if pa is None or pb is None or pa == pb or not (pa[0] <= pb[0] and pa[1] <= pb[1]):
                            add(rel, f"{ident}-rect", repr(v))
                        continue
                    p = pt(v, 19)
                    if p is None:
                        add(rel, f"{ident}-point", repr(v))
                    elif p in seen_pts:
                        add(rel, f"{ident}-duplicate-point", repr(v))
                    else:
                        seen_pts.add(p)
            if ident == "PL":
                for v in vals:
                    if v not in (b"B", b"W"):
                        add(rel, "PL-value", repr(v))
            if ident == "KM":
                for v in vals:
                    if not re.fullmatch(rb"[+-]?\d+(?:\.\d+)?", v):
                        add(rel, "KM-type", repr(v))

    # root-type / game-info placement & game-info once-per-path
    def node_props(node):
        return set(node.get_raw_property_map().keys())

    for node in all_nodes:
        ids = node_props(node)
        if node is not game.root and (ids & ROOT_PROPS):
            add(rel, "root-property-not-in-root", ",".join(sorted(ids & ROOT_PROPS)))
    gi_path_flags = [0]

    def gi_walk(node, count_gi):
        gi = bool(node_props(node) & GAMEINFO)
        if gi and count_gi:
            gi_path_flags[0] += 1
        c = count_gi + (1 if gi else 0)
        for child in node:
            gi_walk(child, c)

    gi_walk(game.root, 0)
    if gi_path_flags[0]:
        add(rel, "game-info-repeated-on-path", str(gi_path_flags[0]))

    counts["nodes_total"] += len(all_nodes)

# ---------------------------------------------------------------- report
print(f"files: {file_count}  (ggg sets: {ggg_count})")
print("counts:", dict(counts))
print("sgfmill parse failures:", len(parse_fail))
for f, t, e in parse_fail[:10]:
    print("  FAIL", f, t, e)
print("property inventory (nodes containing property):")
for k, v in sorted(prop_inventory.items()):
    print(f"  {k:4} {v}")
by_code = defaultdict(list)
for f, code, detail in issues:
    by_code[code].append((f, detail))
print("issues:", len(issues), "distinct codes:", len(by_code))
for code, rows in sorted(by_code.items(), key=lambda kv: -len(kv[1])):
    print(f"  {len(rows):4}  {code}")
    for f, d in rows[:3]:
        print(f"        {f}: {d[:160]}")
print("RESULT:", "PASS" if not issues and not parse_fail else "ISSUES")
