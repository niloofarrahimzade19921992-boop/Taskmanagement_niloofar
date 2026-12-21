-- Independent save, approval, publish, and handover. Existing rows are not rewritten.
alter table public.projects add column if not exists publication_dirty boolean not null default false;
CREATE OR REPLACE FUNCTION public.project_workflow_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare manager_name text; is_admin boolean; content_changed boolean; publishing boolean;
begin
 if current_user in ('postgres','service_role') then return new; end if;
 select coalesce(u.is_admin,false) into is_admin from public.user_profiles u where u.id=auth.uid() and u.is_approved;
 if tg_op='INSERT' then
   if new.workflow_status is distinct from 'draft' or new.manager_user_id is null or new.deleted_at is not null or new.delivery_status is not null then
     raise exception 'پروژه جدید ابتدا باید به صورت پیش‌نویس ذخیره شود';
   end if;
   select d.full_name into manager_name from pm_project_private.manager_directory() d where d.id=new.manager_user_id;
   if manager_name is null then raise exception 'مدیر پروژه باید کاربر فعال سامانه باشد'; end if;
   new.manager:=manager_name; new.approver:=manager_name; new.decided_at:=null; new.decided_by:=null; new.changes_published_at:=null; new.publication_dirty:=true;
   return new;
 end if;
 if new.changes_published_at is distinct from old.changes_published_at then
   raise exception 'زمان انتشار فقط با عملیات انتشار ثبت می‌شود';
 end if;
 content_changed := (to_jsonb(new) - array['workflow_status','decided_by','decided_at','changes_published_at','publication_dirty','delivery_status','execution_status','execution_status_note','deleted_at','deleted_by','charter_updated_at']) is distinct from
                    (to_jsonb(old) - array['workflow_status','decided_by','decided_at','changes_published_at','publication_dirty','delivery_status','execution_status','execution_status_note','deleted_at','deleted_by','charter_updated_at']);
 publishing := (old.workflow_status='approved' and new.workflow_status='published') or (old.workflow_status='published' and old.publication_dirty and not new.publication_dirty);
 if publishing then
   if content_changed or new.delivery_status is distinct from old.delivery_status or new.deleted_at is not null or not public.has_section_permission('publish') or not pm_project_private.can_edit_project(old.id) then
      raise exception 'ابتدا تغییرات را جداگانه ذخیره کنید و مجوز انتشار داشته باشید';
   end if;
   new.changes_published_at:=clock_timestamp();
   new.publication_dirty:=false;
   if old.delivery_status='delivered' then new.delivery_status:='not_delivered'; end if;
 elsif new.publication_dirty is distinct from old.publication_dirty then
   raise exception 'وضعیت انتشار قابل تغییر دستی نیست';
 elsif new.delivery_status is distinct from old.delivery_status then
   if new.delivery_status is distinct from 'delivered' or old.workflow_status is distinct from 'published' or new.workflow_status is distinct from 'published'
      or old.publication_dirty or content_changed or new.deleted_at is not null or not public.has_section_permission('publish') or not pm_project_private.can_edit_project(old.id) then
      raise exception 'تحویل تنها پس از انتشار تغییرات ذخیره شده مجاز است';
   end if;
 end if;
 if content_changed and old.workflow_status='published' then
   new.publication_dirty:=true;
   if old.delivery_status='delivered' then new.delivery_status:='not_delivered'; end if;
 end if;
 if new.manager_user_id is distinct from old.manager_user_id or new.manager is distinct from old.manager then
   if old.workflow_status not in ('draft','rejected') then raise exception 'پس از ارسال، تغییر مدیر پروژه مجاز نیست'; end if;
   select d.full_name into manager_name from pm_project_private.manager_directory() d where d.id=new.manager_user_id;
   if manager_name is null then raise exception 'مدیر پروژه باید کاربر فعال سامانه باشد'; end if;
   new.manager:=manager_name;new.approver:=manager_name;
 end if;
 if new.workflow_status is distinct from old.workflow_status then
   if old.workflow_status in ('draft','rejected') and new.workflow_status='pending' then
     if content_changed or not public.has_section_permission('charter') or not pm_project_private.can_edit_project(old.id) then raise exception 'ابتدا پروژه را جداگانه ذخیره کنید'; end if;
     select d.full_name into manager_name from pm_project_private.manager_directory() d where d.id=new.manager_user_id;
     if manager_name is null then raise exception 'ابتدا مدیر پروژه را از فهرست کاربران فعال انتخاب کنید'; end if;
     new.manager:=manager_name;new.approver:=manager_name;new.decided_at:=null;new.decided_by:=null;
   elsif old.workflow_status='pending' then
     raise exception 'تأیید یا رد فقط از کارتابل مدیر تعیین‌شده امکان‌پذیر است';
   elsif old.workflow_status='approved' and new.workflow_status='published' and publishing then
     null;
   else raise exception 'تغییر وضعیت گردش کار نامعتبر است';
   end if;
 elsif new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at then
   raise exception 'اطلاعات تأیید قابل تغییر دستی نیست';
 end if;
 if old.workflow_status in ('pending','approved','published') and
 (new.name,new.manager,new.start_date,new.end_date,new.description,new.objective,new.scope,new.deliverables,new.stakeholders,new.approver) is distinct from
 (old.name,old.manager,old.start_date,old.end_date,old.description,old.objective,old.scope,old.deliverables,old.stakeholders,old.approver) then
   raise exception 'اطلاعات پروژه در مرحله تأیید یا انتشار قفل است';
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION pm_project_private.decide_assigned_project(p_project_id bigint, p_approve boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare state text;
begin
 if auth.uid() is null or p_approve is null or not exists(select 1 from public.user_profiles u where u.id=auth.uid() and u.is_approved) then
   raise exception 'دسترسی تأیید ندارید';
 end if;
 update public.projects p set workflow_status=case when p_approve then 'approved' else 'rejected' end,
 decided_by=auth.uid(),decided_at=now()
 where p.id=p_project_id and p.deleted_at is null and p.workflow_status='pending' and p.manager_user_id=auth.uid()
 returning p.workflow_status into state;
 if state is null then raise exception 'این پروژه در انتظار تأیید شما نیست یا قبلاً تعیین تکلیف شده است'; end if;
 return state;
end $function$
;
CREATE OR REPLACE FUNCTION pm_project_private.set_execution_status(p_project_id bigint, p_execution_status text, p_execution_note text, p_delivery_status text)
 RETURNS TABLE(id bigint, execution_status text, execution_status_note text, delivery_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not public.has_section_permission('charter') or not pm_project_private.can_edit_project(p_project_id) then raise exception 'مجوز ویرایش پروژه ندارید' using errcode='42501';end if;
 if p_execution_status is not null and p_execution_status not in ('not_started','in_progress','on_hold','completed','cancelled') then raise exception 'وضعیت اجرایی نامعتبر است';end if;
 if p_delivery_status is distinct from (select p.delivery_status from public.projects p where p.id=p_project_id) then raise exception 'وضعیت تحویل فقط از عملیات بستن و تحویل دادن تغییر می‌کند';end if;
 if char_length(p_execution_note)>2000 then raise exception 'توضیحات بیش از حد طولانی است';end if;
 return query update public.projects p set execution_status=p_execution_status,execution_status_note=nullif(btrim(p_execution_note),'') where p.id=p_project_id and p.deleted_at is null returning p.id,p.execution_status,p.execution_status_note,p.delivery_status;
 if not found then raise exception 'پروژه یافت نشد';end if;
end$function$
;
CREATE OR REPLACE FUNCTION pm_assignment_private.inbox()
 RETURNS TABLE(kind text, id bigint, project_id bigint, title text, description text, start_date date, end_date date, progress integer, project_name text, project_manager text, project_description text, project_start date, project_end date, workflow_status text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select items.* from (
 select 'phase'::text as kind,a.id,a.project_id,a.title,a.supplementary as description,a.start_date,a.end_date,a.progress,p.name,p.manager,p.description,p.start_date,p.end_date,p.workflow_status,a.created_at
 from public.project_phases a join public.projects p on p.id=a.project_id
 where a.assigned_user_id=(select auth.uid()) and p.deleted_at is null and p.workflow_status='published'
 union all
 select 'task'::text,t.id,t.project_id,t.title,t.description,t.start_date,t.end_date,coalesce(t.progress_percent,0),p.name,p.manager,p.description,p.start_date,p.end_date,p.workflow_status,t.created_at
 from public.tasks t join public.projects p on p.id=t.project_id
 where t.assigned_user_id=(select auth.uid()) and p.deleted_at is null and p.workflow_status='published'
 ) items
 where public.has_section_permission('tasks') and exists(select 1 from public.user_profiles me where me.id=(select auth.uid()) and me.is_approved)
 order by items.created_at desc nulls last,items.id desc
$function$
;
CREATE OR REPLACE FUNCTION pm_assignment_private.set_progress(item_kind text, item_id bigint, new_progress integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare affected integer;
begin
 if new_progress is null or new_progress<0 or new_progress>100 or not coalesce(public.has_section_permission('tasks'),false)
 or not exists(select 1 from public.user_profiles u where u.id=(select auth.uid()) and u.is_approved) then
 raise exception 'Progress not permitted' using errcode='42501'; end if;
 if item_kind='phase' then
 update public.project_phases a set progress=new_progress where a.id=item_id and a.assigned_user_id=(select auth.uid())
 and exists(select 1 from public.projects p where p.id=a.project_id and p.deleted_at is null and p.workflow_status='published');
 elsif item_kind='task' then
 update public.tasks t set progress_percent=new_progress where t.id=item_id and t.assigned_user_id=(select auth.uid())
 and exists(select 1 from public.projects p where p.id=t.project_id and p.deleted_at is null and p.workflow_status='published');
 else raise exception 'Invalid item type'; end if;
 get diagnostics affected=row_count;
 if affected<>1 then raise exception 'Progress not permitted' using errcode='42501'; end if;
 return true;
end $function$
;

-- Structural schedule changes require publication again; routine progress reporting does not.
create or replace function pm_project_private.mark_plan_unpublished()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if tg_op='UPDATE' and (to_jsonb(new)-array['progress','actual','planned','deviation']) is not distinct from (to_jsonb(old)-array['progress','actual','planned','deviation']) then return new; end if;
 if tg_op <> 'INSERT' then
  update public.projects set publication_dirty=true, delivery_status=case when delivery_status='delivered' then 'not_delivered' else delivery_status end
  where id=old.project_id and workflow_status='published' and (not publication_dirty or delivery_status='delivered');
 end if;
 if tg_op <> 'DELETE' then
  update public.projects set publication_dirty=true, delivery_status=case when delivery_status='delivered' then 'not_delivered' else delivery_status end
  where id=new.project_id and workflow_status='published' and (not publication_dirty or delivery_status='delivered');
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function pm_project_private.mark_plan_unpublished() from public, anon, authenticated;
drop trigger if exists pm_mark_plan_unpublished on public.project_phases;
create trigger pm_mark_plan_unpublished after insert or update or delete on public.project_phases for each row execute function pm_project_private.mark_plan_unpublished();
