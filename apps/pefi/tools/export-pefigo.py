#!/usr/bin/env python3
"""Exports the database of pefigo, the older app, to a JSON file.

    python3 export-pefigo.py /path/to/pefi.sqlite pefigo-export.json

It only reads the database, and the app can keep running: the database is
opened read-only and read in one go, so the file is the data of one moment. The
file has the tables that pefigo's own export has, in the same shape, and totals
to check an import against. Tax tables, exchange rates, icons and the stored
forecast are left out. A file that exists is never replaced.

What it prints has no names, amounts, notes, addresses or ids: only how much
there is of each thing, and the first and the last day with a balance. So it
can be shown to others. The file can't: it holds your finances.

It needs nothing but Python 3.8 or later.
"""
import base64
import datetime
import json
import math
import os
import pathlib
import re
import sqlite3
import sys
import time
import traceback

# The schema this script knows: the name of pefigo's latest migration.
EXPECTED = "0034_share_change_cash_account.sql"

# The tables pefigo's own export leaves out, with schema_migrations and SQLite's
# own: notForecastInputs in pefigo's internal/model/forecast_input.go. Every
# other table is exported, also one that a later migration adds.
LEFT_OUT = {"forecast_cache", "api_cache", "favicon_cache", "user"}

# The exported tables and their columns at schema 0034, to say what a database
# lacks or has more of.
SCHEMA = {
    "account": "id name owner_id created_at updated_at balance_upper_limit cash_flow_frequency"
    " cash_flow_destination_id type_id budget_category_id is_isk event_id",
    "account_snapshot": "account_id date balance",
    "account_type": "id name color",
    "app_setting": "key value",
    "bill": "id bill_account_id name budget_category_id enabled notes url created_at updated_at event_id",
    "bill_account": "id name from_account_id recurrence priority enabled created_at updated_at",
    "bill_amount": "id bill_id amount start_date end_date created_at updated_at period currency event_id",
    "bill_end": "id bill_id date event_id created_at updated_at",
    "event": "id name date planned created_at updated_at",
    "full_parental_leave": "id salary_id start_date end_date sjuk_days_per_week created_at updated_at event_id",
    "growth_model": "id account_id model_type annual_growth_rate annual_volatility start_date end_date"
    " created_at updated_at event_id",
    "investment_round": "id account_id date valuation created_at updated_at pre_money_shares investment event_id",
    "partial_parental_leave": "id salary_id start_date end_date sjuk_days_per_year lagsta_days_per_year"
    " skipped_work_days_per_year created_at updated_at event_id",
    "salary": "id name to_account_id priority recurrence budget_category_id enabled created_at updated_at"
    " pension_account_id kommun forsamling church_member is_gross event_id",
    "salary_adjustment": "id salary_id valid_from vacation_days_per_year sick_days_per_occasion"
    " sick_occasions_per_year vab_days_per_year created_at updated_at event_id",
    "salary_amount": "id salary_id amount start_date created_at updated_at event_id",
    "salary_end": "id salary_id date event_id created_at updated_at",
    "share_change": "id account_id date delta_shares total_price created_at updated_at event_id cash_account_id",
    "special_date": "id name date color",
    "startup_share_account": "account_id tax_rate valuation_discount_factor",
    "startup_share_option": "id account_id source_account_id shares strike_price_per_share grant_date end_date"
    " created_at updated_at",
    "swe_yearly_params": "id amount valid_from created_at updated_at prisbasbelopp schablon_ranta isk_fribelopp",
    "transfer_template": "id name from_account_id to_account_id amount_type amount_fixed amount_percent priority"
    " recurrence start_date enabled created_at updated_at budget_category_id event_id",
    "transfer_template_category": "id name color created_at updated_at",
    "transfer_template_end": "id transfer_template_id date event_id created_at updated_at",
}

# Every foreign key of schema 0034: a column, and the table whose id it holds.
# SQLite checks them only while the app has that turned on, so they're checked here.
REFERENCES = """
    account.owner_id user
    account.cash_flow_destination_id account
    account.type_id account_type
    account.budget_category_id transfer_template_category
    account.event_id event
    account_snapshot.account_id account
    growth_model.account_id account
    growth_model.event_id event
    transfer_template.from_account_id account
    transfer_template.to_account_id account
    transfer_template.budget_category_id transfer_template_category
    transfer_template.event_id event
    transfer_template_end.transfer_template_id transfer_template
    transfer_template_end.event_id event
    salary.to_account_id account
    salary.pension_account_id account
    salary.budget_category_id transfer_template_category
    salary.event_id event
    salary_amount.salary_id salary
    salary_amount.event_id event
    salary_adjustment.salary_id salary
    salary_adjustment.event_id event
    partial_parental_leave.salary_id salary
    partial_parental_leave.event_id event
    full_parental_leave.salary_id salary
    full_parental_leave.event_id event
    salary_end.salary_id salary
    salary_end.event_id event
    bill_account.from_account_id account
    bill.bill_account_id bill_account
    bill.budget_category_id transfer_template_category
    bill.event_id event
    bill_amount.bill_id bill
    bill_amount.event_id event
    bill_end.bill_id bill
    bill_end.event_id event
    startup_share_account.account_id account
    investment_round.account_id account
    investment_round.event_id event
    share_change.account_id account
    share_change.event_id event
    share_change.cash_account_id account
    startup_share_option.account_id account
    startup_share_option.source_account_id account
"""

# Text columns that hold an amount or a rate as fixed(x), uniform(a,b) or normal(m,sd).
UNCERTAIN = [
    "account_snapshot.balance",
    "growth_model.annual_growth_rate",
    "growth_model.annual_volatility",
    "transfer_template.amount_fixed",
    "salary_amount.amount",
    "bill_amount.amount",
]

# Columns that hold a date pattern, such as *-*-25, and the settings that do. In the first two,
# one date of a row in an Event isn't a date: it is the days after the Event, counted from 1970-01-01.
PATTERNS = ["transfer_template.recurrence", "salary.recurrence", "bill_account.recurrence", "account.cash_flow_frequency"]
PATTERN_SETTINGS = ["forecast_snapshot_interval", "forecast_start_days"]

# Columns that hold a day, as days since 1970-01-01, or as days after the date of
# the row's Event when it has an event_id. Those in OPTIONAL_DAYS may be empty.
DAYS = {
    "account_snapshot": ["date"],
    "bill_amount": ["start_date", "end_date"],
    "bill_end": ["date"],
    "event": ["date"],
    "full_parental_leave": ["start_date", "end_date"],
    "growth_model": ["start_date", "end_date"],
    "investment_round": ["date"],
    "partial_parental_leave": ["start_date", "end_date"],
    "salary_adjustment": ["valid_from"],
    "salary_amount": ["start_date"],
    "salary_end": ["date"],
    "share_change": ["date"],
    "startup_share_option": ["grant_date", "end_date"],
    "swe_yearly_params": ["valid_from"],
    "transfer_template": ["start_date"],
    "transfer_template_end": ["date"],
}
OPTIONAL_DAYS = {"bill_amount.end_date", "growth_model.end_date"}

# Tables whose End Date must be after their Start Date.
PERIODS = ["growth_model", "bill_amount", "partial_parental_leave", "full_parental_leave"]

# Columns that people type freely. Only the length of the longest is printed.
# Kommun and forsamling aren't here: their length would hint at where you live.
TEXTS = [
    "account.name",
    "account_type.name",
    "account_type.color",
    "bill.name",
    "bill.notes",
    "bill.url",
    "bill_account.name",
    "event.name",
    "salary.name",
    "special_date.name",
    "special_date.color",
    "transfer_template.name",
    "transfer_template_category.name",
    "transfer_template_category.color",
]

# Columns that hold one of a few words.
KINDS = {
    "growth_model.model_type": ("fixed", "lognormal"),
    "transfer_template.amount_type": ("fixed", "percent"),
    "bill_amount.period": ("monthly", "yearly"),
}

NUMBER = re.compile(r"[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?")
DIGITS = re.compile(r"[0-9]+")
ID = re.compile(r"[A-Za-z0-9_-]+")
NAME = re.compile(r"[A-Za-z0-9_]{1,64}")
CURRENCY = re.compile(r"[A-Z]{3}")
VERSION = re.compile(r"([0-9]{1,9})[A-Za-z0-9_.-]{0,100}")
EPOCH = datetime.date(1970, 1, 1)


saved = []


class Problem(Exception):
    pass


def number(text):
    """The number that text is, with spaces or line ends around it, or None."""
    text = text.strip(" \n")
    if not NUMBER.fullmatch(text):
        return None
    x = float(text)
    return x if math.isfinite(x) else None


def uncertain(value):
    """Reads fixed(x), uniform(a,b) or normal(m,sd): its kind and its mean, or None.

    As pefigo's uncertain.Decode: the word before the first "(" says which it
    is, the numbers end at the first "," and ")" after it, what follows is
    ignored, uniform needs a < b and normal sd > 0. Unlike pefigo, a number is
    in plain decimal only: 1_000, hexadecimal, "inf" and "nan" aren't numbers.
    pefigo reads those, but never writes them.
    """
    if not isinstance(value, str):
        return None
    kind, _, rest = value.partition("(")
    if kind == "fixed":
        x, close, _ = rest.partition(")")
        x = number(x)
        return ("fixed", x) if close and x is not None else None
    if kind not in ("uniform", "normal"):
        return None
    a, comma, rest = rest.partition(",")
    b, close, _ = rest.partition(")")
    a, b = number(a), number(b)
    if not comma or not close or a is None or b is None:
        return None
    if kind == "uniform":
        mean = (a + b) / 2
        return ("uniform", mean) if a < b and math.isfinite(mean) else None
    return ("normal", a) if b > 0 else None


def is_date(year, month, day):
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    months = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return 1 <= month <= 12 and 1 <= day <= months[month - 1]


def pattern(value):
    """Says what a date pattern is: "repeating", "one date", "never" or "invalid".

    As pefigo's validDatePattern: a year, a month and a day with "-" between
    them, each of them "*", "*/n" with n above 0, or digits. One of digits only
    is one date if the calendar has that day (pefigo's fixedDate), and never
    happens if it doesn't, such as 2027-02-30.
    """
    parts = value.split("-") if isinstance(value, str) else []
    if len(parts) != 3:
        return "invalid"
    for part in parts:
        if part == "*":
            continue
        digits = part[2:] if part.startswith("*/") else part
        if not DIGITS.fullmatch(digits) or int(digits) >= 2**63 or (part.startswith("*/") and int(digits) == 0):
            return "invalid"
    if any(part.startswith("*") for part in parts):
        return "repeating"
    return "one date" if is_date(*map(int, parts)) else "never"


def whole(value):
    return type(value) is int


def day(n):
    """The day n days after 1970-01-01 as YYYY-MM-DD, or None if that isn't a date."""
    if not whole(n) or not -719162 <= n <= 2932896:
        return None
    return (EPOCH + datetime.timedelta(days=n)).isoformat()


def quoted(name):
    return '"' + name.replace('"', '""') + '"'


def read(source):
    """Reads everything in one transaction, so that it is one moment in time.

    The database is opened read-only (mode=ro), so SQLite itself refuses every
    write, and query_only says so once more. While it reads, the app can read
    too, and a write of the app waits for the moment it takes. Nothing is
    created next to the database, except when it is in WAL mode and the app
    isn't running: then SQLite makes an empty -wal and a -shm file, which do no
    harm and go away the next time the app closes the database.
    """
    uri = pathlib.Path(source).resolve().as_uri() + "?mode=ro"
    db = sqlite3.connect(uri, uri=True, isolation_level=None, timeout=30)
    try:
        # Text that isn't UTF-8 must not stop the export. Its bad bytes become U+FFFD, much as in pefigo's own.
        db.text_factory = lambda b: b.decode("utf-8", "replace")
        db.execute("PRAGMA query_only = ON")
        db.execute("BEGIN")
        try:
            version = db.execute("SELECT max(version) FROM schema_migrations").fetchone()[0]
        except sqlite3.OperationalError as err:
            if "no such table" not in str(err):
                raise
            version = None
        if not isinstance(version, str) or not VERSION.fullmatch(version):
            raise Problem("This isn't a database of pefigo: it doesn't say which migrations it has.")
        if int(VERSION.fullmatch(version).group(1)) < int(EXPECTED[:4]):
            raise Problem(
                f"Schema version: {version}\n"
                f"It is older than {EXPECTED}, the one this script knows, and older ones store dates\n"
                "and ends in other ways. Nothing was exported. Update pefigo, start it once so that it\n"
                "updates the database, and run this again."
            )

        got = {"version": version, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        got.update(tables={}, columns={}, left_out={}, users=set(), blobs=0, not_finite=0)
        names = db.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name"
        ).fetchall()
        for (name,) in names:
            if name == "schema_migrations":
                continue
            if name in LEFT_OUT:
                got["left_out"][name] = db.execute(f"SELECT count(*) FROM {quoted(name)}").fetchone()[0]
                continue
            # Go's driver gives a column declared BOOLEAN as true or false, and pefigo's export has
            # them so. account.is_isk is declared INTEGER, and stays 0 or 1 there and here.
            declared = db.execute(f"PRAGMA table_info({quoted(name)})").fetchall()
            booleans = {column[1] for column in declared if (column[2] or "").upper() == "BOOLEAN"}
            try:
                cursor = db.execute(f"SELECT * FROM {quoted(name)} ORDER BY rowid")
            except sqlite3.OperationalError:  # a table without rowid, which schema 0034 doesn't have
                cursor = db.execute(f"SELECT * FROM {quoted(name)}")
            columns = [c[0] for c in cursor.description]
            rows = []
            for values in cursor:
                row = {}
                for column, value in zip(columns, values):
                    if column in booleans and whole(value) and value in (0, 1):
                        value = bool(value)
                    elif isinstance(value, float) and not math.isfinite(value):
                        value = None  # JSON has no infinity
                        got["not_finite"] += 1
                    elif isinstance(value, bytes):
                        value = base64.b64encode(value).decode("ascii")  # as Go writes a BLOB
                        got["blobs"] += 1
                    row[column] = value
                rows.append(row)
            got["tables"][name], got["columns"][name] = rows, columns

        # Another app can have a schema_migrations table too.
        if len(set(SCHEMA) & set(got["tables"])) < len(SCHEMA) // 2:
            raise Problem("This isn't a database of pefigo: most of its tables aren't there.")
        if "user" in got["left_out"]:
            got["users"] = {row[0] for row in db.execute('SELECT id FROM "user"')}
        got["unique"] = None
        if "share_change" in got["tables"]:
            for index in db.execute('PRAGMA index_list("share_change")'):
                if index[1] == "idx_share_change_account_date":
                    got["unique"] = bool(index[2])
        return got
    finally:
        db.close()


def latest_balances(tables):
    """checks.latest_balances_total, which the new app works out again from what it imported.

    Take every row of `account` whose id is not an account_id in
    `startup_share_account`. For each, of the rows of `account_snapshot` with
    its id as account_id and a whole number as date, take the one with the
    greatest date.

      - There is none: count the account under `without_snapshot`.
      - Its balance can't be read: count the account under `unreadable`.
      - Otherwise count it under `accounts`, and add the mean of its balance
        to `total`: x for fixed(x), (a+b)/2 for uniform(a,b), m for normal(m,sd).

    `total` is in the Default Currency. It is the exact sum rounded once, where
    adding one by one rounds every time. So compare it with a tolerance, such as 0.01.
    """
    startup = {row.get("account_id") for row in tables.get("startup_share_account", [])}
    latest = {}
    for row in tables.get("account_snapshot", []):
        account, date = row.get("account_id"), row.get("date")
        if whole(date) and (account not in latest or date > latest[account]["date"]):
            latest[account] = row
    means, without, unreadable = [], 0, 0
    for row in tables.get("account", []):
        if row.get("id") in startup:
            continue
        if row.get("id") not in latest:
            without += 1
            continue
        balance = uncertain(latest[row.get("id")].get("balance"))
        if balance is None:
            unreadable += 1
        else:
            means.append(balance[1])
    try:
        total = math.fsum(means)
    except (OverflowError, ValueError):
        total = None
    return {"total": total, "accounts": len(means), "without_snapshot": without, "unreadable": unreadable}


def checks(got):
    """What the new app checks an import against. It is in the file and never printed.

    `rows` is the number of rows of each table in the file. `rows_left_out` is
    the number of rows of each table of the database that isn't in the file,
    except schema_migrations.
    """
    return {
        "rows": {name: len(rows) for name, rows in got["tables"].items()},
        "rows_left_out": got["left_out"],
        "latest_balances_total": latest_balances(got["tables"]),
    }


def public(name):
    """A name of a table, a column or a setting to print. Those of pefigo say nothing about you."""
    return name if isinstance(name, str) and NAME.fullmatch(name) else "(a name with other characters)"


def describe(got):
    """What to print: sections of rows, each a label and numbers. Counts, lengths and days only."""
    tables, columns = got["tables"], got["columns"]
    sections = []

    def values(place):
        """The values of a column such as account.name, or None when the database has no such column."""
        table, column = place.split(".")
        if column not in columns.get(table, ()):
            return None
        return [row[column] for row in tables[table]]

    def count(place, test):
        found = values(place)
        return "missing" if found is None else sum(1 for value in found if test(value))

    def in_event(row):
        return row.get("event_id") is not None

    # The schema.
    if got["version"] == EXPECTED:
        sections.append([[f"Schema version: {EXPECTED}, the one this script knows."]])
    else:
        sections.append(
            [
                [f"Schema version: {got['version']}"],
                [f"It is not {EXPECTED}, the one this script knows."],
                ["Everything is exported, but the new app may not know what was added or changed."],
            ]
        )
    differences = []
    for table in sorted(set(SCHEMA) | set(columns)):
        known, has = SCHEMA.get(table, "").split(), columns.get(table)
        if has is None:
            differences.append([f"  missing: table {table}"])
        elif table not in SCHEMA:
            differences.append([f"  new: table {public(table)}"])
        else:
            differences += [[f"  missing: column {table}.{c}"] for c in known if c not in has]
            differences += [[f"  new: column {table}.{public(c)}"] for c in has if c not in known]
    if differences:
        sections.append([["Not as in schema 0034"]] + differences)

    sections.append([["Rows in the file", ""]] + [[f"  {public(name)}", len(rows)] for name, rows in tables.items()])
    sections.append([["Rows left out", ""]] + [[f"  {public(name)}", n] for name, n in got["left_out"].items()])

    # Balances.
    snapshots = tables.get("account_snapshot", [])
    days = sorted(row.get("date") for row in snapshots if day(row.get("date")))
    accounts = tables.get("account", [])
    with_balance = {row.get("account_id") for row in snapshots}
    years = {}
    for n in days:
        years[day(n)[:4]] = years.get(day(n)[:4], 0) + 1
    sections.append(
        [
            ["Balances", ""],
            ["  rows", len(snapshots)],
            ["  first day", day(days[0]) if days else "-"],
            ["  last day", day(days[-1]) if days else "-"],
            ["  different days", len(set(days))],
            ["  accounts with one or more", sum(1 for row in accounts if row.get("id") in with_balance)],
        ]
        + [[f"  in {year}", n] for year, n in sorted(years.items())]
    )

    # Accounts.
    startup = {row.get("account_id") for row in tables.get("startup_share_account", [])}
    sections.append(
        [
            ["Accounts", ""],
            ["  rows", len(accounts)],
            ["  startup share accounts", sum(1 for row in accounts if row.get("id") in startup)],
            ["  ISK", count("account.is_isk", lambda v: v == 1)],
            ["  in an Event", count("account.event_id", lambda v: v is not None)],
            ["  with an upper limit", count("account.balance_upper_limit", lambda v: v is not None)],
            ["  with a payout pattern", count("account.cash_flow_frequency", lambda v: v is not None)],
        ]
    )

    # Events.
    section = [
        ["Events", ""],
        ["  planned", count("event.planned", lambda v: v == 1)],
        ["  unplanned", count("event.planned", lambda v: v != 1)],
        ["  rows in an Event:", ""],
    ]
    for table in tables:
        if "event_id" in columns[table]:
            section.append([f"    {public(table)}", sum(1 for row in tables[table] if in_event(row))])
    sections.append(section)

    # Uncertain values.
    section = [["Uncertain values", "fixed", "uniform", "normal", "unreadable"]]
    for place in UNCERTAIN:
        found = values(place)
        if found is None:
            section.append([f"  {place}", "missing"])
            continue
        kinds = [(uncertain(value) or ["unreadable"])[0] for value in found]
        section.append([f"  {place}"] + [kinds.count(kind) for kind in section[0][1:]])
    sections.append(section)

    # Date patterns.
    section = [["Date patterns", "repeating", "one date", "in an Event", "never", "invalid"]]
    for place in PATTERNS:
        table = place.split(".")[0]
        found = values(place)
        if found is None:
            section.append([f"  {place}", "missing"])
            continue
        kinds = [(pattern(value), in_event(row)) for value, row in zip(found, tables[table]) if value is not None]
        section.append(
            [f"  {place}"]
            + [sum(1 for kind, _ in kinds if kind == k) for k in ("repeating", "one date")]
            + [sum(1 for kind, event in kinds if kind == "one date" and event) if place in PATTERNS[:2] else "-"]
            + [sum(1 for kind, _ in kinds if kind == k) for k in ("never", "invalid")]
        )
    settings = {}
    if values("app_setting.key") is not None and values("app_setting.value") is not None:
        settings = {row["key"]: row["value"] for row in tables["app_setting"]}
    for key in PATTERN_SETTINGS:
        kinds = [pattern(settings[key])] if key in settings else []
        counts = [kinds.count(k) for k in ("repeating", "one date", "never", "invalid")]
        section.append([f"  app_setting {key}"] + counts[:2] + ["-"] + counts[2:])
    sections.append(section)

    # Currencies. The codes are those of pefigo's list, and say only which currencies there are.
    def code(value):
        if value == "":
            return "  none, so the Default Currency"
        return f"  {value}" if isinstance(value, str) and CURRENCY.fullmatch(value) else "  not a currency code"

    per = {}
    for value in values("bill_amount.currency") or []:
        per[code(value)] = per.get(code(value), 0) + 1
    default = "not set, which means SEK"
    if "default_currency" in settings:
        default = code(settings["default_currency"] or None).strip()
    section = [["Currency of bill amounts", ""]] + [[label, n] for label, n in sorted(per.items())]
    sections.append(section + [[f"  Default Currency: {default}"]])

    # The longest text.
    section = [["Longest text, in characters", ""]]
    for place in TEXTS:
        found = values(place)
        longest = "missing" if found is None else max([len(v) for v in found if isinstance(v, str)] or [0])
        section.append([f"  {place}", longest])
    sections.append(section)

    # Ids.
    section = [["Ids", "rows", "shortest", "longest", "not of A-Za-z0-9_-"]]
    for table in tables:
        if "id" in columns[table]:
            ids = [row["id"] for row in tables[table]]
            lengths = [len(v) for v in ids if isinstance(v, str)]
            section.append(
                [f"  {public(table)}", len(ids), min(lengths, default="-"), max(lengths, default="-")]
                + [sum(1 for v in ids if not isinstance(v, str) or not ID.fullmatch(v))]
            )
    sections.append(section)

    # Timestamps: seconds are below 100 000 000 000 (the year 5138), milliseconds from there (1973).
    section = [["created_at and updated_at", "seconds", "milliseconds", "neither"]]
    for table in tables:
        stamps = [row[c] for c in ("created_at", "updated_at") if c in columns[table] for row in tables[table]]
        if {"created_at", "updated_at"} & set(columns[table]):
            seconds = sum(1 for v in stamps if whole(v) and 0 < v < 10**11)
            millis = sum(1 for v in stamps if whole(v) and 10**11 <= v < 10**14)
            section.append([f"  {public(table)}", seconds, millis, len(stamps) - seconds - millis])
    sections.append(section)

    # Health.
    section = [["Health", ""], ["  End Date not after Start Date:", ""]]
    for table in PERIODS:
        if values(f"{table}.start_date") is None or values(f"{table}.end_date") is None:
            section.append([f"    {table}", "missing"])
            continue
        pairs = [(row["start_date"], row["end_date"]) for row in tables[table] if row["end_date"] is not None]
        after = [whole(start) and whole(end) and end > start for start, end in pairs]
        section.append([f"    {table}", after.count(False)])

    dangling = []
    kinds = [line.split() for line in REFERENCES.split("\n") if line.strip()]
    for place, target in kinds:
        ids = got["users"] if target == "user" else {row.get("id") for row in tables.get(target, [])}
        found = values(place)
        n = "missing" if found is None else sum(1 for v in found if v is not None and v not in ids)
        if n:
            dangling.append([f"    {place}", n])
    total = sum(n for _, n in dangling if n != "missing")
    section.append([f"  references to a row that isn't there ({len(kinds)} kinds):", total])
    section += dangling

    section.append(["  on an account that is no startup share account:", ""])
    for table in ("investment_round", "share_change", "startup_share_option"):
        section.append([f"    {table}", count(f"{table}.account_id", lambda v: v not in startup)])

    # Migration 0013 made share changes with such ids, on day 0 when the account had no round.
    migrated = count("share_change.id", lambda v: isinstance(v, str) and v.startswith("mig-"))
    section.append(["  share changes with an id that starts with mig-", migrated])
    zero = [row for row in tables.get("share_change", []) if row.get("date") == 0 and not in_event(row)]
    section.append(["  share changes on day 0, outside Events", len(zero) if values("share_change.date") is not None else "missing"])
    below = count("share_change.total_price", lambda v: isinstance(v, (int, float)) and v < 0)
    section.append(["  share changes with a price below 0", below])
    unique = {None: "no such index", True: "yes", False: "no"}[got["unique"]]
    section.append(["  idx_share_change_account_date is UNIQUE", unique])

    def special(value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            return False
        return is_date(*map(int, value.split("-")))

    section.append(["  special dates that aren't YYYY-MM-DD", count("special_date.date", lambda v: not special(v))])
    section.append(["  balances that can't be read", count("account_snapshot.balance", lambda v: uncertain(v) is None)])

    # Day 0 is how pefigo's forms say that no date was given. In an Event, 0 is the Event's own date.
    zero, odd = [], []
    for table, names in DAYS.items():
        for column in names:
            if values(f"{table}.{column}") is None:
                odd.append([f"    {table}.{column}", "missing"])
                continue
            optional = f"{table}.{column}" in OPTIONAL_DAYS
            dates = [(row[column], in_event(row)) for row in tables[table] if not (optional and row[column] is None)]
            zeros = sum(1 for date, event in dates if date == 0 and not event)
            if zeros and not optional:
                zero.append([f"    {table}.{column}", zeros])
            if sum(1 for date, _ in dates if not whole(date)):
                odd.append([f"    {table}.{column}", sum(1 for date, _ in dates if not whole(date))])
    section.append(["  day 0 where a date is required, outside Events:", sum(n for _, n in zero)])
    section += zero
    section.append(["  dates that aren't whole numbers:", sum(n for _, n in odd if n != "missing")])
    section += odd

    gross = "missing"
    if all(values(f"salary.{c}") is not None for c in ("is_gross", "kommun", "forsamling")):
        gross = sum(1 for row in tables["salary"] if row["is_gross"] == 1 and not (row["kommun"] and row["forsamling"]))
    section.append(["  gross Salaries without kommun or forsamling", gross])
    for place, words in KINDS.items():
        found = values(place)
        other = "missing" if found is None else sum(1 for v in found if v not in words)
        section.append([f"  {place} not {' or '.join(words)}", other])
    section.append(["  numbers that aren't finite, written as null", got["not_finite"]])
    section.append(["  values stored as a BLOB, written as base64", got["blobs"]])
    sections.append(section)
    return sections


def render(sections):
    """Lines of text: the labels to the left, the numbers to the right in columns."""
    wide = max(len(row[0]) for rows in sections for row in rows if len(row) > 1)
    one = max(len(str(row[1])) for rows in sections for row in rows if len(row) == 2)
    lines = []
    for rows in sections:
        widths = [max(len(str(row[i])) for row in rows if len(row) > i) for i in range(1, max(map(len, rows)))]
        if len(widths) == 1:
            widths = [one]  # sections with one number each line up with each other
        for row in rows:
            cells = "".join("  " + str(cell).rjust(width) for cell, width in zip(row[1:], widths))
            lines.append((row[0].ljust(wide) + cells).rstrip())
        lines.append("")
    return lines


def save(target, out):
    """Writes the file. Only you can read it, one that exists is never replaced, and half a file isn't left."""
    try:
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise Problem(f"{target} exists already. Choose another name.") from None
    except OSError as err:
        raise Problem(f"Can't create {target}: {err.strerror}") from None
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(out, file, ensure_ascii=False, indent=1, allow_nan=False)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
    except BaseException:
        os.unlink(target)
        raise
    saved.append(target)


def main():
    if len(sys.argv) != 3 or sys.argv[1].startswith("-"):
        sys.exit(__doc__)
    source, target = sys.argv[1:]
    if not os.path.isfile(source):
        raise Problem(f"There's no database at {source}")
    if os.path.lexists(target):
        raise Problem(f"{target} exists already. Choose another name.")

    beside = [source + end for end in ("-wal", "-shm") if not os.path.exists(source + end)]
    got = read(source)
    made = [path for path in beside if os.path.exists(path)]

    # The same as pefigo's own export (Service.ExportData), and format, version, exported_by and checks.
    out = {
        "format": "pefigo",
        "version": 1,
        "exported_by": "export-pefigo.py",
        "schema_version": got["version"],
        "exported_at": got["at"],
        "checks": checks(got),
        "tables": got["tables"],
    }
    lines = render(describe(got))
    save(target, out)

    print("\n".join(lines))
    if made:
        print("The database is in WAL mode, so SQLite made an empty -wal and a -shm file next to it.")
        print("They do no harm, and go away the next time the app closes the database.\n")
    print(f"Saved {target}. It holds your private finances: don't share it, and keep it out of repositories.")


if __name__ == "__main__":
    try:
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(errors="backslashreplace")
        main()
    except Problem as err:
        sys.exit(str(err))
    except sqlite3.Error as err:
        # SQLite's own words, such as "database is locked". They don't quote what is stored.
        hint = ""
        if "readonly" in str(err):
            hint = (
                "\nA database in WAL mode keeps a -shm file next to it, also while it is only read."
                "\nRun this as someone who may write in its folder."
            )
        sys.exit(f"Can't read the database: {err}{hint}")
    except Exception as err:
        # Not the message: it could quote what is stored.
        line = traceback.extract_tb(err.__traceback__)[-1].lineno
        done = f"{saved[0]} was saved before that." if saved else "Nothing was exported."
        sys.exit(f"export-pefigo.py failed at line {line} with a {type(err).__name__}. {done}")
