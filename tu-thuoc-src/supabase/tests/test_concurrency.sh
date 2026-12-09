#!/bin/bash
# Kiểm thử 10.4: hai máy gửi ghi nhận CÙNG MỘT lần uống ĐỒNG THỜI (2 kết nối song song).
# Chạy sau test_tu_thuoc.sql trên cùng database.
P="psql -h /tmp/pg -p 54329 -U postgres -d tuthuoc -qtA"
EV=$($P -c "select t.ev('Mẹ','Sáng',4)")
BEFORE=$($P -c "select t.stock('Thuốc A','Ngăn của Mẹ')")
for i in 1 2 3 4 5; do
  U=$([ $((i % 2)) -eq 0 ] && echo 00000000-0000-0000-0000-0000000000b0 || echo 00000000-0000-0000-0000-0000000000a0)
  $P -c "select t.login('$U'); set role authenticated; select medicine.record_dose(gen_random_uuid(), '$EV', 'taken')->>'ok';" > /tmp/conc_$i.txt 2>&1 &
done
wait
AFTER=$($P -c "select t.stock('Thuốc A','Ngăn của Mẹ')")
OKS=$(cat /tmp/conc_*.txt | grep -c '^true$')
LOGS=$($P -c "select count(*) from medicine.dose_logs where dose_event_id='$EV'")
echo "5 máy gửi đồng thời: $OKS lần được ghi nhận, $LOGS dòng ghi nhận, tồn $BEFORE -> $AFTER"
if [ "$OKS" = "1" ] && [ "$LOGS" = "1" ] && [ "$(echo "$BEFORE - $AFTER" | bc)" = "1.000" ]; then echo "ĐẠT 10.4 Ghi nhận đồng thời từ 5 kết nối: chỉ 1 được ghi, trừ kho đúng 1 lần"; else echo "LỖI 10.4"; fi
