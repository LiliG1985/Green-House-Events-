-- Records when a welcome WhatsApp was sent to an artist added without an application.
alter table public.artist_private add column if not exists welcomed_at timestamptz;
