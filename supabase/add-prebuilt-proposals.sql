-- Pre-built proposals: full proposals kept as a source to pick slides from.
alter table public.proposals add column if not exists is_template boolean not null default false;
