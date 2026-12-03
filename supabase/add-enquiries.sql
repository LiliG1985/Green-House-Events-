-- Website enquiries with an artist shortlist.
-- Visitors can only SEND an enquiry; only signed-in admins can read or change them.
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  email text,
  phone text,
  event_date text,
  event_type text,
  venue text,
  guests text,
  message text,
  artists jsonb not null default '[]'::jsonb,   -- [{ "id": "...", "name": "First name", "img": "..." }]
  page text,
  lang text,
  status text not null default 'new',            -- new, replied, proposal, booked, closed
  proposal_id uuid references public.proposals(id) on delete set null,
  notes text,
  updated_at timestamptz not null default now()
);

alter table public.enquiries enable row level security;

drop policy if exists "public can send enquiries" on public.enquiries;
create policy "public can send enquiries" on public.enquiries
  for insert to anon, authenticated
  with check (
    status = 'new' and proposal_id is null and notes is null
    and char_length(name) between 1 and 200
    and coalesce(char_length(message), 0) <= 5000
    and jsonb_typeof(artists) = 'array' and jsonb_array_length(artists) <= 60
  );

drop policy if exists "admins manage enquiries" on public.enquiries;
create policy "admins manage enquiries" on public.enquiries
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant insert on public.enquiries to anon, authenticated;
grant select, update, delete on public.enquiries to authenticated;
