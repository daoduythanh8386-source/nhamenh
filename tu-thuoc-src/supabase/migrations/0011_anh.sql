-- TỦ THUỐC – Ảnh thuốc (hộp, vỉ, chai, hoá đơn): lưu bản rõ nét trong kho ảnh RIÊNG TƯ của Supabase Storage.
-- Chỉ thêm; không xoá, không sửa dữ liệu đang có. Chạy lại an toàn.
-- Đường dẫn ảnh: <household_id>/<medicine_id>/<uuid>.jpg (ảnh lớn) và <uuid>-nho.jpg (ảnh nhỏ cho danh sách).
-- Xem ảnh bằng đường dẫn có chữ ký, hết hạn sau 1 giờ; không có đường dẫn công khai.
set search_path = medicine, public;

-- Kho ảnh riêng tư, mỗi tệp tối đa 10 MB, chỉ nhận ảnh.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tu-thuoc', 'tu-thuoc', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Lấy household từ thư mục đầu tiên của đường dẫn (trả null nếu không đúng dạng, không báo lỗi).
create or replace function storage_household(p_name text) returns uuid
language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function storage_household(text) to authenticated;

drop policy if exists tu_thuoc_anh_xem on storage.objects;
drop policy if exists tu_thuoc_anh_them on storage.objects;
drop policy if exists tu_thuoc_anh_xoa on storage.objects;
-- Xem: thành viên của gia đình.
create policy tu_thuoc_anh_xem on storage.objects for select to authenticated
  using (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name)));
-- Thêm: thành viên, chỉ vào thư mục của gia đình mình, thư mục thứ hai phải là một thuốc của gia đình.
create policy tu_thuoc_anh_them on storage.objects for insert to authenticated
  with check (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name))
    -- Ghi rõ objects.name: bảng medicines cũng có cột name.
    and exists (select 1 from medicine.medicines m
                where m.household_id = medicine.storage_household(objects.name) and m.id::text = split_part(objects.name, '/', 2)));
-- Xoá: quản trị viên, hoặc chính người đã tải lên.
create policy tu_thuoc_anh_xoa on storage.objects for delete to authenticated
  using (bucket_id = 'tu-thuoc' and (medicine.is_admin(medicine.storage_household(name)) or owner_id = auth.uid()::text));

-- Thông tin ảnh: thêm ảnh nhỏ và kích thước.
alter table medicine_photos add column if not exists thumb_path text;
alter table medicine_photos add column if not exists width int;
alter table medicine_photos add column if not exists height int;
alter table medicine_photos add column if not exists caption text;

-- Siết quyền: ai cũng xem/thêm được trong gia đình, nhưng chỉ quản trị viên hoặc người thêm mới xoá được; không ai sửa.
drop policy if exists photo_write on medicine_photos;
drop policy if exists photo_insert on medicine_photos;
drop policy if exists photo_delete on medicine_photos;
create policy photo_insert on medicine_photos for insert
  with check (is_member_of(household_id) and created_by = me(household_id)
    and exists (select 1 from medicines m where m.id = medicine_id and m.household_id = medicine_photos.household_id)
    and storage_household(storage_path) = household_id and split_part(storage_path, '/', 2) = medicine_id::text
    and (thumb_path is null or (storage_household(thumb_path) = household_id and split_part(thumb_path, '/', 2) = medicine_id::text)));
create policy photo_delete on medicine_photos for delete
  using (is_admin(household_id) or created_by = me(household_id));
revoke update on medicine_photos from authenticated;
grant select, insert, delete on medicine_photos to authenticated;

-- Sao lưu: thêm danh sách ảnh (chỉ thông tin, không gồm tệp ảnh).
create or replace function export_tables(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = medicine, public as $$
declare out jsonb := '{}'; t text; j jsonb;
begin
  foreach t in array array['households','members','member_permissions','health_profiles','cabinets','medicines',
                           'unit_conversions','batches','purchases','stock_movements','regimens','regimen_slots',
                           'dose_events','dose_logs','tasks','task_transitions','alert_settings','medicine_photos'] loop
    execute format($q$select coalesce(jsonb_agg(to_jsonb(x)), '[]') from medicine.%I x where %s$q$, t,
      case t when 'households' then 'x.id = $1'
             when 'unit_conversions' then 'x.medicine_id in (select id from medicine.medicines where household_id = $1)'
             when 'regimen_slots' then 'x.regimen_id in (select id from medicine.regimens where household_id = $1)'
             when 'task_transitions' then 'x.task_id in (select id from medicine.tasks where household_id = $1)'
             else 'x.household_id = $1' end)
      into strict j using p_household;
    out := out || jsonb_build_object(t, j);
  end loop;
  return out;
end $$;
revoke all on function export_tables(uuid) from public, anon, authenticated;
