alter table public.business_settings
  add column if not exists instagram_url text,
  add column if not exists tiktok_url text,
  add column if not exists map_url text,
  add column if not exists map_embed_url text;

update public.business_settings
set whatsapp = '73632226',
    map_url = 'https://maps.app.goo.gl/kx6GCxyaitisQGof7',
    map_embed_url = 'https://www.google.com/maps?q=-17.855833%2C-63.101495&output=embed'
where id = 1;
