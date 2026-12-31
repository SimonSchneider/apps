"""Tests export-pefigo.py.

    python3 -m unittest export_pefigo_test

Run it from this folder, and name it: python3 -m unittest alone looks for
test*.py. It makes its own databases from schema-0034.sql, which is the schema
that pefigo's migrator makes, and fills them with made-up data. It needs
nothing but Python 3.8 or later.
"""
import datetime
import hashlib
import importlib.util
import json
import os
import pathlib
import random
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "export-pefigo.py"
SCHEMA_SQL = (HERE / "schema-0034.sql").read_text(encoding="utf-8")

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("export_pefigo", str(SCRIPT))
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)

# What pefigo's own export has at schema 0034: the list in its internal/model/export_test.go.
EXPORTED = [
    "account", "account_snapshot", "account_type", "app_setting", "bill", "bill_account", "bill_amount", "bill_end",
    "event", "full_parental_leave", "growth_model", "investment_round", "partial_parental_leave", "salary",
    "salary_adjustment", "salary_amount", "salary_end", "share_change", "special_date", "startup_share_account",
    "startup_share_option", "swe_yearly_params", "transfer_template", "transfer_template_category", "transfer_template_end",
]

# The columns declared BOOLEAN, which the file has as true and false. account.is_isk is an INTEGER.
BOOLEANS = {
    "transfer_template": ["enabled"],
    "salary": ["enabled", "church_member", "is_gross"],
    "bill_account": ["enabled"],
    "bill": ["enabled"],
    "event": ["planned"],
}

# Stored words that say nothing about a person: the kinds, the currencies and the names of settings.
# The report prints some of them on purpose.
PUBLIC = {
    "fixed", "percent", "lognormal", "monthly", "yearly", "EUR", "SEK",
    "default_currency", "forecast_samples", "forecast_snapshot_interval", "forecast_start_days",
}

SECONDS, MILLIS = 1798697313, 1798697312975


def day(text):
    return (datetime.date.fromisoformat(text) - datetime.date(1970, 1, 1)).days


def num(x):
    """A number as pefigo writes it in fixed(...): 1500, not 1500.0."""
    return str(int(x)) if x == int(x) else repr(float(x))


class Made:
    """Made-up data. Variant "b" has the same shape as "a" with every name, amount, note, address and id different."""

    def __init__(self, variant="a"):
        self.variant = variant

    def text(self, text):
        if self.variant == "a":
            return text
        a, z = "abcdefghijklmnopqrstuvwxyz", "nopqrstuvwxyzabcdefghijklm"
        return text.translate(str.maketrans(a + a.upper() + "0123456789", z + z.upper() + "5678901234"))

    def n(self, x):
        return x if self.variant == "a" else round(x * 1.37, 3)

    def id(self, label, length=32):
        letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-"
        rng = random.Random(f"{self.variant}:{label}")
        return "".join(rng.choice(letters) for _ in range(length))

    def fixed(self, x):
        return f"fixed({num(self.n(x))})"

    def uniform(self, a, b):
        return f"uniform({num(self.n(a))},{num(self.n(b))})"

    def normal(self, mean, sd):
        return f"normal({num(self.n(mean))},{num(self.n(sd))})"

    def rows(self):
        """Every row, by table, as it is stored: one or more in each table of the schema."""
        t, n, i = self.text, self.n, self.id
        s = {"created_at": SECONDS, "updated_at": SECONDS + 60}
        ms = {"created_at": MILLIS, "updated_at": MILLIS + 60000}
        savings, debt = i("savings", 15), i("debt", 15)
        housing, fun = i("housing"), i("fun")
        flat, maybe = i("flat", 15), i("maybe", 15)
        checking, buffer, loan, pension, startup, empty = (i(x, 15) for x in ("checking", "buffer", "loan", "pension", "startup", "empty"))
        rent, gift, deposit, inspection, amortization = (i(x) for x in ("rent", "gift", "deposit", "inspection", "amortization"))
        net, gross, bonus = i("net"), i("gross"), i("bonus")
        bills, stream, domain, insurance = i("bills"), i("stream"), i("domain"), i("insurance")

        def account(id, name, **more):
            row = {"id": id, "name": t(name), "owner_id": None, **ms, "balance_upper_limit": None, "cash_flow_frequency": None}
            row.update(cash_flow_destination_id=None, type_id=None, budget_category_id=None, is_isk=0, event_id=None)
            return dict(row, **more)

        def template(id, name, **more):
            row = {"id": id, "name": t(name), "from_account_id": None, "to_account_id": None, "amount_type": "fixed"}
            row.update(amount_fixed="fixed(0)", amount_percent=0.0, priority=0, recurrence="*-*-01", start_date=day("2026-01-01"))
            row.update(enabled=1, **s, budget_category_id=None, event_id=None)
            return dict(row, **more)

        def salary(id, name, **more):
            row = {"id": id, "name": t(name), "to_account_id": checking, "priority": 0, "recurrence": "*-*-25"}
            row.update(budget_category_id=None, enabled=1, **s, pension_account_id=None, kommun="", forsamling="")
            row.update(church_member=0, is_gross=0, event_id=None)
            return dict(row, **more)

        def bill(id, name, **more):
            row = {"id": id, "bill_account_id": bills, "name": t(name), "budget_category_id": None, "enabled": 1}
            row.update(notes="", url="", **s, event_id=None)
            return dict(row, **more)

        def bill_amount(label, bill_id, amount, start, **more):
            row = {"id": i(label), "bill_id": bill_id, "amount": amount, "start_date": start, "end_date": None, **s}
            row.update(period="monthly", currency="", event_id=None)
            return dict(row, **more)

        return {
            "account_type": [
                {"id": savings, "name": t("Sparande Qwx"), "color": t("#00aa55")},
                {"id": debt, "name": t("Skulder Zvk"), "color": None},
            ],
            "transfer_template_category": [
                {"id": housing, "name": t("Boende Jqz"), "color": t("#ff8800"), **s},
                {"id": fun, "name": t("Skoj <&> Xyq"), "color": None, **s},
            ],
            "event": [
                {"id": flat, "name": t("Flytten Wqk"), "date": day("2028-03-01"), "planned": 1, **ms},
                {"id": maybe, "name": t("Kanske Vjx"), "date": day("2029-01-01"), "planned": 0, **ms},
            ],
            "account": [
                account(checking, "Brukskonto Qzv", type_id=savings),
                account(buffer, "Buffert Xkq ISK", type_id=savings, balance_upper_limit=n(50000.5), cash_flow_frequency="*-12-31",
                        cash_flow_destination_id=checking, budget_category_id=fun, is_isk=1),
                account(loan, "Bolån Wvz", type_id=debt, event_id=flat),
                account(pension, "Tjänstepension Kqx"),
                account(startup, "Zorblat AB"),
                account(empty, "Tomt Qjk"),
            ],
            "account_snapshot": [
                {"account_id": checking, "date": day("2024-06-30"), "balance": self.fixed(1200.75)},
                {"account_id": checking, "date": day("2026-01-01"), "balance": self.uniform(1000.25, 2000)},
                {"account_id": buffer, "date": day("2025-03-01"), "balance": self.normal(500000, 25000)},
                {"account_id": loan, "date": day("2026-02-01"), "balance": self.fixed(-250000.5)},
                {"account_id": pension, "date": day("2026-01-01"), "balance": self.fixed(0.125)},
                {"account_id": startup, "date": day("2026-01-01"), "balance": self.fixed(99999)},
                {"account_id": buffer, "date": day("2024-06-30"), "balance": self.fixed(77777)},
            ],
            "growth_model": [
                {"id": i("gm1"), "account_id": checking, "model_type": "fixed", "annual_growth_rate": "fixed(0.05)",
                 "annual_volatility": "fixed(0)", "start_date": day("2026-01-01"), "end_date": None, **ms, "event_id": None},
                {"id": i("gm2"), "account_id": buffer, "model_type": "lognormal", "annual_growth_rate": "normal(0.07,0.015)",
                 "annual_volatility": "fixed(0.16)", "start_date": day("2026-01-01"), "end_date": day("2030-01-01"), **ms, "event_id": None},
                {"id": i("gm3"), "account_id": loan, "model_type": "fixed", "annual_growth_rate": "uniform(0.02,0.045)",
                 "annual_volatility": "fixed(0)", "start_date": 0, "end_date": 20, **ms, "event_id": flat},
            ],
            "transfer_template": [
                template(rent, "Hyra Qxz", from_account_id=checking, amount_fixed=self.fixed(8450), budget_category_id=housing),
                template(gift, "Present Vkj", to_account_id=checking, amount_fixed=self.uniform(1000.25, 2000), recurrence="2027-03-10",
                         start_date=day("2027-03-10"), enabled=0),
                template(deposit, "Handpenning Zqw", from_account_id=buffer, to_account_id=loan, amount_fixed=self.normal(500000, 25000),
                         recurrence="1970-01-21", start_date=20, event_id=flat),
                template(inspection, "Besiktning Xvq", from_account_id=checking, amount_fixed=self.fixed(-1250.5),
                         recurrence="1969-12-27", start_date=-5, event_id=flat),
                template(amortization, "Amortering Jkz", from_account_id=checking, to_account_id=loan, amount_type="percent",
                         amount_percent=0.999, priority=3, recurrence="*-*/3-01", start_date=31, event_id=flat),
            ],
            "transfer_template_end": [
                {"id": i("tte1"), "transfer_template_id": rent, "date": day("2031-01-01"), "event_id": None, **s},
                {"id": i("tte2"), "transfer_template_id": amortization, "date": 20, "event_id": maybe, **s},
            ],
            "salary": [
                salary(net, "Lön Qvx"),
                salary(gross, "Brutto Zkw AB", priority=1, budget_category_id=fun, pension_account_id=pension,
                       kommun=t("STOCKHOLM"), forsamling=t("ADOLF FREDRIKS FÖRSAMLING"), church_member=1, is_gross=1),
                salary(bonus, "Bonus Xqj", recurrence="1970-01-15", event_id=flat),
            ],
            "salary_amount": [
                {"id": i("sa1"), "salary_id": net, "amount": self.fixed(41250), "start_date": day("2026-01-01"), **s, "event_id": None},
                {"id": i("sa2"), "salary_id": gross, "amount": self.normal(52300, 1500.5), "start_date": day("2026-01-01"), **s, "event_id": None},
                {"id": i("sa3"), "salary_id": gross, "amount": self.fixed(61700), "start_date": -30, **s, "event_id": flat},
            ],
            "salary_adjustment": [
                {"id": i("adj"), "salary_id": gross, "valid_from": day("2026-01-01"), "vacation_days_per_year": 25.0,
                 "sick_days_per_occasion": 2.5, "sick_occasions_per_year": 3.0, "vab_days_per_year": 8.0, **s, "event_id": None},
            ],
            "partial_parental_leave": [
                {"id": i("ppl"), "salary_id": gross, "start_date": day("2027-01-01"), "end_date": day("2027-06-01"),
                 "sjuk_days_per_year": 40.0, "lagsta_days_per_year": 10.5, "skipped_work_days_per_year": 20.0, **s, "event_id": None},
            ],
            "full_parental_leave": [
                {"id": i("fpl1"), "salary_id": gross, "start_date": day("2027-06-01"), "end_date": day("2027-09-01"),
                 "sjuk_days_per_week": 5.0, **s, "event_id": None},
                {"id": i("fpl2"), "salary_id": gross, "start_date": -10, "end_date": 80, "sjuk_days_per_week": 3.5, **s, "event_id": maybe},
            ],
            "salary_end": [
                {"id": i("se1"), "salary_id": net, "date": day("2031-01-01"), "event_id": None, **s},
                {"id": i("se2"), "salary_id": gross, "date": 365, "event_id": maybe, **s},
            ],
            "bill_account": [
                {"id": bills, "name": t("Räkningar Qkx"), "from_account_id": checking, "recurrence": "*-*-01", "priority": 2, "enabled": 1, **s},
            ],
            "bill": [
                bill(stream, "Strömning Zvj", budget_category_id=fun),
                bill(domain, "Domän Xwq", enabled=0, notes=t("Förnyas i maj.\nBe om rabatt, kundnr 4471-88."),
                     url=t("https://registrar.example/konto?kund=447188")),
                bill(insurance, "Hemförsäkring Kzq", event_id=flat),
            ],
            "bill_amount": [
                bill_amount("ba1", stream, self.fixed(1290), day("2026-01-01"), end_date=day("2027-01-01")),
                bill_amount("ba2", stream, self.fixed(1490), day("2027-01-01"), currency="SEK"),
                bill_amount("ba3", domain, self.uniform(1150, 1425.5), day("2026-05-01"), period="yearly", currency="EUR"),
                bill_amount("ba4", insurance, self.normal(3075, 210), -14, end_date=700, period="yearly", event_id=flat),
            ],
            "bill_end": [
                {"id": i("be1"), "bill_id": stream, "date": day("2031-01-01"), "event_id": None, **s},
                {"id": i("be2"), "bill_id": insurance, "date": -3, "event_id": maybe, **s},
            ],
            "startup_share_account": [{"account_id": startup, "tax_rate": 0.3, "valuation_discount_factor": 1.0}],
            "investment_round": [
                {"id": i("ir1"), "account_id": startup, "date": day("2026-01-01"), "valuation": n(1000000.0), **ms,
                 "pre_money_shares": n(1000.0), "investment": n(100000.0), "event_id": None},
                {"id": i("ir2"), "account_id": startup, "date": -60, "valuation": n(2500000.75), **ms,
                 "pre_money_shares": n(1100.0), "investment": 0.0, "event_id": maybe},
            ],
            "share_change": [
                {"id": i("sc1"), "account_id": startup, "date": day("2026-01-01"), "delta_shares": n(1010.0), "total_price": n(10100.0),
                 **ms, "event_id": None, "cash_account_id": checking},
                {"id": i("sc2"), "account_id": startup, "date": day("2026-06-01"), "delta_shares": -2.5, "total_price": n(3000.25),
                 **ms, "event_id": None, "cash_account_id": None},
                {"id": i("sc3"), "account_id": startup, "date": -7, "delta_shares": -1.0, "total_price": 0.0, **ms,
                 "event_id": maybe, "cash_account_id": None},
            ],
            "startup_share_option": [
                {"id": i("opt"), "account_id": startup, "source_account_id": checking, "shares": n(1500.0),
                 "strike_price_per_share": n(1.2575), "grant_date": day("2026-01-01"), "end_date": day("2031-01-01"), **ms},
            ],
            "swe_yearly_params": [
                {"id": i("swe1"), "amount": 76200.0, "valid_from": day("2025-01-01"), **s, "prisbasbelopp": 57300.0,
                 "schablon_ranta": 0.0125, "isk_fribelopp": 0.0},
                {"id": i("swe2"), "amount": 80600.0, "valid_from": day("2026-01-01"), **s, "prisbasbelopp": 58800.0,
                 "schablon_ranta": 0.0296, "isk_fribelopp": 150000.0},
            ],
            "special_date": [
                {"id": i("sd1", 15), "name": t("Pension Qzk"), "date": "2040-01-01", "color": None},
                {"id": i("sd2", 15), "name": t("Barnen flyttar Vxq"), "date": "2044-08-15", "color": t("#123abc")},
            ],
            "app_setting": [
                {"key": "default_currency", "value": "SEK"},
                {"key": "forecast_samples", "value": "12345"},
                {"key": "forecast_snapshot_interval", "value": "*-01-01"},
                {"key": "forecast_start_days", "value": "*-*-01"},
            ],
            # What the file leaves out.
            "api_cache": [
                {"cache_key": "tax_rate:" + t("STOCKHOLM") + ":2031", "value": t('{"skatt": 30.455}'), "created_at": SECONDS},
                {"cache_key": "exchange_rate:EUR:SEK", "value": '{"rates":{"SEK":11.4725}}', "created_at": SECONDS},
            ],
            "favicon_cache": [
                {"domain": t("registrar.example"), "icon_data": b"\x89PNG\x00\x01made-up", "content_type": "image/png", "created_at": SECONDS},
            ],
            "forecast_cache": [
                {"date": day("2027-01-01"), "account_type_id": "", "balance": n(123456.5)},
                {"date": day("2028-01-01"), "account_type_id": savings, "balance": n(234567.5)},
                {"date": day("2028-01-01"), "account_type_id": "", "balance": n(345678.5)},
            ],
        }

    def private(self):
        """Every text and number of the rows that says something about the person, as it could show up in print."""
        found = set()
        for rows in self.rows().values():
            for row in rows:
                for value in row.values():
                    if isinstance(value, bytes):
                        value = value.decode("latin-1")
                    if isinstance(value, str):
                        if value not in PUBLIC and len(value) >= 4:
                            found.add(value)
                        numbers = re.findall(r"[0-9]+(?:\.[0-9]+)?", value)
                    else:
                        numbers = [] if value is None else [num(value), repr(value)]
                    # Shorter numbers are no different from the counts that the report is made of.
                    found.update(x for x in numbers if len(x.replace(".", "")) >= 4)
        return found


def make(path, made=None, version=script.EXPECTED, schema=SCHEMA_SQL, more=()):
    """Makes a pefigo database at path with the rows of made, and runs the statements of more on it."""
    db = sqlite3.connect(str(path))
    db.executescript(schema)
    db.execute("INSERT INTO schema_migrations (version) VALUES ('0001_init.sql'), (?)", (version,))
    for table, rows in (made or Made()).rows().items():
        for row in rows:
            names = ", ".join(row)
            db.execute(f"INSERT INTO {table} ({names}) VALUES ({', '.join('?' * len(row))})", list(row.values()))
    for statement in more:
        if isinstance(statement, str):
            statement = (statement,)
        db.execute(*statement)
    db.commit()
    db.close()
    return path


def journal(path, mode):
    """Sets the journal mode of the database, as an app that opened it would, and closes it."""
    db = sqlite3.connect(str(path))
    try:
        return db.execute(f"PRAGMA journal_mode = {mode}").fetchone()[0]
    finally:
        db.close()


def export(source, target, **options):
    """Runs the script as someone would."""
    command = [sys.executable, "-B", str(SCRIPT), str(source), str(target)]
    return subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, **options)


def report(text):
    """The printed sections: the cells of each line by its label, by the title of its section."""
    sections, title = {}, None
    for line in text.splitlines():
        if not line.strip():
            continue
        cells = re.split(r"\s{2,}", line.strip())
        if not line.startswith(" "):
            title = cells[0]
            sections[title] = {}
        sections[title][cells[0]] = cells[1:]
    return sections


def checksum(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def strict(text):
    """Reads JSON as a strict reader does: NaN and Infinity aren't JSON."""

    def refuse(word):
        raise ValueError(word)

    return json.loads(text, parse_constant=refuse)


class ExportTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = pathlib.Path(folder.name)
        self.db = self.folder / "pefi.sqlite"
        self.target = self.folder / "export.json"

    def run_export(self, **options):
        ran = export(self.db, self.target, **options)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        self.assertEqual(ran.stderr, "")
        return ran, strict(self.target.read_text(encoding="utf-8"))

    def test_the_file_has_the_shape_of_pefigos_own_export(self):
        made = Made()
        make(self.db, made)
        _, out = self.run_export()

        self.assertEqual(list(out), ["format", "version", "exported_by", "schema_version", "exported_at", "checks", "tables"])
        self.assertEqual((out["format"], out["version"], out["exported_by"]), ("pefigo", 1, "export-pefigo.py"))
        self.assertEqual(out["schema_version"], "0034_share_change_cash_account.sql")
        self.assertRegex(out["exported_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual(list(out["tables"]), EXPORTED)

        for table in EXPORTED:
            want = [dict(row) for row in made.rows()[table]]
            for row in want:
                for column in BOOLEANS.get(table, []):
                    row[column] = bool(row[column])
            self.assertEqual(out["tables"][table], want, table)
            for got, row in zip(out["tables"][table], want):
                self.assertEqual([type(v) for v in got.values()], [type(row[c]) for c in got], table)

        account = out["tables"]["account"][1]
        self.assertIs(type(account["is_isk"]), int)  # declared INTEGER, so 1 and not true, as in pefigo's export
        self.assertIsNone(account["owner_id"])  # an empty value is null, never left out
        self.assertIs(out["tables"]["event"][1]["planned"], False)
        self.assertIs(out["tables"]["transfer_template"][0]["enabled"], True)
        self.assertEqual(out["tables"]["transfer_template"][3]["start_date"], -5)
        self.assertEqual(out["tables"]["transfer_template_category"][1]["name"], "Skoj <&> Xyq")

    def test_an_empty_table_is_an_empty_list(self):
        make(self.db, more=["DELETE FROM bill_end", "DELETE FROM special_date"])
        _, out = self.run_export()
        self.assertEqual(out["tables"]["bill_end"], [])
        self.assertEqual(out["tables"]["special_date"], [])
        self.assertEqual(out["checks"]["rows"]["bill_end"], 0)

    def test_the_caches_and_the_unused_user_table_are_left_out_but_counted(self):
        make(self.db, more=["INSERT INTO user (id, name, created_at, updated_at) VALUES ('user-Qzx-1', 'Ingen Vkq', 1, 1)"])
        ran, out = self.run_export()
        for table in ("api_cache", "favicon_cache", "forecast_cache", "user", "schema_migrations"):
            self.assertNotIn(table, out["tables"])
        self.assertEqual(out["checks"]["rows_left_out"], {"api_cache": 2, "favicon_cache": 1, "forecast_cache": 3, "user": 1})
        text = self.target.read_text(encoding="utf-8")
        for cached in ("exchange_rate", "11.4725", "30.455", "made-up", "Ingen Vkq", "0001_init"):
            self.assertNotIn(cached, text)
        self.assertEqual(report(ran.stdout)["Rows left out"]["api_cache"], ["2"])

    def test_a_table_of_a_later_migration_is_exported_too(self):
        more = [
            "CREATE TABLE scenario (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, adopted BOOLEAN NOT NULL DEFAULT FALSE)",
            "INSERT INTO scenario VALUES ('scenario-Qzx', 'Flytta Vkq', 1)",
            "ALTER TABLE account ADD COLUMN nickname TEXT",
        ]
        make(self.db, version="0035_scenarios.sql", more=more)
        ran, out = self.run_export()
        self.assertEqual(out["schema_version"], "0035_scenarios.sql")
        self.assertEqual(out["tables"]["scenario"], [{"id": "scenario-Qzx", "name": "Flytta Vkq", "adopted": True}])
        self.assertIn("nickname", out["tables"]["account"][0])
        self.assertEqual(out["checks"]["rows"]["scenario"], 1)
        self.assertIn("Schema version: 0035_scenarios.sql", ran.stdout)
        self.assertIn("the new app may not know", ran.stdout)
        self.assertIn("  new: table scenario", ran.stdout)
        self.assertIn("  new: column account.nickname", ran.stdout)
        self.assertNotIn("Flytta", ran.stdout)

    def test_the_checks(self):
        make(self.db)
        _, out = self.run_export()
        checks = out["checks"]
        self.assertEqual(list(checks), ["rows", "rows_left_out", "latest_balances_total"])
        self.assertEqual(checks["rows"], {table: len(rows) for table, rows in out["tables"].items()})
        self.assertEqual(checks["rows"]["account_snapshot"], 7)

        # Worked out by hand. Brukskonto: the later of its two, uniform(1000.25,2000), is 1500.125.
        # Buffert: the later, normal(500000,25000), is 500000. Bolån: -250000.5. Tjänstepension: 0.125.
        # Zorblat AB is a startup share account, and Tomt has no balance.
        total = checks["latest_balances_total"]
        self.assertEqual(total, {"total": 251499.75, "accounts": 4, "without_snapshot": 1, "unreadable": 0})

    def test_what_it_prints(self):
        make(self.db)
        ran, _ = self.run_export()
        said = report(ran.stdout)
        self.assertIn("Schema version: 0034_share_change_cash_account.sql, the one this script knows.", said)
        self.assertEqual(said["Rows in the file"]["account_snapshot"], ["7"])
        self.assertEqual(said["Rows in the file"]["transfer_template"], ["5"])
        left_out = {"api_cache": ["2"], "favicon_cache": ["1"], "forecast_cache": ["3"], "user": ["0"]}
        self.assertEqual(said["Rows left out"], dict(left_out, **{"Rows left out": []}))

        balances = said["Balances"]
        self.assertEqual((balances["rows"], balances["first day"], balances["last day"]), (["7"], ["2024-06-30"], ["2026-02-01"]))
        self.assertEqual((balances["different days"], balances["accounts with one or more"]), (["4"], ["5"]))
        self.assertEqual((balances["in 2024"], balances["in 2025"], balances["in 2026"]), (["2"], ["1"], ["4"]))

        accounts = said["Accounts"]
        self.assertEqual([accounts[k] for k in ("rows", "startup share accounts", "ISK", "in an Event")], [["6"], ["1"], ["1"], ["1"]])
        self.assertEqual((accounts["with an upper limit"], accounts["with a payout pattern"]), (["1"], ["1"]))

        events = said["Events"]
        self.assertEqual((events["planned"], events["unplanned"]), (["1"], ["1"]))
        self.assertEqual((events["transfer_template"], events["salary_amount"], events["bill"]), (["3"], ["1"], ["1"]))
        self.assertEqual(events["partial_parental_leave"], ["0"])
        self.assertNotIn("bill_account", events)  # it has no event_id

        uncertain = said["Uncertain values"]
        self.assertEqual(uncertain["Uncertain values"], ["fixed", "uniform", "normal", "unreadable"])
        self.assertEqual(uncertain["account_snapshot.balance"], ["5", "1", "1", "0"])
        self.assertEqual(uncertain["growth_model.annual_growth_rate"], ["1", "1", "1", "0"])
        self.assertEqual(uncertain["growth_model.annual_volatility"], ["3", "0", "0", "0"])
        self.assertEqual(uncertain["transfer_template.amount_fixed"], ["3", "1", "1", "0"])
        self.assertEqual(uncertain["salary_amount.amount"], ["2", "0", "1", "0"])
        self.assertEqual(uncertain["bill_amount.amount"], ["2", "1", "1", "0"])

        patterns = said["Date patterns"]
        self.assertEqual(patterns["Date patterns"], ["repeating", "one date", "in an Event", "never", "invalid"])
        self.assertEqual(patterns["transfer_template.recurrence"], ["2", "3", "2", "0", "0"])
        self.assertEqual(patterns["salary.recurrence"], ["2", "1", "1", "0", "0"])
        self.assertEqual(patterns["bill_account.recurrence"], ["1", "0", "-", "0", "0"])
        self.assertEqual(patterns["account.cash_flow_frequency"], ["1", "0", "-", "0", "0"])
        self.assertEqual(patterns["app_setting forecast_start_days"], ["1", "0", "-", "0", "0"])

        currency = said["Currency of bill amounts"]
        self.assertEqual((currency["EUR"], currency["SEK"], currency["none, so the Default Currency"]), (["1"], ["1"], ["2"]))
        self.assertIn("Default Currency: SEK", currency)

        longest = said["Longest text, in characters"]
        self.assertEqual(longest["account.name"], [str(len("Tjänstepension Kqx"))])
        self.assertEqual(longest["bill.notes"], [str(len("Förnyas i maj.\nBe om rabatt, kundnr 4471-88."))])
        self.assertEqual(longest["bill.url"], [str(len("https://registrar.example/konto?kund=447188"))])
        self.assertEqual(longest["special_date.color"], ["7"])
        self.assertNotIn("salary.kommun", longest)

        ids = said["Ids"]
        self.assertEqual(ids["account"], ["6", "15", "15", "0"])
        self.assertEqual(ids["transfer_template"], ["5", "32", "32", "0"])
        self.assertNotIn("account_snapshot", ids)  # it has no id of its own

        stamps = said["created_at and updated_at"]
        self.assertEqual(stamps["account"], ["0", "12", "0"])
        self.assertEqual(stamps["bill"], ["6", "0", "0"])
        self.assertNotIn("special_date", stamps)

        health = said["Health"]
        self.assertEqual(health["idx_share_change_account_date is UNIQUE"], ["yes"])
        self.assertEqual(health["references to a row that isn't there (44 kinds):"], ["0"])
        del health["Health"], health["End Date not after Start Date:"], health["on an account that is no startup share account:"]
        del health["idx_share_change_account_date is UNIQUE"]
        self.assertEqual(set(map(tuple, health.values())), {("0",)}, health)
        self.assertEqual(len(health), 21)

        last = ran.stdout.splitlines()[-1]
        self.assertEqual(last, f"Saved {self.target}. It holds your private finances: don't share it, and keep it out of repositories.")

    def test_it_prints_nothing_of_what_is_stored(self):
        made = Made()
        make(self.db, made)
        ran = export("pefi.sqlite", "export.json", cwd=str(self.folder))
        self.assertEqual(ran.returncode, 0, ran.stderr)
        private = made.private()
        self.assertGreater(len(private), 200)
        for sample in ("Brukskonto Qzv", made.id("checking", 15), "uniform(1000.25,2000)", "1000.25", "250000.5", "STOCKHOLM",
                       "ADOLF FREDRIKS FÖRSAMLING", "https://registrar.example/konto?kund=447188", "447188", str(day("2026-02-01")),
                       str(SECONDS), "#ff8800", "2044-08-15", "*-*/3-01", "1969-12-27", "12345"):
            self.assertIn(sample, private)
        # And the total of the checks, which is worked out from them.
        for value in sorted(private | {"251499.75", "251499"}):
            # A number counts when it stands on its own: 1200 isn't in 12000.
            found = re.search(r"(?<![0-9.])" + re.escape(value) + r"(?![0-9])", ran.stdout) if value[0].isdigit() else value in ran.stdout
            self.assertFalse(found, f"the output has {value!r}")
        # The file does have them.
        text = (self.folder / "export.json").read_text(encoding="utf-8")
        self.assertIn("Brukskonto Qzv", text)
        self.assertIn("uniform(1000.25,2000)", text)

    def test_other_data_of_the_same_shape_prints_the_same(self):
        outputs = []
        for variant in ("a", "b"):
            folder = self.folder / variant
            folder.mkdir()
            make(folder / "pefi.sqlite", Made(variant))
            ran = export("pefi.sqlite", "export.json", cwd=str(folder))
            self.assertEqual(ran.returncode, 0, ran.stderr)
            outputs.append(ran.stdout)
        a, b = Made("a").rows(), Made("b").rows()
        self.assertNotEqual(a["account"][0]["name"], b["account"][0]["name"])
        self.assertNotEqual(a["account_snapshot"][0], b["account_snapshot"][0])
        self.assertEqual(outputs[0], outputs[1])

    def test_it_never_replaces_a_file(self):
        make(self.db)
        self.target.write_text("mine")
        ran = export(self.db, self.target)
        self.assertEqual(ran.returncode, 1)
        self.assertEqual(ran.stdout, "")
        self.assertIn("exists already", ran.stderr)
        self.assertEqual(self.target.read_text(), "mine")

        link = self.folder / "link.json"
        link.symlink_to(self.folder / "elsewhere.json")
        ran = export(self.db, link)
        self.assertEqual(ran.returncode, 1)
        self.assertIn("exists already", ran.stderr)
        self.assertFalse((self.folder / "elsewhere.json").exists())

    def test_only_its_owner_can_read_the_file(self):
        make(self.db)
        self.run_export(preexec_fn=lambda: os.umask(0))
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o600)

    def test_half_a_file_is_not_left_behind(self):
        target = self.folder / "half.json"
        with self.assertRaises(ValueError):
            script.save(str(target), {"tables": {"account": [{"name": "x" * 100000}]}, "broken": float("nan")})
        self.assertFalse(target.exists())
        with self.assertRaises(script.Problem):
            script.save(str(self.folder / "no such folder" / "x.json"), {})

    def test_an_older_schema_is_not_exported(self):
        make(self.db, version="0033_transfer_template_ends.sql")
        ran = export(self.db, self.target)
        self.assertEqual(ran.returncode, 1)
        self.assertEqual(ran.stdout, "")
        self.assertIn("Schema version: 0033_transfer_template_ends.sql", ran.stderr)
        self.assertIn("older than 0034_share_change_cash_account.sql", ran.stderr)
        self.assertIn("Nothing was exported", ran.stderr)
        self.assertFalse(self.target.exists())
        self.assertNotIn("Brukskonto", ran.stderr)

    def test_another_database_is_not_exported(self):
        db = sqlite3.connect(str(self.db))
        db.execute("CREATE TABLE secret (name TEXT)")
        db.execute("INSERT INTO secret VALUES ('Hemligt Qzx')")
        db.commit()
        db.close()
        cases = [(self.db, "isn't a database of pefigo"), (self.folder / "nothing.sqlite", "There's no database at")]
        # Another app that keeps its migrations as pefigo does.
        db = sqlite3.connect(str(self.folder / "other.sqlite"))
        db.execute("CREATE TABLE schema_migrations (version VARCHAR(255) PRIMARY KEY)")
        db.execute("INSERT INTO schema_migrations VALUES ('0041_more.sql')")
        db.execute("CREATE TABLE account (id TEXT, name TEXT)")
        db.execute("INSERT INTO account VALUES ('1', 'Hemligt Qzx')")
        db.commit()
        db.close()
        cases.append((self.folder / "other.sqlite", "isn't a database of pefigo"))
        (self.folder / "text.sqlite").write_text("Hemligt Qzx, not a database at all\n" * 100)
        cases.append((self.folder / "text.sqlite", "Can't read the database: file is not a database"))
        for source, message in cases:
            ran = export(source, self.target)
            self.assertEqual(ran.returncode, 1)
            self.assertEqual(ran.stdout, "")
            self.assertIn(message, ran.stderr)
            self.assertNotIn("Hemligt", ran.stderr)
            self.assertFalse(self.target.exists())
        self.assertFalse((self.folder / "nothing.sqlite").exists())

    def test_odd_data_is_counted_and_not_fatal(self):
        made = Made()
        i = made.id
        more = [
            ("UPDATE account_snapshot SET balance = 'about 5000 kr' WHERE account_id = ? AND date = ?", (i("loan", 15), day("2026-02-01"))),
            ("INSERT INTO account_snapshot VALUES (?, 'someday', 'fixed(88888)')", (i("checking", 15),)),
            ("UPDATE transfer_template SET recurrence = 'every month' WHERE id = ?", (i("rent"),)),
            ("UPDATE transfer_template SET recurrence = '2027-02-30', to_account_id = 'gone-Qzx' WHERE id = ?", (i("gift"),)),
            "DROP TABLE bill_end",
            "UPDATE growth_model SET end_date = start_date WHERE end_date > 1000",
            ("INSERT INTO investment_round VALUES ('round-Qzx', ?, 20500, 5000.5, 1, 1, 10, 0, NULL)", (i("checking", 15),)),
            ("INSERT INTO share_change VALUES (?, ?, 0, 10, -55.5, 1, 1, NULL, NULL)", ("mig-" + i("startup", 15), i("startup", 15))),
            "UPDATE special_date SET date = 'next year' WHERE color IS NULL",
            "UPDATE salary SET kommun = '' WHERE is_gross",
            "UPDATE event SET created_at = 0 WHERE planned",
            "INSERT INTO account_type VALUES ('bad id/ö', 'Udda Qzx', NULL)",
            "UPDATE swe_yearly_params SET amount = 9e999 WHERE isk_fribelopp > 0",
            "UPDATE bill SET notes = X'00FF10' WHERE enabled = 0",
            ("UPDATE account SET name = CAST(X'4BFF6F' AS TEXT) WHERE id = ?", (i("empty", 15),)),
            "UPDATE bill_amount SET period = 'weekly', currency = 'kr.' WHERE currency = 'SEK'",
            "UPDATE transfer_template_end SET date = 0 WHERE event_id IS NULL",
        ]
        make(self.db, made, more=more)
        ran, out = self.run_export()

        self.assertNotIn("bill_end", out["tables"])
        self.assertEqual(out["tables"]["swe_yearly_params"][1]["amount"], None)
        self.assertEqual(out["tables"]["bill"][1]["notes"], "AP8Q")
        self.assertEqual(out["tables"]["account"][5]["name"], "K\ufffdo")
        self.assertEqual(out["tables"]["account_snapshot"][7], {"account_id": i("checking", 15), "date": "someday", "balance": "fixed(88888)"})
        # Bolån's latest balance can't be read, and the balance without a day isn't Brukskonto's latest.
        self.assertEqual(out["checks"]["latest_balances_total"], {"total": 501500.25, "accounts": 3, "without_snapshot": 1, "unreadable": 1})

        said = report(ran.stdout)
        self.assertIn("missing: table bill_end", said["Not as in schema 0034"])
        self.assertEqual(said["Uncertain values"]["account_snapshot.balance"], ["5", "1", "1", "1"])
        self.assertEqual(said["Date patterns"]["transfer_template.recurrence"], ["1", "2", "2", "1", "1"])
        self.assertEqual(said["Currency of bill amounts"]["not a currency code"], ["1"])
        self.assertEqual(said["Ids"]["account_type"], ["3", "8", "15", "1"])
        self.assertEqual(said["created_at and updated_at"]["event"], ["0", "3", "1"])
        self.assertEqual(said["created_at and updated_at"]["share_change"], ["2", "6", "0"])
        health = said["Health"]
        self.assertEqual((health["growth_model"], health["bill_amount"]), (["1"], ["0"]))
        self.assertEqual(health["references to a row that isn't there (44 kinds):"], ["1"])
        self.assertEqual(health["transfer_template.to_account_id"], ["1"])
        self.assertEqual(health["bill_end.bill_id"], ["missing"])
        self.assertEqual((health["investment_round"], health["share_change"], health["startup_share_option"]), (["1"], ["0"], ["0"]))
        self.assertEqual(health["share changes with an id that starts with mig-"], ["1"])
        self.assertEqual(health["share changes on day 0, outside Events"], ["1"])
        self.assertEqual(health["share changes with a price below 0"], ["1"])
        self.assertEqual(health["special dates that aren't YYYY-MM-DD"], ["1"])
        self.assertEqual(health["balances that can't be read"], ["1"])
        self.assertEqual(health["day 0 where a date is required, outside Events:"], ["2"])
        self.assertEqual((health["share_change.date"], health["transfer_template_end.date"]), (["1"], ["1"]))
        self.assertEqual(health["dates that aren't whole numbers:"], ["1"])
        self.assertEqual(health["account_snapshot.date"], ["1"])
        self.assertEqual(health["bill_end.date"], ["missing"])
        self.assertEqual(health["gross Salaries without kommun or forsamling"], ["1"])
        self.assertEqual(health["bill_amount.period not monthly or yearly"], ["1"])
        self.assertEqual(health["numbers that aren't finite, written as null"], ["1"])
        self.assertEqual(health["values stored as a BLOB, written as base64"], ["1"])
        odd = ("about 5000", "5000", "every month", "gone-Qzx", "round-Qzx", "next year", "Udda", "bad id", "weekly", "kr.", "88888", "55.5")
        for private in odd:
            self.assertNotIn(private, ran.stdout)

    def test_a_database_with_nothing_in_it(self):
        db = sqlite3.connect(str(self.db))
        db.executescript(SCHEMA_SQL)
        db.execute("INSERT INTO schema_migrations VALUES (?)", (script.EXPECTED,))
        db.commit()
        db.close()
        ran, out = self.run_export()
        self.assertEqual(out["tables"], {table: [] for table in EXPORTED})
        self.assertEqual(out["checks"]["latest_balances_total"], {"total": 0.0, "accounts": 0, "without_snapshot": 0, "unreadable": 0})
        said = report(ran.stdout)
        self.assertEqual((said["Balances"]["rows"], said["Balances"]["first day"], said["Balances"]["last day"]), (["0"], ["-"], ["-"]))
        self.assertEqual(said["Ids"]["account"], ["0", "-", "-", "0"])
        self.assertIn("Default Currency: not set, which means SEK", said["Currency of bill amounts"])

    def test_many_missing_tables(self):
        gone = ["account_snapshot", "event", "salary", "bill", "app_setting", "startup_share_account", "share_change", "special_date"]
        make(self.db, more=[f"DROP TABLE {table}" for table in gone])
        ran, out = self.run_export()
        self.assertEqual(sorted(out["tables"]), sorted(set(EXPORTED) - set(gone)))
        self.assertEqual(out["checks"]["latest_balances_total"], {"total": 0.0, "accounts": 0, "without_snapshot": 6, "unreadable": 0})
        said = report(ran.stdout)
        for table in gone:
            self.assertIn(f"missing: table {table}", said["Not as in schema 0034"])
        self.assertEqual(said["Uncertain values"]["account_snapshot.balance"], ["missing"])
        self.assertEqual(said["Events"]["planned"], ["missing"])
        self.assertEqual(said["Health"]["idx_share_change_account_date is UNIQUE"], ["no such index"])
        # Every row in an Event now points at an Event that isn't there.
        self.assertEqual(said["Health"]["transfer_template.event_id"], ["3"])

    def test_a_missing_column_and_another_index(self):
        schema = SCHEMA_SQL
        for old, new in (
            (", cash_account_id TEXT REFERENCES account (id) ON DELETE SET NULL", ""),
            ("CREATE INDEX idx_share_change_cash_account ON share_change (cash_account_id);", ""),
            ("CREATE UNIQUE INDEX idx_share_change_account_date", "CREATE INDEX idx_share_change_account_date"),
        ):
            self.assertEqual(schema.count(old), 1, old)
            schema = schema.replace(old, new)
        made = Made()
        rows = made.rows()
        for row in rows["share_change"]:
            del row["cash_account_id"]
        made.rows = lambda: rows
        make(self.db, made, schema=schema)
        ran, out = self.run_export()
        self.assertNotIn("cash_account_id", out["tables"]["share_change"][0])
        said = report(ran.stdout)
        self.assertEqual(said["Not as in schema 0034"], {"Not as in schema 0034": [], "missing: column share_change.cash_account_id": []})
        self.assertEqual(said["Health"]["share_change.cash_account_id"], ["missing"])
        self.assertEqual(said["Health"]["idx_share_change_account_date is UNIQUE"], ["no"])

        os.unlink(str(self.db))
        os.unlink(str(self.target))
        make(self.db, more=["DROP INDEX idx_share_change_account_date"])
        ran, _ = self.run_export()
        self.assertEqual(report(ran.stdout)["Health"]["idx_share_change_account_date is UNIQUE"], ["no such index"])

    def test_the_database_is_not_changed(self):
        make(self.db)
        before, files = checksum(self.db), sorted(os.listdir(str(self.folder)))
        modified = self.db.stat().st_mtime_ns
        self.run_export()
        self.assertEqual(checksum(self.db), before)
        self.assertEqual(self.db.stat().st_mtime_ns, modified)
        self.assertEqual(sorted(os.listdir(str(self.folder))), sorted(files + ["export.json"]))

    def test_the_database_is_opened_read_only(self):
        make(self.db)
        with unittest.mock.patch.object(script.sqlite3, "connect", wraps=sqlite3.connect) as connect:
            script.read(str(self.db))
        (uri,), options = connect.call_args
        self.assertTrue(uri.startswith("file:///") and uri.endswith("/pefi.sqlite?mode=ro"), uri)
        self.assertIs(options["uri"], True)
        # Which means that SQLite refuses to write.
        db = sqlite3.connect(uri, uri=True)
        self.addCleanup(db.close)
        with self.assertRaisesRegex(sqlite3.OperationalError, "readonly database"):
            db.execute("DELETE FROM account")

    def test_a_database_in_wal_mode(self):
        make(self.db)
        self.assertEqual(journal(self.db, "WAL"), "wal")
        before, files = checksum(self.db), set(os.listdir(str(self.folder)))
        self.assertEqual(files, {"pefi.sqlite"})  # closed as it should be, which leaves nothing next to it
        ran, out = self.run_export()
        self.assertEqual(checksum(self.db), before)
        self.assertEqual(out["checks"]["rows"]["account"], 6)
        # With the app stopped, SQLite can't read a database in WAL mode without making these two.
        # The -wal is empty, and the script says that they are there.
        made = set(os.listdir(str(self.folder))) - files - {"export.json"}
        self.assertLessEqual(made, {"pefi.sqlite-wal", "pefi.sqlite-shm"})
        self.assertEqual("WAL mode" in ran.stdout, bool(made))
        if "pefi.sqlite-wal" in made:
            self.assertEqual((self.folder / "pefi.sqlite-wal").stat().st_size, 0)

    @unittest.skipIf(os.geteuid() == 0, "root may write everywhere")
    def test_a_database_in_wal_mode_in_a_folder_it_may_not_write_in(self):
        folder = self.folder / "locked"
        folder.mkdir()
        db = make(folder / "pefi.sqlite")
        self.assertEqual(journal(db, "WAL"), "wal")
        folder.chmod(0o555)
        self.addCleanup(folder.chmod, 0o755)
        ran = export(db, self.target)
        self.assertEqual(ran.returncode, 1)
        self.assertIn("Run this as someone who may write in its folder.", ran.stderr)
        self.assertFalse(self.target.exists())
        self.assertEqual(os.listdir(str(folder)), ["pefi.sqlite"])

    def test_while_the_app_writes(self):
        for mode in ("DELETE", "WAL"):
            with self.subTest(mode):
                folder = self.folder / mode
                folder.mkdir()
                db = make(folder / "pefi.sqlite")
                self.assertEqual(journal(db, mode), mode.lower())
                app = sqlite3.connect(str(db), isolation_level=None)
                self.addCleanup(app.close)
                app.execute("BEGIN IMMEDIATE")
                app.execute("UPDATE account SET name = 'Halvfärdig Qzx'")
                ran = export(db, folder / "export.json")
                self.assertEqual(ran.returncode, 0, ran.stderr)
                out = strict((folder / "export.json").read_text(encoding="utf-8"))
                self.assertEqual(out["tables"]["account"][0]["name"], "Brukskonto Qzv")  # as it was before the app began
                app.execute("COMMIT")  # the app wasn't disturbed
                self.assertEqual(app.execute("SELECT count(*) FROM account WHERE name = 'Halvfärdig Qzx'").fetchone(), (6,))

    def test_the_file_is_one_moment_in_time(self):
        # The app adds an account and its balance together, over and over. A file must have both or neither.
        make(self.db)
        stop, written, failed = threading.Event(), [], []

        def app():
            try:
                db = sqlite3.connect(str(self.db), isolation_level=None, timeout=30)
                while not stop.is_set():
                    n = len(written)
                    db.execute("BEGIN IMMEDIATE")
                    db.execute("INSERT INTO account (id, name, created_at, updated_at) VALUES (?, 'Ny Qzx', 1, 1)", (f"new-{n}",))
                    db.execute("INSERT INTO account_snapshot VALUES (?, ?, 'fixed(1)')", (f"new-{n}", n))
                    db.execute("COMMIT")
                    written.append(n)
                    time.sleep(0.001)  # or the reader waits long for its turn
                db.close()
            except Exception as err:
                failed.append(err)

        thread = threading.Thread(target=app)
        thread.start()
        try:
            counts = []
            for n in range(5):
                ran = export(self.db, self.folder / f"export-{n}.json")
                self.assertEqual(ran.returncode, 0, ran.stderr)
                out = strict((self.folder / f"export-{n}.json").read_text(encoding="utf-8"))
                accounts = sum(1 for row in out["tables"]["account"] if row["id"].startswith("new-"))
                balances = sum(1 for row in out["tables"]["account_snapshot"] if row["account_id"].startswith("new-"))
                counts.append((accounts, balances))
        finally:
            stop.set()
            thread.join()
        self.assertEqual(failed, [])
        self.assertGreater(len(written), 5)
        self.assertEqual([a for a, _ in counts], [b for _, b in counts])

    def test_no_arguments_and_help_print_how_to_use_it(self):
        for arguments in ([], ["--help"], ["-h"], ["one"], ["one", "two", "three"]):
            command = [sys.executable, "-B", str(SCRIPT)] + arguments
            ran = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
            self.assertEqual(ran.returncode, 1)
            self.assertIn("python3 export-pefigo.py /path/to/pefi.sqlite pefigo-export.json", ran.stderr)
            self.assertEqual(ran.stdout, "")


class RulesTest(unittest.TestCase):
    """The rules of pefigo that the script follows. The cases were run through pefigo's own code too."""

    def test_uncertain_values(self):
        readable = {
            "fixed(1500)": ("fixed", 1500.0),
            "fixed(-250000.5)": ("fixed", -250000.5),
            "fixed( 1 )": ("fixed", 1.0),
            "fixed(\n1\n)": ("fixed", 1.0),
            "fixed(1e3)": ("fixed", 1000.0),
            "fixed(.5)": ("fixed", 0.5),
            "fixed(5.)": ("fixed", 5.0),
            "fixed(+5)": ("fixed", 5.0),
            "fixed(1)x": ("fixed", 1.0),  # pefigo ignores what follows the ")"
            "uniform(1000.25,2000)": ("uniform", 1500.125),
            "uniform(-2,-1)": ("uniform", -1.5),
            "uniform(1 , 2 )": ("uniform", 1.5),
            "uniform(1,2,3)": None,
            "normal(500000,25000)": ("normal", 500000.0),
            "normal(0,0.5)": ("normal", 0.0),
        }
        for text, want in readable.items():
            self.assertEqual(script.uncertain(text), want, text)
        unreadable = [
            "", "(", "()", "(1)", "fixed", "fixed(", "fixed()", "fixed(1", "Fixed(1)", " fixed(1)", "fixed (1)", "fixed(1,5)",
            "fixed(1 2)", "fixed(--1)", "fixed(1e)", "fixed(\t1)", "fixed(1e999)", "uniform(2,1)", "uniform(1,1)", "uniform(1,2",
            "uniform(1;2)", "uniform(,2)", "uniform(1,)", "uniform(1)", "normal(1,0)", "normal(1,-1)", "normal(1)2,3)",
            "empirical(1)", "about 5000 kr", "1500", None, 1500, 1500.0, b"fixed(1)",
            # pefigo reads these, but never writes them: it writes plain decimals.
            "fixed(1_000)", "fixed(0x1p-2)", "fixed(inf)", "fixed(NaN)", "uniform(1,inf)", "fixed(\u0661)",
        ]
        for text in unreadable:
            self.assertIsNone(script.uncertain(text), text)

    def test_date_patterns(self):
        cases = {
            "repeating": ["*-*-25", "*-*/3-01", "*-*-*", "*-*-1", "*-01-01", "*-12-31", "*/2-*-*", "*-*-*/03", "*-13-01",
                          "*-*-9223372036854775807"],
            "one date": ["2026-01-01", "2027-03-10", "2027-3-10", "1970-01-21", "1969-12-27", "2028-02-29", "2000-02-29", "0000-01-01", "1-1-1"],
            "never": ["2027-02-30", "2027-02-29", "1900-02-29", "2027-13-01", "2027-00-10", "2027-01-00", "2027-04-31"],
            # The first ten are those that pefigo's own test rejects (internal/model/recurrence_test.go).
            "invalid": ["*-*", "abc", "*-*-*-*", "*-*-*/0", "*-13x-01", "*-*-", "*/-*-*", "*-*/x-01", "*-*-+1", " *-*-25",
                        "", "--", "*-*-25 ", "*-*-*\n", "*-*-**", "*-*-*/", "*-*-*/00", "*-*-9223372036854775808", "\u0662\u0660\u0662\u0667-01-01",
                        "2027/03/10", None, 20454],
        }
        for want, patterns in cases.items():
            for text in patterns:
                self.assertEqual(script.pattern(text), want, repr(text))

    def test_days(self):
        self.assertEqual(script.day(0), "1970-01-01")
        self.assertEqual(script.day(20454), "2026-01-01")
        self.assertEqual(script.day(-5), "1969-12-27")
        for odd in (None, "20454", 20454.0, True, 10**9, -(10**9)):
            self.assertIsNone(script.day(odd))


class SchemaTest(unittest.TestCase):
    """What the script knows about schema 0034 is what the schema says."""

    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA_SQL)
        tables = [name for (name,) in self.db.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")]
        self.columns = {table: {c[1]: c[2] for c in self.db.execute(f"PRAGMA table_info({table})")} for table in tables}

    def test_the_tables_and_columns(self):
        self.assertEqual(len(self.columns), 30)
        exported = sorted(set(self.columns) - script.LEFT_OUT - {"schema_migrations"})
        self.assertEqual(exported, EXPORTED)
        self.assertEqual({table: " ".join(columns) for table, columns in self.columns.items() if table in exported}, script.SCHEMA)
        self.assertTrue(script.LEFT_OUT <= set(self.columns))

    def test_the_booleans(self):
        booleans = {table: [c for c, kind in columns.items() if kind.upper() == "BOOLEAN"] for table, columns in self.columns.items()}
        self.assertEqual({table: sorted(columns) for table, columns in booleans.items() if columns}, {t: sorted(c) for t, c in BOOLEANS.items()})
        self.assertEqual(self.columns["account"]["is_isk"], "INTEGER")

    def test_the_references(self):
        declared = set()
        for table in self.columns:
            for _, _, target, column, to, *_ in self.db.execute(f"PRAGMA foreign_key_list({table})"):
                self.assertIn(to, ("id", None))
                declared.add(f"{table}.{column} {target}")
        self.assertEqual(sorted(line.strip() for line in script.REFERENCES.strip().split("\n")), sorted(declared))
        self.assertEqual(len(declared), 44)

    def test_the_other_lists_name_columns_that_exist(self):
        places = script.UNCERTAIN + script.PATTERNS + script.TEXTS + list(script.KINDS) + list(script.OPTIONAL_DAYS)
        places += [f"{table}.{column}" for table, columns in script.DAYS.items() for column in columns]
        places += [f"{table}.{column}" for table in script.PERIODS for column in ("start_date", "end_date")]
        for place in places:
            table, column = place.split(".")
            self.assertIn(column, self.columns[table], place)
        # Every column that holds a day is in DAYS: those named as dates are, and are whole numbers.
        dates = {f"{t}.{c}" for t, columns in self.columns.items() for c, kind in columns.items() if kind == "INTEGER"
                 and (c in ("date", "valid_from") or c.endswith("_date")) and t in script.SCHEMA}
        self.assertEqual(dates, {f"{table}.{column}" for table, columns in script.DAYS.items() for column in columns})
        # And what is read as text is declared as text.
        for place in script.UNCERTAIN + script.PATTERNS + script.TEXTS:
            table, column = place.split(".")
            self.assertEqual(self.columns[table][column], "TEXT", place)


if __name__ == "__main__":
    unittest.main()
