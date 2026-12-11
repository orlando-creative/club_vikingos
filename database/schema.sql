create extension if not exists pgcrypto;
create extension if not exists btree_gist;

do $$ begin
  create type app_role as enum ('admin', 'barber', 'client');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type booking_status as enum ('confirmed', 'waiting', 'in_service', 'completed', 'cancelled', 'no_show');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type payment_method as enum ('cash', 'qr');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type payment_status as enum ('pending', 'confirmed', 'void');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  role app_role not null default 'client',
  avatar_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  full_name text not null,
  phone text,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  full_name text not null,
  photo_url text,
  description text,
  phone text,
  specialty text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  image_url text,
  price numeric(12,2) not null check (price >= 0),
  duration_minutes integer not null check (duration_minutes > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  client_id uuid references public.clients(id) on delete set null,
  barber_id uuid not null references public.barbers(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status booking_status not null default 'confirmed',
  guest_name text,
  guest_phone text,
  guest_email text,
  guest_access_token uuid not null default gen_random_uuid(),
  requested_payment_method payment_method,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  service_id uuid not null references public.services(id),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  duration_minutes integer not null check (duration_minutes > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  method payment_method not null,
  status payment_status not null default 'pending',
  external_reference text,
  correction_of uuid references public.payments(id),
  paid_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists payments_one_confirmed_per_booking
  on public.payments(booking_id)
  where status = 'confirmed';

create table if not exists public.business_settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null default 'CLUB VIKINGOS',
  phone text,
  whatsapp text,
  instagram_url text,
  tiktok_url text,
  map_url text,
  map_embed_url text,
  address text,
  currency text not null default 'Bs.',
  booking_advance_days integer not null default 60,
  cancellation_minutes integer not null default 120,
  updated_at timestamptz not null default now()
);

alter table public.business_settings
  add column if not exists instagram_url text,
  add column if not exists tiktok_url text,
  add column if not exists map_url text,
  add column if not exists map_embed_url text;

create table if not exists public.business_hours (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null check (weekday between 0 and 6),
  open_time time not null,
  close_time time not null,
  interval_minutes integer not null default 30 check (interval_minutes > 0),
  active boolean not null default true,
  check (close_time > open_time),
  unique (weekday)
);

create table if not exists public.business_closures (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  check (ends_at > starts_at)
);

create table if not exists public.barber_blocks (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  check (ends_at > starts_at)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete cascade,
  type text not null,
  title text not null,
  message text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.gallery (
  id uuid primary key default gen_random_uuid(),
  title text,
  image_url text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete set null,
  booking_id uuid unique references public.bookings(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent smallint check (discount_percent between 1 and 100),
  discount_amount numeric(12,2) check (discount_amount >= 0),
  valid_from timestamptz,
  valid_until timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  entity_type text not null,
  entity_id uuid,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bookings_barber_no_overlap'
      and conrelid = 'public.bookings'::regclass
  ) then
    alter table public.bookings
      add constraint bookings_barber_no_overlap
      exclude using gist (
        barber_id with =,
        tstzrange(starts_at, ends_at, '[)') with &&
      )
      where (status in ('confirmed', 'waiting', 'in_service'));
  end if;
end
$$;

create index if not exists bookings_starts_at_idx on public.bookings(starts_at);
create index if not exists bookings_barber_status_idx on public.bookings(barber_id, status);
create index if not exists bookings_client_idx on public.bookings(client_id);
create index if not exists booking_items_booking_idx on public.booking_items(booking_id);
create index if not exists payments_booking_idx on public.payments(booking_id);
create index if not exists payments_created_at_idx on public.payments(created_at desc);
create index if not exists payments_status_created_at_idx on public.payments(status, created_at desc);
create index if not exists payments_paid_at_idx on public.payments(paid_at desc) where paid_at is not null;
create index if not exists payments_status_paid_at_idx on public.payments(status, paid_at desc) where paid_at is not null;
create index if not exists clients_phone_idx on public.clients(phone);
create index if not exists clients_email_idx on public.clients(email);
create index if not exists clients_name_idx on public.clients(full_name, id);
create index if not exists barber_blocks_barber_range_idx
  on public.barber_blocks using gist (barber_id, tstzrange(starts_at, ends_at, '[)'));
create index if not exists business_closures_range_idx
  on public.business_closures using gist (tstzrange(starts_at, ends_at, '[)'));

