alter table public.user_profiles
  add constraint user_profiles_full_name_required
  check (full_name is not null and full_name ~ '[^[:space:]]') not valid;
