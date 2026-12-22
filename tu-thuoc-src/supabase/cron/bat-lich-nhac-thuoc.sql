-- BẬT LỊCH CHẠY BỘ GỬI THÔNG BÁO (chạy 1 lần trên Supabase SAU KHI đã deploy Edge Function "nhac-thuoc").
-- Không chứa khoá nào: mã bộ lập lịch do CSDL tự tạo và chỉ service_role đọc được.
-- Huỷ lịch: select cron.unschedule('tu-thuoc-nhac-thuoc');
create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into medicine.app_secrets (name, value)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

select cron.schedule('tu-thuoc-nhac-thuoc', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://sxldakswwyfhaoequdok.supabase.co/functions/v1/nhac-thuoc',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select value from medicine.app_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$job$);
