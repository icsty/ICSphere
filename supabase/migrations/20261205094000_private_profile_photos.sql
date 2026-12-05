begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('profile-photos','profile-photos',false,524288,array['image/jpeg']);
create policy icsphere_profile_photos_via_server on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'profile-photos')
  with check (bucket_id <> 'profile-photos');
commit;
