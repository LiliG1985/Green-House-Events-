-- One-off slides (tailored decor and the like) belong to a single proposal and never
-- appear in the slide library. Deleting the proposal deletes its one-off slides too.
alter table public.slides add column if not exists proposal_id uuid references public.proposals (id) on delete cascade;
create index if not exists slides_proposal_id_idx on public.slides (proposal_id);
