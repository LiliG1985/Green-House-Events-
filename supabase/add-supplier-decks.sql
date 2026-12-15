-- Supplier decks: pre-built proposals that belong to a supplier, with a private cost
-- saved against each slide. Admins only: the client link and PDF never read these.
alter table public.proposals add column if not exists supplier text check (length(supplier) <= 200);
create table if not exists public.slide_costs (
  slide_id uuid primary key references public.slides (id) on delete cascade,
  supplier text check (length(supplier) <= 200),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 3),
  notes text check (length(notes) <= 500),
  updated_at timestamptz not null default now()
);
drop trigger if exists slide_costs_touch on public.slide_costs;
create trigger slide_costs_touch before update on public.slide_costs
  for each row execute function public.artist_private_touch();
alter table public.slide_costs enable row level security;
drop policy if exists "admins manage slide costs" on public.slide_costs;
create policy "admins manage slide costs" on public.slide_costs for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.slide_costs from anon;
notify pgrst, 'reload schema';
