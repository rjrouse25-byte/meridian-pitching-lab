-- Coach logins for the whole staff, players' own throwing and arm care logs, and each player's own drills with progress.
-- A player reads and writes only his own rows. Any coach of the team reads them. Only the owner coach adds or removes coaches.

alter table public.coaches add column if not exists is_owner boolean not null default false;
alter table public.coaches add column if not exists username text;
-- The first coach of each team (the pitching coach's phone) owns it.
update public.coaches c set is_owner = true
  where c.created_at = (select min(created_at) from public.coaches x where x.team_id = c.team_id);

update public.coaches c set username = split_part(u.email, '@', 1) from auth.users u where u.id = c.user_id and c.username is null;

create policy "coach sees team coaches" on public.coaches for select to authenticated using (team_id = public.coach_team());

create table public.player_throws (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  kind text not null check (kind in ('catch', 'long_toss', 'flat', 'bullpen', 'game', 'other')),
  throws int check (throws between 1 and 300),
  minutes int check (minutes between 1 and 240),
  effort int check (effort between 30 and 100),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now()
);
create index player_throws_by_day on public.player_throws (player_id, day desc);

create table public.player_armcare (
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  role text not null default '' check (length(role) <= 20),
  done text not null check (done in ('all', 'some', 'none')),
  updated_at timestamptz not null default now(),
  primary key (player_id, day)
);

create table public.drills (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players on delete cascade,
  name text not null check (length(name) between 1 and 80),
  how text not null default '' check (length(how) <= 600),
  measure text not null default '' check (length(measure) <= 80), -- what he records each time, e.g. strikes out of 10
  unit text not null default '' check (length(unit) <= 20),
  higher_better boolean not null default true,
  active boolean not null default true,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index drills_by_player on public.drills (player_id);

create table public.drill_logs (
  id uuid primary key default gen_random_uuid(),
  drill_id uuid not null references public.drills on delete cascade,
  player_id uuid not null references public.players on delete cascade,
  day date not null,
  value numeric check (value between -100000 and 100000),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now()
);
create index drill_logs_by_drill on public.drill_logs (drill_id, day);

alter table public.player_throws enable row level security;
alter table public.player_armcare enable row level security;
alter table public.drills enable row level security;
alter table public.drill_logs enable row level security;

create policy "coach reads throws" on public.player_throws for select to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own throws" on public.player_throws for select to authenticated using (player_id = public.my_player());
create policy "player adds own throws" on public.player_throws for insert to authenticated with check (player_id = public.my_player());
create policy "player removes own throws" on public.player_throws for delete to authenticated using (player_id = public.my_player());

create policy "coach reads arm care" on public.player_armcare for select to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own arm care" on public.player_armcare for select to authenticated using (player_id = public.my_player());
create policy "player adds own arm care" on public.player_armcare for insert to authenticated with check (player_id = public.my_player());
create policy "player updates own arm care" on public.player_armcare for update to authenticated
  using (player_id = public.my_player()) with check (player_id = public.my_player());

create policy "coach manages drills" on public.drills for all to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()))
  with check (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own drills" on public.drills for select to authenticated using (player_id = public.my_player());

create policy "coach reads drill logs" on public.drill_logs for select to authenticated
  using (player_id in (select id from players where team_id = public.coach_team()));
create policy "player reads own drill logs" on public.drill_logs for select to authenticated using (player_id = public.my_player());
create policy "player logs own drills" on public.drill_logs for insert to authenticated
  with check (player_id = public.my_player() and drill_id in (select id from drills where player_id = public.my_player() and active));
create policy "player removes own drill logs" on public.drill_logs for delete to authenticated using (player_id = public.my_player());
