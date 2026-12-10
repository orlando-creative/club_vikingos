insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values
  ('services', 'services', true, 5242880, array['image/webp', 'image/jpeg']::text[]),
  ('barbers', 'barbers', true, 5242880, array['image/webp', 'image/jpeg']::text[]),
  ('gallery', 'gallery', true, 5242880, array['image/webp', 'image/jpeg']::text[])
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read catalog images" on storage.objects;
create policy "Public can read catalog images"
  on storage.objects for select to public
  using (bucket_id in ('services', 'barbers', 'gallery'));

drop policy if exists "Admins can upload catalog images" on storage.objects;
create policy "Admins can upload catalog images"
  on storage.objects for insert to authenticated
  with check (bucket_id in ('services', 'barbers', 'gallery') and public.is_admin());

drop policy if exists "Admins can update catalog images" on storage.objects;
create policy "Admins can update catalog images"
  on storage.objects for update to authenticated
  using (bucket_id in ('services', 'barbers', 'gallery') and public.is_admin())
  with check (bucket_id in ('services', 'barbers', 'gallery') and public.is_admin());

drop policy if exists "Admins can delete catalog images" on storage.objects;
create policy "Admins can delete catalog images"
  on storage.objects for delete to authenticated
  using (bucket_id in ('services', 'barbers', 'gallery') and public.is_admin());
