-- A coach's own profile with a player-app login: listed under Coaches in the coach view, not with the pitchers.
alter table public.players add column if not exists staff boolean not null default false;
