-- Shared data for player logins and daily arm check-ins.
-- Photos, memory aids, bullpen data and throwing history stay on the coach's phone; nothing here ranks players.

create table public.coaches (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users on delete set null,
  first_name text not null check (length(first_name) between 1 and 40),
  last_name text not null check (length(last_name) between 1 and 40),
  grade int check (grade between 9 and 12),
  username text not null unique,
  -- A player is only added here after the coach has recorded permission for arm and health tracking.
  permission_date date not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Insert-only log. A player can check in again the same day; every answer is kept so a Pain answer never disappears.
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  feel text not null check (feel in ('good', 'tired', 'sore', 'pain')),
  location text check (location in ('shoulder', 'elbow', 'elsewhere', 'not_sure')),
  day_kind text check (day_kind in ('throw', 'lift', 'off')),
  created_at timestamptz not null default now(),
  check (feel in ('sore', 'pain') or location is null),
  check (day between date '2026-01-01' and date '2100-01-01')
);
create index checkins_player_day on public.checkins (player_id, day desc);

create function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coaches where user_id = auth.uid());
$$;

create function public.my_player_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from players where user_id = auth.uid() and active;
$$;

-- The very first signed-in account that is not a player becomes the head coach. After that, only coaches add coaches.
create function public.claim_first_coach(coach_name text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  lock table coaches in exclusive mode;
  if exists (select 1 from coaches) then return false; end if;
  if exists (select 1 from players where user_id = auth.uid()) then return false; end if;
  insert into coaches (user_id, name) values (auth.uid(), coach_name);
  return true;
end;
$$;

alter table public.coaches enable row level security;
alter table public.players enable row level security;
alter table public.checkins enable row level security;

create policy "coaches see coaches" on public.coaches for select to authenticated using (public.is_coach());

create policy "coaches see players" on public.players for select to authenticated using (public.is_coach());
create policy "player sees himself" on public.players for select to authenticated using (user_id = auth.uid());
create policy "coaches update players" on public.players for update to authenticated using (public.is_coach()) with check (public.is_coach());

create policy "coaches see checkins" on public.checkins for select to authenticated using (public.is_coach());
create policy "player sees own checkins" on public.checkins for select to authenticated using (player_id = public.my_player_id());
create policy "player adds own checkin" on public.checkins for insert to authenticated
  with check (player_id = public.my_player_id());

revoke all on function public.claim_first_coach(text) from public, anon;
grant execute on function public.claim_first_coach(text) to authenticated;
revoke all on function public.is_coach() from public, anon;
grant execute on function public.is_coach() to authenticated;
revoke all on function public.my_player_id() from public, anon;
grant execute on function public.my_player_id() to authenticated;
