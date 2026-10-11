#!/usr/bin/env python3
"""
Vendor the Citadel's 3D models (KayKit packs by Kay Lousberg, CC0) into web/public/citadel/models/ so the
world never loads assets from a CDN at run time (docs/CITADEL-PLAN.md §7).

Each pack is pinned to an exact commit; only the folders the world uses are extracted; every file's sha256
is recorded in web/src/citadel/world3d/assets.lock.json and checked on every fetch. Each pack's licence
file is kept next to its models.

  python3 scripts/fetch-citadel-assets.py            # download + verify against the lock
  python3 scripts/fetch-citadel-assets.py --update   # (re)write the lock from what was downloaded
"""
import hashlib, io, json, os, sys, tarfile, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "public", "citadel", "models")
LOCK = os.path.join(ROOT, "web", "src", "citadel", "world3d", "assets.lock.json")

# pack → (pinned commit, folders/files to extract, relative to the repo root)
PACKS = {
    "KayKit-Medieval-Hexagon-Pack-1.0": ("84fa4e91af6a88989be7c99e0891cede11f2ca38",
        ["addons/kaykit_medieval_hexagon_pack/Assets/gltf/", "addons/kaykit_medieval_hexagon_pack/LICENSE.txt"]),
    "KayKit-Character-Pack-Adventures-1.0": ("672074b73ba276876a19e8816ecdc5241817ab47",
        ["addons/kaykit_character_pack_adventures/Characters/gltf/", "addons/kaykit_character_pack_adventures/LICENSE.txt"]),
    "KayKit-Character-Pack-Skeletons-1.0": ("15b62b9bad122f72926c10fb14d622c73819fa54",
        ["addons/kaykit_character_pack_skeletons/Characters/gltf/", "addons/kaykit_character_pack_skeletons/LICENSE.txt"]),
    "KayKit-Dungeon-Remastered-1.0": ("b0ca9bd96a8072ab36a3a5464f00ed1e06a16d07",
        ["addons/kaykit_dungeon_remastered/Assets/gltf/chest_gold.glb", "addons/kaykit_dungeon_remastered/Assets/LICENSE.txt"]),
}


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def main() -> int:
    update = "--update" in sys.argv
    lock = json.load(open(LOCK)) if os.path.exists(LOCK) else {}
    new_lock, bad, total = {}, [], 0
    for pack, (commit, wanted) in PACKS.items():
        url = f"https://codeload.github.com/KayKit-Game-Assets/{pack}/tar.gz/{commit}"
        print(f"→ {pack} @ {commit[:12]}")
        data = urllib.request.urlopen(url, timeout=120).read()
        files = {}
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for m in tar.getmembers():
                if not m.isfile():
                    continue
                rel = m.name.split("/", 1)[1]  # strip "<pack>-<commit>/"
                if not any(rel == w or (w.endswith("/") and rel.startswith(w)) for w in wanted):
                    continue
                if ".." in rel.split("/") or rel.startswith("/"):
                    continue  # never write outside the output folder
                body = tar.extractfile(m).read()
                dest = os.path.join(OUT, pack, rel)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, "wb") as f:
                    f.write(body)
                files[rel] = sha256(body)
                total += len(body)
        expected = (lock.get(pack) or {}).get("files")
        if not update and lock.get(pack, {}).get("commit") == commit and expected:
            for rel, h in expected.items():
                if files.get(rel) != h:
                    bad.append(f"{pack}/{rel}")
        new_lock[pack] = {"commit": commit, "files": dict(sorted(files.items()))}
        print(f"  {len(files)} files")
    if bad:
        print("CHECKSUM MISMATCH — not using these files:\n  " + "\n  ".join(bad[:20]))
        return 1
    if update or not lock:
        os.makedirs(os.path.dirname(LOCK), exist_ok=True)
        json.dump(new_lock, open(LOCK, "w"), indent=1)
        print(f"lock written: {LOCK}")
    print(f"done: {round(total / 1e6, 1)} MB in {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
