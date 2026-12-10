insert into public.business_settings (
  id, business_name, phone, whatsapp, instagram_url, tiktok_url,
  map_url, map_embed_url, address, currency,
  booking_advance_days, cancellation_minutes
) values (
  1, 'CLUB VIKINGOS', null, '73632226', null, null,
  'https://maps.app.goo.gl/kx6GCxyaitisQGof7',
  'https://www.google.com/maps?q=-17.855833%2C-63.101495&output=embed',
  null, 'Bs.',
  60, 120
) on conflict (id) do update set
  business_name = excluded.business_name,
  currency = excluded.currency,
  booking_advance_days = excluded.booking_advance_days,
  cancellation_minutes = excluded.cancellation_minutes;

insert into public.business_hours (weekday, open_time, close_time, interval_minutes, active)
values
  (1, '09:00', '20:00', 30, true),
  (2, '09:00', '20:00', 30, true),
  (3, '09:00', '20:00', 30, true),
  (4, '09:00', '20:00', 30, true),
  (5, '09:00', '20:00', 30, true),
  (6, '09:00', '20:00', 30, true),
  (0, '09:00', '13:00', 30, false)
on conflict (weekday) do update set
  open_time = excluded.open_time,
  close_time = excluded.close_time,
  interval_minutes = excluded.interval_minutes,
  active = excluded.active;
