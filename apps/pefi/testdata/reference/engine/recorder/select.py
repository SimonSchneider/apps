# Picks the forecasts of fixed.jsonl from a whole dump: select.py <whole dump> <fixed.jsonl>
import json, sys

FEATURES = ['"startup"', '"isk"', '"lognormal"', '"percent"', '"upperLimit"', '"cashFlow"', '"constant"']
lines = list(open(sys.argv[1]))
generated = sorted({json.loads(l)["case"] for l in lines if json.loads(l)["case"].startswith("generated/")}, key=lambda n: int(n.split("/")[1]))
kept = set(generated[::8])
with open(sys.argv[2], "w") as out:
    for line in lines:
        d = json.loads(line)
        if d["case"].startswith("generated/"):
            # Every eighth made-up household by the month, and one of the large ones by the day.
            if (d["case"] in kept and d["forecast"] != "daily") or (d["case"] == "generated/76" and d["forecast"] == "daily"):
                out.write(line)
        elif d["forecast"] != "daily" and d["expect"]["days"]:
            # From pefigo's tests: those with something to work out.
            text = json.dumps(d["input"])
            if d["input"]["transfers"] or any(f in text for f in FEATURES):
                out.write(line)
