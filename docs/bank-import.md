# Bring in transactions from your bank

You export a CSV file from your bank, turn it into a JSON file with `bank_csv.py`, and restore that file in the app. There is no connection to your bank, and the script works offline.

## Try it with invented data

You can go through all steps without your own bank data. Download [`bank.csv`](example/bank.csv) and [`rules.txt`](example/rules.txt), start with step 4 and compare the totals:

```text
groceries       5 entries       137.22
eating          3 entries        63.50
shopping        1 entries        23.90
transport       3 entries        75.70
other           1 entries        32.00
yearly          1 entries      1034.56
Left out: 2 with money received, 2 by your rules, 0 unreadable.
```

If you load the result into the app, tap "Undo" right after it to remove the invented entries again.

## 1. Set up the app first

In the app, open Settings and save your budgets. Then set "Budgets start in" to the current month. Older months are then for reference only, and the app does not ask you to close each of them.

## 2. Export from your bank

1. Sign in to your bank in a browser on a computer. Many banking apps on the phone have no export.
2. Open the list of transactions and choose the account and the period.
3. Look for "Export" or "Download" and choose **CSV**. PDF does not work. If there is only a spreadsheet file, open it and save it as CSV.
4. Do the same for a credit card if you have one. If the account also shows the monthly card bill, skip that line with a rule (step 3), or those purchases count twice.

### What the CSV file needs

This is the [example file](example/bank.csv), opened in a spreadsheet:

![Spreadsheet with the columns Date, What and Amount, one transaction per row, spending with a minus sign](screenshots/bank-csv.png)

Two things matter:

- The first line must contain the column names `Date`, `What` and `Amount`.
- Spending has a minus sign. If your bank leaves it out, add `--spending-positive` in step 4.

In a text editor it looks like this:

```text
Date;What;Amount
03.12.2026;Corner bakery;-4,50
04.12.2026;Gas station north;-52,30
```

You can make this file in any spreadsheet and save it as CSV.

**You do not have to rebuild the file from your bank.** Other column names, more columns and another order are fine. Open the file in a text editor, find the line with the column names, and note the three you need for step 4. Lines above it do not matter.

- One line is one transaction. Columns are separated by a semicolon, a comma or a tab.
- Dates can be `05.01.2027`, `05.01.27` or `2027-01-05`. Dates with slashes need an option, see step 4.
- Amounts can be `-4,50`, `-4.50`, `-1.234,56` or `-4,50 €`. `1.234` and `1,234` count as one thousand two hundred thirty-four. Write cents with one or two digits.
- Two columns for money out and money in: use the one for money out, together with `--spending-positive`. Lines where it is empty are then counted as unreadable, which is fine.

## 3. Write your rules

Save a text file called `rules.txt` next to the CSV file. Each line is a category and the words that belong to it. The first match wins, and upper or lower case does not matter.

```text
skip: savings transfer, card bill, rent, insurance
groceries: bakery, supermarket, butcher
eating: restaurant, pizza, canteen
shopping: online
transport: gas station, railway, parking
yearly: garage, doctor
```

- `skip` leaves a line out. Use it for transfers between your own accounts and for fixed costs, because those are already in the settings.
- `yearly` is for rare costs outside the monthly budget.
- Everything without a match goes to `other`. You can change it in the app later.

## 4. Convert the file

Download [`bank_csv.py`](../bank_csv.py) into the same folder. With Python 3.10 or newer:

```sh
python3 bank_csv.py bank.csv --rules rules.txt
```

If the columns have other names, add them:

```sh
python3 bank_csv.py bank.csv --rules rules.txt --date "Booking date" --what "Payee" --amount "Total"
```

Or with Docker, without Python and with the network switched off:

```sh
docker run --rm --network none --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work \
  ghcr.io/maxmel29/not-evil-budget-server:latest python /srv/bank_csv.py \
  bank.csv --rules rules.txt
```

The script writes `import.json` and prints the total of each category. Compare the totals with your bank before you go on.

| Option | When you need it |
| --- | --- |
| `--date-format "%d/%m/%Y"` | Dates with slashes, day first. Month first is `"%m/%d/%Y"` |
| `--spending-positive` | Spending has no minus sign, as in many credit card files |
| `--out january.json` | Another name for the result |

Money you received is left out. Regular income belongs in the settings, and you add the rest with "+ Money". IBANs and numbers with eight or more digits are removed from the text.

## 5. Load it into the app

1. Go to Settings, "Back up data" and tap "Back up everything", so you can go back.
2. Tap "Restore backup" and choose `import.json`.
3. The app shows how many entries are new. Confirm, then check a month in the budget book. "Undo" right after the import removes them again.

**Importing adds entries. It never replaces or deletes any.** Loading the same file twice adds nothing twice. An expense you already typed in by hand does get added again, so export only the time before you started using the app.

Delete the bank file and `import.json` afterwards. They contain private data.

## The JSON format

You can also write the file yourself. All four lists must be there, even if they are empty.

```json
{
  "app": "not-evil-budget",
  "version": 1,
  "date": "2027-01-31",
  "expenses": [
    {
      "id": "bakery-1",
      "date": "2027-01-05",
      "amount": 4.5,
      "category": "groceries",
      "what": "Corner Bakery",
      "created": 0
    }
  ],
  "received": [],
  "fixed": [],
  "income": [],
  "settings": {}
}
```

Every expense needs these fields:

| Field | What must be in it | Example |
| --- | --- | --- |
| `id` | Different for every entry. Letters, digits, `-` and `_`, up to 64 characters | `"bakery-1"` |
| `date` | Year, month, day | `"2027-01-05"` |
| `amount` | A positive number with a decimal point, without quotes and without a currency | `4.5` |
| `category` | `groceries`, `eating`, `shopping`, `transport`, `other` or `yearly` | `"groceries"` |
| `what` | The shop or a short note. May be empty: `""` | `"Corner Bakery"` |
| `created` | Order within one day. `0` is fine | `0` |

Separate the entries with a comma, with none after the last one. If the app says "This is not a backup from this app", a comma, quote or bracket is usually missing, or one of the four lists.
