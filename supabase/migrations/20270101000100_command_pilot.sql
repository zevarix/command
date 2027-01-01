-- Single-transaction migration. The pilot starts closed, with no enrolled players.
-- Only the operator may enroll or disable accounts and change the admission gate.
create schema command_private;
revoke all on schema command_private from public, anon, authenticated, service_role;
grant usage on schema command_private to service_role;

create table command_private.control (
  id boolean primary key default true check (id),
  accepting boolean not null default false,
  admissions integer not null default 0 check (admissions between 0 and 4),
  version bigint not null default 0 check (version >= 0),
  state jsonb,
  bytes_written bigint not null default 0 check (bytes_written between 0 and 134217728),
  check (state is null or octet_length(state::text) <= 131072)
);
insert into command_private.control default values;

-- Keep spent slots after account deletion. No cascading delete or refund.
create table command_private.pilots (
  slot smallint primary key check (slot between 1 and 4),
  user_id uuid unique not null,
  enabled boolean not null default true,
  calls integer not null default 0 check (calls between 0 and 2048),
  rate_start timestamptz,
  rate_calls integer not null default 0 check (rate_calls between 0 and 120),
  open_session uuid,
  open_version bigint,
  open_until timestamptz
);
alter table command_private.control enable row level security;
alter table command_private.pilots enable row level security;
revoke all on command_private.control, command_private.pilots
  from public, anon, authenticated, service_role;

-- Invoked only by the authenticated Edge worker using its server credential.
-- No browser grants. Hold the row locks for this RPC only, never during play.
-- The definer needs to check auth rows and change private data as the table owner.
create function command_private.step(
  p_user uuid, p_session uuid, p_read boolean, p_version bigint, p_state jsonb, p_new boolean
) returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $fn$
declare
  gate command_private.control%rowtype;
  player command_private.pilots%rowtype;
  at_time timestamptz;
  room_count integer;
  debit integer;
  may_admit boolean;
  expected integer;
  body jsonb;
begin
  select * into gate from command_private.control where id for update;
  if not found then return '{"ok":false,"error":"closed"}'::jsonb; end if;
  select * into player from command_private.pilots where user_id = p_user and enabled for update;
  if not found then return '{"ok":false,"error":"denied"}'::jsonb; end if;
  at_time := clock_timestamp();

  -- The Edge worker verifies the JWT before calling us. Check both identities
  -- again under the gate lock, including logout between read and commit.
  if not exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
     where s.id = p_session and u.id = p_user
       and (s.not_after is null or s.not_after > at_time)
       and u.deleted_at is null and u.is_anonymous is false
       and (u.banned_until is null or u.banned_until <= at_time)
       and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  ) then return '{"ok":false,"error":"denied"}'::jsonb; end if;

  if p_read then
    if player.calls >= 2048 then return '{"ok":false,"error":"capacity"}'::jsonb; end if;
    if player.rate_start is null or player.rate_start + interval '1 minute' <= at_time then
      player.rate_start := at_time;
      player.rate_calls := 0;
    end if;
    if player.rate_calls >= 120 then return '{"ok":false,"error":"rate"}'::jsonb; end if;
    update command_private.pilots set
      calls = player.calls + 1,
      rate_start = player.rate_start,
      rate_calls = player.rate_calls + 1,
      open_session = p_session,
      open_version = gate.version,
      open_until = at_time + interval '60 seconds'
    where slot = player.slot;
  end if;

  -- Protect active games by closing new admissions at half the write or call
  -- budget. A waiting room already reserved its second seat.
  may_admit := gate.accepting and gate.admissions < 4 and gate.bytes_written < 67108864
    and not exists (select 1 from command_private.pilots where enabled and calls > 1024);
  if p_read then
    return jsonb_build_object('ok', true, 'version', gate.version, 'state', gate.state,
      'admit', may_admit, 'now_ms', floor(extract(epoch from at_time) * 1000)::bigint);
  end if;

  if p_version is distinct from gate.version or player.open_version is distinct from gate.version
     or player.open_session is distinct from p_session or player.open_until is null
     or player.open_until <= at_time then
    return '{"ok":false,"error":"conflict"}'::jsonb;
  end if;
  if p_new and not gate.accepting then return '{"ok":false,"error":"closed"}'::jsonb; end if;
  if p_new and not may_admit then return '{"ok":false,"error":"capacity"}'::jsonb; end if;

  debit := octet_length(p_state::text);
  if debit > 131072 or gate.bytes_written + debit > 134217728 then
    return '{"ok":false,"error":"capacity"}'::jsonb;
  end if;
  -- The worker replays and validates private room data. Independently check
  -- bounds and the monotone count, including accidental p_new omissions.
  expected := gate.admissions + case when p_new then 1 else 0 end;
  body := p_state -> 'state';
  if p_new is null or p_state ->> 'format' is distinct from 'command.rooms/1'
     or jsonb_typeof(p_state -> 'check') is distinct from 'string'
     or body -> 'slots' is distinct from '2'::jsonb
     or body -> 'admitted' is distinct from to_jsonb(expected)
     or jsonb_typeof(body -> 'rooms') is distinct from 'array'
     or jsonb_typeof(body -> 'sessions') is distinct from 'array'
     or jsonb_typeof(body -> 'reports') is distinct from 'array'
     or jsonb_typeof(body -> 'remaining') is distinct from 'number'
     or body -> 'remaining' < '0'::jsonb or body -> 'remaining' > to_jsonb(4 - expected)
  then return '{"ok":false,"error":"conflict"}'::jsonb; end if;
  room_count := jsonb_array_length(body -> 'rooms');
  if room_count > 2 or room_count > expected or jsonb_array_length(body -> 'sessions') > 4
     or jsonb_array_length(body -> 'reports') > 8 then
    return '{"ok":false,"error":"capacity"}'::jsonb;
  end if;
  if room_count > coalesce(jsonb_array_length(gate.state #> '{state,rooms}'), 0)
     + (case when p_new then 1 else 0 end) then
    return '{"ok":false,"error":"conflict"}'::jsonb;
  end if;

  update command_private.control set version = gate.version + 1, admissions = expected,
    state = p_state, bytes_written = gate.bytes_written + debit where id;
  update command_private.pilots set open_version = null, open_session = null, open_until = null
    where slot = player.slot;
  return '{"ok":true}'::jsonb;
end;
$fn$;

revoke execute on function command_private.step(uuid,uuid,boolean,bigint,jsonb,boolean)
  from public, anon, authenticated, service_role;
grant execute on function command_private.step(uuid,uuid,boolean,bigint,jsonb,boolean) to service_role;

create function public.command_open(p_user uuid, p_session uuid) returns jsonb
language sql volatile security invoker set search_path = ''
as $fn$
  select command_private.step(p_user, p_session, true, null, null, false)
$fn$;

create function public.command_commit(
  p_user uuid, p_session uuid, p_version bigint, p_state jsonb, p_new boolean
) returns jsonb
language sql volatile security invoker set search_path = ''
as $fn$
  select command_private.step(p_user, p_session, false, p_version, p_state, p_new)
$fn$;

revoke execute on function public.command_open(uuid,uuid), public.command_commit(uuid,uuid,bigint,jsonb,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.command_open(uuid,uuid), public.command_commit(uuid,uuid,bigint,jsonb,boolean)
  to service_role;
