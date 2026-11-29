-- Records when the WhatsApp welcome was sent to an approved applicant.
alter table public.applications add column if not exists welcomed_at timestamptz;
