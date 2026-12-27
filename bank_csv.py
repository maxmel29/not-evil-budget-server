"""Turns a CSV export from your bank into a file for "Restore backup" in the app. Nothing leaves your computer.

python3 bank_csv.py bank.csv --rules rules.txt

The file needs the columns Date, What and Amount. If your bank calls them something else, pass the names:
python3 bank_csv.py bank.csv --date "Booking date" --what "Payee" --amount "Total" --rules rules.txt
"""
import argparse
import csv
import datetime
import hashlib
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path

CATEGORIES = ("groceries", "eating", "shopping", "transport", "other", "yearly")
IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b")
LONG_NUMBER = re.compile(r"\b\d(?:[ -]?\d){7,}\b")


def read_text(path):
    raw = path.read_bytes()
    for encoding in ("utf-16",) if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            pass
    sys.exit("Cannot read the file. Save it as UTF-8 and try again.")


def read_table(text, columns):
    """Many banks put a few lines above the table, so look for the line with the column names."""
    for delimiter in ";,\t":
        rows = [[cell.strip() for cell in row] for row in csv.reader(io.StringIO(text), delimiter=delimiter)]
        for i, row in enumerate(rows):
            if all(c in row for c in columns):
                places = [row.index(c) for c in columns]
                return [[r[p] for p in places] for r in rows[i + 1 :] if len(r) > max(places)]
    sys.exit(f"No line with the columns {', '.join(columns)} found. The file starts with:\n" + "\n".join(text.splitlines()[:12]))


def parse_amount(text):
    text = re.sub(r"[^\d.,+-]", "", text.replace("−", "-"))
    negative = "-" in text
    text = text.strip("+-")
    # The last separator is the decimal point if one or two digits follow it.
    match = re.fullmatch(r"([\d.,]*?)(?:[.,](\d{1,2}))?", text)
    if not match or not re.search(r"\d", text):
        return None
    value = float(f"{re.sub('[.,]', '', match[1]) or 0}.{match[2] or 0}")
    return -value if negative else value


def parse_date(text, pattern):
    for p in [pattern] if pattern else ["%Y-%m-%d", "%d.%m.%Y", "%d.%m.%y"]:
        try:
            return datetime.datetime.strptime(text[:10] if p == "%Y-%m-%d" else text, p).date().isoformat()
        except ValueError:
            pass
    return None


def read_rules(path):
    rules = []
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        category, _, words = line.partition(":")
        category = category.strip().lower()
        if not words.strip() or category.startswith("#"):
            continue
        if category not in (*CATEGORIES, "skip"):
            sys.exit(f"Unknown category in the rules: {category}. Use {', '.join(CATEGORIES)} or skip.")
        rules += [(word.strip().lower(), category) for word in words.split(",") if word.strip()]
    return rules


def convert(rows, rules, date_format=None, spending_positive=False):
    expenses, counts, seen = [], Counter(), Counter()
    for day, amount, what in rows:
        date, value = parse_date(day, date_format), parse_amount(amount)
        if date is None or value is None:
            counts["unreadable"] += 1
            continue
        if not spending_positive:
            value = -value
        category = next((c for word, c in rules if word in what.lower()), "other")
        if value <= 0 or category == "skip":
            counts["income" if value <= 0 else "skip"] += 1
            continue
        what = " ".join(LONG_NUMBER.sub("", IBAN.sub("", what)).split())[:100]
        # The same line always gets the same id, so importing a file twice adds nothing twice.
        key = f"{date}|{value:.2f}|{what}"
        seen[key] += 1
        entry_id = "csv-" + hashlib.sha256(f"{key}|{seen[key]}".encode()).hexdigest()[:20]
        expenses.append({"id": entry_id, "date": date, "amount": value, "category": category, "what": what, "created": 0})
        counts[category] += 1
    return expenses, counts


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("file", type=Path)
    parser.add_argument("--date", default="Date", help="name of the column with the date")
    parser.add_argument("--amount", default="Amount", help="name of the column with the amount")
    parser.add_argument("--what", default="What", help="name of the column with the shop or payee")
    parser.add_argument("--rules", type=Path, help="text file with words for each category")
    parser.add_argument("--date-format", help="for example %%m/%%d/%%Y or %%d/%%m/%%Y, if the dates have slashes")
    parser.add_argument("--spending-positive", action="store_true", help="spending has no minus sign, as in many card exports")
    parser.add_argument("--out", type=Path, default=Path("import.json"))
    args = parser.parse_args()

    rows = read_table(read_text(args.file), [args.date, args.amount, args.what])
    rules = read_rules(args.rules) if args.rules else []
    expenses, counts = convert(rows, rules, args.date_format, args.spending_positive)
    if not expenses:
        sys.exit(f"No expenses found in {len(rows)} lines ({counts['unreadable']} unreadable). Try --date-format and --spending-positive.")
    backup = {"app": "not-evil-budget", "version": 1, "date": datetime.date.today().isoformat(),
              "expenses": expenses, "received": [], "fixed": [], "income": [], "settings": {}}
    args.out.write_text(json.dumps(backup, ensure_ascii=False, indent=1), encoding="utf-8")

    for category in CATEGORIES:
        total = sum(e["amount"] for e in expenses if e["category"] == category)
        print(f"{category:<12}{counts[category]:>5} entries {total:>12.2f}")
    print(f"Left out: {counts['income']} with money received, {counts['skip']} by your rules, {counts['unreadable']} unreadable.")
    print(f"Written to {args.out}")


if __name__ == "__main__":
    main()
