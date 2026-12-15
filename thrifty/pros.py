"""Real 2026 rosters for the game: every VCT 2026 team's latest five, with ratings from their stats.

Writes web/public/data/pros.json. Player names, teams and stats are real (VCT 2026 player stats in the
Kaggle dataset). Each player's agent pool is exported as a stat
(share of their 2026 rounds on each agent).

    uv run python -m thrifty.pros
"""
from __future__ import annotations

import colorsys
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "kaggle" / "vct_2026" / "players_stats" / "players_stats.csv"
OUT = ROOT / "web" / "public" / "data" / "pros.json"
TEAMS_JSON = ROOT / "web" / "public" / "data" / "teams.json"

# Agent classes, used only to derive each player's role.
CLASS = {
    "Duelist": "Jett Raze Reyna Phoenix Neon Yoru Iso Waylay",
    "Initiator": "Sova Fade Skye Breach KAY/O Gekko Tejo",
    "Controller": "Omen Brimstone Viper Astra Harbor Clove",
    "Sentinel": "Killjoy Cypher Chamber Deadlock Vyse Veto Sage",
}
ROLE_OF = {a.lower(): r for r, s in CLASS.items() for a in s.split()}

TAGS = {
    "Sentinels": "SEN", "100 Thieves": "100T", "Cloud9": "C9", "NRG": "NRG", "LOUD": "LOUD", "LEVIATÁN": "LEV",
    "Leviatán": "LEV", "KRÜ Esports": "KRÜ", "FURIA": "FUR", "MIBR": "MIBR", "G2 Esports": "G2", "Evil Geniuses": "EG",
    "2Game Esports": "2G", "ENVY": "NV", "FNATIC": "FNC", "Team Heretics": "TH", "Team Liquid": "TL", "Team Vitality": "VIT",
    "Karmine Corp": "KC", "BBL Esports": "BBL", "FUT Esports": "FUT", "Gentle Mates": "M8", "GIANTX": "GX",
    "Natus Vincere": "NAVI", "KOI": "KOI", "Movistar KOI": "KOI", "Paper Rex": "PRX", "DRX": "DRX", "Gen.G": "GEN", "T1": "T1",
    "Rex Regum Qeon": "RRQ", "Talon Esports": "TLN", "TALON": "TLN", "Team Secret": "TS", "ZETA DIVISION": "ZETA",
    "DetonatioN FocusMe": "DFM", "Global Esports": "GE", "Nongshim RedForce": "NS", "BOOM Esports": "BME",
    "EDward Gaming": "EDG", "Bilibili Gaming": "BLG", "FunPlus Phoenix": "FPX", "Trace Esports": "TE",
    "Titan Esports Club": "TEC", "Dragon Ranger Gaming": "DRG", "JDG Esports": "JDG", "Wolves Esports": "WOL",
    "All Gamers": "AG", "Nova Esports": "NOVA", "TYLOO": "TYL", "Xi Lai Gaming": "XLG", "Apeks": "APK", "PCIFIC Espor": "PCF",
    "ULF Esports": "ULF", "Eternal Fire": "EF", "FULL SENSE": "FS", "Bleed Esports": "BLD",
    "Eintracht Frankfurt": "SGE", "JD Gaming": "JDG", "KIWOOM DRX": "DRX", "A Team": "ATM", "QT DIG∞": "QT",
    "PCIFIC Esports": "PCF", "Joblife": "JL", "Sharper Esports": "SHP", "ONSIDE GAMING": "ONS", "VARREL": "VAR",
    "BESTIA": "BST", "Xipto Esports": "XIP", "KeepBest Gaming": "KBG", "Enterprise Esports": "ENT", "Fire Flux Esports": "FF",
}
ORDER = ["Kickoff", "Stage 1", "Masters", "Stage 2", "Champions"]
REGIONS = ["Americas", "EMEA", "Pacific", "China"]


def _pct(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.astype(str).str.rstrip("%"), errors="coerce") / 100


def _stage_rank(t: str) -> int:
    for i, k in enumerate(ORDER):
        if k in t:
            return i
    return -1


def _tag(name: str) -> str:
    if name in TAGS:
        return TAGS[name]
    words = [w for w in re.split(r"[\s.]+", name) if w and w.lower() not in {"esports", "gaming", "team", "club"}]
    if len(words) >= 2:
        return "".join(w[0] for w in words[:3]).upper()
    return (words[0] if words else name)[:3].upper()


def _color(name: str) -> str:
    h = int(hashlib.md5(name.encode()).hexdigest()[:6], 16) / 0xFFFFFF
    r, g, b = colorsys.hls_to_rgb(h, 0.62, 0.62)
    return "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))


def build() -> dict:
    d = pd.read_csv(SRC, encoding="utf-8", low_memory=False)
    d["Teams"] = d["Teams"].replace({"Mega Minors": "NRG"})
    d = d[(d["Map"] == "All Maps") & (d["Side"] == "Both") & (d["Stage"] == "All Stages")]
    d["stage"] = d["Tournament"].map(_stage_rank)
    d["region"] = d["Tournament"].map(lambda t: next((r for r in REGIONS if r in t), "International"))
    for c in ["Rounds Played", "Rating", "Average Combat Score", "Kills", "Deaths", "First Kills", "First Deaths"]:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    d["hs"] = _pct(d["Headshot %"])
    cl = d["Clutches (won/played)"].astype(str).str.extract(r"(\d+)\s*/\s*(\d+)").astype(float)
    d["cl_won"], d["cl_played"] = cl[0], cl[1]

    allrow = d[d["Agent"] == "All Agents"].copy()
    agents = d[d["Agent"] != "All Agents"].copy()

    # Role: the agent class each player spent the most rounds on in 2026.
    agents["role"] = agents["Agent"].str.lower().map(ROLE_OF)
    role = (agents.dropna(subset=["role"]).groupby(["Player", "role"])["Rounds Played"].sum()
            .reset_index().sort_values("Rounds Played").groupby("Player").tail(1).set_index("Player")["role"])

    # Agent pool: share of 2026 rounds on each agent (top three).
    pool_rounds = agents.groupby(["Player", "Agent"])["Rounds Played"].sum().reset_index()
    pools = {}
    for name, grp in pool_rounds.groupby("Player"):
        tot = grp["Rounds Played"].sum()
        top = grp.sort_values("Rounds Played", ascending=False).head(3)
        pools[name] = [[a, round(float(r / tot), 2)] for a, r in zip(top["Agent"], top["Rounds Played"]) if tot > 0]

    # Season stats per player (every 2026 event).
    w = allrow["Rounds Played"].fillna(0)
    allrow["rw"] = allrow["Rating"] * w
    allrow["acsw"] = allrow["Average Combat Score"] * w
    allrow["hsw"] = allrow["hs"] * w
    g = allrow.groupby("Player").agg(rounds=("Rounds Played", "sum"), rw=("rw", "sum"), acsw=("acsw", "sum"), hsw=("hsw", "sum"),
                                     k=("Kills", "sum"), dth=("Deaths", "sum"), fk=("First Kills", "sum"), fd=("First Deaths", "sum"),
                                     cw=("cl_won", "sum"), cp=("cl_played", "sum"))
    g = g[g["rounds"] >= 100]
    stats = pd.DataFrame({
        "rating": g["rw"] / g["rounds"], "acs": g["acsw"] / g["rounds"], "hs": g["hsw"] / g["rounds"],
        "kd": g["k"] / g["dth"].clip(lower=1), "fkpr": g["fk"] / g["rounds"], "fdpr": g["fd"] / g["rounds"],
        "clutch": g["cw"] / g["cp"].clip(lower=1), "clutches": g["cp"], "rounds": g["rounds"],
    })

    # Thresholds for stat-based traits, from the whole league.
    q = lambda col, p: float(stats[col].quantile(p))
    fk_hi, fd_hi, hs_hi, cl_hi = q("fkpr", 0.8), q("fdpr", 0.85), q("hs", 0.9), q("clutch", 0.85)

    def trait(name: str, r: str) -> str:
        s = stats.loc[name]
        if s.clutches >= 15 and s.clutch >= cl_hi:
            return "clutch"
        if r == "Duelist" and s.fdpr >= fd_hi and s.fkpr / max(s.fdpr, 1e-6) < 1.05:
            return "hothead"
        if s.fkpr >= fk_hi:
            return "entry"
        if s.hs >= hs_hi:
            return "eco"
        return {"Duelist": "entry", "Initiator": "intel", "Controller": "smoke", "Sentinel": "anchor"}[r]

    # Real buy habits from the audit (share of force + full buys vs the league).
    habits = {}
    if TEAMS_JSON.exists():
        tj = json.loads(TEAMS_JSON.read_text(encoding="utf-8"))
        spend = {t["team"]: t["mix"][2] + t["mix"][3] for t in tj}
        mean, sd = np.mean(list(spend.values())), np.std(list(spend.values())) or 1
        habits = {k: float(np.clip((v - mean) / sd * 0.5, -1.2, 1.2)) for k, v in spend.items()}

    teams = []
    for team, rows in allrow.groupby("Teams"):
        last = rows["stage"].max()
        latest = rows[rows["stage"] == last]
        top = latest.sort_values("Rounds Played", ascending=False)
        top = top[top["Player"].isin(stats.index) & top["Player"].isin(role.index)].drop_duplicates("Player").head(5)
        if len(top) < 5:
            continue
        players = []
        for name in top["Player"]:
            s, r = stats.loc[name], role[name]
            players.append({
                "name": name, "role": r, "trait": trait(name, r),
                "rating": round(float(s.rating), 2), "acs": round(float(s.acs)), "kd": round(float(s.kd), 2),
                "fkpr": round(float(s.fkpr), 3), "hs": round(float(s.hs), 2), "clutch": round(float(s.clutch), 2),
                "clutches": int(s.clutches), "rounds": int(s.rounds), "agents": pools.get(name, []),
            })
        league = rows[rows["region"] != "International"]["region"]
        region = league.mode().iat[0] if len(league) else "International"
        teams.append({
            "name": team, "tag": _tag(team), "color": _color(team), "region": region,
            "rating": round(float(np.mean([p["rating"] for p in players])), 3),
            "buyBias": round(habits.get(team, 0.0), 2), "habitsReal": team in habits,
            "players": players,
        })
    teams.sort(key=lambda t: -t["rating"])
    return {"season": 2026, "source": "VCT 2026 player stats (Kaggle: VCT 2021-2026 by Ryan Luong)", "teams": teams}


def main() -> None:
    out = build()
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out['teams'])} teams -> {OUT}")
    for t in out["teams"][:8]:
        print(t["tag"], t["name"], t["region"], t["rating"], t["buyBias"], [(p["name"], p["role"], p["trait"]) for p in t["players"]])


if __name__ == "__main__":
    main()
