#!/usr/bin/env python3
"""Exports the old chore-tracker's database to a JSON file.

    python3 export-chores.py /path/to/chores.sqlite chores-export.json

It only reads the database, and the app can keep running. Password hashes,
sign-in sessions and invitations are left out. What it prints has no names of
people or chores. It needs nothing but Python 3.
"""
import json
import os
import pathlib
import sqlite3
import sys
import time

TABLES = ["user", "chore_list", "chore_list_members", "chore", "chore_event"]


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source, target = sys.argv[1:]
    if not os.path.isfile(source):
        sys.exit(f"There's no database at {source}")

    db = sqlite3.connect(pathlib.Path(source).resolve().as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    db.execute("BEGIN")  # one moment in time for all the tables
    out = {"format": "chore-tracker", "version": 1, "exportedAt": int(time.time() * 1000)}
    for table in TABLES:
        out[table] = [dict(row) for row in db.execute(f'SELECT * FROM "{table}"')]
    db.close()

    # Only you can read the file, and one that exists is never replaced.
    try:
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        sys.exit(f"{target} exists already. Choose another name.")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    chores, events = out["chore"], out["chore_event"]
    ids = {c["id"] for c in chores}
    types = {}
    for c in chores:
        types[c["chore_type"]] = types.get(c["chore_type"], 0) + 1
    days = [e["occurred_at"] for e in events]
    day = lambda n: time.strftime("%Y-%m-%d", time.gmtime(n * 86400))
    print(f"Saved {target}")
    print(f"  people:         {len(out['user'])}")
    print(f"  lists:          {len(out['chore_list'])}")
    print(f"  chores:         {len(chores)}, of which finished: {sum(c['repeats_left'] == 0 for c in chores)}")
    print(f"  kinds:          {', '.join(f'{k} {n}' for k, n in sorted(types.items())) or 'none'}")
    print(f"  times done:     {len(events)}" + (f", from {day(min(days))} to {day(max(days))}" if days else ""))
    print(f"  of deleted chores: {sum(e['chore_id'] not in ids for e in events)}")


main()
