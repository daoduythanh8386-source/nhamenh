-- TRỢ LÝ AI: đếm lượt hỏi mỗi ngày của từng gia đình để chặn phát sinh phí ngoài ý muốn.
-- Không lưu câu hỏi hay câu trả lời. Hạn mức nằm ở Edge Function tro-ly-ai; ở đây chỉ đếm.
create table if not exists public.ai_usage (
  family_id uuid not null references public.families(id) on delete cascade,
  day       date not null,
  turns     int  not null default 0,
  primary key (family_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated;
-- Tính thêm một lượt cho gia đình của người đang đăng nhập, trả về tổng lượt hôm nay (giờ Việt Nam).
create or replace function public.ai_take_turn() returns int
language plpgsql security definer set search_path = public as $$
declare f uuid := my_family(); n int;
begin
  if f is null then raise exception 'no_family'; end if;
  insert into ai_usage as u (family_id, day, turns) values (f, (now() at time zone 'Asia/Ho_Chi_Minh')::date, 1)
  on conflict (family_id, day) do update set turns = u.turns + 1
  returning turns into n;
  return n;
end $$;
revoke all on function public.ai_take_turn() from public, anon;
grant execute on function public.ai_take_turn() to authenticated;
