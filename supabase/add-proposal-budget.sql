-- Private budget sheet for proposals: our supplier costs, quantities, times and notes per line.
-- Admins only. The client link (shared_proposal) and the PDF never read this table.
create table if not exists public.proposal_budget (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  slide_id uuid references public.slides (id) on delete cascade,
  opt int check (opt between 0 and 2),
  position int not null default 0,
  included boolean not null default true,
  item text check (length(item) <= 200),
  description text check (length(description) <= 500),
  times text check (length(times) <= 200),
  supplier text check (length(supplier) <= 200),
  qty numeric not null default 1,
  unit_cost numeric,
  unit_price numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (proposal_id, slide_id, opt)
);
create index if not exists proposal_budget_proposal_idx on public.proposal_budget (proposal_id);
drop trigger if exists proposal_budget_touch on public.proposal_budget;
create trigger proposal_budget_touch before update on public.proposal_budget
  for each row execute function public.artist_private_touch();
alter table public.proposal_budget enable row level security;
drop policy if exists "admins manage proposal budget" on public.proposal_budget;
create policy "admins manage proposal budget" on public.proposal_budget for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.proposal_budget from anon;
notify pgrst, 'reload schema';
