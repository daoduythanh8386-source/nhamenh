-- 0015: Ảnh đại diện người nhà. Ảnh nằm trong kho ảnh riêng tư "tu-thuoc", thư mục <gia đình>/anh-dai-dien/<người>/.
-- Chỉ chính người đó (nếu có tài khoản) hoặc quản trị viên mới đổi được ảnh. Không đổi bảng; không sửa dữ liệu đang có.
set search_path = medicine, public;
-- Tải ảnh lên: thư mục thuốc như cũ, hoặc thư mục ảnh đại diện của người mình được đổi.
drop policy if exists tu_thuoc_anh_them on storage.objects;
create policy tu_thuoc_anh_them on storage.objects for insert to authenticated
  with check (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name))
    and (
      -- Ghi rõ objects.name: bảng medicines cũng có cột name.
      exists (select 1 from medicine.medicines m
              where m.household_id = medicine.storage_household(objects.name) and m.id::text = split_part(objects.name, '/', 2))
      or (split_part(objects.name, '/', 2) = 'anh-dai-dien'
          and exists (select 1 from medicine.members mb
                      where mb.household_id = medicine.storage_household(objects.name) and mb.id::text = split_part(objects.name, '/', 3)
                        and (mb.user_id = auth.uid() or medicine.is_admin(mb.household_id))))
    ));
create or replace function set_member_avatar(p_member uuid, p_path text) returns void
language plpgsql security definer set search_path = medicine, public as $$
declare mb members;
begin
  select * into mb from members where id = p_member;
  perform require(mb.id is not null and (mb.user_id = auth.uid() or is_admin(mb.household_id)), 'forbidden');
  perform require(p_path is null or p_path ~ ('^' || mb.household_id || '/anh-dai-dien/' || mb.id || '/[A-Za-z0-9-]+\.jpg$'), 'invalid_path');
  update members set avatar_path = p_path where id = p_member;
end $$;
revoke all on function set_member_avatar(uuid, text) from public, anon;
grant execute on function set_member_avatar(uuid, text) to authenticated, service_role;
