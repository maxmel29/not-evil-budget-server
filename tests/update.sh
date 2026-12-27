#!/bin/bash
# Updates the published version 1.0.0 to this one with the same compose file and data, and goes back again.
# Expects the new image as "latest" and port 8344 to be free.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
image=ghcr.io/maxmel29/not-evil-budget-server
cd "$(mktemp -d)"
cp "$root/docker-compose.yml" .
docker tag $image:latest budget-new
docker pull -q $image:1.0.0

# Not localhost: the app has to answer on the address of this computer.
url=http://$(hostname -I | cut -d' ' -f1):8344
call() { curl -sS -H "X-Budget-App: 1" -b cookies -c cookies "$@"; }
use() {
  docker tag "$1" $image:latest
  docker compose up -d --pull never
  for _ in $(seq 40); do curl -fs "$url/healthz" >/dev/null && return; sleep 0.5; done
  docker compose logs
  exit 1
}
same() {
  if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3: got $1, want $2"; exit 1; fi
}
docs() { call "$url/api/data" | python3 -c 'import hashlib, json, sys; d = json.load(sys.stdin)["docs"]; print(len(d), hashlib.sha256(json.dumps(d, sort_keys=True).encode()).hexdigest())'; }
status() { call -o /dev/null -w '%{http_code}' "$@"; }

use $image:1.0.0
same "$(status -X POST "$url/api/setup" -d '{"password":"test-password"}')" 200 "1.0.0 answers on $url"
python3 - > data.json <<'P'
import json
docs = {f"lists/expenses/e{i}": {"date": f"2026-{i % 12 + 1:02}-{i % 28 + 1:02}", "amount": i % 50 + 0.35, "category": "groceries",
                                 "what": f"Shop äöü € {i}", "created": i} for i in range(500)}
docs["lists/fixed/f1"] = {"name": "Rent", "amount": 650, "every": 1}
docs["lists/income/i1"] = {"name": "Salary", "amount": 2000, "every": 1}
docs["settings"] = {"lang": "de", "fund": 1000, "budgets": {"groceries": 300}, "snapshots": {"2026-11": {"budgets": {"groceries": 250}}}}
print(json.dumps(docs))
P
call -X POST "$url/api/data" -d @data.json >/dev/null
before=$(docs)

use budget-new
same "$(status "$url/js/connection.js")" 200 "new version is running"
same "$(docs)" "$before" "all data unchanged and still signed in"
same "$(curl -s -o /dev/null -w '%{http_code}' "$url/api/data")" 401 "data still needs the password"
rm cookies
same "$(status -X POST "$url/api/login" -d '{"password":"test-password"}')" 200 "old password still works"
same "$(status "$url/")" 200 "web page opens"
same "$(status -X PUT "$url/api/doc/lists/expenses/new" -d '{"date":"2027-01-01","amount":5,"category":"other","what":""}')" 200 "new entry is saved"
same "$(status -X DELETE "$url/api/doc/lists/expenses/new")" 200 "and deleted"

use $image:1.0.0
same "$(docs)" "$before" "going back to 1.0.0 works with the same data"
docker compose down
