-- A separate WhatsApp number, for people whose WhatsApp isn't on their phone number
-- (e.g. a home-country WhatsApp). Safe to run more than once.
alter table public.applications add column if not exists whatsapp text check (length(whatsapp) <= 40);
alter table public.artist_private add column if not exists whatsapp text check (length(whatsapp) <= 40);
alter table public.crew add column if not exists whatsapp text check (length(whatsapp) <= 40);
alter table public.suppliers add column if not exists whatsapp text check (length(whatsapp) <= 40);
notify pgrst, 'reload schema';
