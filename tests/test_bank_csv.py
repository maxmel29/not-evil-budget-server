"""Tests for bank_csv.py with invented bank files. Run: python3 -m unittest discover tests"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import bank_csv  # noqa: E402
import server  # noqa: E402

GERMAN = """Kontoauszug;Januar
Zeitraum;01.01.2027 - 31.01.2027

Buchungstag;Empfänger;Verwendungszweck;Betrag
05.01.2027;Bäckerei Muster;Danke;-4,50
05.01.2027;Bäckerei Muster;Danke;-4,50
06.01.2027;Umbuchung DE00 1234 5678 9012 3456 78;Sparen;-1.200,00
07.01.2027;Werkstatt DE00123456789012345678 Kd 12345678;Service;-1.034,56
08.01.2027;Arbeitgeber;Gehalt;2.000,00
kein Datum;Summe;;-1,00
"""


class BankCsv(unittest.TestCase):
    def run_tool(self, content, *args, rules="", encoding="utf-8"):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "bank.csv").write_bytes(content.encode(encoding))
            (tmp / "rules.txt").write_text(rules, encoding="utf-8")
            command = [sys.executable, str(ROOT / "bank_csv.py"), "bank.csv", "--rules", "rules.txt", *args]
            result = subprocess.run(command, cwd=tmp, capture_output=True, text=True)
            out = tmp / "import.json"
            return result, json.loads(out.read_text(encoding="utf-8")) if out.exists() else None

    def test_german_file(self):
        rules = "# my words\ngroceries: bäckerei, markt\nskip: umbuchung\nyearly: werkstatt\n"
        for encoding in ("utf-8", "cp1252", "utf-16"):
            columns = ("--date", "Buchungstag", "--amount", "Betrag", "--what", "Empfänger")
            result, backup = self.run_tool(GERMAN, *columns, rules=rules, encoding=encoding)
            self.assertEqual(result.returncode, 0, result.stderr)
            entries = [(e["date"], e["amount"], e["category"], e["what"]) for e in backup["expenses"]]
            bakery = ("2027-01-05", 4.5, "groceries", "Bäckerei Muster")
            self.assertEqual(entries, [bakery, bakery, ("2027-01-07", 1034.56, "yearly", "Werkstatt Kd")])
            self.assertEqual(len({e["id"] for e in backup["expenses"]}), 3)
            self.assertIn("1 with money received, 1 by your rules, 1 unreadable", result.stdout)
            for e in backup["expenses"]:
                server.check_doc(f"lists/expenses/{e['id']}", {k: v for k, v in e.items() if k != "id"})

    def test_card_file_with_us_dates(self):
        text = 'Date,Description,Amount\n01/31/2027,"Cinema, City","1,012.30"\n02/01/2027,Refund,-5.00\n'
        columns = ("--date", "Date", "--amount", "Amount", "--what", "Description")
        result, backup = self.run_tool(text, *columns, "--date-format", "%m/%d/%Y", "--spending-positive")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([(e["date"], e["amount"], e["what"]) for e in backup["expenses"]], [("2027-01-31", 1012.3, "Cinema, City")])
        result, _ = self.run_tool(text, *columns, "--spending-positive")
        self.assertIn("--date-format", result.stderr)

    def test_standard_columns_need_no_options(self):
        result, backup = self.run_tool("Date;What;Amount\n05.01.2027;Corner Bakery;-4,50\n", rules="groceries: bakery")
        self.assertEqual(result.returncode, 0, result.stderr)
        entry = backup["expenses"][0]
        self.assertEqual([entry[k] for k in ("date", "what", "amount", "category")], ["2027-01-05", "Corner Bakery", 4.5, "groceries"])

    def test_separate_columns_for_money_out_and_in(self):
        text = "Date;Out;In;Shop\n2027-01-05;4,50;;Kiosk\n2027-01-06;;20,00;Refund\n"
        result, backup = self.run_tool(text, "--date", "Date", "--amount", "Out", "--what", "Shop", "--spending-positive")
        self.assertEqual([e["what"] for e in backup["expenses"]], ["Kiosk"], result.stderr)

    def test_dates(self):
        for text in ("2027-01-05", "05.01.2027", "05.01.27"):
            self.assertEqual(bank_csv.parse_date(text, None), "2027-01-05", text)
        self.assertEqual(bank_csv.parse_date("05/01/2027", "%d/%m/%Y"), "2027-01-05")
        for text in ("5 January", "05.01.", "05/01/2027", ""):
            self.assertIsNone(bank_csv.parse_date(text, None), text)

    def test_same_file_gives_same_ids(self):
        rows = [["2027-01-05", "-3", "Kiosk"], ["2027-01-05", "-3", "Kiosk"]]
        first, second = (bank_csv.convert(rows, [])[0] for _ in range(2))
        self.assertEqual(first, second)

    def test_amounts(self):
        cases = {"-12,50 €": -12.5, "1.234,56": 1234.56, "1,234.56": 1234.56, "1'234.50": 1234.5, "7": 7, "1.234": 1234,
                 "1,234": 1234, "-1,234.56": -1234.56,
                 "12.5-": -12.5, "−3,00": -3, "EUR 0,99": 0.99, "": None, "-": None}
        for text, value in cases.items():
            self.assertEqual(bank_csv.parse_amount(text), value, text)

    def test_example_gives_the_totals_in_the_guide(self):
        example = ROOT / "docs" / "example"
        result, _ = self.run_tool((example / "bank.csv").read_text("utf-8"), rules=(example / "rules.txt").read_text("utf-8"))
        totals = result.stdout.split("Written to")[0]
        self.assertIn(totals, (ROOT / "docs" / "bank-import.md").read_text("utf-8"))
        self.assertIn("groceries ", totals)

    def test_wrong_column_shows_the_start_of_the_file(self):
        result, backup = self.run_tool(GERMAN, "--date", "Datum", "--amount", "Betrag", "--what", "Empfänger")
        self.assertIn("Buchungstag;Empfänger", result.stderr)
        self.assertIsNone(backup)


if __name__ == "__main__":
    unittest.main()
