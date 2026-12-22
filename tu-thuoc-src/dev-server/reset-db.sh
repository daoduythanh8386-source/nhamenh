#!/bin/bash
# Tạo lại CSDL phát triển tuthuoc_dev (Postgres cục bộ ở socket /tmp/pg cổng 54329). CHỈ DÙNG TRÊN MÁY.
set -e
cd "$(dirname "$0")/.."
DB=${PGDATABASE:-tuthuoc_dev}
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h /tmp/pg -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
rm -rf /tmp/tu-thuoc-storage
$P -c "drop database if exists $DB with (force)" -c "create database $DB"
$P -d $DB -f dev-server/auth_shim_local_only.sql >/dev/null
for f in supabase/migrations/*.sql; do $P -d $DB -f "$f" >/dev/null; done
$P -d $DB >/dev/null <<'SQL'
create schema auth_dev;
create table auth_dev.passwords (user_id uuid primary key references auth.users(id) on delete cascade, hash text not null);
grant usage on schema public, medicine to anon;
SQL
echo "Đã tạo lại $DB"
