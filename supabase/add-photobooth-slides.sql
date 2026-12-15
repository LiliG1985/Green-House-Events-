-- Photo booth slides (built from the website's Photo Booths page).
-- Adds 9 slides to the slide library under "Photo Booths". Safe to run twice.
insert into public.slides (title, category, url, sort_order)
select v.title, 'Photo Booths', v.url, v.ord
from (values
  ('360 Video Booth', 'https://greenhouseeventsuae.com/media/photobooths/01-360-video-booth.jpg', 1),
  ('Classic Photo Booth', 'https://greenhouseeventsuae.com/media/photobooths/02-classic-photo-booth.jpg', 2),
  ('Magazine Walk-In Booth', 'https://greenhouseeventsuae.com/media/photobooths/03-magazine-walk-in-booth.jpg', 3),
  ('Branded Booth', 'https://greenhouseeventsuae.com/media/photobooths/04-branded-booth.jpg', 4),
  ('Selfie Mirror Booth', 'https://greenhouseeventsuae.com/media/photobooths/05-selfie-mirror-booth.jpg', 5),
  ('Social Booth', 'https://greenhouseeventsuae.com/media/photobooths/06-social-booth.jpg', 6),
  ('Ring Roamer', 'https://greenhouseeventsuae.com/media/photobooths/07-ring-roamer.jpg', 7),
  ('AI Photo Booth', 'https://greenhouseeventsuae.com/media/photobooths/08-ai-photo-booth.jpg', 8),
  ('Neon Scribble Booth', 'https://greenhouseeventsuae.com/media/photobooths/09-neon-scribble-booth.jpg', 9)
) as v(title, url, ord)
where not exists (select 1 from public.slides s where s.url = v.url);

select title, url from public.slides where category = 'Photo Booths' order by sort_order;
