create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.active
  );
$$;

create or replace function public.is_barber_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'barber'
      and p.active
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    'client'
  )
  on conflict (id) do update
  set full_name = excluded.full_name,
      phone = excluded.phone;

  insert into public.clients (profile_id, full_name, phone, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    new.email
  )
  on conflict (profile_id) do update
  set full_name = excluded.full_name,
      phone = excluded.phone,
      email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists bookings_set_updated_at on public.bookings;
create trigger bookings_set_updated_at before update on public.bookings
for each row execute function public.set_updated_at();

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at before update on public.payments
for each row execute function public.set_updated_at();

create sequence if not exists public.booking_code_seq
  minvalue 0 maxvalue 9999 start with 0 cycle;

create or replace function public.generate_booking_code()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_attempt integer;
begin
  perform pg_advisory_xact_lock(4820412::bigint);

  for v_attempt in 1..10000 loop
    v_code := 'cv-' || lpad(nextval('public.booking_code_seq')::text, 4, '0');
    if not exists (select 1 from public.bookings where code = v_code) then
      return v_code;
    end if;
  end loop;

  raise exception 'No quedan códigos de reserva de cuatro dígitos disponibles';
end;
$$;

revoke all on function public.generate_booking_code() from public, anon, authenticated;

create or replace function public.get_available_slots(
  p_service_id uuid,
  p_barber_id uuid,
  p_date date
)
returns table (starts_at timestamptz)
language plpgsql
stable
as $$
declare
  v_duration integer;
  v_open time;
  v_close time;
  v_interval integer;
  v_item_count integer;
  v_cursor timestamptz;
  v_end timestamptz;
  v_weekday integer;
begin
  if p_date < (now() at time zone 'America/La_Paz')::date then
    return;
  end if;

  select s.duration_minutes into v_duration
  from public.services s
  where s.id = p_service_id and s.active;

  if v_duration is null then
    return;
  end if;

  v_weekday := extract(dow from p_date)::integer;
  select h.open_time, h.close_time, h.interval_minutes
    into v_open, v_close, v_interval
  from public.business_hours h
  where h.weekday = v_weekday and h.active;

  if v_open is null then
    return;
  end if;

  v_cursor := timezone('America/La_Paz', p_date::timestamp + v_open);
  v_end := timezone('America/La_Paz', p_date::timestamp + v_close);

  while v_cursor + (v_duration || ' minutes')::interval <= v_end loop
    if not exists (
      select 1
      from public.bookings b
      where b.barber_id = p_barber_id
        and b.status in ('confirmed', 'waiting', 'in_service')
        and tstzrange(b.starts_at, b.ends_at, '[)')
            && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
    )
    and not exists (
      select 1
      from public.barber_blocks bl
      where bl.barber_id = p_barber_id
        and tstzrange(bl.starts_at, bl.ends_at, '[)')
            && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
    )
    and not exists (
      select 1
      from public.business_closures c
      where tstzrange(c.starts_at, c.ends_at, '[)')
          && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
    )
    and v_cursor > now()
    then
      starts_at := v_cursor;
      return next;
    end if;
    v_cursor := v_cursor + (v_interval || ' minutes')::interval;
  end loop;
end;
$$;

create or replace function public.create_booking(
  p_service_id uuid,
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_full_name text,
  p_phone text,
  p_email text default null,
  p_payment_method payment_method default 'cash',
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_service public.services%rowtype;
  v_barber public.barbers%rowtype;
  v_ends_at timestamptz;
  v_client_id uuid;
  v_booking_id uuid;
  v_code text;
  v_lock_key bigint;
  v_date date;
  v_weekday integer;
  v_open time;
  v_close time;
begin
  if btrim(coalesce(p_full_name, '')) = '' then
    raise exception 'El nombre completo es obligatorio';
  end if;
  if btrim(coalesce(p_phone, '')) = '' then
    raise exception 'El teléfono es obligatorio';
  end if;

  if p_starts_at <= now() then
    raise exception 'La fecha y hora deben ser futuras';
  end if;

  select * into v_service
  from public.services
  where id = p_service_id and active;
  if v_service.id is null then
    raise exception 'Servicio no disponible';
  end if;

  select * into v_barber
  from public.barbers
  where id = p_barber_id and active;
  if v_barber.id is null then
    raise exception 'Barbero no disponible';
  end if;

  v_ends_at := p_starts_at + (v_service.duration_minutes || ' minutes')::interval;
  v_date := (p_starts_at at time zone 'America/La_Paz')::date;
  v_weekday := extract(dow from v_date)::integer;

  select h.open_time, h.close_time
    into v_open, v_close
  from public.business_hours h
  where h.weekday = v_weekday and h.active;

  if v_open is null
     or (p_starts_at at time zone 'America/La_Paz')::time < v_open
     or (v_ends_at at time zone 'America/La_Paz')::time > v_close then
    raise exception 'La reserva está fuera del horario de atención';
  end if;

  v_lock_key := hashtext(p_barber_id::text)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  if exists (
    select 1
    from public.bookings b
    where b.barber_id = p_barber_id
      and b.status in ('confirmed', 'waiting', 'in_service')
      and tstzrange(b.starts_at, b.ends_at, '[)')
          && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'El horario ya no está disponible';
  end if;

  if exists (
    select 1 from public.barber_blocks bl
    where bl.barber_id = p_barber_id
      and tstzrange(bl.starts_at, bl.ends_at, '[)')
          && tstzrange(p_starts_at, v_ends_at, '[)')
  ) or exists (
    select 1 from public.business_closures c
    where tstzrange(c.starts_at, c.ends_at, '[)')
        && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'El horario está bloqueado';
  end if;

  if auth.uid() is not null then
    select c.id into v_client_id
    from public.clients c
    where c.profile_id = auth.uid();
  end if;

  if v_client_id is null then
    insert into public.clients (full_name, phone, email)
    values (
      btrim(p_full_name),
      nullif(btrim(coalesce(p_phone, '')), ''),
      nullif(lower(btrim(coalesce(p_email, ''))), '')
    )
    returning id into v_client_id;
  else
    update public.clients
    set full_name = btrim(p_full_name),
        phone = nullif(btrim(coalesce(p_phone, '')), ''),
        email = nullif(lower(btrim(coalesce(p_email, ''))), '')
    where id = v_client_id;
  end if;

  v_code := public.generate_booking_code();

  insert into public.bookings (
    code, client_id, barber_id, starts_at, ends_at, status,
    guest_name, guest_phone, guest_email, requested_payment_method, notes
  )
  values (
    v_code, v_client_id, p_barber_id, p_starts_at, v_ends_at, 'confirmed',
    btrim(p_full_name), nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(lower(btrim(coalesce(p_email, ''))), ''),
    p_payment_method, nullif(btrim(coalesce(p_notes, '')), '')
  )
  returning id into v_booking_id;

  insert into public.booking_items (
    booking_id, service_id, unit_price, duration_minutes
  )
  values (
    v_booking_id, v_service.id, v_service.price, v_service.duration_minutes
  );

  insert into public.payments (
    booking_id, amount, method, status, created_by
  )
  values (
    v_booking_id, v_service.price, p_payment_method, 'pending', auth.uid()
  );

  insert into public.activity_logs (actor_id, entity_type, entity_id, action, metadata)
  values (
    auth.uid(), 'booking', v_booking_id, 'created',
    jsonb_build_object('code', v_code, 'guest', auth.uid() is null)
  );

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'code', v_code,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'price', v_service.price
  );
end;
$$;

grant execute on function public.get_available_slots(uuid, uuid, date) to anon, authenticated;
grant execute on function public.create_booking(uuid, uuid, timestamptz, text, text, text, payment_method, text)
  to anon, authenticated;

create or replace function public.admin_delete_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_payments jsonb;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede eliminar reservas' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object(
      'amount', amount,
      'method', method,
      'status', status,
      'paid_at', paid_at
    )),
    '[]'::jsonb
  )
  into v_payments
  from public.payments
  where booking_id = p_booking_id;

  delete from public.bookings
  where id = p_booking_id
  returning code into v_code;

  if not found then
    raise exception 'No se encontró la reserva' using errcode = 'P0002';
  end if;

  insert into public.activity_logs (actor_id, entity_type, entity_id, action, metadata)
  values (
    auth.uid(),
    'booking',
    p_booking_id,
    'deleted',
    jsonb_build_object('code', v_code, 'payments', v_payments)
  );

  return true;
end;
$$;

revoke all on function public.admin_delete_booking(uuid) from public, anon;
grant execute on function public.admin_delete_booking(uuid) to authenticated;

create or replace function public.admin_update_booking_status(
  p_booking_id uuid,
  p_status booking_status
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_previous_status booking_status;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede actualizar reservas' using errcode = '42501';
  end if;

  if p_status not in ('in_service', 'completed') then
    raise exception 'Estado de reserva no permitido';
  end if;

  select code, status into v_code, v_previous_status
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'No se encontró la reserva' using errcode = 'P0002';
  end if;

  if v_previous_status in ('cancelled', 'completed', 'no_show') then
    raise exception 'No se puede cambiar el estado de una reserva finalizada';
  end if;

  if v_previous_status = p_status then
    return true;
  end if;

  update public.bookings
  set status = p_status
  where id = p_booking_id;

  insert into public.activity_logs (actor_id, entity_type, entity_id, action, metadata)
  values (
    auth.uid(),
    'booking',
    p_booking_id,
    'status_updated',
    jsonb_build_object('code', v_code, 'from', v_previous_status, 'to', p_status)
  );

  return true;
end;
$$;

revoke all on function public.admin_update_booking_status(uuid, booking_status) from public, anon;
grant execute on function public.admin_update_booking_status(uuid, booking_status) to authenticated;

create or replace function public.admin_get_reschedule_slots(
  p_booking_id uuid,
  p_barber_id uuid,
  p_date date
)
returns table (starts_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status booking_status;
  v_duration integer;
  v_item_count integer;
  v_open time;
  v_close time;
  v_interval integer;
  v_cursor timestamptz;
  v_day_end timestamptz;
  v_weekday integer;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede consultar horarios' using errcode = '42501';
  end if;

  select status into v_status
  from public.bookings
  where id = p_booking_id;

  if not found then
    raise exception 'No se encontró la reserva' using errcode = 'P0002';
  end if;
  if v_status not in ('confirmed', 'waiting') then
    return;
  end if;
  if not exists (select 1 from public.barbers where id = p_barber_id and active) then
    return;
  end if;

  select count(*), max(duration_minutes)
  into v_item_count, v_duration
  from public.booking_items
  where booking_id = p_booking_id;

  if v_item_count <> 1 then
    raise exception 'La reserva debe tener un único servicio para reprogramarla';
  end if;

  v_weekday := extract(dow from p_date)::integer;
  select open_time, close_time, interval_minutes
  into v_open, v_close, v_interval
  from public.business_hours
  where weekday = v_weekday and active;

  if v_open is null or p_date < (now() at time zone 'America/La_Paz')::date then
    return;
  end if;

  v_cursor := timezone('America/La_Paz', p_date::timestamp + v_open);
  v_day_end := timezone('America/La_Paz', p_date::timestamp + v_close);

  while v_cursor + (v_duration || ' minutes')::interval <= v_day_end loop
    if v_cursor > now()
       and not exists (
         select 1
         from public.bookings b
         where b.id <> p_booking_id
           and b.barber_id = p_barber_id
           and b.status in ('confirmed', 'waiting', 'in_service')
           and tstzrange(b.starts_at, b.ends_at, '[)')
               && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
       )
       and not exists (
         select 1 from public.barber_blocks barber_block
         where barber_block.barber_id = p_barber_id
           and tstzrange(barber_block.starts_at, barber_block.ends_at, '[)')
               && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
       )
       and not exists (
         select 1 from public.business_closures business_closure
         where tstzrange(business_closure.starts_at, business_closure.ends_at, '[)')
             && tstzrange(v_cursor, v_cursor + (v_duration || ' minutes')::interval, '[)')
       ) then
      starts_at := v_cursor;
      return next;
    end if;
    v_cursor := v_cursor + (v_interval || ' minutes')::interval;
  end loop;
end;
$$;

revoke all on function public.admin_get_reschedule_slots(uuid, uuid, date) from public, anon;
grant execute on function public.admin_get_reschedule_slots(uuid, uuid, date) to authenticated;

create or replace function public.admin_reschedule_booking(
  p_booking_id uuid,
  p_barber_id uuid,
  p_starts_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_status booking_status;
  v_old_barber_id uuid;
  v_old_starts_at timestamptz;
  v_duration integer;
  v_item_count integer;
  v_ends_at timestamptz;
  v_date date;
  v_weekday integer;
  v_open time;
  v_close time;
  v_interval integer;
  v_local_starts time;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede reprogramar reservas' using errcode = '42501';
  end if;

  select code, status, barber_id, starts_at
  into v_code, v_status, v_old_barber_id, v_old_starts_at
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception 'No se encontró la reserva' using errcode = 'P0002';
  end if;

  if v_status not in ('confirmed', 'waiting') then
    raise exception 'Solo se pueden reprogramar reservas activas';
  end if;

  select count(*) into v_item_count
  from public.booking_items
  where booking_id = p_booking_id;

  if v_item_count <> 1 then
    raise exception 'La reserva debe tener un único servicio para reprogramarla';
  end if;

  select duration_minutes
  into v_duration
  from public.booking_items
  where booking_id = p_booking_id;

  if not exists (
    select 1 from public.barbers
    where id = p_barber_id and active
  ) then
    raise exception 'El barbero seleccionado no está disponible';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_barber_id::text)::bigint);

  v_date := (p_starts_at at time zone 'America/La_Paz')::date;
  v_weekday := extract(dow from v_date)::integer;
  select open_time, close_time, interval_minutes
  into v_open, v_close, v_interval
  from public.business_hours
  where weekday = v_weekday and active;

  v_ends_at := p_starts_at + (v_duration || ' minutes')::interval;
  v_local_starts := (p_starts_at at time zone 'America/La_Paz')::time;

  if p_starts_at <= now()
     or v_open is null
     or v_local_starts < v_open
     or (v_ends_at at time zone 'America/La_Paz')::time > v_close
     or mod(extract(epoch from (v_local_starts - v_open))::integer, v_interval * 60) <> 0 then
    raise exception 'El horario seleccionado no está dentro del horario de atención';
  end if;

  if not exists (
    select 1
    from public.bookings b
    where b.id <> p_booking_id
      and b.barber_id = p_barber_id
      and b.status in ('confirmed', 'waiting', 'in_service')
      and tstzrange(b.starts_at, b.ends_at, '[)')
          && tstzrange(p_starts_at, v_ends_at, '[)')
  ) and not exists (
    select 1
    from public.barber_blocks barber_block
    where barber_block.barber_id = p_barber_id
      and tstzrange(barber_block.starts_at, barber_block.ends_at, '[)')
          && tstzrange(p_starts_at, v_ends_at, '[)')
  ) and not exists (
    select 1
    from public.business_closures business_closure
    where tstzrange(business_closure.starts_at, business_closure.ends_at, '[)')
        && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'El horario seleccionado ya no está disponible';
  end if;

  update public.bookings
  set barber_id = p_barber_id,
      starts_at = p_starts_at,
      ends_at = v_ends_at
  where id = p_booking_id;

  insert into public.activity_logs (actor_id, entity_type, entity_id, action, metadata)
  values (
    auth.uid(),
    'booking',
    p_booking_id,
    'rescheduled',
    jsonb_build_object(
      'code', v_code,
      'from_barber_id', v_old_barber_id,
      'from_starts_at', v_old_starts_at,
      'to_barber_id', p_barber_id,
      'to_starts_at', p_starts_at
    )
  );

  return true;
end;
$$;

revoke all on function public.admin_reschedule_booking(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.admin_reschedule_booking(uuid, uuid, timestamptz) to authenticated;

create or replace function public.admin_search_clients(
  p_query text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  client_id uuid,
  full_name text,
  phone text,
  email text,
  active boolean,
  total_count bigint
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_total bigint;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede consultar clientes' using errcode = '42501';
  end if;

  v_query := replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_');

  select count(*) into v_total
  from public.clients c
  where v_query = ''
     or c.full_name ilike '%' || v_query || '%' escape E'\\'
     or coalesce(c.phone, '') ilike '%' || v_query || '%' escape E'\\'
     or coalesce(c.email, '') ilike '%' || v_query || '%' escape E'\\';

  return query
  select c.id, c.full_name, c.phone, c.email, c.active, v_total
  from public.clients c
  where v_query = ''
     or c.full_name ilike '%' || v_query || '%' escape E'\\'
     or coalesce(c.phone, '') ilike '%' || v_query || '%' escape E'\\'
     or coalesce(c.email, '') ilike '%' || v_query || '%' escape E'\\'
  order by c.full_name, c.id
  limit greatest(1, least(coalesce(p_limit, 20), 100))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke all on function public.admin_search_clients(text, integer, integer) from public, anon;
grant execute on function public.admin_search_clients(text, integer, integer) to authenticated;

create or replace function public.admin_dashboard_summary()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status_counts jsonb;
  v_booking_count bigint;
  v_client_count bigint;
  v_barber_count bigint;
  v_service_count bigint;
  v_confirmed_income numeric;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede consultar el resumen' using errcode = '42501';
  end if;

  select coalesce(jsonb_object_agg(status, count), '{}'::jsonb), coalesce(sum(count), 0)
  into v_status_counts, v_booking_count
  from (
    select status::text as status, count(*) as count
    from public.bookings
    group by status
  ) booking_counts;

  select count(*) into v_client_count from public.clients;
  select count(*) into v_barber_count from public.barbers where active;
  select count(*) into v_service_count from public.services where active;
  select coalesce(sum(amount), 0)
  into v_confirmed_income
  from public.payments
  where status = 'confirmed';

  return jsonb_build_object(
    'bookings', v_booking_count,
    'booking_statuses', v_status_counts,
    'clients', v_client_count,
    'barbers', v_barber_count,
    'services', v_service_count,
    'confirmed_income', v_confirmed_income
  );
end;
$$;

revoke all on function public.admin_dashboard_summary() from public, anon;
grant execute on function public.admin_dashboard_summary() to authenticated;

create or replace function public.admin_payment_summary()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_summary jsonb;
begin
  if not public.is_admin() and not public.is_barber_staff() then
    raise exception 'No tienes permiso para consultar pagos' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_count', count(*),
    'pending_count', count(*) filter (where status = 'pending'),
    'pending_amount', coalesce(sum(amount) filter (where status = 'pending'), 0),
    'confirmed_count', count(*) filter (where status = 'confirmed'),
    'confirmed_amount', coalesce(sum(amount) filter (where status = 'confirmed'), 0),
    'void_count', count(*) filter (where status = 'void'),
    'void_amount', coalesce(sum(amount) filter (where status = 'void'), 0)
  )
  into v_summary
  from public.payments;

  return v_summary;
end;
$$;

revoke all on function public.admin_payment_summary() from public, anon;
grant execute on function public.admin_payment_summary() to authenticated;

create or replace function public.lookup_guest_booking(
  p_code text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_service text;
  v_barber text;
  v_price numeric;
begin
  select b.* into v_booking
  from public.bookings b
  join public.clients c on c.id = b.client_id
  where upper(b.code) = upper(btrim(p_code))
    and btrim(coalesce(c.phone, b.guest_phone, '')) = btrim(p_phone)
  limit 1;

  if v_booking.id is null then
    return '[]'::jsonb;
  end if;

  select s.name, bi.unit_price
    into v_service, v_price
  from public.booking_items bi
  join public.services s on s.id = bi.service_id
  where bi.booking_id = v_booking.id
  order by bi.created_at
  limit 1;

  select br.full_name into v_barber
  from public.barbers br
  where br.id = v_booking.barber_id;

  return jsonb_build_array(jsonb_build_object(
    'code', v_booking.code,
    'status', v_booking.status,
    'starts_at', v_booking.starts_at,
    'ends_at', v_booking.ends_at,
    'client_name', coalesce(v_booking.guest_name, ''),
    'barber_name', v_barber,
    'service_name', v_service,
    'price', v_price,
    'payment_status', (
      select pay.status
      from public.payments pay
      where pay.booking_id = v_booking.id
      order by pay.created_at desc
      limit 1
    )
  ));
end;
$$;

grant execute on function public.lookup_guest_booking(text, text) to anon, authenticated;
