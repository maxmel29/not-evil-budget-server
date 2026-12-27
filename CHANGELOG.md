# Changelog

Versions follow [semantic versioning](https://semver.org).

## 1.1.1

- With a server: the first page warns when the last automatic backup failed.
- Unclear amounts such as 10+5 or 1,2,3 are refused, and 12.50 Fr. is read correctly.
- After an entry for another day, the next one starts on today again. Before, it silently kept the other day.
- Categories without a budget are no longer orange when nothing was spent.
- A double tap at the end of the month no longer settles two months, and "Add several at once" no longer adds twice.
- A damaged backup file always gets a message.
- Long names stay inside the page, and lost connections no longer fill the log.
- The help says what happens to your data.

## 1.1.0

- New: use the app without a server, as a web app on the home screen. The data stays on the phone.
- Buttons are a little larger and react to a tap. Slow saving is shown. On a PC, the navigation and rows also move a little, unless the system asks for less motion.
- On a phone, the categories come right after the amount.
- The settings are in three groups.
- Slashed zeros on every phone.
- Amount fields show cents with two digits.
- If an answer gets lost on a bad connection, the app asks before it saves the same entry again.
- Two devices can change the same list at the same time, both changes are kept.
- Entries load faster over slow connections.
- Without budgets, the app shows what you have spent, not a warning.
- Broken values in a backup file are refused.
- Nothing changes for Docker: same compose file, same data, same address.

## 1.0.0

- First release.
