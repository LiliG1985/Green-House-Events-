-- Records when a welcome WhatsApp was sent to someone on the Crew & Staff roster.
alter table public.crew add column if not exists welcomed_at timestamptz;
