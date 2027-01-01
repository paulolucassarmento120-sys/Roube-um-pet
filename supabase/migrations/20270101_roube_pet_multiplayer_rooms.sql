-- Multiplayer rooms for Roube um Pet.
-- Uses Supabase anonymous Auth identities and private Realtime channels.
-- Existing roube_pet_* account/save/score tables are intentionally untouched.

create table public.roube_pet_rooms (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  max_players smallint not null default 6 check (max_players between 2 and 6),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '6 hours')
);

create table public.roube_pet_room_players (
  room_code text not null references public.roube_pet_rooms(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  seat smallint not null check (seat between 0 and 5),
  display_name text not null check (char_length(display_name) between 2 and 20),
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (room_code, user_id),
  unique (room_code, seat)
);

alter table public.roube_pet_rooms enable row level security;
alter table public.roube_pet_room_players enable row level security;

revoke all on public.roube_pet_rooms from public, anon, authenticated;
revoke all on public.roube_pet_room_players from public, anon, authenticated;
grant select on public.roube_pet_room_players to authenticated;

create policy roube_pet_room_players_read_self
  on public.roube_pet_room_players
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.roube_pet_create_room(p_display_name text)
returns table (room_code text, seat smallint, host_user_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_display_name, ''));
  v_code text;
  v_i integer;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 20 then
    raise exception 'DISPLAY_NAME_INVALID' using errcode = '22023';
  end if;

  loop
    v_code := '';
    for v_i in 1..6 loop
      v_code := v_code || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', floor(random() * 32)::integer + 1, 1);
    end loop;
    begin
      insert into public.roube_pet_rooms (code, host_user_id)
      values (v_code, v_uid);
      exit;
    exception when unique_violation then
      -- Generate another code if this rare collision occurs.
    end;
  end loop;

  insert into public.roube_pet_room_players (room_code, user_id, seat, display_name)
  values (v_code, v_uid, 0, v_name);

  return query select v_code, 0::smallint, v_uid;
end;
$$;

create or replace function public.roube_pet_join_room(p_room_code text, p_display_name text)
returns table (room_code text, seat smallint, host_user_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_display_name, ''));
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_host uuid;
  v_expiry timestamptz;
  v_seat smallint;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 20 then
    raise exception 'DISPLAY_NAME_INVALID' using errcode = '22023';
  end if;
  if v_code !~ '^[A-HJ-NP-Z2-9]{6}$' then
    raise exception 'ROOM_CODE_INVALID' using errcode = '22023';
  end if;

  select r.host_user_id, r.expires_at
    into v_host, v_expiry
    from public.roube_pet_rooms as r
    where r.code = v_code
    for update;

  if not found or v_expiry <= now() then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;

  select rp.seat into v_seat
    from public.roube_pet_room_players as rp
    where rp.room_code = v_code and rp.user_id = v_uid;

  if found then
    update public.roube_pet_room_players as rp
      set display_name = v_name, last_seen = now()
      where rp.room_code = v_code and rp.user_id = v_uid;
    update public.roube_pet_rooms as r
      set expires_at = now() + interval '6 hours'
      where r.code = v_code;
    return query select v_code, v_seat, v_host;
    return;
  end if;

  delete from public.roube_pet_room_players as rp
    where rp.room_code = v_code and rp.last_seen < now() - interval '5 minutes';

  if not exists (
    select 1 from public.roube_pet_room_players as rp
    where rp.room_code = v_code and rp.user_id = v_host
  ) then
    select rp.user_id into v_host
      from public.roube_pet_room_players as rp
      where rp.room_code = v_code
      order by rp.joined_at
      limit 1;
    if v_host is null then
      v_host := v_uid;
    end if;
    update public.roube_pet_rooms as r set host_user_id = v_host where r.code = v_code;
  end if;

  select gs.n::smallint into v_seat
    from generate_series(0, 5) as gs(n)
    where not exists (
      select 1 from public.roube_pet_room_players as rp
      where rp.room_code = v_code and rp.seat = gs.n
    )
    order by gs.n
    limit 1;

  if v_seat is null then
    raise exception 'ROOM_FULL' using errcode = 'P0001';
  end if;

  insert into public.roube_pet_room_players (room_code, user_id, seat, display_name)
  values (v_code, v_uid, v_seat, v_name);
  update public.roube_pet_rooms as r
    set expires_at = now() + interval '6 hours'
    where r.code = v_code;

  return query select v_code, v_seat, v_host;
end;
$$;

create or replace function public.roube_pet_touch_room(p_room_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_updated integer;
begin
  if v_uid is null then
    return false;
  end if;
  update public.roube_pet_room_players as rp
    set last_seen = now()
    where rp.room_code = upper(btrim(coalesce(p_room_code, '')))
      and rp.user_id = v_uid;
  get diagnostics v_updated = row_count;
  if v_updated > 0 then
    update public.roube_pet_rooms as r
      set expires_at = now() + interval '6 hours'
      where r.code = upper(btrim(coalesce(p_room_code, '')));
  end if;
  return v_updated > 0;
end;
$$;

create or replace function public.roube_pet_leave_room(p_room_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_new_host uuid;
begin
  if v_uid is null then
    return;
  end if;

  delete from public.roube_pet_room_players as rp
    where rp.room_code = v_code and rp.user_id = v_uid;

  if exists (
    select 1 from public.roube_pet_rooms as r
    where r.code = v_code and r.host_user_id = v_uid
  ) then
    select rp.user_id into v_new_host
      from public.roube_pet_room_players as rp
      where rp.room_code = v_code
      order by rp.joined_at
      limit 1;
    if v_new_host is null then
      delete from public.roube_pet_rooms as r where r.code = v_code;
    else
      update public.roube_pet_rooms as r
        set host_user_id = v_new_host
        where r.code = v_code;
    end if;
  elsif not exists (
    select 1 from public.roube_pet_room_players as rp where rp.room_code = v_code
  ) then
    delete from public.roube_pet_rooms as r where r.code = v_code;
  end if;
end;
$$;

revoke all on function public.roube_pet_create_room(text) from public, anon;
revoke all on function public.roube_pet_join_room(text, text) from public, anon;
revoke all on function public.roube_pet_touch_room(text) from public, anon;
revoke all on function public.roube_pet_leave_room(text) from public, anon;
grant execute on function public.roube_pet_create_room(text) to authenticated;
grant execute on function public.roube_pet_join_room(text, text) to authenticated;
grant execute on function public.roube_pet_touch_room(text) to authenticated;
grant execute on function public.roube_pet_leave_room(text) to authenticated;

create policy roube_pet_room_realtime_read
  on realtime.messages
  for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and exists (
      select 1 from public.roube_pet_room_players as rp
      where rp.user_id = (select auth.uid())
        and ('roube-pet:room:' || rp.room_code) = (select realtime.topic())
    )
  );

create policy roube_pet_room_realtime_send
  on realtime.messages
  for insert to authenticated
  with check (
    extension in ('broadcast', 'presence')
    and exists (
      select 1 from public.roube_pet_room_players as rp
      where rp.user_id = (select auth.uid())
        and ('roube-pet:room:' || rp.room_code) = (select realtime.topic())
    )
  );
