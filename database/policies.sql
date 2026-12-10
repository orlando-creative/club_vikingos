alter table public.profiles enable row level security;
alter table public.clients enable row level security;
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_items enable row level security;
alter table public.payments enable row level security;
alter table public.business_settings enable row level security;
alter table public.business_hours enable row level security;
alter table public.business_closures enable row level security;
alter table public.barber_blocks enable row level security;
alter table public.notifications enable row level security;
alter table public.gallery enable row level security;
alter table public.reviews enable row level security;
alter table public.coupons enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists "profiles own or staff" on public.profiles;
create policy "profiles own or staff" on public.profiles
  for select using (
    id = auth.uid() or public.is_admin() or public.is_barber_staff()
  );

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "profiles admin manage" on public.profiles;
create policy "profiles admin manage" on public.profiles
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public active barbers" on public.barbers;
create policy "public active barbers" on public.barbers
  for select using (active = true);

drop policy if exists "admin barbers" on public.barbers;
create policy "admin barbers" on public.barbers
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public active services" on public.services;
create policy "public active services" on public.services
  for select using (active = true);

drop policy if exists "admin services" on public.services;
create policy "admin services" on public.services
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public active gallery" on public.gallery;
create policy "public active gallery" on public.gallery
  for select using (active = true);

drop policy if exists "admin gallery" on public.gallery;
create policy "admin gallery" on public.gallery
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public approved reviews" on public.reviews;
create policy "public approved reviews" on public.reviews
  for select using (approved = true);

drop policy if exists "clients read own bookings" on public.bookings;
create policy "clients read own bookings" on public.bookings
  for select using (
    exists (
      select 1 from public.clients c
      where c.id = bookings.client_id and c.profile_id = auth.uid()
    )
  );

drop policy if exists "staff read bookings" on public.bookings;
create policy "staff read bookings" on public.bookings
  for select using (public.is_admin() or public.is_barber_staff());

drop policy if exists "staff update bookings" on public.bookings;
create policy "staff update bookings" on public.bookings
  for update using (public.is_admin() or public.is_barber_staff())
  with check (public.is_admin() or public.is_barber_staff());

drop policy if exists "admin insert bookings" on public.bookings;
create policy "admin insert bookings" on public.bookings
  for insert with check (public.is_admin());

drop policy if exists "own booking items" on public.booking_items;
create policy "own booking items" on public.booking_items
  for select using (
    exists (
      select 1
      from public.bookings b
      join public.clients c on c.id = b.client_id
      where b.id = booking_items.booking_id
        and c.profile_id = auth.uid()
    )
    or public.is_admin()
    or public.is_barber_staff()
  );

drop policy if exists "own clients" on public.clients;
create policy "own clients" on public.clients
  for select using (profile_id = auth.uid() or public.is_admin());

drop policy if exists "admin clients" on public.clients;
create policy "admin clients" on public.clients
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments
  for select using (
    exists (
      select 1
      from public.bookings b
      join public.clients c on c.id = b.client_id
      where b.id = payments.booking_id and c.profile_id = auth.uid()
    )
  );

drop policy if exists "staff payments" on public.payments;
create policy "staff payments" on public.payments
  for all using (public.is_admin() or public.is_barber_staff())
  with check (public.is_admin() or public.is_barber_staff());

drop policy if exists "public settings" on public.business_settings;
create policy "public settings" on public.business_settings
  for select using (true);

drop policy if exists "admin settings" on public.business_settings;
create policy "admin settings" on public.business_settings
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public hours" on public.business_hours;
create policy "public hours" on public.business_hours
  for select using (active = true);

drop policy if exists "admin hours" on public.business_hours;
create policy "admin hours" on public.business_hours
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public closures" on public.business_closures;
create policy "public closures" on public.business_closures
  for select using (true);

drop policy if exists "admin closures" on public.business_closures;
create policy "admin closures" on public.business_closures
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "staff blocks" on public.barber_blocks;
create policy "staff blocks" on public.barber_blocks
  for all using (public.is_admin() or public.is_barber_staff())
  with check (public.is_admin() or public.is_barber_staff());

drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications
  for all using (profile_id = auth.uid() or public.is_admin())
  with check (profile_id = auth.uid() or public.is_admin());

drop policy if exists "admin activity" on public.activity_logs;
create policy "admin activity" on public.activity_logs
  for select using (public.is_admin());
