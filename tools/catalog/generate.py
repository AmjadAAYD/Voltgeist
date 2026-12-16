"""Split an existing LaunchBox metadata index for the read-only catalog.
Run from the repository root. The full source index stays outside the app bundle.
"""
import collections, gzip, json, re, sys
from pathlib import Path
source,output = map(Path,sys.argv[1:3])
output.mkdir(parents=True,exist_ok=True)
db=json.load(gzip.open(source))["entries"]
def norm(title):
    return " ".join(t for t in re.split("[^a-z0-9]+",title.lower()) if t and t not in "the goty edition definitive remastered remake deluxe complete ultimate win64 shipping pc".split())
data=Path("crates/voltgeist-protocol/data")
offline={norm(g["title"]) for g in json.loads((data/"famous_800_games.json").read_text(encoding="utf8"))}
offline.update(["fortnite","valorant","rocket league","genshin impact","roblox","counter strike 2","wallpaper engine"])
groups=collections.defaultdict(dict)
compact={}
for k,e in db.items():
    if not re.fullmatch(r"[a-z0-9 ]+",k):raise ValueError("unexpected key")
    # Unreviewed backgrounds can be gameplay. Only include metadata and art identifiers for covers/logos.
    entry={x:e[x] for x in ("id","title","platform","genre","year","cover","logo")}
    groups[k[:2].encode().hex()][k]=entry
    if k in offline:compact[k]=entry
def encode(obj):return json.dumps(obj,ensure_ascii=False,separators=(",",":")).encode()
for prefix,records in groups.items():
    (output/(prefix+".json")).write_bytes(encode(records))
(output/"index.json").write_bytes(encode({"titles":len(db),"source":"LaunchBox Games Database","format":1,"groups":len(groups),"gallery":"art.json"}))
(output/"art.json").write_bytes(Path("src/lib/artSelections.json").read_bytes())
(data/"starter.json.gz").write_bytes(gzip.compress(encode(dict(entries=compact,synced_at_epoch=0)),mtime=0))
print("titles",len(db),"offline",len(compact),"groups",len(groups))
(output/"_headers").write_text("/*\\n  Access-Control-Allow-Origin: *\\n  Cache-Control: public, max-age=3600\\n  X-Content-Type-Options: nosniff\\n",encoding="utf8")
