#!/bin/bash
# Chạy toàn bộ kiểm thử SQL trên Postgres cục bộ (socket /tmp/pg, cổng 54329). Dữ liệu thử, không phải dữ liệu thật.
set -e
cd "$(dirname "$0")/../.."
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h /tmp/pg -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
run_db() {
  $P -c "drop database if exists tuthuoc with (force)" -c "create database tuthuoc"
  $P -d tuthuoc -f dev-server/auth_shim_local_only.sql >/dev/null
  for f in supabase/migrations/*.sql; do $P -d tuthuoc -f "$f" >/dev/null; done
}
run_db
$P -d tuthuoc -f supabase/tests/test_tu_thuoc.sql
$P -d tuthuoc -f supabase/tests/test_nha_toi_core.sql
$P -d tuthuoc -f supabase/tests/test_dot_a.sql
$P -d tuthuoc -f supabase/tests/test_dot_b.sql
$P -d tuthuoc -f supabase/tests/test_dot_c.sql
$P -d tuthuoc -f supabase/tests/test_dot_d.sql
$P -d tuthuoc -f supabase/tests/test_anh.sql
$P -d tuthuoc -f supabase/tests/test_khoi_phuc_anh.sql
$P -d tuthuoc -f supabase/tests/test_thong_bao.sql
$P -d tuthuoc -f supabase/tests/test_chi_phi_nguoi.sql
$P -d tuthuoc -f supabase/tests/test_anh_dai_dien.sql
$P -d tuthuoc -f supabase/tests/test_tro_ly_ai.sql
run_db
$P -d tuthuoc -f supabase/tests/test_tu_thuoc.sql >/dev/null
bash supabase/tests/test_concurrency.sh | tail -1
