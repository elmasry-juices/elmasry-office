#!/usr/bin/env bash
# Unauthenticated checks against a deployed URL. No secrets needed.
# usage: bash tests/live.sh https://elmasry-office.onrender.com
set -u
BASE="${1:?pass the base URL, e.g. https://elmasry-office.onrender.com}"
BASE="${BASE%/}"
pass=0; fail=0
ok() { if [ "$2" = "1" ]; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "**FAIL** $1  ($3)"; fi; }
code() { curl -s -o /tmp/live-body.txt -w '%{http_code}' "$@"; }

# 1 healthz
c=$(code "$BASE/healthz")
ok "healthz 200" "$([ "$c" = 200 ] && echo 1 || echo 0)" "got $c"
ok "healthz says ok" "$(grep -qi 'ok' /tmp/live-body.txt && echo 1 || echo 0)" "body: $(head -c 120 /tmp/live-body.txt)"

# 2 static art is public
c=$(code "$BASE/office.svg")
ok "static art public 200" "$([ "$c" = 200 ] && echo 1 || echo 0)" "got $c"

# 3 login page renders and carries no team data
c=$(code "$BASE/login")
ok "login page 200" "$([ "$c" = 200 ] && echo 1 || echo 0)" "got $c"
if grep -q 'مريم\|خالد' /tmp/live-body.txt; then ok "login page carries no data" 0 "member names present"; else ok "login page carries no data" 1 ""; fi
if grep -q 'dir="rtl"\|dir=rtl' /tmp/live-body.txt; then ok "login page is RTL" 1 ""; else ok "login page is RTL" 0 "no dir=rtl"; fi

# 4 gated pages redirect to /login
for p in / /board /team /settings; do
  h=$(curl -s -o /dev/null -D - "$BASE$p" | tr -d '\r')
  st=$(printf '%s' "$h" | head -1 | awk '{print $2}')
  loc=$(printf '%s' "$h" | awk 'tolower($1)=="location:"{print $2}')
  ok "no session $p -> 303 /login" "$([ "$st" = 303 ] && [ "$loc" = "/login" ] && echo 1 || echo 0)" "status $st location $loc"
done

# 5 bad password is refused
st=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/login" \
  --data-urlencode 'u=mahmoud' --data-urlencode "p=wrong-$RANDOM")
ok "wrong password -> 401" "$([ "$st" = 401 ] && echo 1 || echo 0)" "got $st"

echo "-----"
echo "live checks: $pass passed, $fail failed"
[ "$fail" = 0 ]
