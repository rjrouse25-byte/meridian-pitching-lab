-- Player app: logins, players' own arm check-ins, focus points and published bullpen summaries.
-- The coach's phone stays the source of truth for everything else. Helper tables are untouched.

create table public.coaches (
  user_id uuid primary key references auth.users on delete cascade,
  team_id uuid not null references public.teams on delete cascade,
  name text not null default 'Pitching coach',
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams on delete cascade,
  user_id uuid unique references auth.users on delete set null,
  local_id text not null,           -- the athlete's id on the coach's phone
  first_name text not null check (length(first_name) between 1 and 40),
  last_name text not null check (length(last_name) between 1 and 40),
  username text not null unique,
  arm_permission boolean not null default false, -- arm check-ins save only after the coach records permission
  focus text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (team_id, local_id)
);

create table public.player_checkins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  arm_scale int check (arm_scale between 0 and 10),
  areas text[] not null default '{}',
  flag text not null default '' check (flag in ('', 'pain', 'restriction')),
  created_at timestamptz not null default now(),
  check (arm_scale is not null or flag <> '')
);
create index player_checkins_by_day on public.player_checkins (player_id, day desc);

create table public.player_bullpens (
  id text primary key,              -- the session id on the coach's phone
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  summary jsonb not null,
  updated_at timestamptz not null default now()
);
create index player_bullpens_by_day on public.player_bullpens (player_id, day desc);

create function public.coach_team() returns uuid
language sql stable security definer set search_path = public as $$
  select team_id from coaches where user_id = auth.uid();
$$;

create function public.my_player() returns uuid
language sql stable security definer set search_path = public as $$
  select id from players where user_id = auth.uid() and active;
$$;

create function public.my_player_may_check_in() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select arm_permission from players where user_id = auth.uid() and active), false);
$$;

alter table public.coaches enable row level security;
alter table public.players enable row level security;
alter table public.player_checkins enable row level security;
alter table public.player_bullpens enable row level security;

create policy "coach sees own row" on public.coaches for select to authenticated using (user_id = auth.uid());

create policy "coach reads team players" on public.players for select to authenticated using (team_id = public.coach_team());
create policy "coach updates team players" on public.players for update to authenticated
  using (team_id = public.coach_team()) with check (team_id = public.coach_team());
create policy "player reads himself" on public.players for select to authenticated using (user_id = auth.uid());

create policy "coach reads check-ins" on public.player_checkins for select to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own check-ins" on public.player_checkins for select to authenticated using (player_id = public.my_player());
create policy "player adds own check-in" on public.player_checkins for insert to authenticated
  with check (player_id = public.my_player() and public.my_player_may_check_in());

create policy "coach manages bullpens" on public.player_bullpens for all to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()))
  with check (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own bullpens" on public.player_bullpens for select to authenticated using (player_id = public.my_player());

revoke all on function public.coach_team(), public.my_player(), public.my_player_may_check_in() from public, anon;
grant execute on function public.coach_team(), public.my_player(), public.my_player_may_check_in() to authenticated;
