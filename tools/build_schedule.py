# Rebuilds schedule.json from the CW schedule PDF:  pdftotext -layout schedule.pdf /tmp/pdf/sched.txt && python3 tools/build_schedule.py
import re, json, datetime, sys
lines = open('/tmp/pdf/sched.txt').read().split('\n')
DATE = re.compile(r'(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), ([A-Z][a-z]+) (\d{1,2}), (\d{4})')
EV = re.compile(r'(\d{1,2}:\d{2} [AP]M)\s+-\s+(\d{1,2}:\d{2} [AP]M)\s{2,}(.+?)(?:\s{2,}(.+?))?\s*$')
FOOT = re.compile(r'^\s*\d+ of \d+\s*$')
SKIP = re.compile(r'SPORTS BROADCAST|2026-27|as of|subject to change|BROADCAST TIME|TEAMS / VENUE|Local Programming')
blocks, cur, blanks = [], [], 0
for i, ln in enumerate(lines):
    if 'Color Key' in ln: break
    if FOOT.match(ln): continue
    if not ln.strip():
        blanks += 1
        if blanks >= 2 and cur: blocks.append(cur); cur = []
        continue
    blanks = 0; cur.append((i + 1, ln))
if cur: blocks.append(cur)

def abbr(sport):
    s = sport.replace('Pac 12', 'Pac-12')
    m = re.match(r"^(ACC|MW|Pac-12) (Men's|Women's) Basketball$", s)
    if m: return m.group(1) + (' MBB' if m.group(2) == "Men's" else ' WBB')
    if s == "Men's College Basketball": return 'MBB'
    if s == "Women's College Basketball": return 'WBB'
    if s == 'NASCAR': return "NASCAR O'Reilly"   # every CW NASCAR race is an O'Reilly Auto Parts Series race
    return s
def kind(sport):
    if "Women's" in sport: return 'W'
    if "Men's" in sport: return 'M'
    return 'O'
def slug(t): return re.sub(r'[^a-z0-9]+', '-', t.lower()).strip('-')[:40]
def secs(t):
    h, m = map(int, t[:-3].split(':')); pm = t.endswith('PM')
    if h == 12: h = 0
    return (h + (12 if pm else 0)) * 3600 + m * 60

games, ids = [], set()
for b in blocks:
    dm = next((DATE.search(l) for n, l in b if DATE.search(l)), None)
    if not dm: continue
    d = datetime.datetime.strptime(f"{dm.group(2)} {dm.group(3)} {dm.group(4)}", "%B %d %Y").date()
    blockgames = []
    for n, l in b:
        m = EV.search(l)
        if m:
            sport, teams = m.group(3).strip(), (m.group(4) or '').strip()
            gd = d + datetime.timedelta(days=1) if secs(m.group(1)) < 5 * 3600 else d   # after-midnight shows belong to the next day
            title = abbr(sport) + (': ' + teams if teams else '')
            if 'Countdown' in teams: title = sport + ': ' + teams
            gid = gd.isoformat() + '-' + slug(teams or sport)
            k = 2
            while gid in ids: gid = gd.isoformat() + '-' + slug(teams or sport) + '-' + str(k); k += 1
            ids.add(gid)
            g = dict(id=gid, date=gd.isoformat(), start=m.group(1), end=m.group(2), title=title, kind=kind(sport))
            if 'streaming' in teams.lower():
                g['streaming'] = True
                g['title'] = re.sub(r'\s*\(Streaming\)', '', title, flags=re.I)
            blockgames.append(g); games.append(g)
        elif not DATE.search(l) and not SKIP.search(l) and blockgames:
            blockgames[-1]['note'] = (blockgames[-1].get('note', '') + ' ' + l.strip()).strip()

# Known adjustments from the producer (not in the PDF)
adj = {
  '2026-12-12-tlc-2026': dict(confirmed=True),
  '2026-12-13-jack-jones-classic-murray-state-vs-santa': dict(tipSlide=True),
}
for g in games:
    if g['id'] in adj: g.update(adj[g['id']]); g['adjusted'] = True
missing = [k for k in adj if k not in ids]
out = dict(zone='ET', updated='2026-12-11', source='The CW 2026-27 Sports Broadcast Schedule (as of 12-7-26)',
  notes="Times are Eastern. kind: M = men's, W = women's, O = other. The app shows one week at a time, Monday 12:00 PM ET to the next Monday 12:00 PM ET.",
  games=games)
json.dump(out, open('schedule.json', 'w'), indent=1, ensure_ascii=False)
print(len(games), 'games; adjust ids missing:', missing)
from collections import Counter
print(Counter(g['kind'] for g in games))
for g in games:
    if '2026-12-0' in g['date'] or '2026-12-1' in g['date']: print(g)
