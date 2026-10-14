#!/usr/bin/env python3
"""
Nightly backup (owner 2026-10-12: "keep backups in the ssd").

Copies the live database (a consistent online copy via SQLite's backup API, safe while the server writes),
the timing log, the service-key records and the training data (trainer/data) to <SSD>/NexusHub-backups/<date>/, and keeps the newest KEEP days.
If the SSD is not plugged in, it says so and exits non-zero (the launchd log shows it); nothing is deleted.
With the owner's encrypted container on the SSD (nexushub-backups.sparsebundle, owner C2), everything goes inside it.

  python3 scripts/backup-db.py [--dest "/Volumes/Extreme SSD/NexusHub-backups"]
Runs daily at 04:00 UAE and whenever a drive is mounted (launchd com.nexushub.backup, StartOnMount): the Mac may sleep
through 04:00 or the SSD may be unplugged then; a later run the same day just refreshes that day's copy.
"""
import argparse, datetime as dt, os, shutil, sqlite3, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
KEEP = 14


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dest", default="/Volumes/Extreme SSD/NexusHub-backups")
    a = ap.parse_args()
    drive = os.path.dirname(a.dest)
    if not os.path.isdir(drive):
        sys.exit(f"{dt.datetime.now():%F %T} backup skipped: {drive} is not mounted")
    # Encrypted container (owner C2, 2026-10-15; same pattern as Manifold's backup): once the owner's
    # <drive>/nexushub-backups.sparsebundle exists, backups go only inside it, opened with the password saved in the
    # login keychain; hdiutil reports where it mounted. If it can't be opened, stop — never fall back to plaintext.
    image = os.path.join(drive, "nexushub-backups.sparsebundle")
    if os.path.isdir(image):
        r = subprocess.run(["hdiutil", "attach", "-nobrowse", image], capture_output=True, text=True)
        vols = [l.split("\t")[-1].strip() for l in r.stdout.splitlines() if l.split("\t")[-1].strip().startswith("/")]
        if r.returncode != 0 or not vols or not os.path.isdir(vols[-1]):
            sys.exit(f"{dt.datetime.now():%F %T} backup stopped: the encrypted container could not be opened (is its password saved in the keychain?)")
        a.dest = os.path.join(vols[-1], "NexusHub-backups")
    out = os.path.join(a.dest, dt.date.today().isoformat())
    os.makedirs(out, exist_ok=True)
    src = sqlite3.connect(f"file:{os.path.join(DATA, 'nexushub.db')}?mode=ro", uri=True)
    dst = sqlite3.connect(os.path.join(out, "nexushub.db"))
    src.backup(dst)
    ok = dst.execute("pragma integrity_check").fetchone()[0]
    dst.close(); src.close()
    if ok != "ok":
        sys.exit(f"backup copy failed its integrity check: {ok}")
    if os.path.exists(os.path.join(DATA, "service-timings.jsonl")):
        shutil.copy2(os.path.join(DATA, "service-timings.jsonl"), out)
    if os.path.isdir(os.path.join(DATA, "service-keys")):
        shutil.copytree(os.path.join(DATA, "service-keys"), os.path.join(out, "service-keys"), dirs_exist_ok=True)
    # Training data (owner 2026-10-14): curated sets, spot-check sheets, owner verdicts — gitignored (real debate
    # text), so this backup is its only copy off this Mac. One compressed file: the SSD is ExFAT (1 MB per file minimum).
    tdata = os.path.join(ROOT, "trainer", "data")
    if os.path.isdir(tdata):
        shutil.make_archive(os.path.join(out, "trainer-data"), "gztar", root_dir=os.path.dirname(tdata), base_dir="data")
    days = sorted(d for d in os.listdir(a.dest) if len(d) == 10 and d[4] == "-")
    for old in days[:-KEEP]:
        shutil.rmtree(os.path.join(a.dest, old))
    size = os.path.getsize(os.path.join(out, "nexushub.db")) / 1e6
    print(f"{dt.datetime.now():%F %T} backed up to {out} ({size:.1f} MB, integrity ok); kept {min(len(days), KEEP)} days")


if __name__ == "__main__":
    main()
