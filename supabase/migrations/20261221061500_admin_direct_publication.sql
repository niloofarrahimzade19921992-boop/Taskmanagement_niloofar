-- Administrators publish saved projects directly. Other editors still require assigned-manager approval.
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
 publishing := ((old.workflow_status='approved' or (coalesce(is_admin,false) and old.workflow_status in ('draft','pending','rejected'))) and new.workflow_status='published') or (old.workflow_status='published' and old.publication_dirty and not new.publication_dirty);
 if publishing then
   if content_changed or new.delivery_status is distinct from old.delivery_status or new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at or new.deleted_at is not null or not public.has_section_permission('publish') or not pm_project_private.can_edit_project(old.id) then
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
   elsif new.workflow_status='published' and publishing then
     null;
   elsif old.workflow_status='pending' then
     raise exception 'تأیید یا رد فقط از کارتابل مدیر تعیین‌شده امکان‌پذیر است';
   else raise exception 'تغییر وضعیت گردش کار نامعتبر است';
   end if;
 elsif new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at then
   raise exception 'اطلاعات تأیید قابل تغییر دستی نیست';
 end if;
 if (old.workflow_status in ('pending','approved') or (old.workflow_status='published' and not coalesce(is_admin,false))) and
 (new.name,new.manager,new.start_date,new.end_date,new.description,new.objective,new.scope,new.deliverables,new.stakeholders,new.approver) is distinct from
 (old.name,old.manager,old.start_date,old.end_date,old.description,old.objective,old.scope,old.deliverables,old.stakeholders,old.approver) then
   raise exception 'اطلاعات پروژه در مرحله تأیید یا انتشار قفل است';
 end if;
 return new;
end $function$
;
