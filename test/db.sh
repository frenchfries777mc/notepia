#!/bin/sh
# 로컬 Postgres(16 이상)를 /tmp/notepia-pg 에 띄우고 마이그레이션을 두 번 넣은 뒤 권한 시험을 돌린다. 인자 keep 이면 켜 둔다(e2e 용, 포트 54399).
set -e
cd "$(dirname "$0")/.."; ROOT=$(pwd); BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1); D=/tmp/notepia-pg
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/sh -c "$1"; else sh -c "$1"; fi; }
run "$BIN/pg_ctl -D $D -m immediate stop" >/dev/null 2>&1 || true
rm -rf $D; run "$BIN/initdb -D $D -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $D -o '-p 54399 -k /tmp -c wal_level=minimal -c max_wal_senders=0' -l /tmp/notepia-pg.log -w start >/dev/null"
P="psql -q -h /tmp -p 54399 -U postgres -v ON_ERROR_STOP=1"
for db in sqltest e2e; do
  $P -c "create database $db" postgres
  $P -d $db -f supabase/test-stub.sql
  $P -d $db -f supabase/migrations/20261226000000_notepia.sql; $P -d $db -f supabase/migrations/20261226000000_notepia.sql
done
$P -d sqltest -f supabase/notepia.test.sql >/tmp/notepia-sql.out && grep SQL_OK /tmp/notepia-sql.out
[ "$1" = keep ] || run "$BIN/pg_ctl -D $D -m immediate stop >/dev/null"
