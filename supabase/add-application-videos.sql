-- Lets performers upload up to 3 videos (50 MB each) with their application.
-- Safe to run more than once.
alter table public.applications add column if not exists video_files jsonb not null default '[]'::jsonb
  check (jsonb_typeof(video_files) = 'array' and jsonb_array_length(video_files) <= 3);
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg', 'application/pdf', 'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']
 where id = 'applications';
notify pgrst, 'reload schema';
