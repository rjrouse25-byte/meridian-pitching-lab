-- Each pitcher's game readiness plan, worked out on the coach's phone from his own bullpens and check-ins.
-- Plain numbers and day types only: no health notes. The coach's existing update policy covers writing it.
alter table public.players add column if not exists game_plan jsonb;
