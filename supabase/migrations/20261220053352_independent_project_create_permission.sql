alter policy "Admin and support can create projects" on public.projects
  to authenticated
  with check (public.has_section_permission('create'));

create or replace function pm_project_private.admin_set_create_permission(p_user uuid, p_allowed boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.user_profiles u where u.id = auth.uid() and u.is_admin and u.is_approved) then
    raise exception 'فقط مدیر سامانه مجاز است' using errcode = '42501';
  end if;
  if p_allowed is null or p_user is null or p_user = auth.uid()
     or not exists (select 1 from public.user_profiles u where u.id = p_user and not u.is_admin) then
    raise exception 'کاربر یا مجوز معتبر نیست' using errcode = '22023';
  end if;
  insert into public.user_permissions(user_id, permission_key, allowed)
  values (p_user, 'create', p_allowed)
  on conflict (user_id, permission_key) do update set allowed = excluded.allowed;
  return true;
end;
$$;

create or replace function public.pm_admin_set_create_permission(p_user uuid, p_allowed boolean)
returns boolean language sql security invoker set search_path = '' as $$
  select pm_project_private.admin_set_create_permission(p_user,p_allowed)
$$;

revoke all on function pm_project_private.admin_set_create_permission(uuid,boolean) from public, anon, authenticated;
revoke all on function public.pm_admin_set_create_permission(uuid,boolean) from public, anon, authenticated;
grant execute on function pm_project_private.admin_set_create_permission(uuid,boolean) to authenticated;
grant execute on function public.pm_admin_set_create_permission(uuid,boolean) to authenticated;
