-- Administrator handover: the social board, the social video room and its
-- storage bucket are administered by sebastian86_4@outlook.com instead of
-- hassan83@live.se. Only the administrator's user ID changes; every policy
-- keeps its command, roles and conditions.

alter policy "social board admin insert" on public.social_board_posts
  with check ((auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid) and (created_by = auth.uid()));

alter policy "social board admin update" on public.social_board_posts
  using (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid)
  with check (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid);

alter policy "social board admin delete" on public.social_board_posts
  using (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid);

alter policy "social_room_videos_admin_insert" on public.social_room_videos
  with check ((auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid) and (created_by = auth.uid()));

alter policy "social_room_videos_admin_update" on public.social_room_videos
  using (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid)
  with check (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid);

alter policy "social_room_videos_admin_delete" on public.social_room_videos
  using (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid);

alter policy "social admin video upload" on storage.objects
  with check ((bucket_id = 'social-admin-videos'::text) and (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid));

alter policy "social admin video update" on storage.objects
  using ((bucket_id = 'social-admin-videos'::text) and (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid))
  with check ((bucket_id = 'social-admin-videos'::text) and (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid));

alter policy "social admin video delete" on storage.objects
  using ((bucket_id = 'social-admin-videos'::text) and (auth.uid() = '672091cf-6625-4ba9-add4-b77ef833c835'::uuid));
