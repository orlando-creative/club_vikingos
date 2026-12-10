create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((profile_id is not null) <> (booking_id is not null))
);

create table if not exists public.push_notification_jobs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  recipient_profile_id uuid references public.profiles(id) on delete cascade,
  event_key text not null,
  type text not null,
  title text not null,
  message text not null,
  target_url text not null,
  scheduled_at timestamptz not null default now(),
  sent_at timestamptz,
  cancelled_at timestamptz,
  attempts smallint not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

create unique index if not exists push_notification_jobs_dedupe
  on public.push_notification_jobs (
    booking_id,
    (coalesce(recipient_profile_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    event_key
  );

create index if not exists push_notification_jobs_due
  on public.push_notification_jobs (scheduled_at)
  where sent_at is null and cancelled_at is null;

create index if not exists push_subscriptions_profile
  on public.push_subscriptions (profile_id)
  where profile_id is not null;

create index if not exists push_subscriptions_booking
  on public.push_subscriptions (booking_id)
  where booking_id is not null;

alter table public.push_subscriptions enable row level security;
alter table public.push_notification_jobs enable row level security;

revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
revoke all on public.push_notification_jobs from anon, authenticated;
grant all on public.push_subscriptions, public.push_notification_jobs to service_role;

drop policy if exists "users manage own push subscriptions" on public.push_subscriptions;
create policy "users manage own push subscriptions" on public.push_subscriptions
  for all to authenticated
  using (profile_id = auth.uid() and booking_id is null)
  with check (profile_id = auth.uid() and booking_id is null);

create or replace function public.queue_booking_push_notifications(
  p_booking_id uuid,
  p_event_key text,
  p_title text,
  p_message text,
  p_include_immediate boolean,
  p_include_reminders boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_client_profile_id uuid;
  v_reminder record;
  v_reminder_at timestamptz;
begin
  select * into v_booking
  from public.bookings
  where id = p_booking_id;

  if not found then
    return;
  end if;

  select c.profile_id into v_client_profile_id
  from public.clients c
  where c.id = v_booking.client_id;

  if p_include_immediate then
    insert into public.push_notification_jobs (
      booking_id, recipient_profile_id, event_key, type, title, message, target_url
    )
    select
      v_booking.id,
      p.id,
      p_event_key,
      'booking_update',
      p_title,
      p_message,
      case p.role::text
        when 'admin' then '/admin/reservas.html'
        when 'barber' then '/barbero/reservas.html'
        else '/mis-reservas.html'
      end
    from public.profiles p
    where p.active
      and (
        p.role = 'admin'
        or (
          p.role = 'barber'
          and exists (
            select 1 from public.barbers b
            where b.profile_id = p.id and b.id = v_booking.barber_id
          )
        )
        or (p.role = 'client' and p.id = v_client_profile_id)
      )
    on conflict do nothing;

    if v_client_profile_id is null then
      insert into public.push_notification_jobs (
        booking_id, recipient_profile_id, event_key, type, title, message, target_url, scheduled_at
      )
      values (
        v_booking.id, null, p_event_key, 'booking_update', p_title, p_message,
        '/mis-reservas.html', now() + interval '1 minute'
      )
      on conflict do nothing;
    end if;
  end if;

  if not p_include_reminders or v_booking.status not in ('confirmed', 'waiting') then
    return;
  end if;

  for v_reminder in
    select 'reminder_24h'::text as reminder_type, interval '24 hours' as lead_time, '24 horas'::text as label
    union all
    select 'reminder_2h', interval '2 hours', '2 horas'
  loop
    v_reminder_at := v_booking.starts_at - v_reminder.lead_time;
    if v_reminder_at <= now() then
      continue;
    end if;

    insert into public.push_notification_jobs (
      booking_id, recipient_profile_id, event_key, type, title, message, target_url, scheduled_at
    )
    select
      v_booking.id,
      p.id,
      p_event_key || ':' || v_reminder.reminder_type,
      v_reminder.reminder_type,
      'Recordatorio de tu cita',
      'Tu cita en CLUB VIKINGOS comienza en ' || v_reminder.label || '.',
      case p.role::text
        when 'admin' then '/admin/reservas.html'
        when 'barber' then '/barbero/reservas.html'
        else '/mis-reservas.html'
      end,
      v_reminder_at
    from public.profiles p
    where p.active
      and (
        p.role = 'admin'
        or (
          p.role = 'barber'
          and exists (
            select 1 from public.barbers b
            where b.profile_id = p.id and b.id = v_booking.barber_id
          )
        )
        or (p.role = 'client' and p.id = v_client_profile_id)
      )
    on conflict do nothing;

    if v_client_profile_id is null then
      insert into public.push_notification_jobs (
        booking_id, recipient_profile_id, event_key, type, title, message, target_url, scheduled_at
      )
      values (
        v_booking.id,
        null,
        p_event_key || ':' || v_reminder.reminder_type,
        v_reminder.reminder_type,
        'Recordatorio de tu cita',
        'Tu cita en CLUB VIKINGOS comienza en ' || v_reminder.label || '.',
        '/mis-reservas.html',
        v_reminder_at
      )
      on conflict do nothing;
    end if;
  end loop;
end;
$$;

revoke all on function public.queue_booking_push_notifications(uuid, text, text, text, boolean, boolean)
  from public, anon, authenticated;

create or replace function public.handle_booking_push_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text;
  v_title text;
  v_event_key text;
  v_include_reminders boolean;
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status
       and new.starts_at is not distinct from old.starts_at
       and new.barber_id is not distinct from old.barber_id then
      return new;
    end if;

    update public.push_notification_jobs
    set cancelled_at = now()
    where booking_id = new.id
      and sent_at is null
      and cancelled_at is null
      and (event_key = 'booking_created' or event_key like '%:reminder_%');

    if new.status = 'cancelled' and old.status is distinct from new.status then
      v_title := 'Reserva cancelada';
      v_message := 'La reserva ' || new.code || ' fue cancelada.';
    elsif new.starts_at is distinct from old.starts_at
       or new.barber_id is distinct from old.barber_id then
      v_title := 'Reserva modificada';
      v_message := 'La reserva ' || new.code || ' cambió. Revisa la fecha y el horario.';
    else
      v_title := 'Estado de reserva actualizado';
      v_message := 'La reserva ' || new.code || ' ahora está: ' || new.status::text || '.';
    end if;

    v_event_key := 'booking_updated:' || gen_random_uuid()::text;
    v_include_reminders := new.status in ('confirmed', 'waiting');
  else
    v_title := 'Nueva reserva';
    v_message := 'La reserva ' || new.code || ' está programada para ' ||
      to_char(new.starts_at at time zone 'America/La_Paz', 'DD/MM/YYYY HH24:MI') || '.';
    v_event_key := 'booking_created';
    v_include_reminders := true;
  end if;

  perform public.queue_booking_push_notifications(
    new.id,
    v_event_key,
    v_title,
    v_message,
    true,
    v_include_reminders
  );
  return new;
end;
$$;

revoke all on function public.handle_booking_push_notifications()
  from public, anon, authenticated;

drop trigger if exists bookings_push_notifications_insert on public.bookings;
create trigger bookings_push_notifications_insert
  after insert on public.bookings
  for each row execute function public.handle_booking_push_notifications();

drop trigger if exists bookings_push_notifications_update on public.bookings;
create trigger bookings_push_notifications_update
  after update of status, starts_at, barber_id on public.bookings
  for each row execute function public.handle_booking_push_notifications();

do $$
declare
  v_booking record;
begin
  for v_booking in
    select b.id, b.code, b.starts_at
    from public.bookings b
    where b.status in ('confirmed', 'waiting')
      and b.starts_at > now()
  loop
    perform public.queue_booking_push_notifications(
      v_booking.id,
      'backfill:' || v_booking.id::text || ':' || v_booking.starts_at::text,
      'Recordatorio de tu cita',
      'Tu cita en CLUB VIKINGOS está programada para ' ||
        to_char(v_booking.starts_at at time zone 'America/La_Paz', 'DD/MM/YYYY HH24:MI') || '.',
      false,
      true
    );
  end loop;
end;
$$;

create or replace function public.create_booking_with_push(
  p_service_id uuid,
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_full_name text,
  p_phone text,
  p_email text,
  p_payment_method payment_method,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_guest_access_token uuid;
begin
  v_result := public.create_booking(
    p_service_id,
    p_barber_id,
    p_starts_at,
    p_full_name,
    p_phone,
    p_email,
    p_payment_method,
    p_notes
  );

  select b.guest_access_token into v_guest_access_token
  from public.bookings b
  where b.id = (v_result->>'booking_id')::uuid;

  return v_result || jsonb_build_object(
    'guest_access_token',
    case when auth.uid() is null then v_guest_access_token else null end
  );
end;
$$;

revoke all on function public.create_booking_with_push(
  uuid, uuid, timestamptz, text, text, text, payment_method, text
) from public, anon, authenticated;
grant execute on function public.create_booking_with_push(
  uuid, uuid, timestamptz, text, text, text, payment_method, text
) to anon, authenticated;

notify pgrst, 'reload schema';
