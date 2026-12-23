-- 0012: Khôi phục cả danh sách ảnh thuốc (trước đây bản sao lưu có ảnh nhưng khôi phục bỏ qua),
-- và sửa thứ tự chèn để khôi phục toàn bộ sang gia đình mới không bị lỗi khoá ngoại.
-- Chỉ thay hàm restore_household; không đổi bảng, không đụng dữ liệu đang có.
set search_path = medicine, public;
create or replace function restore_household(p_household uuid, p_backup jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare
  src uuid; d jsonb := p_backup->'data'; t text; n int; res jsonb := '{}'; total int := 0; bad int;
  same boolean; mid uuid := me(p_household); r record; pk text; cols text;
  -- Thứ tự chèn theo khoá ngoại (bảng được trỏ tới chèn trước): quyền xem trỏ tới kho, lần uống trỏ tới việc,
  -- nhập/xuất kho trỏ tới lần uống. Thứ tự cũ làm hỏng khôi phục toàn bộ sang gia đình mới.
  tabs text[] := array['members','cabinets','member_permissions','health_profiles','medicines','unit_conversions','medicine_photos',
                       'batches','purchases','regimens','regimen_slots','dose_events','tasks','task_transitions','dose_logs',
                       'stock_movements','alert_settings'];
begin
  perform require(is_admin(p_household), 'forbidden');
  perform require(p_backup->>'format' = 'tu-thuoc-backup-v1' and jsonb_typeof(d) = 'object', 'invalid_backup');
  src := (d->'households'->0->>'id')::uuid;
  perform require(src is not null, 'invalid_backup');
  same := src = p_household;
  perform require(same or not exists (select 1 from medicines where household_id = p_household), 'restore_target_not_empty');

  create temp table if not exists _rs (tbl text, row jsonb) on commit drop;
  truncate _rs;
  foreach t in array tabs loop
    insert into _rs select t, x from jsonb_array_elements(coalesce(d->t, '[]')) x;
  end loop;
  -- Mọi dòng có household_id phải thuộc đúng gia đình trong bản sao lưu.
  perform require(not exists (select 1 from _rs where row ? 'household_id' and (row->>'household_id')::uuid <> src), 'invalid_backup');
  update _rs set row = row || jsonb_build_object('household_id', p_household) where row ? 'household_id';
  -- Thành viên khôi phục chỉ giữ tài khoản nếu người đó hiện vẫn trong gia đình và chưa gắn với hồ sơ khác.
  update _rs set row = row || jsonb_build_object(
      'user_id', case when exists (select 1 from public.users u where u.id = (row->>'user_id')::uuid and u.family_id = p_household)
                       and not exists (select 1 from members m where m.household_id = p_household and m.user_id = (row->>'user_id')::uuid)
                      then row->'user_id' end,
      'family_member_id', case when exists (select 1 from public.family_members f where f.family_id = p_household and f.id = row->>'family_member_id')
                       and not exists (select 1 from members m where m.household_id = p_household and m.family_member_id = row->>'family_member_id')
                      then row->'family_member_id' end)
  where tbl = 'members';
  update _rs set row = row || '{"role":"member"}' where tbl = 'members' and row->'user_id' = 'null';

  -- Ảnh thuốc: đường dẫn tệp phải là <gia đình>/<thuốc của dòng đó>/<tên tệp>, không có "..".
  -- Khôi phục sang gia đình mới thì đổi thư mục gốc sang gia đình mới (tệp ảnh do app tải lại từ bản .zip).
  perform require(not exists (select 1 from _rs where tbl = 'medicine_photos' and (
      coalesce(row->>'storage_path', '') !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
      or split_part(row->>'storage_path', '/', 1) <> src::text or split_part(row->>'storage_path', '/', 2) <> row->>'medicine_id'
      or position('..' in row->>'storage_path') > 0
      or (row->>'thumb_path' is not null and (row->>'thumb_path' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
          or split_part(row->>'thumb_path', '/', 1) <> src::text or split_part(row->>'thumb_path', '/', 2) <> row->>'medicine_id'
          or position('..' in row->>'thumb_path') > 0)))), 'invalid_backup');
  update _rs set row = row || jsonb_build_object(
      'storage_path', p_household::text || substr(row->>'storage_path', 37),
      'thumb_path', case when row->>'thumb_path' is null then null else p_household::text || substr(row->>'thumb_path', 37) end)
  where tbl = 'medicine_photos' and not same;
  -- Bảng con không có household_id: cha phải thuộc gia đình này (đang có, hoặc nằm trong chính bản sao lưu).
  perform require(not exists (select 1 from _rs c where c.tbl = 'unit_conversions'
      and not exists (select 1 from medicines m where m.id = (c.row->>'medicine_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'medicines' and p.row->>'id' = c.row->>'medicine_id'
                      and not exists (select 1 from medicines m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');
  perform require(not exists (select 1 from _rs c where c.tbl = 'regimen_slots'
      and not exists (select 1 from regimens m where m.id = (c.row->>'regimen_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'regimens' and p.row->>'id' = c.row->>'regimen_id'
                      and not exists (select 1 from regimens m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');
  perform require(not exists (select 1 from _rs c where c.tbl = 'task_transitions'
      and not exists (select 1 from tasks m where m.id = (c.row->>'task_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'tasks' and p.row->>'id' = c.row->>'task_id'
                      and not exists (select 1 from tasks m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');

  foreach t in array tabs loop
    select string_agg(format('x.%1$I = c.%1$I', a.attname), ' and ') into pk
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = ('medicine.' || t)::regclass and i.indisprimary;
    execute format($q$
      with cand as (select (jsonb_populate_record(null::medicine.%1$I, row)).* from _rs where tbl = %1$L)
      select count(*) from cand c where not exists (select 1 from medicine.%1$I x where %2$s)$q$, t, pk) into n;
    if p_apply and n > 0 then
      select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
      where attrelid = ('medicine.' || t)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
      execute format($q$
        insert into medicine.%1$I (%2$s) select %2$s from (select (jsonb_populate_record(null::medicine.%1$I, row)).* from _rs where tbl = %1$L) z
        on conflict do nothing$q$, t, cols);
      get diagnostics n = row_count;
    end if;
    res := res || jsonb_build_object(t, n); total := total + n;
  end loop;

  if p_apply then
    -- Kiểm tra không có dòng nào trỏ sang dữ liệu của gia đình khác (chặn file bị sửa tay).
    for r in
      select c.conrelid::regclass::text tb, a.attname col, c.confrelid::regclass::text rt
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.connamespace = 'medicine'::regnamespace and array_length(c.conkey, 1) = 1
        and exists (select 1 from pg_attribute where attrelid = c.confrelid and attname = 'household_id' and not attisdropped)
    loop
      if exists (select 1 from pg_attribute where attrelid = r.tb::regclass and attname = 'household_id' and not attisdropped) then
        execute format('select count(*) from %s x join %s y on y.id = x.%I where x.household_id = $1 and y.household_id <> $1', r.tb, r.rt, r.col)
          into bad using p_household;
      else
        bad := 0;
      end if;
      perform require(bad = 0, 'invalid_backup');
    end loop;
    insert into backups (household_id, kind, storage_path, created_by)
    values (p_household, 'manual', 'khôi phục: thêm ' || total || ' dòng', mid);
  end if;
  return jsonb_build_object('added', res, 'total', total, 'applied', p_apply, 'same_household', same,
                            'exported_at', p_backup->>'exported_at');
end $$;
revoke all on function restore_household(uuid, jsonb, boolean) from public, anon;
grant execute on function restore_household(uuid, jsonb, boolean) to authenticated;
