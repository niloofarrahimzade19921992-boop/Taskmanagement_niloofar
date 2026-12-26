(()=>{
"use strict";
const NIPRO_SUPABASE_URL="https://xgrtcsudpqcznhlkberz.supabase.co",NIPRO_SUPABASE_KEY="sb_publishable_kyEmcxiKYeNFgnPTBqnjqw_BxrCP7hu";
const sb=window.supabase.createClient(NIPRO_SUPABASE_URL,NIPRO_SUPABASE_KEY);
let inbox=[],assignees=[],assignmentError="",directoryError="",inboxRequest=0,scheduleFormProject=null;let projects=[],archivedProjects=[],phases=[],profile=null,user=null,selected=null,permissionOverrides={};let recoveryMode=false;let dashboardStatusFilter="all";let visitOwner="",visitAt=null;
const $=s=>document.querySelector(s),safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const faDigits=s=>String(s??"").replace(/[۰-۹]/g,x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/[٠-٩]/g,x=>String("٠١٢٣٤٥٦٧٨٩".indexOf(x)));
const fmt=new Intl.DateTimeFormat("en-US-u-ca-persian",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"UTC"});
function jalaliParts(date){const o={};for(const p of fmt.formatToParts(date))if(["year","month","day"].includes(p.type))o[p.type]=Number(p.value);return o}
function displayDate(iso){if(!iso)return "—";const d=new Date(iso+"T12:00:00Z");if(isNaN(d))return safe(iso);const p=jalaliParts(d);return p.year+"/"+String(p.month).padStart(2,"0")+"/"+String(p.day).padStart(2,"0")}
function gregorianDate(input){
 const raw=faDigits(String(input??"")).replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,"").trim();
 const normalized=raw.replace(/[\\.\-،٫／⁄∕]/g,"/").replace(/\s+/g,"");
 const m=/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(normalized);
 if(!m)throw Error("فرمت تاریخ نامعتبر است. تاریخ را از تقویم شمسی انتخاب کنید.");
 const [y,mo,da]=m.slice(1).map(Number);
 if(y<1200||y>1600||mo<1||mo>12||da<1||da>(mo<=6?31:30))throw Error("تاریخ شمسی واردشده معتبر نیست.");
 const start=Date.UTC(y+621,2,18);
 for(let i=0;i<370;i++){const d=new Date(start+i*86400000),p=jalaliParts(d);if(p.year===y&&p.month===mo&&p.day===da)return d.toISOString().slice(0,10)}
 throw Error("تاریخ انتخاب‌شده در تقویم شمسی معتبر نیست.");
}
const status={draft:"پیش‌نویس",pending:"در انتظار تأیید",approved:"تأییدشده",rejected:"برگشت‌خورده",published:"منتشرشده"};
const current=()=>projects.find(p=>String(p.id)===String(selected));
const phaseParent=x=>x.parent_phase_id==null?null:String(x.parent_phase_id);
const phaseRank=x=>Number(x.sort_order??Number(x.id)*1024);
function siblingActivities(items,parent){return items.filter(x=>phaseParent(x)===parent).sort((a,b)=>phaseRank(a)-phaseRank(b)||Number(a.id)-Number(b.id));}
function orderedActivities(items){
 const children=new Map();for(const x of items){const k=phaseParent(x);if(!children.has(k))children.set(k,[]);children.get(k).push(x);}
 for(const rows of children.values())rows.sort((a,b)=>phaseRank(a)-phaseRank(b)||Number(a.id)-Number(b.id));
 const out=[],seen=new Set();function visit(rows,prefix,depth){rows.forEach((x,i)=>{const id=String(x.id);if(seen.has(id))return;seen.add(id);const wbs=prefix?prefix+"."+(i+1):String(i+1);out.push({...x,wbs,depth,hasChildren:!!children.get(id)?.length});visit(children.get(id)||[],wbs,depth+1);});}
 visit(children.get(null)||[],"",0);return out;
}
function activityInsertPosition(items,mode,anchor){
 const parent=mode==="child"?String(anchor.id):mode==="after"?phaseParent(anchor):null;
 const siblings=siblingActivities(items,parent);
 if(mode==="after"){const i=siblings.findIndex(x=>String(x.id)===String(anchor.id));if(i<0)throw Error("ردیف مرجع پیدا نشد");const low=phaseRank(siblings[i]),high=i+1<siblings.length?phaseRank(siblings[i+1]):low+1024;const rank=low+(high-low)/2;if(!(rank>low&&rank<high))throw Error("ترتیب ردیف‌ها نیاز به بازبینی دارد");return {parent_phase_id:parent,sort_order:rank};}
 return {parent_phase_id:parent,sort_order:(siblings.length?phaseRank(siblings[siblings.length-1]):0)+1024};
}
const projectActivities=p=>p?phases.filter(x=>String(x.project_id)===String(p.id)):[];
let phaseProgressMap=new Map(),projectProgressMap=new Map(),progressSaving=false;
const phaseResult=x=>phaseProgressMap.get(String(x.id));
const isSummary=x=>!!x&&phases.some(c=>phaseParent(c)===String(x.id));
const predecessorOf=x=>x?.predecessor_id==null?null:phases.find(f=>String(f.id)===String(x.predecessor_id)&&String(f.project_id)===String(x.project_id));
function hasDependencyOn(candidate,id){const seen=new Set();let x=candidate;while(x){if(String(x.id)===String(id))return true;if(seen.has(String(x.id)))return true;seen.add(String(x.id));x=predecessorOf(x)}return false;}
function syncPredecessorDates(f){
 const choice=f.predecessor_id;if(!choice||choice.disabled)return;
 const pred=projectActivities(current()).find(x=>String(x.id)===choice.value);
 f.start.disabled=!!pred;
 if(!pred)return;
 let days=1;try{days=Math.max(1,ganttUtcDay(gregorianDate(f.end.value))-ganttUtcDay(gregorianDate(f.start.value))+1)}catch{}
 const start=ganttUtcDay(pred.end_date)+1;
 f.start.value=ganttDayLabel(start);f.end.value=ganttDayLabel(start+days-1);
 updateSchedulePercentages();
}
const formatPercent=v=>v==null?"نامشخص":Number(v).toLocaleString("fa-IR",{maximumFractionDigits:2})+"٪";
const phasePercent=x=>formatPercent(phaseResult(x)?.actual_progress);
const projectPercent=p=>p&&projectActivities(p).length?formatPercent(projectProgressMap.get(String(p.id))?.actual_progress):"—";
async function refreshProgressSnapshot(){
 phaseProgressMap=new Map();projectProgressMap=new Map();
 try{const rows=await run(sb.rpc("pm_progress_snapshot"));for(const row of rows||[]){(row.phase_id==null?projectProgressMap:phaseProgressMap).set(String(row.phase_id==null?row.project_id:row.phase_id),row)}}catch(err){console.warn("Progress snapshot unavailable",err)}
}
let scheduleInsert={mode:"append",anchor:null},scheduleSaving=false;
const scheduleMenu=document.createElement("div");
scheduleMenu.id="scheduleRowMenu";scheduleMenu.hidden=true;scheduleMenu.setAttribute("role","dialog");scheduleMenu.setAttribute("aria-label","عملیات فعالیت");document.body.appendChild(scheduleMenu);
let scheduleMenuRow=null;
function closeScheduleMenu(restoreFocus=false){
 const old=scheduleMenuRow;if(old)old.setAttribute("aria-expanded","false");
 scheduleMenuRow=null;scheduleMenu.hidden=true;
 if(restoreFocus&&old?.isConnected)old.focus({preventScroll:true});
}

let editableProjectIds=new Set();
const canEditProject=p=>!!(p&&!p.deleted_at&&profile?.is_approved&&(profile.is_admin||editableProjectIds.has(String(p.id))));
const editable=p=>p&&["draft","rejected"].includes(p.workflow_status)&&canEditProject(p);
const permissionLabels={home:"صفحه اصلی",center:"مرکز پروژه",create:"ایجاد پروژه",charter:"منشور پروژه",schedule:"زمان‌بندی",tasks:"کارتابل وظایف",approvals:"کارتابل تأییدات",publish:"انتشار پروژه",list:"فهرست پروژه‌ها",trash:"پروژه‌های حذف‌شده",users:"مدیریت کاربران"};
const defaultPermission=k=>["home","center","charter","schedule","list","tasks"].includes(k)||(k==="create"&&profile?.role==="support");
const hasPermission=k=>k==="approvals"?!!(user&&profile?.is_approved):["projectServerSettings","siteSettings","projectAudit","taskAudit"].includes(k)?hasPermission("users"):["projectDetailPage","projectStatusPage"].includes(k)?hasPermission("center"):!!(user&&profile?.is_approved&&(profile.is_admin||(!["users","trash","admin"].includes(k)&&(Object.hasOwn(permissionOverrides,k)?permissionOverrides[k]:defaultPermission(k)))));
const canCreateProjects=()=>!!hasPermission("create");
const canEdit=()=>!!((profile?.is_approved&&(profile.is_admin||profile.role==="support"))||editableProjectIds.size);
const canApprove=()=>profile?.is_approved&&profile.is_admin;
const canChangeSchedule=p=>!!(canEditProject(p)&&hasPermission("schedule")&&["draft","rejected","approved","published"].includes(p.workflow_status));
const canDecide=()=>!!(user&&profile?.is_approved&&hasPermission("approvals"));
const isMyPending=x=>x.workflow_status==="pending"&&x.manager_user_id===user?.id;
const canPublish=()=>canEdit()&&hasPermission("publish");
 const canPublishProject=p=>!!(canPublish()&&canEditProject(p));
 const needsPublication=p=>!!(p&&(p.workflow_status==="approved"||(canApprove()&&["draft","rejected","pending"].includes(p.workflow_status))||(p.workflow_status==="published"&&p.publication_dirty)));
 const needsApprovalRequest=p=>!!(!canApprove()&&editable(p)&&hasPermission("charter"));
 const showPublication=p=>!!(canEditProject(p)&&(canPublishProject(p)||hasPermission("charter")));
 const canPressPublication=p=>!!(needsApprovalRequest(p)||(canPublishProject(p)&&needsPublication(p)));
 const publicationHint=p=>!p?"ابتدا پروژه را ذخیره کنید":needsApprovalRequest(p)?"ارسال برای تأیید مدیر پروژه":p.workflow_status==="pending"&&!canApprove()?"در انتظار تأیید مدیر پروژه":!canPublishProject(p)?"مجوز انتشار لازم است":needsPublication(p)?"انتشار تغییرات ذخیره شده":"پروژه منتشر شده است";
 const deliveryHint=p=>canDeliverProject(p)?"بستن و تحویل دادن پروژه":p?.delivery_status==="delivered"&&!p?.publication_dirty?"پروژه تحویل داده شده است":"ابتدا پروژه و تغییرات آن را منتشر کنید";
 const canDeliverProject=p=>!!(canPublishProject(p)&&p.workflow_status==="published"&&!p.publication_dirty&&p.delivery_status!=="delivered");
 const unsavedProjectForm=()=>!$("#scheduleEditorPanel").hidden||!$("#projectEditFields").hidden||!!$("#inlineCharterInfo")?.dataset.dirty||!!$("#inlineExecutionStatus")?.dataset.dirty;
 const deliveryLabel=p=>p?.delivery_status==="delivered"?"تحویل داده شده":p?.delivery_status==="not_delivered"?"تحویل داده نشده":"تعیین نشده";
function userFacingError(error,fallback="عملیات انجام نشد. دوباره تلاش کنید."){
 const message=String(error?.message||error||"").trim();
 if(/invalid login credentials/i.test(message))return "ایمیل یا رمز عبور صحیح نیست. در صورت فراموشی رمز، از بازیابی رمز عبور استفاده کنید.";
 if(/email not confirmed/i.test(message))return "ایمیل حساب هنوز تأیید نشده است.";
 if(/failed to fetch|network|timeout|connection/i.test(message))return "ارتباط برقرار نشد. اتصال اینترنت را بررسی و دوباره تلاش کنید.";
 if(/permission denied|row.level security|not authorized|forbidden|insufficient privilege/i.test(message))return "برای انجام این عملیات دسترسی لازم را ندارید.";
 if(/already registered|user already exists/i.test(message))return "این حساب قبلاً ثبت شده است.";
 if(/[\u0600-\u06ff]/.test(message)&&!/[a-z_]|دیتابیس|پایگاه[‌ ]داده|سرور|کوئری/i.test(message))return message;
 return fallback;
}
function notifyResult(message,failed=false){
 let stack=$("#operationNotices");
 if(!stack){
  stack=document.createElement("div");
  stack.id="operationNotices";
  document.body.append(stack);
 }
 const notice=document.createElement("div");
 notice.className=failed?"operation-notice operation-notice-error":"operation-notice";
 notice.setAttribute("role",failed?"alert":"status");
 const icon=document.createElement("span");
 icon.setAttribute("aria-hidden","true");
 icon.textContent=failed?"!":"✓";
 const text=document.createElement("span");
 text.textContent=message;
 notice.append(icon,text);
 stack.append(notice);
 window.setTimeout(()=>notice.remove(),failed?7000:4500);
}
function fail(e){const auth=$("#authScreen");if(auth&&!auth.hidden){const status=$("#authMessage");if(status)status.textContent=userFacingError(e,"ورود انجام نشد. دوباره تلاش کنید.");return}notifyResult(userFacingError(e),true)}
async function run(promise){const {data,error}=await promise;if(error)throw error;return data}
let managerDirectory=[],managerDirectoryError="";
async function load(){managerDirectory=[];managerDirectoryError="";editableProjectIds=new Set();
if(!user){approvalsSnapshot=null;approvalRefreshGeneration++;inbox=[];assignees=[];assignmentError="";directoryError="";inboxRequest++;projects=[];archivedProjects=[];phases=[];profile=null;permissionOverrides={};render();return}
profile=await run(sb.from("user_profiles").select("id,full_name,role,is_approved,is_admin").eq("id",user.id).maybeSingle());
if(!profile?.is_approved){inbox=[];assignees=[];assignmentError="";directoryError="";inboxRequest++;projects=[];archivedProjects=[];phases=[];permissionOverrides={};render();return}
const permResult=await sb.from("user_permissions").select("permission_key,allowed").eq("user_id",user.id);if(permResult.error)throw permResult.error;
permissionOverrides=Object.fromEntries((permResult.data||[]).map(p=>[p.permission_key,p.allowed]));
const allProjects=await run(sb.from("projects").select("*").order("id",{ascending:false}));
const rights=await run(sb.rpc("pm_my_editable_projects"));editableProjectIds=new Set((rights||[]).map(x=>String(x.project_id)));
projects=allProjects.filter(p=>!p.deleted_at);approvalRefreshGeneration++;approvalsSnapshot={owner:user?.id,rows:projects.filter(isMyPending)};
archivedProjects=hasPermission("trash")?allProjects.filter(p=>!!p.deleted_at):[];
phases=await run(sb.from("project_phases").select("*"));await refreshProgressSnapshot();
assignees=[];directoryError="";
if(canEdit()&&hasPermission("schedule")){const result=await sb.rpc("pm_schedule_assignees");assignees=result.data||[];directoryError=result.error?.message||"";}
if(canCreateProjects()||(canEdit()&&hasPermission("charter"))){const result=await sb.rpc("pm_project_managers");managerDirectory=result.data||[];managerDirectoryError=result.error?.message||"";}
await refreshInbox(false);
render();
if(canApprove())refreshMembershipNotifications();
if(document.querySelector(".page#users.active"))refreshAdminUsers();
}
async function refreshInbox(draw=true){const generation=++inboxRequest,uid=user?.id;assignmentError="";if(!uid||!hasPermission("tasks")){inbox=[];drawTaskBadge();if(draw)renderTaskInbox(current());return false}let result;try{for(let attempt=0;attempt<3;attempt++){result=await sb.rpc("pm_my_inbox");if(!result.error||!/network|fetch|timeout/i.test(result.error.message||""))break;await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}}catch(error){result={error}}if(generation!==inboxRequest||user?.id!==uid)return;if(!result?.error)inbox=result?.data||[];drawTaskBadge();assignmentError=result?.error?userFacingError(result.error,"دوباره تلاش کنید."):"";if(draw)renderTaskInbox(current());return !result?.error;}
let projectNavActive=false;let calendarOffset=0;
function show(page,historyMode="push"){if(page==="projectServerSettings")page="siteSettings";if(page==="projectDetailPage")projectNavActive=true;else if(!["charter","schedule","tasks","publish"].includes(page))projectNavActive=false;if(!user||!profile?.is_approved){document.getElementById("authScreen").hidden=false;return}if(page==="projectStatusPage"&&!current())page="center";if(page==="projectStatusPage"&&hasPermission(page))ensureProjectStatusPage();if(!hasPermission(page))page=Object.keys(permissionLabels).find(hasPermission)||"home";const previous=history.state;const parent=previous?.page==="siteSettings"||previous?.page==="projectServerSettings"?previous.page:previous?.settingsParent;const next={projectApp:true,page,projectId:selected,projectNavActive,settingsParent:parent};const back=$("#"+page+" [data-settings-back]");if(back)back.textContent="بازگشت";if(historyMode==="push"){if(!previous?.projectApp){const active=document.querySelector(".page.active")?.id||"home";history.replaceState({projectApp:true,page:active,projectId:selected},"",location.href); }if(history.state?.page!==page||String(history.state?.projectId)!==String(selected))history.pushState(next,"",location.href);}else if(historyMode==="replace"){history.replaceState(next,"",location.href);} document.querySelectorAll(".page").forEach(e=>e.classList.toggle("active",e.id===page));const center=document.getElementById("projectDetailPage"),charter=document.getElementById("charter"),schedule=document.getElementById("schedule"),main=center.parentElement;for(const [node,key] of [[charter,"charter"],[schedule,"schedule"],[$("#tasks"),"tasks"],[$("#publish"),"publish"]]){const detail=page==="projectDetailPage"||(["charter","schedule","tasks","publish"].includes(page)&&current()&&projectNavActive);if(detail&&current()&&hasPermission("center")){center.appendChild(node);node.classList.toggle("active",hasPermission(key)&&key===(page==="projectDetailPage"?"charter":page));}else{main.appendChild(node);node.classList.toggle("active",page===key);}}center.classList.toggle("active",!!current()&&hasPermission("center")&&(page==="projectDetailPage"||projectNavActive&&["charter","schedule","tasks","publish"].includes(page)));document.querySelectorAll(".nav").forEach(e=>e.classList.toggle("active",e.dataset.page===page));render();if(page==="projectStatusPage")renderExecutionStatusPage(current());if(page==="home")drawCalendar();if(page==="users")refreshAdminUsers();if(["projectAudit","taskAudit"].includes(page))loadAudit(page);if(page==="tasks")refreshInbox().catch(fail);if(page==="approvals")refreshApprovalNotifications();window.scrollTo(0,0)}
window.addEventListener("popstate",event=>{if(!user||!profile?.is_approved||recoveryMode)return;const state=event.state;projectNavActive=!!state?.projectNavActive;if(state?.projectApp&&state.projectId!=null&&projects.some(p=>String(p.id)===String(state.projectId)))selected=state.projectId;show(state?.projectApp&&hasPermission(state.page)?state.page:"home","none");});

function initProjectLayout(){
 if($("#homePersianCalendar"))return;
 const recent=$("#recentProjects");
 if(recent){const panel=recent.closest(".panel");panel.innerHTML='<div class="panel-heading"><h3>تقویم</h3></div><div class="ifa-calendar-nav" dir="rtl"><button type="button" class="secondary" id="calendarPrev">ماه قبل</button><div class="ifa-calendar-today"><span id="calendarToday" class="badge"></span><button type="button" class="secondary" id="calendarReset">امروز</button></div><button type="button" class="secondary" id="calendarNext">ماه بعد</button></div><div id="calendarMonth" hidden aria-live="polite" style="text-align:center;font-weight:600;margin-top:8px;font-size:13px"></div><div id="homePersianCalendar" style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;margin-top:16px;text-align:center"></div>';
 $("#calendarPrev").onclick=()=>{calendarOffset--;drawCalendar()};$("#calendarNext").onclick=()=>{calendarOffset++;drawCalendar()};$("#calendarReset").onclick=()=>{calendarOffset=0;drawCalendar()};}
 const info=document.createElement("div");info.id="charterFullInfo";info.className="panel";$(".charter-summary").after(info);
 const save=$("#saveCharterButton");if(save)save.remove();$(".charter-heading-actions").append($("#charterDeleteButton"));initSettingsMenu();
 const style=document.createElement("style");style.textContent="#projectDetails.actions{margin:12px 0 24px;direction:rtl;display:flex;flex-flow:row wrap;align-items:stretch;justify-content:flex-start;gap:8px;width:100%;box-sizing:border-box}#projectDetails.actions>button{flex:1 1 116px;min-width:0;min-height:44px;padding:8px 10px;font-size:13px;font-weight:600;text-align:center;white-space:normal;line-height:1.55;border-radius:9px;box-sizing:border-box}#projectDetails[hidden],#projectDetails>button[hidden]{display:none!important}@media print{#projectDetails{display:none!important}}#home .ifa-calendar-nav{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:end;gap:8px}#home .ifa-calendar-nav #calendarPrev{justify-self:start}#home .ifa-calendar-nav #calendarNext{justify-self:end}#home .ifa-calendar-today{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}#home .ifa-calendar-nav button{min-height:34px;padding:6px 12px;font-size:13px;line-height:1.5;border-radius:8px;white-space:nowrap}#home .ifa-calendar-today .badge{text-align:center;line-height:1.5}@media(max-width:420px){#home .ifa-calendar-nav{grid-template-columns:minmax(0,1fr) minmax(0,1.6fr) minmax(0,1fr);gap:4px}#home .ifa-calendar-nav button{font-size:12px;padding:5px 8px}#home .ifa-calendar-today .badge{font-size:10px;padding:4px 6px}}#homePersianCalendar>span{padding:10px 2px;border-radius:8px;min-width:0}#homePersianCalendar .calendar-current{background:var(--primary);color:white!important;font-weight:bold}#homePersianCalendar .calendar-weekday{color:#946b24!important;font-weight:700;background:rgba(189,155,81,.10)}html[data-theme=dark] #homePersianCalendar .calendar-weekday{color:#e5c27b!important}#homePersianCalendar .calendar-holiday{color:#b42336!important;font-weight:700}html[data-theme=dark] #homePersianCalendar .calendar-holiday{color:#ff858a!important}#homePersianCalendar .calendar-current.calendar-holiday{background:rgba(185,55,65,.16)!important;outline:2px solid currentColor}#charterFullInfo p{overflow-wrap:anywhere}";document.head.append(style);style.textContent+=`#home{position:relative}#home .home-hero{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;gap:clamp(16px,3vw,32px);padding:0 8px 0!important;height:auto!important;min-height:0!important;aspect-ratio:auto!important;background:transparent!important;border:0!important;box-shadow:none!important;max-width:none!important;margin:0 0 16px!important;overflow:visible!important;border-radius:0!important}#home .home-hero .home-banner-full{order:3;display:block!important;width:min(40%,400px)!important;min-width:0!important;max-width:100%!important;height:auto!important;max-height:none!important;aspect-ratio:auto!important;object-fit:contain!important;object-position:center!important;flex:none!important;border-radius:8px!important;mask:none!important;-webkit-mask:none!important;filter:none!important;border:0!important;box-shadow:none!important;opacity:1!important;transform:none!important;clip-path:inset(0 3.6% 4.5% 5.4% round 10px)!important;outline:0!important;margin:0!important}#home .ifa-welcome{order:2;flex:1;min-width:0;text-align:center;color:var(--text);font-size:clamp(13px,1.15vw,16px);font-weight:500;line-height:1.75;overflow-wrap:anywhere}#home .ifa-welcome .ifa-display-name-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}#home .ifa-welcome .ifa-display-name-form[hidden]{display:none!important}#home .ifa-display-name-form input{width:min(230px,100%);padding:7px 10px;font-size:13px}#home .ifa-display-name-form button{padding:7px 12px;font-size:12px}#home .ifa-display-name-form [role=status]{flex-basis:100%;font-size:12px}#home .ifa-notes{width:min(100%,390px);margin:12px auto 0;padding:12px 14px;border:1px solid var(--border);background:var(--bg);border-radius:12px;text-align:right;font-size:13px;font-weight:400;line-height:1.75;box-sizing:border-box}#home .ifa-notes[hidden],#home .ifa-notes [hidden]{display:none!important}#home .ifa-notes-head{display:flex;align-items:center;justify-content:space-between;gap:8px}#home .ifa-notes-title{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:650}#home .ifa-notes-title svg{color:#b89449;flex:none}#home .ifa-notes button{min-width:0;width:auto;font-size:12px;padding:4px 9px;min-height:28px;line-height:1.5;border-radius:6px}#home .ifa-notes-list{list-style:none;padding:0;margin:8px 0 0;max-height:108px;overflow:auto}#home .ifa-note-row{display:flex;align-items:flex-start;gap:8px;padding:6px 0;border-top:1px solid var(--border)}#home .ifa-note-row span{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}#home .ifa-note-row button{background:transparent;color:var(--text);border:0;opacity:.72;padding:2px 6px}#home .ifa-note-row button:hover{opacity:1;color:#c35050}#home .ifa-notes-status{margin:6px 0 0;font-size:12px;color:var(--text);opacity:.75}#home .ifa-notes-status:empty{display:none}#home .ifa-notes-form{display:grid;gap:6px;margin-top:8px}#home .ifa-notes-form textarea{width:100%;min-height:60px;max-height:100px;resize:vertical;box-sizing:border-box;font:inherit;padding:7px 9px;border:1px solid var(--border);border-radius:7px;background:var(--bg);color:var(--text)}#home .ifa-notes-form button{justify-self:end}#home .ifa-welcome{align-self:start;padding-block-start:28px}#home .ifa-welcome-role{font-size:12px;font-weight:400;color:var(--text);opacity:.72;margin-top:8px}#home .ifa-welcome-login{display:flex;align-items:center;justify-content:center;gap:6px;color:var(--text);opacity:.74;font-size:12px;font-weight:400;margin-top:12px}#home .ifa-welcome-login[hidden]{display:none!important}#home .ifa-welcome-login svg{flex:none;color:#b89449}@media(max-width:600px){#home .ifa-welcome{width:100%;padding-block-start:0}}#home .dashboard-heading{position:absolute;inset-block-start:0;inset-inline-start:0;z-index:1;margin:0!important}#home .dashboard-stats{gap:12px;margin-bottom:14px}#home .dashboard-stats .metric{min-height:88px;padding:12px 16px}#home .dashboard-stats .metric strong{font-size:26px;margin-top:5px}@media(max-width:600px){#home .dashboard-heading{position:static;margin-bottom:8px!important}#home .home-hero{flex-direction:column!important;gap:12px;padding:0 8px!important}#home .home-hero .home-banner-full{width:min(100%,320px)!important;max-height:none!important}#home .ifa-welcome{text-align:center;font-size:14px}#home .dashboard-stats .metric{padding:10px;min-height:80px}}#home .dashboard-mid{grid-template-columns:minmax(0,1.5fr) minmax(180px,1fr)}@media(max-width:650px){#home .dashboard-mid{grid-template-columns:1fr}}#projectDetails{direction:rtl!important;flex-direction:row!important}#projectDetails button{direction:rtl}#ifaProjectDialog{width:min(520px,92vw);border:1px solid var(--border);border-radius:16px;background:var(--bg);color:var(--text);padding:24px}#ifaProjectDialog::backdrop{background:#0008}`;style.textContent+="#home .home-hero{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.4fr);direction:rtl!important;gap:clamp(12px,2vw,24px)}#home .home-hero .home-banner-full{width:100%!important;justify-self:center}#home .ifa-notes.panel{order:1;min-width:0;width:100%;margin:0;padding:14px 16px;min-height:112px;background:#fff;align-self:center;box-shadow:0 7px 25px #4a37250b}#home .ifa-notes-head{flex-wrap:wrap}@media(max-width:1050px){#home .dashboard-heading{position:static;margin-bottom:8px!important}#home .home-hero{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)}#home .ifa-welcome{align-self:start;padding-block-start:8px}#home .ifa-notes.panel{order:3;grid-column:1/-1;width:min(100%,460px);justify-self:center}#home .ifa-welcome{order:1}#home .home-hero .home-banner-full{order:2}}@media(max-width:600px){#home .home-hero{grid-template-columns:minmax(0,1fr)}#home .home-hero .home-banner-full{width:min(100%,320px)!important}}";const hero=$("#home .home-hero");const welcome=document.createElement("div");welcome.className="ifa-welcome";const welcomeName=document.createElement("span");welcomeName.id="ifaWelcomeName";welcome.append(welcomeName);const welcomeRole=document.createElement("div");welcomeRole.id="ifaWelcomeRole";welcomeRole.className="ifa-welcome-role";welcome.append(welcomeRole);const welcomeLogin=document.createElement("div");welcomeLogin.className="ifa-welcome-login";welcomeLogin.innerHTML='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span id="ifaWelcomeLogin"></span>';welcome.append(welcomeLogin);const nameForm=document.createElement("form");nameForm.id="ifaDisplayNameForm";nameForm.className="ifa-display-name-form";nameForm.hidden=true;nameForm.innerHTML='<input name="display_name" aria-label="نام نمایشی کاربر" placeholder="نام نمایشی شما" required maxlength="80" autocomplete="name"><button type="submit" class="secondary">ثبت نام</button><span role="status"></span>';welcome.append(nameForm);nameForm.addEventListener("submit",async e=>{e.preventDefault();const name=validDisplayName(nameForm.elements.display_name.value);const status=nameForm.querySelector("[role=status]");if(!name){status.textContent="نام معتبر و بدون ایمیل وارد کنید.";return}const button=nameForm.querySelector("button");button.disabled=true;status.textContent="در حال ذخیره...";try{const {data,error}=await sb.auth.updateUser({data:{display_name:name}});if(error)throw error;if(data.user)user=data.user;status.textContent="";render()}catch(err){status.textContent=userFacingError(err,"نام ذخیره نشد. دوباره تلاش کنید.")}finally{button.disabled=false}});hero.prepend(welcome);initPersonalNotes(hero);initClock();
 drawCalendar();
}


function initSettingsMenu(){
 const gear=$("#adminNav");gear.dataset.page="siteSettings";gear.textContent="⚙";gear.title="تنظیمات";
 const main=$("#home").parentElement;
 const site=document.createElement("section");site.id="siteSettings";site.className="page";site.innerHTML='<div class="actions"><button type="button" class="secondary" data-page="home">بازگشت به صفحه اصلی</button></div><h2>تنظیمات</h2><div class="panel ifa-settings-list"><button type="button" class="secondary" data-page="users" id="membershipUsersButton">مدیریت کاربران</button></div>';
 const theme=$("#themeToggle"),appearance=theme.closest(".panel");site.append(appearance);main.append(site);
 $("#users h2").textContent="مدیریت کاربران";
 initAuditPages(main);
 document.querySelectorAll('[data-page="projectServerSettings"]').forEach(b=>b.dataset.page="siteSettings");
 document.addEventListener("click",e=>{if(e.target.closest("[data-settings-back]")&&canApprove())show("siteSettings");});
 const css=document.createElement("style");css.textContent="#home .dashboard-heading{justify-content:flex-start!important;direction:rtl!important}#adminNav{font-size:26px!important;line-height:1!important;min-width:44px;min-height:44px;padding:8px!important}.ifa-settings-list{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}.ifa-settings-list button{text-align:right;padding:16px!important}#projectDetails .ifa-close-project{background:#a53239!important;color:#fff!important;border:1px solid #d46469!important}";document.head.append(css);
}



let auditGeneration=0;
function initAuditPages(main){for(const [id,title] of [["projectAudit","لاگ پروژه"],["taskAudit","لاگ وظایف"]]){const page=document.createElement("section");page.id=id;page.className="page";page.innerHTML='<div class="actions"><button type="button" class="secondary" data-page="projectServerSettings">بازگشت</button><button type="button" class="secondary" data-audit-refresh="'+id+'">به‌روزرسانی</button></div><h2>'+title+'</h2><div class="panel"><label>جست‌وجو در تاریخچه<input type="search" data-audit-filter placeholder="نام، کاربر یا شناسه پروژه"></label><p data-audit-status role="status"></p><div class="table-wrap"><table><thead><tr><th>نام</th><th>شناسه پروژه</th><th>تاریخ ویرایش</th><th>کاربر</th><th>عملیات</th><th>جزئیات</th></tr></thead><tbody data-audit-rows></tbody></table></div></div>';main.append(page);page.querySelector("[data-audit-filter]").addEventListener("input",()=>renderAudit(page));}}
function renderAudit(page){const q=page.querySelector("[data-audit-filter]").value.trim().toLowerCase();const rows=(page._auditRows||[]).filter(h=>[h.before_data?.name,h.before_data?.title,h.after_data?.name,h.after_data?.title,h.actor_name,h.project_id].join(" ").toLowerCase().includes(q));page.querySelector("[data-audit-rows]").innerHTML=rows.map(h=>'<tr><td>'+safe(h.after_data?.name||h.after_data?.title||h.before_data?.name||h.before_data?.title||"—")+'</td><td>'+safe(h.project_id??"—")+'</td><td>'+safe(new Date(h.changed_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"}))+'</td><td>'+safe(h.actor_name)+'</td><td>'+safe(({INSERT:"ایجاد",UPDATE:"ویرایش",DELETE:"حذف"})[h.operation]||h.operation)+'</td><td><button type="button" data-audit-detail="'+safe(h.id)+'">مشاهده تغییرات</button></td></tr>').join("")||'<tr><td colspan="6">رکوردی یافت نشد.</td></tr>';}
async function loadAudit(id){if(!canApprove())return;const page=$("#"+id),g=++auditGeneration;const notice=page.querySelector("[data-audit-status]");notice.textContent="در حال دریافت تاریخچه...";try{const rows=await run(sb.rpc("ifa_read_history",{p_kind:id==="projectAudit"?"project":"task"}));if(g!==auditGeneration||!canApprove())return;page._auditRows=rows||[];renderAudit(page);notice.textContent="آخرین "+(rows||[]).length.toLocaleString("fa-IR")+" رویداد";}catch(e){if(g===auditGeneration)notice.textContent=userFacingError(e,"دریافت تاریخچه انجام نشد.");}}
const auditLabels={name:"نام پروژه",manager:"مدیر پروژه",title:"شرح فعالیت",start_date:"تاریخ شروع",end_date:"تاریخ پایان",progress:"درصد تکمیل",progress_percent:"درصد تکمیل",description:"شرح",weight:"وزن",planned:"برنامه",actual:"واقعی",workflow_status:"وضعیت تأیید",delivery_status:"وضعیت تحویل",sponsor:"متولی",approver:"تأییدکننده",department:"اداره",assigned_user_id:"مسئول فعالیت",charter_updated_at:"زمان اصلاح منشور",changes_published_at:"زمان انتشار"};
function auditValue(k,v){if(v==null)return "—";if(["start_date","end_date"].includes(k))return displayDate(v);return typeof v==="object"?JSON.stringify(v):String(v)}
document.addEventListener("click",async e=>{if(!canApprove())return;const refresh=e.target.closest("[data-audit-refresh]");if(refresh){loadAudit(refresh.dataset.auditRefresh);return}const page=document.querySelector("#projectAudit.active,#taskAudit.active");if(!page)return;const detail=e.target.closest("[data-audit-detail]");if(detail){const h=(page._auditRows||[]).find(x=>String(x.id)===detail.dataset.auditDetail);if(!h)return;const a=h.before_data||{},b=h.after_data||{},keys=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));projectDialog("جزئیات تغییرات",'<div class="table-wrap"><table><thead><tr><th>فیلد</th><th>قبل</th><th>بعد</th></tr></thead><tbody>'+keys.map(k=>'<tr><td>'+safe(auditLabels[k]||k)+'</td><td>'+safe(auditValue(k,a[k]))+'</td><td>'+safe(auditValue(k,b[k]))+'</td></tr>').join("")+'</tbody></table></div>'+(h.operation==="UPDATE"?'<p>بازیابی اطلاعات، وضعیت پروژه را تغییر نمی‌دهد.</p><button type="button" class="danger" data-audit-restore="'+safe(h.id)+'">بازیابی نسخه قبل</button>':''));return}const restore=e.target.closest("[data-audit-restore]");if(restore){if(!confirm("مقادیر قابل ویرایش به نسخه قبل برگردند؟"))return;restore.disabled=true;try{const ok=await run(sb.rpc("ifa_restore_history",{p_history_id:Number(restore.dataset.auditRestore)}));if(ok!==true)throw Error("بازیابی انجام نشد");$("#ifaProjectDialog").close();await load();await loadAudit(page.id);alert("بازیابی انجام شد");}catch(err){fail(err)}finally{restore.disabled=false}}});

const executionLabels={not_started:"شروع نشده",in_progress:"در حال اجرا",on_hold:"متوقف",completed:"خاتمه‌یافته",cancelled:"لغوشده"};
function canEditExecutionStatus(p){return !!(canEditProject(p)&&hasPermission("charter"));}
function renderCharterInline(p){
 const panel=$("#charterFullInfo");if(!panel)return;if(!p){panel.replaceChildren();return;}
 const canInfo=!!(editable(p)&&hasPermission("charter")),canStatus=canEditExecutionStatus(p);
 const options='<option value="">تعیین نشده</option>'+Object.entries(executionLabels).map(([v,label])=>'<option value="'+v+'" '+(v===p.execution_status?'selected':'')+'>'+safe(label)+'</option>').join("");
 const view=(label,value)=>'<div class="wide charter-read-field"><strong>'+safe(label)+'</strong><p class="charter-read-value">'+safe(value||"—")+'</p></div>';
 panel.innerHTML='<h3>اطلاعات منشور پروژه</h3><form id="inlineCharterInfo" class="form">'+
 '<label class="wide">متولی<input name="sponsor" value="'+safe(p.sponsor||"")+'" '+(canInfo?'':'readonly')+'></label>'+
 (canInfo?'<label class="wide">مدیر پروژه / تأییدکننده<select name="manager_user_id"></select></label>':view("تأییدکننده",p.approver||p.manager))+
 '<label class="wide">شرح پروژه<textarea rows="3" name="description" '+(canInfo?'':'readonly')+'>'+safe(p.description||"")+'</textarea></label>'+
 (canInfo?'<div class="wide actions"><button class="primary" type="submit">ذخیره اطلاعات منشور</button></div><p class="wide" role="status" aria-live="polite"></p>':'')+
 '</form><div style="border-top:1px solid var(--border);margin:18px 0"></div><h3>وضعیت پروژه</h3>'+
 '<form class="form" id="inlineExecutionStatus">'+
 '<label class="wide">وضعیت اجرایی<select name="execution_status" '+(canStatus?'':'disabled')+'>'+options+'</select></label>'+
 '<label class="wide">توضیحات وضعیت<textarea name="execution_status_note" maxlength="2000" rows="3" '+(canStatus?'':'readonly')+'>'+safe(p.execution_status_note||"")+'</textarea></label>'+
 view("وضعیت تحویل",deliveryLabel(p))+
 view("وضعیت تأیید",status[p.workflow_status])+
 (canStatus?'<div class="wide actions"><button type="submit" class="primary">ذخیره</button></div><p class="wide" role="status" aria-live="polite"></p>':'')+'</form>';
 const info=$("#inlineCharterInfo"),sf=$("#inlineExecutionStatus");for(const f of [info,sf])f.addEventListener("input",()=>{f.dataset.dirty="1"});
 if(canInfo){
  fillManagerSelect(info.elements.manager_user_id,p.manager_user_id,p.manager||p.approver);info.elements.manager_user_id.disabled=!!managerDirectoryError;
  info.addEventListener("submit",async e=>{e.preventDefault();if(!editable(p)||!hasPermission("charter")||!confirm("اطلاعات منشور ذخیره شود؟"))return;const btn=info.querySelector("button"),notice=info.querySelector("[role=status]");btn.disabled=true;notice.textContent="در حال ذخیره...";try{
   const v=Object.fromEntries(new FormData(info)),update={sponsor:v.sponsor.trim()||null,description:v.description.trim()||null,charter_updated_at:new Date().toISOString()};
   if(v.manager_user_id&&v.manager_user_id!==p.manager_user_id){const manager=managerDirectory.find(x=>x.id===v.manager_user_id);if(!manager)throw Error("مدیر معتبر انتخاب نشده است");update.manager_user_id=manager.id;update.manager=manager.full_name;update.approver=manager.full_name;}
   const rows=await run(sb.from("projects").update(update).eq("id",p.id).select("id,sponsor,description,manager_user_id,manager,approver,charter_updated_at"));if(rows?.length!==1)throw Error("اطلاعات ذخیره نشد؛ دسترسی را بررسی کنید.");
   Object.assign(p,rows[0]);const cf=$("#charterForm");for(const key of ["sponsor","description","approver"])if(cf?.elements[key])cf.elements[key].value=p[key]||"";if(cf?.elements.manager_user_id)fillManagerSelect(cf.elements.manager_user_id,p.manager_user_id,p.manager);if($("#charterProjectManager"))$("#charterProjectManager").textContent=p.manager||"ثبت نشده";
   delete info.dataset.dirty;notice.textContent="";notifyResult("اطلاعات منشور ذخیره شد.");
  }catch(err){notice.textContent="";notifyResult(userFacingError(err,"تغییرات ذخیره نشد. دوباره تلاش کنید."),true)}finally{btn.disabled=false}});
 }else info.addEventListener("submit",e=>e.preventDefault());
 if(canStatus)sf.addEventListener("submit",async e=>{e.preventDefault();if(!canEditExecutionStatus(p)||!confirm("وضعیت پروژه ذخیره شود؟"))return;const btn=sf.querySelector("button"),notice=sf.querySelector("[role=status]");btn.disabled=true;notice.textContent="در حال ذخیره...";try{const v=Object.fromEntries(new FormData(sf));const rows=await run(sb.rpc("pm_set_execution_status",{p_project_id:p.id,p_execution_status:v.execution_status||null,p_execution_note:v.execution_status_note.trim()||null,p_delivery_status:p.delivery_status||null}));if(rows?.length!==1)throw Error("وضعیت ذخیره نشد؛ دسترسی را بررسی کنید.");Object.assign(p,rows[0]);delete sf.dataset.dirty;notice.textContent="";notifyResult("وضعیت پروژه ذخیره شد.");}catch(err){notice.textContent="";notifyResult(userFacingError(err,"تغییرات ذخیره نشد. دوباره تلاش کنید."),true)}finally{btn.disabled=false}});
 else sf.addEventListener("submit",e=>e.preventDefault());
}
function ensureProjectStatusPage(){
 if($("#projectStatusPage"))return;
 const page=document.createElement("section");
 page.id="projectStatusPage";
 page.className="page";
 page.innerHTML="<div class=\"charter-heading\">\n    <h2>وضعیت پروژه <span id=\"projectStatusName\"></span></h2>\n    <button type=\"button\" class=\"secondary\" data-page=\"projectDetailPage\">بازگشت به پروژه</button>\n  </div>\n  <div class=\"panel\" id=\"projectStatusContent\"></div>";
 $("#projectDetailPage").before(page);
}
function renderExecutionStatusPage(p){
 const panel=$("#projectStatusContent");
 $("#projectStatusName").textContent=p.name||"—";
 const date=v=>v?new Date(v).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"}):"ثبت نشده";
 const creator=p.created_by===user?.id?(profile?.full_name||user.email):null;
 const editableStatus=canEditExecutionStatus(p);
 const details=[["نام پروژه",p.name],["ایجادکننده",creator||p.created_by||"ثبت نشده"],["تاریخ ایجاد",date(p.created_at)],["آخرین اصلاح منشور",date(p.charter_updated_at)],["آخرین انتشار تغییرات",date(p.changes_published_at)],["وضعیت تأیید",status[p.workflow_status]]].map(([k,v])=>'<p><strong>'+k+': </strong>'+safe(v||"—")+'</p>').join("");
 const options='<option value="">تعیین نشده</option>'+Object.entries(executionLabels).map(([v,label])=>'<option value="'+v+'" '+(p.execution_status===v?'selected':'')+'>'+label+'</option>').join("");
 const form='<form id="executionStatusForm" class="form"><label class="wide">وضعیت اجرایی<select name="execution_status" '+(editableStatus?'':'disabled')+'>'+options+'</select></label><label class="wide">توضیحات وضعیت<textarea name="execution_status_note" maxlength="2000" rows="3" '+(editableStatus?'':'readonly')+'>'+safe(p.execution_status_note||"")+'</textarea></label><div class="wide"><strong>وضعیت تحویل</strong><p>'+safe(deliveryLabel(p))+'</p></div>'+(editableStatus?'<button type="submit" class="primary">ذخیره</button>':'')+'<p class="wide" role="status"></p></form>';
 panel.innerHTML=form+'<details style="margin-top:16px"><summary>اطلاعات ثبت و انتشار</summary>'+details+'</details>';
 if(!editableStatus)return;
 panel.querySelector("form").addEventListener("submit",async e=>{e.preventDefault();if(!canEditExecutionStatus(p)||!confirm("وضعیت پروژه ذخیره شود؟"))return;const f=e.currentTarget,button=f.querySelector("button"),notice=f.querySelector("[role=status]");button.disabled=true;notice.textContent="در حال ذخیره...";try{const v=Object.fromEntries(new FormData(f));const update={execution_status:v.execution_status||null,execution_status_note:v.execution_status_note.trim()||null,delivery_status:p.delivery_status||null};const saved=await run(sb.rpc("pm_set_execution_status",{p_project_id:p.id,p_execution_status:update.execution_status,p_execution_note:update.execution_status_note,p_delivery_status:update.delivery_status}));if(saved?.length!==1)throw Error("وضعیت ذخیره نشد؛ دسترسی را بررسی کنید.");Object.assign(p,saved[0]);render();notice.textContent="";notifyResult("وضعیت پروژه ذخیره شد.");notice.style.color="#28734f";}catch(err){notice.textContent="";notifyResult(userFacingError(err,"وضعیت ذخیره نشد. دوباره تلاش کنید."),true)}finally{button.disabled=false}});
}
function allowToolbarSave(p){return !!(p&&canEditProject(p)&&hasPermission("charter")&&(editable(p)||canApprove()))}
function initClock(){
 if($("#ifaClockPanel"))return;
 const panel=document.createElement("div");panel.id="ifaClockPanel";panel.className="panel";
 const ticks=Array.from({length:12},(_,i)=>i%3===0?"":'<line x1="80" y1="18" x2="80" y2="26" transform="rotate('+(i*30)+' 80 80)" stroke="#eee3be" stroke-width="1.9" stroke-linecap="round"/>').join("");
 const numerals='<g fill="#f8e8b8" font-family="Vazirmatn, Arial, sans-serif" font-size="16" font-weight="600" text-anchor="middle" dominant-baseline="central" direction="ltr"><text x="80" y="20">۱۲</text><text x="140" y="80">۳</text><text x="80" y="140">۶</text><text x="20" y="80">۹</text></g>';
 panel.innerHTML='<h3>تهران</h3><div class="ifa-clock-combined" dir="ltr"><svg class="ifa-clock-dial" viewBox="0 0 160 160" aria-hidden="true"><defs><linearGradient id="ifaClockGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f8dfa1"/><stop offset=".48" stop-color="#bb8b40"/><stop offset="1" stop-color="#f5d992"/></linearGradient><radialGradient id="ifaClockGreen"><stop offset="0" stop-color="#285843"/><stop offset="1" stop-color="#10372a"/></radialGradient></defs><rect x="3" y="3" width="154" height="154" rx="9" fill="url(#ifaClockGold)"/><rect x="6" y="6" width="148" height="148" rx="6" fill="url(#ifaClockGreen)"/>'+ticks+numerals+'<g stroke-linecap="round"><line id="ifaHour" x1="80" y1="80" x2="80" y2="43" stroke="#f8e8b8" stroke-width="5"/><line id="ifaMinute" x1="80" y1="80" x2="80" y2="35" stroke="#f5dda0" stroke-width="3"/><line id="ifaSecond" x1="80" y1="89" x2="80" y2="30" stroke="#d08b53" stroke-width="1.7"/></g><circle cx="80" cy="80" r="5.5" fill="#c69d52" stroke="#f7e1a1" stroke-width="1.4"/></svg><div class="ifa-clock-digital" dir="ltr"><div class="ifa-clock-digital-time"><span id="ifaClockText">--:--</span><span id="ifaClockSeconds">:--</span></div></div></div>';
 const css=document.createElement("style");css.textContent="#ifaClockPanel .ifa-clock-combined{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:clamp(8px,1.5vw,16px);min-height:132px;padding:8px 0;border:0;border-radius:0;box-shadow:none;background:transparent;color:inherit;box-sizing:border-box}#ifaClockPanel .ifa-clock-dial{display:block;width:clamp(82px,10vw,125px);height:auto;max-width:100%;flex:0 0 auto;filter:drop-shadow(0 3px 4px #55431533)}#ifaClockPanel .ifa-clock-digital{display:flex;align-items:center;justify-content:center;padding:7px 0;min-width:0;flex:0 1 auto;color:#153e2e}#ifaClockPanel .ifa-clock-digital-time{display:flex;align-items:baseline;gap:2px;white-space:nowrap;font-family:Vazirmatn,system-ui,sans-serif;font-variant-numeric:tabular-nums;line-height:1;color:#153e2e}#ifaClockText{font-size:clamp(27px,3.3vw,46px);font-weight:750;letter-spacing:-.04em}#ifaClockSeconds{font-size:clamp(15px,1.6vw,23px);font-weight:600;color:#76602e}#ifaClockPanel{min-width:0}#ifaClockPanel #ifaClockText{color:#143e2c!important}#ifaClockPanel #ifaClockSeconds{color:#76602e!important}html[data-theme=dark] #ifaClockPanel #ifaClockText{color:#f5efd9!important}html[data-theme=dark] #ifaClockPanel #ifaClockSeconds{color:#ebc786!important}";document.head.append(css);$("#home .dashboard-mid").append(panel);
 const formatter=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
 const clockFaDigits=value=>value.replace(/[0-9]/g,d=>"۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
 function tick(){const [hh,mm,ss]=formatter.format(new Date()).split(":"),h=Number(hh),m=Number(mm),s=Number(ss);for(const [id,a] of [["ifaHour",h*30+m/2+s/120],["ifaMinute",m*6+s/10],["ifaSecond",s*6]])$("#"+id).setAttribute("transform","rotate("+a+" 80 80)");$("#ifaClockText").textContent=clockFaDigits(hh+":"+mm);$("#ifaClockSeconds").textContent=clockFaDigits(":"+ss);}
 tick();setInterval(tick,1000);
}
function projectDialog(title,body){let d=$("#ifaProjectDialog");if(!d){d=document.createElement("dialog");d.id="ifaProjectDialog";document.body.append(d)}d.innerHTML='<h3>'+safe(title)+'</h3>'+body+'<div class="actions"><button type="button" class="secondary" data-ifa-action="dismiss">انصراف / بازگشت</button></div>';if(!d.open)d.showModal();return d}
async function sendForApproval(p){
 if(!needsApprovalRequest(p))return notifyResult(publicationHint(p),true);
 if(unsavedProjectForm())return notifyResult("ابتدا تغییرات فرم باز را ذخیره یا لغو کنید.",true);
 if(!p.manager_user_id)return notifyResult("ابتدا مدیر پروژه را در ویرایش منشور از فهرست کاربران انتخاب و ذخیره کنید.",true);
 if(!confirm("برای انتشار، ابتدا تأیید مدیر پروژه لازم است. پروژه برای تأیید ارسال شود؟"))return;
 await action(async()=>{
  const rows=await run(sb.from("projects").update({workflow_status:"pending"}).eq("id",p.id).eq("workflow_status",p.workflow_status).select("id,workflow_status"));
  if(rows?.length!==1||rows[0].workflow_status!=="pending")throw Error("ارسال انجام نشد. صفحه را به‌روزرسانی کنید.");
 },"پروژه برای تأیید مدیر ارسال شد.");
}
 async function publishSavedProject(p,b){
 if(b.disabled)return;if(needsApprovalRequest(p)){b.disabled=true;try{await sendForApproval(p);}catch(err){fail(err)}finally{b.disabled=false;}return;}if(!canPublishProject(p)||!needsPublication(p))return notifyResult(publicationHint(p),true);
 if(unsavedProjectForm())return notifyResult("ابتدا تغییرات فرم باز را ذخیره یا لغو کنید.",true);
 if(projectActivities(p).length&&!projectProgressMap.get(String(p.id))?.weights_valid)return notifyResult("مجموع وزن فعالیت‌های هر گروه باید ۱۰۰٪ باشد؛ ابتدا زمان‌بندی را اصلاح کنید.",true);
 if(b.disabled||!confirm("آیا از انتشار پروژه و تغییرات ذخیره‌شده اطمینان دارید؟"))return;
 b.disabled=true;
 try{await action(async()=>{const rows=await run(sb.from("projects").update({workflow_status:"published",publication_dirty:false}).eq("id",p.id).eq("workflow_status",p.workflow_status).eq("publication_dirty",!!p.publication_dirty).select("id,workflow_status,publication_dirty,changes_published_at"));if(rows?.length!==1||rows[0].workflow_status!=="published"||rows[0].publication_dirty)throw Error("انتشار انجام نشد. صفحه را به‌روزرسانی کنید.");},"پروژه منتشر شد؛ هنوز تحویل داده نشده است.");}finally{b.disabled=false;}
 }
 document.addEventListener("click",async e=>{
 const b=e.target.closest("[data-ifa-action]");if(!b)return;const p=current(),a=b.dataset.ifaAction;
 if(a==="dismiss"){$("#ifaProjectDialog")?.close();return}
 if(!p||!hasPermission("center"))return;
 if(a==="save"){if(!allowToolbarSave(p))return;if($("#schedule").classList.contains("active")&&!$("#scheduleEditorPanel").hidden){$("#scheduleActivityForm").requestSubmit();return}if(!$("#projectEditFields").hidden){$("#charterForm").requestSubmit();return}if($("#inlineCharterInfo")?.dataset.dirty){$("#inlineCharterInfo").requestSubmit();return}if($("#inlineExecutionStatus")?.dataset.dirty){$("#inlineExecutionStatus").requestSubmit();return}$("#charterForm").requestSubmit();return}
 if(a==="publishChanges"){await publishSavedProject(p,b);return}
 if(a==="close"){
  if(!canDeliverProject(p))return notifyResult("ابتدا پروژه را تأیید و منتشر کنید.",true);
  if(unsavedProjectForm())return notifyResult("ابتدا تغییرات فرم باز را ذخیره یا لغو کنید.",true);
  projectDialog("بستن و تحویل دادن",'<p>آیا پروژه منتشرشده تحویل داده شود؟</p><div class="actions"><button type="button" class="primary" data-ifa-action="deliver">بله، تحویل داده شود</button><button type="button" class="secondary" data-ifa-action="notDeliver">خروج بدون تحویل</button></div>');return;
 }
 if(a==="notDeliver"){$("#ifaProjectDialog").close();selected=null;show("center");return}
 if(a==="deliver"){
  if(!canDeliverProject(p)||unsavedProjectForm()||b.disabled)return;
  b.disabled=true;try{const rows=await run(sb.from("projects").update({delivery_status:"delivered"}).eq("id",p.id).eq("workflow_status","published").eq("publication_dirty",false).select("id,delivery_status"));if(rows?.length!==1||rows[0].delivery_status!=="delivered")throw Error("تحویل انجام نشد؛ وضعیت انتشار را بررسی کنید.");$("#ifaProjectDialog").close();selected=null;notifyResult("تحویل انجام شد.");await load();show("center");}catch(err){fail(err)}finally{b.disabled=false}
 }
 });

function drawCalendar(){
 const grid=$("#homePersianCalendar");if(!grid)return;
 const now=new Date(),date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now),parts=Object.fromEntries(date.map(x=>[x.type,x.value])),today=new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day,12)),j=jalaliParts(today),index=j.year*12+j.month-1+calendarOffset,y=Math.floor(index/12),m=index%12+1;
 const first=new Date(gregorianDate(y+"/"+m+"/1")+"T12:00:00Z"),next=new Date(gregorianDate((m===12?y+1:y)+"/"+(m===12?1:m+1)+"/1")+"T12:00:00Z"),count=Math.round((next-first)/86400000),offset=(first.getUTCDay()+1)%7;
 $("#calendarToday").textContent=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{weekday:"long",year:"numeric",month:"long",day:"numeric",timeZone:"Asia/Tehran"}).format(now);
 $("#calendarMonth").textContent=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{year:"numeric",month:"long",timeZone:"UTC"}).format(first);$("#calendarMonth").hidden=calendarOffset===0;
 const fixed={1:[1,2,3,4,12,13],3:[14,15],11:[22],12:[29]};
 const holidays1405={1:[24],3:[3,6,14],4:[3,4],5:[13,21,22,30],6:[8],8:[22],10:[2,16],11:[4],12:[9,19,20]};
 const isHoliday=d=>(offset+d-1)%7===6||(fixed[m]||[]).includes(d)||(y===1405&&(holidays1405[m]||[]).includes(d));
 grid.innerHTML=["ش","ی","د","س","چ","پ","ج"].map((x,i)=>'<span class="calendar-weekday'+(i===6?' calendar-holiday':'')+'">'+x+'</span>').join("")+"<span></span>".repeat(offset)+Array.from({length:count},(_,i)=>'<span class="'+(y===j.year&&m===j.month&&i+1===j.day?"calendar-current ":"")+(isHoliday(i+1)?"calendar-holiday":"")+'">'+(i+1).toLocaleString("fa-IR")+'</span>').join("");
}


let personalNotesOwner="",personalNotesRequest=0;
function initPersonalNotes(hero){
 const card=document.createElement("section");card.className="panel ifa-notes";card.id="ifaPersonalNotes";card.hidden=true;card.setAttribute("aria-label","یادداشت‌های من");
 card.innerHTML='<div class="ifa-notes-head"><div class="ifa-notes-title"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="15" height="18" rx="2"/><path d="M3 7h4M3 12h4M3 17h4M10 8h6M10 12h6"/></svg><span>یادداشت‌های من</span></div><button type="button" class="secondary" data-note-toggle aria-expanded="false">+ افزودن</button></div><ul class="ifa-notes-list" aria-label="فهرست یادداشت‌ها"></ul><form class="ifa-notes-form" hidden><textarea name="body" required maxlength="500" placeholder="یادداشت خود را بنویسید..." aria-label="متن یادداشت"></textarea><button type="submit">ذخیره یادداشت</button></form><p class="ifa-notes-status" role="status"></p>';
 hero.append(card);
 const form=card.querySelector("form"),toggle=card.querySelector("[data-note-toggle]"),status=card.querySelector("[role=status]");
 toggle.addEventListener("click",()=>{form.hidden=!form.hidden;toggle.setAttribute("aria-expanded",String(!form.hidden));toggle.textContent=form.hidden?"+ افزودن":"بستن";if(!form.hidden)form.elements.body.focus()});
 form.addEventListener("submit",async e=>{e.preventDefault();const owner=personalNotesOwner,body=form.elements.body.value.trim();if(!owner||user?.id!==owner||!body)return;const button=form.querySelector("button");button.disabled=true;status.textContent="در حال ذخیره...";try{const {error}=await sb.from("personal_notes").insert({user_id:owner,body});if(error)throw error;if(personalNotesOwner!==owner)return;form.reset();form.hidden=true;toggle.setAttribute("aria-expanded","false");toggle.textContent="+ افزودن";await refreshPersonalNotes(owner)}catch(err){if(personalNotesOwner===owner)status.textContent="ذخیره یادداشت انجام نشد. دوباره تلاش کنید."}finally{button.disabled=false}});
}
async function refreshPersonalNotes(owner){
 const card=$("#ifaPersonalNotes");if(!card||!owner||user?.id!==owner||personalNotesOwner!==owner)return;
 const request=++personalNotesRequest,list=card.querySelector("ul"),status=card.querySelector("[role=status]");
 try{const {data,error}=await sb.from("personal_notes").select("id,body").eq("user_id",owner).order("created_at",{ascending:false}).order("id",{ascending:false});if(error)throw error;if(request!==personalNotesRequest||personalNotesOwner!==owner||user?.id!==owner)return;
 list.replaceChildren();for(const note of data||[]){const li=document.createElement("li");li.className="ifa-note-row";const body=document.createElement("span");body.textContent=note.body;const del=document.createElement("button");del.type="button";del.textContent="×";del.title="حذف یادداشت";del.setAttribute("aria-label","حذف یادداشت");del.addEventListener("click",async()=>{if(personalNotesOwner!==owner||user?.id!==owner||!confirm("این یادداشت حذف شود؟"))return;del.disabled=true;try{const {error}=await sb.from("personal_notes").delete().eq("id",note.id).eq("user_id",owner);if(error)throw error;await refreshPersonalNotes(owner)}catch(err){if(personalNotesOwner===owner)status.textContent="حذف یادداشت انجام نشد."}finally{del.disabled=false}});li.append(body,del);list.append(li)}status.textContent=data?.length?"":"هنوز یادداشتی ثبت نکرده‌اید.";
 }catch(err){if(request===personalNotesRequest&&personalNotesOwner===owner){status.textContent="دریافت یادداشت‌ها انجام نشد. ";const retry=document.createElement("button");retry.type="button";retry.className="secondary";retry.textContent="تلاش مجدد";retry.addEventListener("click",()=>refreshPersonalNotes(owner));status.append(retry)}}
}
function renderPersonalNotes(authorized){
 const card=$("#ifaPersonalNotes");if(!card)return;const owner=authorized&&hasPermission("home")?user.id:"";card.hidden=!owner;if(owner===personalNotesOwner)return;personalNotesOwner=owner;personalNotesRequest++;card.querySelector("ul").replaceChildren();const form=card.querySelector("form");form.reset();form.hidden=true;const toggle=card.querySelector("[data-note-toggle]");toggle.textContent="+ افزودن";toggle.setAttribute("aria-expanded","false");card.querySelector("[role=status]").textContent=owner?"در حال دریافت یادداشت‌ها...":"";if(owner)refreshPersonalNotes(owner);
}
function validDisplayName(value){const name=typeof value==="string"?value.trim():"";return name&&name.length<=80&&!name.includes("@")?name:""}

let approvalsSnapshot=null,approvalRefreshGeneration=0,approvalRefreshBusy=false;

function drawTaskBadge(){
 const btn=$('#sidebarNav .nav[data-page="tasks"]');if(!btn)return;
 let badge=btn.querySelector(".task-notification-count");
 if(!badge){badge=document.createElement("span");badge.className="task-notification-count approval-notification-count";badge.hidden=true;badge.setAttribute("aria-hidden","true");btn.append(badge)}
 const count=hasPermission("tasks")?inbox.filter(t=>Number(t.progress||0)<100).length:0;
 const label=btn.querySelector(".sidebar-nav-label")?.textContent||"کارتابل وظایف";
 badge.hidden=!count;badge.textContent=count?count.toLocaleString("fa-IR"):"";btn.title=count?label+" — "+count.toLocaleString("fa-IR")+" وظیفه تکمیل‌نشده":label;btn.setAttribute("aria-label",btn.title);
}
let taskNotificationBusy=false;
async function refreshTaskNotifications(){
 if(taskNotificationBusy||progressSaving||document.hidden||!hasPermission("tasks"))return;
 taskNotificationBusy=true;try{await refreshInbox(false);drawTaskBadge()}catch(err){console.warn("Task count refresh failed",err)}finally{taskNotificationBusy=false}
}
function drawApprovalBadge(rows){
 const btn=$('#sidebarNav .nav[data-page="approvals"]');if(!btn)return;
 let badge=btn.querySelector(".approval-notification-count");
 if(!badge){badge=document.createElement("span");badge.className="approval-notification-count";badge.hidden=true;badge.setAttribute("aria-hidden","true");btn.append(badge)}
 const count=canDecide()?rows.length:0,label=btn.querySelector(".sidebar-nav-label")?.textContent||"کارتابل تأییدات";
 badge.hidden=!count;badge.textContent=count?count.toLocaleString("fa-IR"):"";btn.title=count?label+" — "+count.toLocaleString("fa-IR")+" در انتظار تأیید":label;btn.setAttribute("aria-label",btn.title);
}
function drawApprovals(){
 const rows=!user||!profile?.is_approved||!hasPermission("approvals")?[]:approvalsSnapshot?.owner===user.id?approvalsSnapshot.rows:projects.filter(isMyPending);
 drawApprovalBadge(rows);
 const list=$("#approvalList");if(!list)return;
 $("#approvalList").innerHTML='<div class="table-wrap"><table><thead><tr><th>نام پروژه</th><th>مدیر</th><th>متولی</th><th>تأییدکننده</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>'+ (rows.map(x=>'<tr><td>'+safe(x.name)+'</td><td>'+safe(x.manager||"—")+'</td><td>'+safe(x.sponsor||"—")+'</td><td>'+safe(x.approver||"—")+'</td><td>در انتظار تأیید</td><td>'+(canDecide()?'<button class="primary" data-decision="approved" data-id="'+safe(x.id)+'">تأیید</button> <button class="danger" data-decision="rejected" data-id="'+safe(x.id)+'">رد</button>':"فقط مشاهده")+'</td></tr>').join("")||'<tr><td colspan="6">پروژه‌ای در انتظار تأیید نیست.</td></tr>')+'</tbody></table></div>';
}
async function refreshApprovalNotifications(){
 if(approvalRefreshBusy||document.hidden||!canDecide()||!user)return;
 const owner=user.id,request=++approvalRefreshGeneration;approvalRefreshBusy=true;
 try{
 const {data,error}=await sb.from("projects").select("id,name,manager,sponsor,approver,workflow_status,manager_user_id").eq("manager_user_id",owner).eq("workflow_status","pending").is("deleted_at",null).order("id",{ascending:false});
 if(error)throw error;
 if(request!==approvalRefreshGeneration||user?.id!==owner||!canDecide())return;
 approvalsSnapshot={owner,rows:data||[]};drawApprovalBadge(approvalsSnapshot.rows);
 if($("#approvals")?.classList.contains("active"))drawApprovals();
 }catch(err){console.warn("Approval count refresh failed",err)}finally{approvalRefreshBusy=false}
}

let membershipBadgeState={owner:null,count:0},membershipBadgeBusy=false,membershipBadgeGeneration=0;
function drawMembershipBadge(){
 const eligible=!!(!recoveryMode&&user&&canApprove());
 const count=eligible&&membershipBadgeState.owner===user.id?membershipBadgeState.count:0;
 const localized=count.toLocaleString("fa-IR");
 for(const [selector,label] of [["#adminNav","تنظیمات"],["#membershipUsersButton","مدیریت کاربران"]]){
  const button=$(selector);if(!button)continue;
  let badge=button.querySelector(".membership-notification-count");
  if(!eligible){badge?.remove();button.title=label;button.setAttribute("aria-label",label);continue}
  if(!badge){badge=document.createElement("span");badge.className="membership-notification-count";badge.setAttribute("aria-hidden","true");button.append(badge)}
  badge.hidden=count===0;badge.textContent=count?localized:"";
  button.title=count?label+" — "+localized+" حساب تأییدنشده":label;
  button.setAttribute("aria-label",button.title);
 }
}
function setMembershipBadge(owner,count){
 if(!user||owner!==user.id||!canApprove()||recoveryMode)return;
 membershipBadgeGeneration++;
 membershipBadgeState={owner,count:Number.isSafeInteger(count)&&count>0?count:0};
 drawMembershipBadge();
}
async function refreshMembershipNotifications(){
 if(membershipBadgeBusy||document.hidden||recoveryMode||!user||!canApprove()){drawMembershipBadge();return}
 const owner=user.id,request=++membershipBadgeGeneration;membershipBadgeBusy=true;
 try{
  const result=await adminRequest({action:"pending_count"});
  if(request!==membershipBadgeGeneration||user?.id!==owner||!canApprove())return;
  setMembershipBadge(owner,result.count);
 }catch(err){
  if(request===membershipBadgeGeneration&&user?.id===owner){membershipBadgeState={owner:null,count:0};drawMembershipBadge()}
  console.warn("Membership count refresh failed");
 }finally{membershipBadgeBusy=false}
}

function fillManagerSelect(sel,value,legacyName){
 if(!sel)return;
 const counts={};for(const u of managerDirectory)counts[u.full_name]=(counts[u.full_name]||0)+1;
 sel.replaceChildren(new Option(legacyName&&!value?legacyName+" (مدیر قبلی؛ انتخاب کاربر لازم است)":"انتخاب مدیر پروژه",""));
 for(const u of managerDirectory)sel.add(new Option(u.full_name+(counts[u.full_name]>1?" · "+u.id.slice(0,8):""),u.id));
 if(value&&!managerDirectory.some(u=>u.id===value))sel.add(new Option((legacyName||"مدیر قبلی")+" (در فهرست فعال نیست)",value));
 sel.value=value||"";
}
function renderManagerFields(p){
 const create=$("#projectForm").elements.manager_user_id;
 const old=create.value;fillManagerSelect(create,old);create.disabled=!canCreateProjects()||!hasPermission("create")||!!managerDirectoryError;
 const notice=$("#managerDirectoryStatus");notice.textContent=managerDirectoryError?"دریافت فهرست مدیران ناموفق بود. صفحه را به‌روزرسانی کنید.":(canCreateProjects()||canEdit())&&!managerDirectory.length?"کاربر فعال دارای نام نمایشی برای انتخاب موجود نیست.":"";
 const edit=$("#charterForm").elements.manager_user_id;fillManagerSelect(edit,p?.manager_user_id,p?.manager);edit.disabled=!editable(p)||!hasPermission("charter")||!!managerDirectoryError;
}
function positionProjectToolbar(p){
 const toolbar=$("#projectDetails"),host=$("#projectDetailPage");if(!toolbar||!host)return;
 const allowed=!!(p&&hasPermission("center"));
 const standalone=allowed?["charter","schedule","publish"].map(id=>$("#"+id)).find(page=>page&&page.classList.contains("active")&&page.parentElement!==host):null;
 if(standalone){if(toolbar.parentElement!==standalone)standalone.prepend(toolbar);}
 else if(toolbar.parentElement!==host){const back=host.querySelector(':scope > .actions > button[data-page="center"]');if(back)back.parentElement.after(toolbar);else host.prepend(toolbar);}
 toolbar.hidden=!allowed;
 const notice=$("#ifaPublishNotice");if(notice&&notice.previousElementSibling!==toolbar)toolbar.after(notice);
}
function render(){initProjectLayout();
if(!projects.some(p=>String(p.id)===String(selected)))selected=null;
const p=current(),st=p?.workflow_status||"draft";$("#projectDetails").hidden=!p;$("#centerPhaseRows").closest(".panel").hidden=true;
const authorized=!!(!recoveryMode&&user&&profile?.is_approved);if(!authorized){visitOwner="";visitAt=null}else if(visitOwner!==user.id||!visitAt){visitOwner=user.id;visitAt=new Date()}const displayName=authorized?(validDisplayName(user.user_metadata?.display_name)||validDisplayName(profile.full_name)||validDisplayName(user.user_metadata?.full_name)):"";$("#userLabel").textContent=authorized?(displayName||"کاربر"):"";const welcomeName=$("#ifaWelcomeName");if(welcomeName)welcomeName.textContent=authorized?(displayName?`${displayName}، خوش آمدید`:"خوش آمدید"):"";const welcomeRole=$("#ifaWelcomeRole");if(welcomeRole)welcomeRole.textContent=authorized?(profile.is_admin?"مدیر سامانه":({responsible:"کاربر عادی",employer:"کارفرما",support:"پشتیبان"}[profile.role]||"")):"";const welcomeLogin=$("#ifaWelcomeLogin");if(welcomeLogin){let label="";try{const last=visitAt;if(authorized&&last&&!Number.isNaN(last.getTime())){const fmt=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",year:"numeric",month:"long",day:"numeric"}),today=fmt.format(new Date()),day=fmt.format(last),time=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit",hour12:false}).format(last);label="آخرین مراجعه: "+(day===today?"امروز":day)+"، ساعت "+time}}catch(err){console.warn("Welcome time unavailable",err)}welcomeLogin.textContent=label;if(welcomeLogin.parentElement)welcomeLogin.parentElement.hidden=!label;}const nameForm=$("#ifaDisplayNameForm");if(nameForm)nameForm.hidden=!authorized||!!displayName;renderPersonalNotes(authorized);$("#adminNav").style.display=canApprove()?"block":"none";drawMembershipBadge();document.querySelectorAll("[data-page],[data-jump]").forEach(el=>{const key=el.dataset.page||el.dataset.jump;el.hidden=!hasPermission(key);el.style.display=hasPermission(key)?"":"none"});document.querySelectorAll(".page.active").forEach(el=>{if(!hasPermission(el.id))el.classList.remove("active")});if(authorized&&!document.querySelector(".page.active")){const first=Object.keys(permissionLabels).find(hasPermission);if(first)$("#"+first)?.classList.add("active")}$("#headerLogout").style.display="none";$("#headerLogin").style.display=authorized?"none":"inline-block";$("#authScreen").hidden=authorized;document.querySelector(".layout").style.visibility=authorized?"visible":"hidden";document.querySelector("header").style.visibility=authorized?"visible":"hidden";if(user&&!authorized&&!recoveryMode)$("#authMessage").textContent="حساب شما هنوز تأیید نشده است.";else if(!user&&!recoveryMode)$("#authMessage").textContent="";if(!authorized){document.querySelectorAll(".page").forEach(x=>x.classList.toggle("active",x.id==="home"));document.querySelectorAll(".nav").forEach(x=>x.classList.toggle("active",x.dataset.page==="home"))}
$("#selectedProject").innerHTML='<option value="">انتخاب پروژه</option>'+projects.map(x=>'<option value="'+x.id+'">'+safe(x.name)+'</option>').join("");
if(p)$("#selectedProject").value=String(p.id);
$("#stats").innerHTML=[["کل پروژه‌ها",projects.length,"all"],["منتشرشده",projects.filter(x=>x.workflow_status==="published").length,"published"],["در انتظار تأیید",projects.filter(x=>x.workflow_status==="pending").length,"pending"]].map(([a,b,filter])=>'<button type="button" class="metric" data-dashboard-filter="'+filter+'" aria-label="نمایش '+a+'" style="width:100%;text-align:inherit;cursor:pointer;font:inherit"><span>'+a+'</span><strong>'+b+'</strong></button>').join("");
const recent=$("#recentProjects");if(recent)recent.innerHTML=projects.slice(0,5).map(x=>'<tr><td>'+safe(x.name)+'</td><td><span class="badge">'+safe(status[x.workflow_status]||x.workflow_status)+'</span></td><td>'+safe(x.manager||"—")+'</td><td>'+displayDate(x.start_date)+'</td><td><button type="button" data-open="'+x.id+'">مشاهده</button>'+'</td></tr>').join("")||'<tr><td colspan="5">هنوز پروژه‌ای ثبت نشده است.</td></tr>';const total=projects.length;const breakdown=[["منتشرشده",projects.filter(x=>x.workflow_status==="published").length,"#28734f"],["در انتظار تأیید",projects.filter(x=>x.workflow_status==="pending").length,"#d6a83a"],["در حال اجرا",projects.filter(x=>["draft","approved"].includes(x.workflow_status)).length,"#4c876e"],["برگشت‌خورده",projects.filter(x=>x.workflow_status==="rejected").length,"#c4654c"]];$("#statusTotal").textContent=total.toLocaleString("fa-IR");$("#statusLegend").innerHTML=breakdown.map(([name,count,color])=>'<div><span class="status-dot" style="background:'+color+'"></span>'+name+': '+count.toLocaleString("fa-IR")+'</div>').join("");let angle=0;const segments=breakdown.map(([name,count,color])=>{const from=angle;angle+=total?count/total*360:0;return color+" "+from+"deg "+angle+"deg"});$("#statusRing").style.background=total?"conic-gradient("+segments.join(",")+")":"#e5e0d9";const ownerSearch=$("#ownerSearch")?.value?.trim().toLocaleLowerCase("fa")||"";const centerRows=document.querySelector("#centerProjectRows");if(centerRows)centerRows.innerHTML=projects.filter(x=>(dashboardStatusFilter==="all"||x.workflow_status===dashboardStatusFilter)&&(String(x.sponsor||"").toLocaleLowerCase("fa").includes(ownerSearch))).map(x=>'<tr data-open="'+x.id+'" tabindex="0" aria-label="مشاهده پروژه '+safe(x.name)+'"><td><span class="center-project-name" title="'+safe(x.name)+'">'+safe(x.name)+'</span></td><td>'+safe(x.sponsor||"—")+'</td><td>'+safe(String(x.manager||"").replace(/\s*[(（]\s*مدیر\s+سامانه\s*[)）]\s*$/u,"").trim()||"—")+'</td><td>'+displayDate(x.start_date)+'</td><td>'+displayDate(x.end_date)+'</td><td>'+safe(executionLabels[x.execution_status]||"تعیین نشده")+'<small style="display:block;opacity:.75">'+safe(status[x.workflow_status]||"—")+'</small></td></tr>').join("")||'<tr><td colspan="6">پروژه‌ای یافت نشد.</td></tr>';const toolbarEditButton=$("#editProjectButton");$("#projectDetails").className="actions";$("#projectDetails").setAttribute("role","group");$("#projectDetails").setAttribute("aria-label","عملیات پروژه");$("#projectDetails").innerHTML=p?[
 ["charter","منشور"],["schedule","زمان‌بندی (گانت)"]
 ].filter(([key])=>hasPermission(key)).map(([key,label])=>'<button type="button" class="'+($("#"+key).classList.contains("active")?"primary":"secondary")+'" data-jump="'+key+'">'+label+'</button>').join("")+
 (showPublication(p)?'<button type="button" class="secondary" data-ifa-action="publishChanges" title="'+safe(publicationHint(p))+'" '+(canPressPublication(p)?'':'disabled')+'>انتشار</button>':'')+
 '<button type="button" class="secondary" data-jump="projectStatusPage">وضعیت پروژه</button>'+
 (allowToolbarSave(p)?'<button type="button" class="primary" data-ifa-action="save">ذخیره</button>':'')+
 (canPublishProject(p)?'<button type="button" class="danger ifa-close-project" data-ifa-action="close" title="'+safe(deliveryHint(p))+'" '+(canDeliverProject(p)?'':'disabled')+'>بستن و تحویل دادن</button>':'')+
 (p.publication_dirty&&p.workflow_status==="published"?'<span class="badge">تغییرات منتشر نشده</span>':''):"";if(toolbarEditButton)$("#projectDetails").insertBefore(toolbarEditButton,$("#projectDetails [data-ifa-action=close]")||null);positionProjectToolbar(p);renderCharterInline(p);
const activityRows=$("#scheduleActivityRows");if(activityRows){closeScheduleMenu();const canChange=canChangeSchedule(p);const editor=$("#scheduleEditorPanel"),form=$("#scheduleActivityForm"),assignee=$("#scheduleAssignee");if(scheduleFormProject!==p?.id){scheduleFormProject=p?.id;form.reset();scheduleInsert={mode:"append",anchor:null};editor.hidden=true;$("#scheduleEditStatus").textContent="";}if(!canChange)editor.hidden=true;$("#scheduleAddActivity").hidden=!canChange||projectActivities(p).length>0;form.hidden=!canChange;const old=assignee.value;assignee.innerHTML='<option value="">بدون مسئول</option>'+assignees.map(u=>'<option value="'+safe(u.id)+'">'+safe(u.full_name||"کاربر بدون نام")+'</option>').join("");if(old&&!assignees.some(u=>u.id===old))assignee.add(new Option("مسئول قبلی (غیرفعال)",old));assignee.value=old;assignee.disabled=!!directoryError;activityRows.innerHTML=orderedActivities(projectActivities(p)).map(x=>{const days=ganttUtcDay(x.end_date)-ganttUtcDay(x.start_date)+1;const cell=v=>v===null||v===undefined||v===""?"—":safe(v);return '<tr class="'+(x.depth?'schedule-child-row':'schedule-root-row')+'" '+(canChange?'data-schedule-row="'+safe(x.id)+'" tabindex="0" aria-haspopup="dialog" aria-expanded="false" aria-label="عملیات فعالیت '+safe(x.title)+'"':'')+'><td><div class="schedule-activity-title" style="padding-inline-start:'+Math.min(x.depth,12)*18+'px"><span class="schedule-wbs">'+safe(x.wbs)+'</span><span>'+(x.depth?'↳ ':'')+safe(x.title)+'</span></div></td><td>'+(Number.isFinite(days)?days.toLocaleString("fa-IR")+" روز":"—")+'</td><td>'+displayDate(x.start_date)+'</td><td>'+displayDate(x.end_date)+'</td><td>'+phasePercent(x)+'</td><td>'+cell(x.weight)+'</td><td>'+cell(plannedProgress(x.start_date,x.end_date))+'٪</td><td>'+phasePercent(x)+'</td><td>'+cell(x.approver)+'</td><td>'+cell(assignees.find(u=>u.id===x.assigned_user_id)?.full_name||(x.assigned_user_id?(x.assigned_user_id===user?.id?"من":"تخصیص داده شده"):""))+'</td><td>'+cell(predecessorOf(x)?.title)+'</td></tr>'}).join("")||'<tr><td colspan="11">هنوز فعالیتی ثبت نشده است.</td></tr>';} const phaseRows=$("#centerPhaseRows");if(phaseRows)phaseRows.innerHTML=(p?phases.filter(x=>Number(x.project_id)===Number(p.id)):[]).map(x=>{const duration=ganttUtcDay(x.end_date)-ganttUtcDay(x.start_date)+1;return '<tr><td>'+safe(x.title)+'</td><td>'+displayDate(x.start_date)+'</td><td>'+displayDate(x.end_date)+'</td><td>'+(Number.isFinite(duration)?duration.toLocaleString("fa-IR")+" روز":"—")+'</td><td>'+phasePercent(x)+'</td></tr>'}).join("")||'<tr><td colspan="5">هنوز مرحله‌ای ثبت نشده است.</td></tr>';const cf=$("#charterForm");const allowProjectEdit=!!(p&&canEditProject(p)&&hasPermission("charter")&&(editable(p)||canApprove()));$("#editProjectButton").hidden=!allowProjectEdit;$("#charterDeleteButton").hidden=!(p&&canApprove());$("#charterDeleteButton").dataset.archiveProject=p?.id??"";$("#projectEditFields").hidden=true;cf.querySelectorAll("input,textarea,select,button[type=submit]").forEach(el=>el.disabled=!allowProjectEdit);["name","manager","department","description","objective","scope","deliverables","stakeholders","approver","business_justification","success_criteria","exclusions","assumptions","constraints_text","risks","estimated_budget","budget_currency","sponsor"].forEach(k=>{if(cf.elements[k])cf.elements[k].value=p?.[k]??(k==="budget_currency"?"IRR":"")});
renderManagerFields(p);for(const k of ["start_date","end_date"])cf.elements[k].value=p?.[k]?displayDate(p[k]):"";$("#charterProjectName").textContent=p?.name||"پروژه‌ای انتخاب نشده";
$("#charterProjectManager").textContent=p?.manager||"ثبت نشده";
$("#charterProjectDates").textContent=p?(displayDate(p.start_date)+" تا "+displayDate(p.end_date)):"—";
$("#charterLastUpdated").textContent=p?.charter_updated_at?new Date(p.charter_updated_at).toLocaleDateString("fa-IR"):"ثبت نشده";
$("#charterStatusBadge").textContent=p?(status[p.workflow_status]||"نامشخص"):"—";
$("#charterPrint").disabled=!p;
$("#trashList").innerHTML=canApprove()?(archivedProjects.map(x=>'<tr><td>'+safe(x.name)+'</td><td>'+safe(new Date(x.deleted_at).toLocaleDateString("fa-IR"))+'</td><td><button data-restore-project="'+x.id+'">بازیابی</button></td></tr>').join("")||'<tr><td colspan="3">پروژه حذف‌شده‌ای وجود ندارد.</td></tr>'):'<tr><td colspan="3">فقط مدیر سامانه دسترسی دارد.</td></tr>';
$("#projectList").innerHTML=projects.filter(x=>dashboardStatusFilter==="all"||x.workflow_status===dashboardStatusFilter).map(x=>'<tr><td>'+safe(x.name)+'</td><td>'+safe(x.manager||"—")+'</td><td>'+displayDate(x.start_date)+'</td><td>'+displayDate(x.end_date)+'</td><td><span class="badge">'+status[x.workflow_status]+'</span></td><td><button data-open="'+x.id+'">مشاهده</button>'+(canApprove()?'<button class="danger" type="button" data-archive-project="'+x.id+'" style="margin-inline-start:8px">حذف</button>':'')+'</td></tr>').join("")||'<tr><td colspan="6">پروژه‌ای وجود ندارد.</td></tr>';
drawApprovals();
$("#publishDetails").innerHTML=p?'<strong>'+safe(p.name)+'</strong><p>وضعیت: '+status[st]+'</p><p>وضعیت تحویل: '+safe(deliveryLabel(p))+'</p>'+(p.publication_dirty&&st==="published"?'<p>تغییرات ذخیره شده هنوز منتشر نشده‌اند.</p>':""):"پروژه‌ای انتخاب نشده است.";
$("#projectPermissionNotice").style.display=canCreateProjects()?"none":"block";
$("#publishProject").hidden=!showPublication(p);$("#publishProject").disabled=!canPressPublication(p);$("#publishProject").title=publicationHint(p);
document.querySelectorAll("#charterForm button,#phaseForm button,#projectForm button").forEach(b=>{if(b.id==="saveMainCharter"){b.hidden=!allowToolbarSave(p);b.disabled=b.hidden;return}const key=b.closest("#projectForm")?"create":b.closest("#phaseForm")?"schedule":"charter";b.hidden=!(hasPermission(key)&&(key==="create"?canCreateProjects():canEditProject(p)));b.disabled=!hasPermission(key)||(key==="create"?!canCreateProjects():!editable(p))});
$("#usersList").textContent=profile?(profile.is_approved?"حساب شما تأیید شده است.":"حساب شما هنوز توسط مدیر تأیید نشده است."):"برای مشاهده پروژه‌ها وارد شوید.";
renderGantt(orderedActivities(projectActivities(p)));renderTaskInbox(p);
}

function renderTaskInbox(p){
 drawTaskBadge();
 const rows=$("#tasksRows");if(!rows)return;
 const publish=$("#publishProjectSelect");if(publish){publish.innerHTML='<option value="">انتخاب پروژه</option>'+projects.map(x=>'<option value="'+safe(x.id)+'">'+safe(x.name)+'</option>').join("");publish.value=p?.id??"";}
 $("#tasksProjectLabel").textContent="وظایف واگذارشده به من ("+inbox.length.toLocaleString("fa-IR")+")";
 $("#tasksStatus").textContent=assignmentError?"دریافت کارتابل ناموفق بود: "+assignmentError:"";
 rows.innerHTML=inbox.map(t=>{
  const progress=Number(t.progress||0),allowed=t.workflow_status==="published";
  return '<details class="assignment-card"><summary><strong>'+safe(t.title)+'</strong><span class="assignment-project">پروژه: '+safe(t.project_name)+'</span><span class="badge">'+safe(status[t.workflow_status]||"نامشخص")+'</span><span class="assignment-meta"><span>شروع: '+displayDate(t.start_date)+'</span><span>پایان: '+displayDate(t.end_date)+'</span><span>پیشرفت: '+progress.toLocaleString("fa-IR")+'٪</span></span><span class="muted">مشاهده جزئیات فعالیت و پروژه</span></summary><div class="assignment-detail"><p><strong>شرح فعالیت:</strong> '+safe(t.description||"—")+'</p><p><strong>مدیر پروژه:</strong> '+safe(t.project_manager||"—")+'</p><p><strong>شرح پروژه:</strong> '+safe(t.project_description||"—")+'</p><p><strong>زمان پروژه:</strong> '+displayDate(t.project_start)+' تا '+displayDate(t.project_end)+'</p>'+(hasPermission("center")&&projects.some(p=>String(p.id)===String(t.project_id))?'<button class="secondary" type="button" data-open="'+safe(t.project_id)+'">مشاهده پروژه</button>':'')+(allowed?'<form data-inbox-progress="'+safe(t.id)+'" data-kind="'+safe(t.kind)+'"><label>درصد پیشرفت<input name="progress" type="number" min="0" max="100" step="1" required value="'+progress+'"></label><button class="primary" type="submit">ذخیره پیشرفت</button></form>':'')+'</div></details>';
 }).join("")||'<p class="muted">'+(assignmentError?"کارتابل در دسترس نیست.":"هنوز وظیفه‌ای به شما واگذار نشده است.")+'</p>';
}
let ganttCurrentItems=[],ganttScale="week";
function tehranDateISO(){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
function plannedProgress(start,end,asOf=tehranDateISO()){
 const s=ganttUtcDay(start),e=ganttUtcDay(end),today=ganttUtcDay(asOf);
 if(!Number.isFinite(s)||!Number.isFinite(e)||!Number.isFinite(today)||e<s)return null;
 return Math.round(Math.max(0,Math.min(1,(today-s+1)/(e-s+1)))*10000)/100;
}
function actualProgress(progress){return Math.max(0,Math.min(100,Number(progress)||0))}
function updateSchedulePercentages(){
 const f=$("#scheduleActivityForm").elements;
 let planned=null;try{planned=plannedProgress(gregorianDate(f.start.value),gregorianDate(f.end.value))}catch(e){}
 f.planned.value=planned??"";f.actual.value=f.progress.readOnly?f.progress.value:actualProgress(f.progress.value);
}
function ganttUtcDay(value){return Math.floor(Date.parse(String(value).slice(0,10)+"T00:00:00Z")/86400000)}
function ganttDayLabel(day){return displayDate(new Date(day*86400000).toISOString().slice(0,10))}
function renderGantt(items){
 ganttCurrentItems=items;
 const valid=items.filter(x=>Number.isFinite(ganttUtcDay(x.start_date))&&Number.isFinite(ganttUtcDay(x.end_date))&&ganttUtcDay(x.end_date)>=ganttUtcDay(x.start_date));
 const start=valid.length?Math.min(...valid.map(x=>ganttUtcDay(x.start_date))):null;
 const end=valid.length?Math.max(...valid.map(x=>ganttUtcDay(x.end_date))):null;
 $("#ganttCount").textContent=valid.length.toLocaleString("fa-IR");const projectProgressKpi=$("#ganttProjectProgress");if(projectProgressKpi)projectProgressKpi.textContent=projectPercent(current()); const note=$("#ganttWeightNotice");if(note){const result=projectProgressMap.get(String(current()?.id));note.hidden=!items.length||!!result?.weights_valid;note.textContent=result?"برای محاسبه و انتشار، مجموع وزن فعالیت‌های هر گروه باید ۱۰۰٪ باشد.":"نتیجه محاسبات در دسترس نیست؛ صفحه را به‌روزرسانی کنید.";}
 const scheduleNote=$("#ganttScheduleNotice"),project=current();if(scheduleNote){const outside=project?valid.filter(x=>x.start_date<project.start_date||x.end_date>project.end_date):[];scheduleNote.hidden=!outside.length;scheduleNote.textContent=outside.length?outside.length.toLocaleString("fa-IR")+" فعالیت خارج از بازه مصوب پروژه است؛ زمان‌بندی یا منشور را بررسی کنید.":"";}
 $("#ganttStart").textContent=start===null?"—":ganttDayLabel(start);
 $("#ganttEnd").textContent=end===null?"—":ganttDayLabel(end);
 $("#ganttDuration").textContent=start===null?"—":(end-start+1).toLocaleString("fa-IR")+" روز";
 $("#ganttToggleForm").hidden=true;
 if(!valid.length){$("#gantt").innerHTML='<div class="gantt-empty"><div class="gantt-empty-icon">▥</div><strong>هنوز مرحله‌ای برای این پروژه ثبت نشده است</strong><span>برای ساخت زمان‌بندی، یک مرحله با تاریخ شروع و پایان اضافه کنید.</span></div>';$("#ganttDetail").hidden=true;return}
 const today=ganttUtcDay(tehranDateISO()),step=ganttScale==="month"?30:7;
 const low=Math.floor((Math.min(start,today)-step)/step)*step,high=Math.ceil((Math.max(end,today)+step)/step)*step;
 const days=high-low,pxPerDay=ganttScale==="month"?6:16,trackWidth=Math.max(620,days*pxPerDay);
 const tickCount=Math.ceil(days/step),tickWidth=trackWidth*step/days;
 const todayLeft=(today-low)/days*100;
 const tickLabels=Array.from({length:tickCount},(_,i)=>'<div class="gantt-axis-tick" style="width:'+tickWidth+'px;flex:none">'+safe(ganttDayLabel(low+i*step))+'</div>').join("");
 const axis='<div class="gantt-axis"><div class="gantt-stage-label">مراحل پروژه</div><div class="gantt-axis-track" style="width:'+trackWidth+'px">'+tickLabels+'<div class="gantt-today-line" style="right:'+todayLeft+'%"></div></div></div>';
 const rows=items.map((x,i)=>{const s=ganttUtcDay(x.start_date),e=ganttUtcDay(x.end_date);if(!Number.isFinite(s)||!Number.isFinite(e)||e<s)return '<div class="gantt-stage-row"><div class="gantt-stage-track" style="width:'+trackWidth+'px"></div></div>';const left=(s-low)/days*100,width=Math.max(.4,(e-s+1)/days*100),color=e<today?"#b56e4d":s<=today?"#b18a42":"#31745d";return '<div class="gantt-stage-row"><div class="gantt-stage-label" style="padding-inline-start:'+(10+Math.min(x.depth||0,12)*12)+'px"><strong>'+safe(x.wbs||"")+' '+safe(x.title)+'</strong><small>'+safe(displayDate(x.start_date))+' — '+safe(displayDate(x.end_date))+'</small></div><div class="gantt-stage-track" style="width:'+trackWidth+'px;--gantt-tick-size:'+tickWidth+'px"><button type="button" class="gantt-task-bar" data-gantt-index="'+i+'" title="'+safe(x.title)+' | '+safe(displayDate(x.start_date))+' تا '+safe(displayDate(x.end_date))+'" style="right:'+left+'%;width:'+width+'%;background:'+color+'">'+safe(x.title)+'</button><div class="gantt-today-line" style="right:'+todayLeft+'%"></div></div></div>'}).join("");
 $("#gantt").innerHTML=axis+rows;$("#gantt").dataset.sorted="1";$("#ganttDetail").hidden=true;
 $("#gantt")._sortedItems=items;
}

async function action(fn,successMessage){try{await fn();if(successMessage)notifyResult(successMessage);await load()}catch(e){fail(e)}}

async function adminRequest(body){
 const {data:{session}}=await sb.auth.getSession();
 if(!session?.access_token)throw Error("ابتدا وارد سامانه شوید");
 const response=await fetch("https://xgrtcsudpqcznhlkberz.supabase.co/functions/v1/manage-users",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+session.access_token,"apikey":"sb_publishable_kyEmcxiKYeNFgnPTBqnjqw_BxrCP7hu"},body:JSON.stringify(body)});
 const result=await response.json().catch(()=>({error:"دریافت پاسخ انجام نشد."}));
 if(!response.ok||result.error)throw Error(result.error||"عملیات انجام نشد.");
 return result;
}
let adminUsersCache=[],editingPermissionsUser=null,adminScopeCache=new Map();
const displayAdminName=u=>u.full_name?.trim()||u.email||"کاربر بدون نام";
const userCreatePermission=u=>!!(u.is_admin||(u.permissions?.create??(u.role==="support")));
async function refreshAdminUsers(){
 const box=$("#adminUsers"),list=$("#usersList"),loading=$("#usersLoading"),save=$("#usersScopeSave");
 box.style.display=canApprove()?"block":"none";
 if(!canApprove()){list.textContent=user?"فقط مدیر سامانه امکان مدیریت کاربران را دارد.":"ابتدا وارد شوید.";return}
 list.textContent="";loading.style.display="block";$("#usersTable").innerHTML="";save.disabled=true;
 try{
 const [result,scope]=await Promise.all([adminRequest({action:"list"}),run(sb.rpc("pm_admin_scope_users"))]);
 adminUsersCache=result.users;adminScopeCache=new Map((scope||[]).map(x=>[x.user_id,x]));
 setMembershipBadge(user?.id,result.users.filter(u=>!u.is_approved).length);
 $("#usersTable").innerHTML=result.users.map(u=>{
 const access=adminScopeCache.get(u.id);if(!access)throw Error("مجوز کاربر دریافت نشد");
 const disabled=u.is_admin?"disabled":"";
 const managerOptions='<option value="">بدون مدیر مستقیم</option>'+result.users.filter(a=>a.id!==u.id&&(a.is_approved||a.id===access.manager_id)).map(a=>'<option value="'+safe(a.id)+'" '+(a.id===access.manager_id?"selected":"")+'>'+safe(displayAdminName(a))+'</option>').join("");
 const role=u.is_admin?'مدیر سامانه':'<select data-user-role="'+safe(u.id)+'"><option value="responsible" '+(u.role==="responsible"?"selected":"")+'>کاربر عادی</option><option value="employer" '+(u.role==="employer"?"selected":"")+'>کارفرما</option><option value="support" '+(u.role==="support"?"selected":"")+'>پشتیبان</option></select>';
 const name=u.is_admin?safe(displayAdminName(u)):'<button type="button" class="user-name-link" data-open-permissions="'+safe(u.id)+'" title="دسترسی بخش‌های سامانه">'+safe(displayAdminName(u))+'</button>';
 return '<tr data-user-scope-row="'+safe(u.id)+'"><td>'+name+'</td><td>'+role+'</td><td><select data-user-manager aria-label="مدیر مستقیم '+safe(displayAdminName(u))+'" '+disabled+'>'+managerOptions+'</select></td><td><input type="checkbox" data-user-approved="'+safe(u.id)+'" aria-label="فعال بودن '+safe(displayAdminName(u))+'" '+(u.is_approved?"checked":"")+' '+disabled+'></td><td><input type="checkbox" data-user-read aria-label="خواندن '+safe(displayAdminName(u))+'" '+(access.allow_read?"checked":"")+' '+disabled+'></td><td><input type="checkbox" data-user-edit aria-label="ویرایش '+safe(displayAdminName(u))+'" '+(access.allow_edit?"checked":"")+' '+disabled+'></td><td><input type="checkbox" data-user-create aria-label="ایجاد پروژه '+safe(displayAdminName(u))+'" '+(userCreatePermission(u)?"checked":"")+' '+disabled+'></td></tr>';
 }).join("");
 save.disabled=false;
 }catch(e){$("#userAdminStatus").textContent=userFacingError(e,"دریافت فهرست کاربران انجام نشد.")}finally{loading.style.display="none"}
}
$("#usersTable").addEventListener("change",e=>{
 const row=e.target.closest("[data-user-scope-row]");if(!row)return;
 const rd=row.querySelector("[data-user-read]"),ed=row.querySelector("[data-user-edit]");
 if(e.target===ed&&ed.checked)rd.checked=true;
 if(e.target===rd&&!rd.checked)ed.checked=false;
 row.classList.add("user-scope-dirty");
});
$("#usersScopeSave").addEventListener("click",async()=>{
 if(!canApprove())return;
 const rows=[...$("#usersTable").querySelectorAll(".user-scope-dirty")],btn=$("#usersScopeSave"),msg=$("#userAdminStatus");
 if(!rows.length){msg.textContent="تغییری برای ذخیره وجود ندارد.";return}
 if(!confirm("تغییرات دسترسی و ساختار سازمانی ذخیره شود؟"))return;
 btn.disabled=true;msg.textContent="در حال ذخیره...";
 const errors=[];
 for(const row of rows){
  const id=row.dataset.userScopeRow,u=adminUsersCache.find(x=>x.id===id),old=adminScopeCache.get(id);if(!u||!old||u.is_admin)continue;
  const manager=row.querySelector("[data-user-manager]").value||null,rd=row.querySelector("[data-user-read]").checked,ed=row.querySelector("[data-user-edit]").checked,create=row.querySelector("[data-user-create]").checked,role=row.querySelector("[data-user-role]").value,approved=row.querySelector("[data-user-approved]").checked;
  try{
   if(manager!==(old.manager_id||null)||rd!==old.allow_read||ed!==old.allow_edit)await run(sb.rpc("pm_admin_save_scope",{p_user:id,p_manager:manager,p_read:rd,p_edit:ed}));
   if(role!==u.role||approved!==u.is_approved)await adminRequest({action:"update",id,role,is_approved:approved});
   if(create!==userCreatePermission(u)||(role!==u.role&&u.permissions?.create==null))await run(sb.rpc("pm_admin_set_create_permission",{p_user:id,p_allowed:create}));
  }catch(e){errors.push(displayAdminName(u)+": "+userFacingError(e,"تغییرات ثبت نشد."));}
 }
 await refreshAdminUsers();msg.textContent=errors.length?"بعضی تغییرات ثبت نشد: "+errors.join("؛ "):"✓ تغییرات ذخیره شدند.";
});
const permKeys=Object.keys(permissionLabels).filter(k=>k!=="users"&&k!=="trash");
function updatePermissionSelectAll(){const inputs=[...document.querySelectorAll("#permissionModalGrid input")],n=inputs.filter(x=>x.checked).length,all=$("#permissionSelectAll");all.checked=n===inputs.length;all.indeterminate=n>0&&n<inputs.length;$("#permissionCount").textContent=n+" از "+inputs.length+" دسترسی"}
function closePermissionModal(){editingPermissionsUser=null;$("#permissionModal").hidden=true;document.body.style.overflow=""}
function openPermissionModal(id){
 const u=adminUsersCache.find(x=>x.id===id);if(!u||u.is_admin)return;
 editingPermissionsUser=id;
 $("#permissionModalTitle").textContent="دسترسی‌های "+(u.full_name?.trim()||"کاربر");
 
 $("#permissionModalStatus").textContent="";
 const defaults=k=>["home","center","charter","schedule","list"].includes(k)||(k==="create"&&u.role==="support");
 $("#permissionModalGrid").innerHTML=permKeys.map(k=>'<label class="permission-tile" style="background:#fff!important;color:#17231d!important;"><input type="checkbox" data-modal-permission="'+k+'" '+((u.permissions?.[k]??defaults(k))?"checked":"")+'><span class="permission-tile-caption" style="color:#17231d!important;-webkit-text-fill-color:#17231d!important;background:transparent!important;display:block!important;visibility:visible!important;opacity:1!important;font-size:15px!important;font-weight:700!important;line-height:1.6!important;">'+safe(permissionLabels[k]||k)+'</span></label>').join("");
 $("#permissionModal").hidden=false;document.body.style.overflow="hidden";updatePermissionSelectAll();$("#permissionModalClose").focus();
}
document.addEventListener("click",e=>{const btn=e.target.closest("[data-open-permissions]");if(btn)openPermissionModal(btn.dataset.openPermissions)});
$("#permissionModalClose").addEventListener("click",closePermissionModal);
$("#permissionModalCancel").addEventListener("click",closePermissionModal);
$("#permissionModal").addEventListener("click",e=>{if(e.target.id==="permissionModal")closePermissionModal()});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#permissionModal").hidden)closePermissionModal()});
$("#permissionSelectAll").addEventListener("change",e=>{document.querySelectorAll("#permissionModalGrid input").forEach(x=>x.checked=e.target.checked);updatePermissionSelectAll()});
$("#permissionModalGrid").addEventListener("change",updatePermissionSelectAll);
$("#permissionModalSave").addEventListener("click",async()=>{
 if(!editingPermissionsUser)return;const btn=$("#permissionModalSave"),status=$("#permissionModalStatus"),id=editingPermissionsUser;
 const permissions=Object.fromEntries([...document.querySelectorAll("[data-modal-permission]")].map(x=>[x.dataset.modalPermission,x.checked]));permissions.users=false;permissions.trash=false;
 btn.disabled=true;status.textContent="در حال ذخیره دسترسی‌ها...";
 try{await adminRequest({action:"permissions",id,permissions});closePermissionModal();$("#userAdminStatus").textContent="✓ دسترسی‌ها ذخیره شدند";await refreshAdminUsers()}catch(err){status.textContent=userFacingError(err,"تغییرات ذخیره نشد. دوباره تلاش کنید.")}finally{btn.disabled=false}
});
let jalaliTarget=null;
const jpMonths=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
function initJalaliPicker(){
 const modal=$("#jalaliPicker"),year=$("#jpYear"),month=$("#jpMonth"),day=$("#jpDay");
 const now=jalaliParts(new Date());
 year.innerHTML=Array.from({length:31},(_,i)=>'<option value="'+(now.year-15+i)+'">'+(now.year-15+i)+'</option>').join("");
 month.innerHTML=jpMonths.map((m,i)=>'<option value="'+(i+1)+'">'+m+'</option>').join("");
 function fillDays(){
  const y=Number(year.value),m=Number(month.value),prev=Number(day.value)||1;
  let max=m<=6?31:m<=11?30:29;
  if(m===12){try{gregorianDate(y+"/12/30");max=30}catch(e){max=29}}
  day.innerHTML=Array.from({length:max},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'</option>').join("");
  day.value=String(Math.min(prev,max));
  $("#jpError").textContent="";
 }
 year.addEventListener("change",fillDays);month.addEventListener("change",fillDays);
 function close(){modal.style.display="none";jalaliTarget=null}
 $("#jpCancel").addEventListener("click",close);
 modal.addEventListener("click",e=>{if(e.target===modal)close()});
 document.addEventListener("click",e=>{
  const input=e.target.closest('input[data-jalali-picker]');
  if(!input)return;
  jalaliTarget=input;
  const parts=faDigits(input.value).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  const y=parts?Number(parts[1]):now.year,m=parts?Number(parts[2]):now.month,d=parts?Number(parts[3]):now.day;
  year.value=String(y);if(!year.value)year.value=String(now.year);
  month.value=String(m);fillDays();day.value=String(Math.min(d,day.options.length));
  $("#jpError").textContent="";modal.style.display="flex";
 });
 $("#jpConfirm").addEventListener("click",()=>{
  if(!jalaliTarget)return;
  const val=year.value+"/"+month.value.padStart(2,"0")+"/"+day.value.padStart(2,"0");
  try{gregorianDate(val);jalaliTarget.value=val;jalaliTarget.dispatchEvent(new Event("change",{bubbles:true}));close()}
  catch(e){$("#jpError").textContent=e.message}
 });
}
document.addEventListener("DOMContentLoaded",async()=>{
const split=$("#scheduleSplit"),divider=$("#scheduleDivider"),tableScroll=$("#scheduleTableScroll"),chartScroll=$("#ganttScroll");
if(split&&divider&&tableScroll&&chartScroll){
 const resize=value=>{const n=Math.max(15,Math.min(85,value));split.style.setProperty("--table-width",n+"%");divider.setAttribute("aria-valuenow",String(Math.round(n)));};
 divider.setAttribute("aria-valuemin","15");divider.setAttribute("aria-valuemax","85");resize(55);
 divider.addEventListener("pointerdown",e=>{divider.setPointerCapture(e.pointerId);e.preventDefault()});
 divider.addEventListener("pointermove",e=>{if(!divider.hasPointerCapture(e.pointerId))return;const b=split.getBoundingClientRect();if(b.width)resize((b.right-e.clientX)/b.width*100)});
 divider.addEventListener("keydown",e=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();resize(e.key==="Home"?15:e.key==="End"?85:Number(divider.getAttribute("aria-valuenow"))+(e.key==="ArrowLeft"?5:-5))});
 tableScroll.addEventListener("scroll",()=>{if(chartScroll.scrollTop!==tableScroll.scrollTop)chartScroll.scrollTop=tableScroll.scrollTop});
 chartScroll.addEventListener("scroll",()=>{if(tableScroll.scrollTop!==chartScroll.scrollTop)tableScroll.scrollTop=chartScroll.scrollTop});
}
const themeToggle=$("#themeToggle");
const syncThemeButton=()=>{const dark=document.documentElement.dataset.theme==="dark";themeToggle.setAttribute("aria-pressed",String(dark));themeToggle.setAttribute("aria-label",dark?"فعال‌سازی حالت روشن":"فعال‌سازی حالت تاریک");themeToggle.title=dark?"حالت روشن":"حالت تاریک"};
themeToggle.addEventListener("click",()=>{const next=document.documentElement.dataset.theme==="dark"?"light":"dark";document.documentElement.dataset.theme=next;try{localStorage.setItem("project-app-theme",next)}catch(e){}syncThemeButton()});
syncThemeButton();
const appLayout=$("#appLayout"),sidebarToggle=$("#sidebarToggle");
const navIcons={
 home:'<path d="m3 10 9-7 9 7v10H6a3 3 0 0 1-3-3z"/><path d="M10 20v-6h4v6"/>',
 center:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
 create:'<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5M12 11v7M8.5 14.5h7"/>',
 charter:'<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',
 schedule:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 8h7M11 12h7M6 16h7"/>',
 tasks:'<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="m8 11 1 1 2-2m2 1h3m-8 5 1 1 2-2m2 1h3"/>',
 approvals:'<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5m-11 6 3 3 5-6"/>',
 publish:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
 list:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h10"/>',
 trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
 users:'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
 logout:'<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5"/>'
};
document.querySelectorAll("#sidebarNav .nav").forEach(btn=>{
 const label=btn.textContent.trim().replace(/^[⌂▣＋▤▥◉⇧☷▢♙↪]\s*/u,"");
 const icon=navIcons[btn.id==="sidebarLogout"?"logout":btn.dataset.page]||navIcons.list;
 btn.textContent="";const i=document.createElement("span");i.className="sidebar-nav-icon";i.setAttribute("aria-hidden","true");
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 for(const [k,value] of Object.entries({viewBox:"0 0 24 24",width:"20",height:"20",fill:"none",stroke:"currentColor","stroke-width":"1.75","stroke-linecap":"round","stroke-linejoin":"round",focusable:"false"}))svg.setAttribute(k,value);
 svg.innerHTML=icon;i.append(svg);
 const t=document.createElement("span");t.className="sidebar-nav-label";t.textContent=label;btn.append(i,t);btn.title=label;btn.setAttribute("aria-label",label);
});
const syncSidebar=()=>{const collapsed=appLayout.classList.contains("sidebar-collapsed");sidebarToggle.setAttribute("aria-expanded",String(!collapsed));sidebarToggle.setAttribute("aria-label",collapsed?"باز کردن منوی کناری":"بستن منوی کناری");sidebarToggle.title=collapsed?"باز کردن منو":"بستن منو"};
try{if(localStorage.getItem("project-app-sidebar")==="collapsed")appLayout.classList.add("sidebar-collapsed")}catch(e){}
sidebarToggle.addEventListener("click",()=>{appLayout.classList.toggle("sidebar-collapsed");try{localStorage.setItem("project-app-sidebar",appLayout.classList.contains("sidebar-collapsed")?"collapsed":"expanded")}catch(e){}syncSidebar()});
syncSidebar();
initJalaliPicker();
document.addEventListener("click",async e=>{
const dashboardCard=e.target.closest("[data-dashboard-filter]");if(dashboardCard){selected=null;dashboardStatusFilter=dashboardCard.dataset.dashboardFilter;if(hasPermission("center"))show("center");return}
const nav=e.target.closest("[data-page],[data-jump]");if(nav){if(!user||!profile?.is_approved||!hasPermission(nav.dataset.page||nav.dataset.jump))return;if((nav.dataset.page||nav.dataset.jump)==="center"){selected=null;dashboardStatusFilter="all";}if(!nav.closest("#projectDetails"))projectNavActive=false;show(nav.dataset.page||nav.dataset.jump);return}
const open=e.target.closest("[data-open]");if(open){if(!hasPermission("center"))return;const id=Number(open.dataset.open);if(!projects.some(p=>Number(p.id)===id))return;selected=id;dashboardStatusFilter="all";show("projectDetailPage");const details=$("#projectDetails");if(details){details.scrollIntoView({behavior:"smooth",block:"start"});details.setAttribute("tabindex","-1");details.focus({preventScroll:true});}return}
const dec=e.target.closest("[data-decision]");if(dec&&canDecide()){const approve=dec.dataset.decision==="approved";if(!confirm(approve?"پروژه تأیید شود؟":"پروژه رد و به ایجادکننده برگردانده شود؟"))return;dec.disabled=true;try{await action(async()=>{const result=await run(sb.rpc("pm_decide_assigned_project",{p_project_id:Number(dec.dataset.id),p_approve:approve}));if(result!==(approve?"approved":"rejected"))throw Error("نتیجه تأیید ثبت نشد");},approve?"پروژه تأیید شد و آماده انتشار است.":"پروژه رد شد.");}finally{dec.disabled=false}return;}
});
$("#newUserForm").addEventListener("submit",async e=>{e.preventDefault();const msg=$("#userAdminStatus");msg.textContent="در حال ایجاد کاربر...";try{const v=Object.fromEntries(new FormData(e.target));v.full_name=validDisplayName(v.full_name);if(!v.full_name)throw new Error("نام کاربر را جدا از ایمیل وارد کنید.");await adminRequest({action:"create",...v});e.target.reset();msg.textContent="✓ کاربر با موفقیت ایجاد شد";await refreshAdminUsers()}catch(err){msg.textContent=userFacingError(err)}});
document.addEventListener("click",async e=>{const btn=e.target.closest("[data-save-user]");if(!btn)return;const id=btn.dataset.saveUser;const msg=$("#userAdminStatus");try{await adminRequest({action:"update",id,role:document.querySelector('[data-user-role="'+id+'"]').value,is_approved:document.querySelector('[data-user-approved="'+id+'"]').checked});msg.textContent="✓ دسترسی کاربر ذخیره شد";await refreshAdminUsers()}catch(err){msg.textContent=userFacingError(err)}});
document.addEventListener("click",async e=>{
 const archive=e.target.closest("[data-archive-project]"),restore=e.target.closest("[data-restore-project]");
 if(!archive&&!restore)return;
 if(!canApprove()){fail(Error("فقط مدیر سامانه مجاز است"));return}
 const id=Number(archive?archive.dataset.archiveProject:restore.dataset.restoreProject);
 const p=(archive?projects:archivedProjects).find(x=>x.id===id);
 if(!p||!confirm((archive?"حذف پروژه «":"بازیابی پروژه «")+p.name+"»؟"))return;
 try{
  const {data:{session}}=await sb.auth.getSession();
  if(!session?.access_token)throw Error("ابتدا وارد شوید");
  const response=await fetch("https://xgrtcsudpqcznhlkberz.supabase.co/functions/v1/project-archive",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token,apikey:"sb_publishable_kyEmcxiKYeNFgnPTBqnjqw_BxrCP7hu"},body:JSON.stringify({action:archive?"archive":"restore",project_id:id})});
  const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||"عملیات ناموفق بود");
  await load();alert(archive?"پروژه به بخش حذف‌شده‌ها منتقل شد":"پروژه بازیابی شد");
 }catch(err){fail(err)}
});
$("#selectedProject").addEventListener("change",e=>{selected=e.target.value?Number(e.target.value):null;show("center")});const ownerInput=$("#ownerSearch"),ownerSuggestions=$("#ownerSuggestions");function updateOwnerSuggestions(){const query=ownerInput.value.trim().toLocaleLowerCase("fa");const owners=[...new Set(projects.map(p=>String(p.sponsor||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"fa")).filter(name=>name.toLocaleLowerCase("fa").includes(query));ownerSuggestions.innerHTML='<button type="button" data-owner-option="">همه متولی‌ها (حذف فیلتر)</button>'+owners.map(name=>'<button type="button" data-owner-option="'+safe(name)+'">'+safe(name)+'</button>').join("");ownerSuggestions.hidden=false;ownerInput.setAttribute("aria-expanded","true");}ownerInput.addEventListener("focus",updateOwnerSuggestions);ownerInput.addEventListener("click",updateOwnerSuggestions);ownerInput.addEventListener("input",()=>{updateOwnerSuggestions();render();});ownerSuggestions.addEventListener("click",e=>{const button=e.target.closest("[data-owner-option]");if(!button)return;ownerInput.value=button.dataset.ownerOption;ownerSuggestions.hidden=true;ownerInput.setAttribute("aria-expanded","false");render();});document.addEventListener("click",e=>{if(!e.target.closest(".owner-filter")){ownerSuggestions.hidden=true;ownerInput.setAttribute("aria-expanded","false");}});ownerInput.addEventListener("keydown",e=>{if(e.key==="Escape"){ownerSuggestions.hidden=true;ownerInput.setAttribute("aria-expanded","false");}});
function setAuthView(view){for(const [name,id] of Object.entries({login:"authLoginView",forgot:"authForgotView",reset:"authResetView",register:"authRegisterView"})){const panel=$("#"+id);if(panel)panel.hidden=name!==view;}$("#authScreen").hidden=false;document.querySelector("header").style.visibility="hidden";document.querySelector(".layout").style.visibility="hidden";window.scrollTo(0,0)}
function showRecovery(){recoveryMode=true;setAuthView("reset");$("#recoveryStatus").textContent=""}
const recoveryLink=location.hash.includes("type=recovery")||new URLSearchParams(location.search).get("type")==="recovery"||location.hash.includes("access_token=")&&location.hash.includes("recovery");
if(recoveryLink)showRecovery();
$("#forgotToggle").addEventListener("click",()=>setAuthView("forgot"));
const registrationDomain="@users.nipro.invalid";
const usernamePattern=/^[a-z0-9][a-z0-9._-]{2,31}$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const authEmail=identifier=>{const value=identifier.trim();return value.includes("@")?value:value.toLowerCase()+registrationDomain};
$("#registerToggle")?.addEventListener("click",()=>{$("#registerStatus").textContent="";setAuthView("register");$("#registrationForm").elements.full_name.focus()});
$("#registrationForm")?.addEventListener("submit",async e=>{
 e.preventDefault();
 const form=e.target,status=$("#registerStatus"),button=form.querySelector('button[type="submit"]');
 if(button.disabled)return;
 const fullName=form.elements.full_name.value.trim(),identifier=form.elements.identifier.value.trim(),password=form.elements.password.value,repeat=form.elements.confirmPassword.value;
 const emailMode=identifier.includes("@");
 if(!fullName||fullName.length>80){status.textContent="نام و نام خانوادگی معتبر وارد کنید.";return}
 if(emailMode?(!emailPattern.test(identifier)||identifier.toLowerCase().endsWith(registrationDomain)):!usernamePattern.test(identifier.toLowerCase())){status.textContent="ایمیل معتبر یا نام کاربری ۳ تا ۳۲ کاراکتری با حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط وارد کنید.";return}
 if(password.length<8||new TextEncoder().encode(password).length>72){status.textContent="رمز عبور باید حداقل ۸ کاراکتر و حداکثر ۷۲ بایت باشد.";return}
 if(password!==repeat){status.textContent="رمز عبور و تکرار آن یکسان نیستند.";return}
 button.disabled=true;status.textContent="در حال ثبت درخواست عضویت...";
 try {
  if(emailMode){
   const registrationClient=window.supabase.createClient(NIPRO_SUPABASE_URL,NIPRO_SUPABASE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:"nipro-registration"}});
   const {data,error}=await registrationClient.auth.signUp({email:identifier,password,options:{data:{full_name:fullName},emailRedirectTo:location.origin+location.pathname}});
   if(error)throw error;
   if(data?.session)await registrationClient.auth.signOut({scope:"local"}).catch(()=>{});
  }else{
   const registrationAnonKey="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhncnRjc3VkcHFjem5obGtiZXJ6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3MTQ0MzgsImV4cCI6MjExMDI5MDQzOH0.bkXAMDzzS4dv75YzOjMmmbFpBqZi2QQXfiKBHMR7qNA";
   const response=await fetch(NIPRO_SUPABASE_URL+"/functions/v1/register-username",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+registrationAnonKey,"apikey":registrationAnonKey},body:JSON.stringify({username:identifier.toLowerCase(),full_name:fullName,password})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||result.ok!==true)throw Object.assign(new Error("Registration failed"),{status:response.status,code:result.error});
  }
  form.reset();
  status.textContent=emailMode?"اگر ثبت‌نام با این ایمیل امکان‌پذیر باشد، درخواست عضویت ثبت می‌شود. در صورت دریافت ایمیل تأیید، آن را تأیید کنید. ورود پس از تأیید مدیر سامانه امکان‌پذیر است.":"درخواست عضویت ارسال شد. پس از تأیید مدیر سامانه با نام کاربری و رمز عبور وارد شوید.";
 }catch(err){
  if(err?.code==="signup_disabled")status.textContent="ثبت‌نام با ایمیل در حال حاضر غیرفعال است. از نام کاربری استفاده کنید یا با مدیر سامانه تماس بگیرید.";
  else if(err?.status===429)status.textContent="تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.";
  else if(err?.code==="weak_password")status.textContent="رمز عبور قوی‌تری انتخاب کنید.";
  else status.textContent="ثبت درخواست انجام نشد. اطلاعات را بررسی کنید و دوباره تلاش کنید.";
 }finally{button.disabled=false}
});
document.querySelectorAll("[data-auth-back]").forEach(x=>x.addEventListener("click",()=>setAuthView("login")));
$("#resetCancel").addEventListener("click",async()=>{recoveryMode=false;await sb.auth.signOut();user=null;profile=null;history.replaceState(null,"",location.pathname);setAuthView("login");render()});
$("#forgotPasswordForm").addEventListener("submit",async e=>{
 e.preventDefault();const status=$("#forgotPasswordStatus");status.textContent="در حال ارسال...";
 try{const email=e.target.elements.email.value.trim();if(email.toLowerCase().endsWith(registrationDomain)){status.textContent="برای بازیابی رمز حساب بدون ایمیل با مدیر سامانه تماس بگیرید.";return}const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname+"?auth=recovery"});if(error)throw error;status.textContent="اگر ایمیل در سامانه ثبت شده باشد، لینک بازیابی ارسال می‌شود. پوشه Spam را هم بررسی کنید."}catch(err){status.textContent=userFacingError(err)}
});
$("#recoveryForm").addEventListener("submit",async e=>{
 e.preventDefault();const status=$("#recoveryStatus"),button=e.target.querySelector('button[type="submit"]');
 const p=e.target.elements.newPassword.value,confirm=e.target.elements.confirmPassword.value;
 if(p!==confirm){status.textContent="رمزها یکسان نیستند.";return}
 if(p.length<8){status.textContent="رمز باید حداقل ۸ کاراکتر باشد.";return}
 status.textContent="در حال ذخیره رمز...";button.disabled=true;
 try{const {data:{session},error:sessionError}=await sb.auth.getSession();if(sessionError)throw sessionError;if(!session)throw Error("لینک بازیابی معتبر نیست یا منقضی شده. لینک جدید دریافت کنید.");
 const {error}=await sb.auth.updateUser({password:p});if(error)throw error;
 e.target.reset();recoveryMode=false;await sb.auth.signOut();user=null;profile=null;history.replaceState(null,"",location.pathname);setAuthView("login");$("#authMessage").textContent="رمز جدید ثبت شد. حالا با رمز جدید وارد شوید.";render();
 }catch(err){status.textContent=userFacingError(err)}finally{button.disabled=false}
});
$("#loginForm").addEventListener("submit",async e=>{e.preventDefault();const f=e.target,msg=$("#authMessage"),button=f.querySelector('button[type="submit"]');if(button.disabled)return;msg.textContent="در حال بررسی اطلاعات ورود...";button.disabled=true;try{const {data,error}=await sb.auth.signInWithPassword({email:authEmail(f.elements.username.value),password:f.elements.password.value});if(error)throw error;user=data.user;visitOwner="";visitAt=null;await load();if(!profile?.is_approved){msg.textContent="حساب شما هنوز توسط مدیر تأیید نشده است.";return}msg.textContent="";f.reset();show("home","replace")}catch(err){fail(err)}finally{button.disabled=false}});
$("#headerLogout").addEventListener("click",()=>action(async()=>{await run(sb.auth.signOut());user=null;selected=null;history.replaceState(null,"",location.href);show("home","none")}));$("#headerLogin").addEventListener("click",()=>setAuthView("login"));

for(const id of ["publishProjectSelect"]){document.getElementById(id)?.addEventListener("change",e=>{selected=e.target.value?Number(e.target.value):null;render()});}
$("#refreshTaskInbox").addEventListener("click",async e=>{const b=e.currentTarget;b.disabled=true;b.textContent="در حال به‌روزرسانی...";$("#tasksStatus").textContent="در حال دریافت اطلاعات...";try{const ok=await refreshInbox();if(ok)$("#tasksStatus").textContent="✓ کارتابل به‌روزرسانی شد: "+new Date().toLocaleTimeString("fa-IR");}catch(err){$("#tasksStatus").textContent=userFacingError(err,"دریافت کارتابل انجام نشد.");}finally{b.disabled=false;b.textContent="به‌روزرسانی";}});
document.addEventListener("keydown",e=>{const row=e.target.closest("#centerProjectRows tr[data-open]");if(row&&e.target===row&&(e.key==="Enter"||e.key===" ")){e.preventDefault();row.click();}});
document.addEventListener("submit",async e=>{const form=e.target.closest("[data-inbox-progress]");if(!form)return;e.preventDefault();if(progressSaving)return;progressSaving=true;const button=form.querySelector("button[type=submit]");if(button)button.disabled=true;try{await action(async()=>{
 const item=inbox.find(t=>String(t.id)===form.dataset.inboxProgress&&t.kind===form.dataset.kind);
 if(!item||!hasPermission("tasks")||item.workflow_status!=="published")throw Error("مجوز ثبت پیشرفت ندارید");
 const value=Number(form.elements.progress.value);if(!Number.isInteger(value)||value<0||value>100)throw Error("درصد باید بین صفر و صد باشد");
 const saved=await run(sb.rpc("pm_set_my_progress",{item_kind:item.kind,item_id:item.id,new_progress:value}));if(saved!==true)throw Error("پیشرفت ذخیره نشد");
 }, "پیشرفت ذخیره شد");}finally{progressSaving=false;if(button)button.disabled=false;}});
const createForm=$("#projectForm");function syncCreateCharter(){for(const [dest,source] of [["charter_name","name"],["charter_start","startDate"],["charter_end","endDate"],["charter_owner","owner"]])if(createForm.elements[dest])createForm.elements[dest].value=createForm.elements[source]?.value||"";}createForm.addEventListener("input",syncCreateCharter);createForm.addEventListener("change",syncCreateCharter);let projectCreationInProgress=false;$("#projectForm").addEventListener("submit",async e=>{e.preventDefault();if(projectCreationInProgress||!confirm("پروژه به صورت پیش‌نویس ذخیره شود؟"))return;projectCreationInProgress=true;const submitButton=e.currentTarget.querySelector('button[type="submit"],button:not([type])');if(submitButton)submitButton.disabled=true;try{await action(async()=>{if(!canCreateProjects()||!hasPermission("create"))throw Error("دسترسی ایجاد پروژه ندارید");const form=$("#projectForm");const v=Object.fromEntries(new FormData(form));v.name=String(v.name||"").trim();const manager=managerDirectory.find(x=>x.id===v.manager_user_id);if(!v.name||!manager)throw Error("نام پروژه و انتخاب مدیر از فهرست کاربران الزامی هستند");v.manager=manager.full_name;for(const key of ["startDate","endDate"]){const field=form.querySelector(`input[name="${key}"]`);try{v[key]=gregorianDate(field.value)}catch(err){throw Error((key==="startDate"?"تاریخ شروع: ":"تاریخ پایان: ")+err.message)}}if(v.endDate<v.startDate)throw Error("تاریخ پایان نامعتبر است");const created=await run(sb.from("projects").insert({name:v.name,manager:v.manager,manager_user_id:manager.id,sponsor:v.owner,approver:v.manager,objective:v.description||"",department:null,description:v.description,start_date:v.startDate,end_date:v.endDate,workflow_status:"draft"}).select("id").single());e.target.reset();await load();selected=created.id;show(hasPermission("center")?"projectDetailPage":"home")},"پروژه به صورت پیش‌نویس ذخیره شد.");}finally{projectCreationInProgress=false;if(submitButton)submitButton.disabled=false;}});
async function saveCharter(e){if(e)e.preventDefault();if(!confirm("آیا از ذخیره تغییرات منشور اطمینان دارید؟"))return;const notice=$("#charterStatus");notice.textContent="در حال ذخیره منشور...";try{const p=current();if(!p)throw Error("پروژه انتخاب نشده است");if(!canEditProject(p)||!hasPermission("charter")||(!editable(p)&&!canApprove()))throw Error("برای ویرایش این پروژه دسترسی ندارید");const v=Object.fromEntries(new FormData($("#charterForm")));if(v.manager_user_id){const manager=managerDirectory.find(x=>x.id===v.manager_user_id);if(manager){v.manager=manager.full_name;v.approver=manager.full_name;}else if(v.manager_user_id!==p.manager_user_id)throw Error("مدیر معتبر انتخاب نشده است");else delete v.manager_user_id;}else delete v.manager_user_id;if(!String(v.name||"").trim())throw Error("نام پروژه الزامی است");v.start_date=gregorianDate(v.start_date);v.end_date=gregorianDate(v.end_date);if(v.end_date<v.start_date)throw Error("تاریخ پایان نامعتبر است");v.estimated_budget=v.estimated_budget===""?null:Number(v.estimated_budget);if(v.estimated_budget!==null&&(!Number.isFinite(v.estimated_budget)||v.estimated_budget<0))throw Error("بودجه نامعتبر است");v.charter_updated_at=new Date().toISOString();const saved=await run(sb.from("projects").update(v).eq("id",p.id).select("id"));if(!saved?.length)throw Error("تغییرات ذخیره نشد.");notice.textContent="✓ منشور ذخیره شد.";notifyResult("منشور ذخیره شد.");await load()}catch(err){notice.textContent=userFacingError(err,"منشور ذخیره نشد. دوباره تلاش کنید.");fail(err)}}
$("#editProjectButton").addEventListener("click",()=>{if(!allowToolbarSave(current()))return;if(!$("#charter").classList.contains("active"))show("charter");const box=$("#projectEditFields");box.hidden=false;box.scrollIntoView({behavior:"smooth",block:"start"});box.querySelector("input").focus({preventScroll:true});});$("#charterForm").addEventListener("submit",saveCharter);
$("#charterPrint").addEventListener("click",()=>window.print());

$("#ganttToggleForm").addEventListener("click",()=>{$("#ganttEditor").hidden=!$("#ganttEditor").hidden;if(!$("#ganttEditor").hidden)$("#ganttEditor").scrollIntoView({behavior:"smooth",block:"nearest"})});
$("#ganttCloseForm").addEventListener("click",()=>$("#ganttEditor").hidden=true);
$("#ganttScale").addEventListener("change",e=>{ganttScale=e.target.value;renderGantt(ganttCurrentItems)});
$("#ganttToday").addEventListener("click",()=>{const scroller=$("#ganttScroll"),line=$("#gantt .gantt-today-line");if(line){const x=line.getBoundingClientRect().left-scroller.getBoundingClientRect().left+scroller.scrollLeft;scroller.scrollTo({left:Math.max(0,x-scroller.clientWidth/2),behavior:"smooth"})}});
$("#gantt").addEventListener("click",e=>{const btn=e.target.closest("[data-gantt-index]");if(!btn)return;const x=$("#gantt")._sortedItems?.[Number(btn.dataset.ganttIndex)];if(!x)return;const s=ganttUtcDay(x.start_date),en=ganttUtcDay(x.end_date),today=ganttUtcDay(tehranDateISO());$("#ganttDetail").hidden=false;$("#ganttDetail").innerHTML='<h4>'+safe(x.title)+'</h4><p>شروع: '+safe(displayDate(x.start_date))+' | پایان: '+safe(displayDate(x.end_date))+'</p><p>مدت برنامه‌ریزی‌شده: '+(en-s+1).toLocaleString("fa-IR")+' روز</p><p>پیش‌نیاز: '+safe(predecessorOf(x)?.title||"ندارد")+'</p><p>پیشرفت واقعی: '+phasePercent(x)+'</p><p>وضعیت زمانی: '+(en<today?"تاریخ پایان گذشته":s>today?"هنوز شروع نشده":"در بازه برنامه‌ریزی‌شده")+'</p>';});
const scheduleForm=$("#scheduleActivityForm");
function openScheduleMenu(rowEl,event){
 if(!canChangeSchedule(current()))return;
 if(scheduleMenuRow===rowEl&&!scheduleMenu.hidden){closeScheduleMenu();return;}
 const row=orderedActivities(projectActivities(current())).find(x=>String(x.id)===rowEl.dataset.scheduleRow);if(!row)return;
 closeScheduleMenu();scheduleMenuRow=rowEl;rowEl.setAttribute("aria-expanded","true");
 const id=safe(row.id);
 scheduleMenu.innerHTML='<div class="schedule-menu-heading"><span>عملیات فعالیت</span><strong>'+safe(row.wbs)+' · '+safe(row.title)+'</strong></div>'+
 '<button type="button" data-add-after="'+id+'"><span aria-hidden="true">＋</span> افزودن فعالیت بعد از این ردیف</button>'+
 '<button type="button" data-add-child="'+id+'"><span aria-hidden="true">↳</span> افزودن زیر فعالیت</button>'+
 '<button type="button" data-edit-schedule="'+id+'"><span aria-hidden="true">✎</span> ویرایش فعالیت</button>'+
 '<button type="button" class="schedule-menu-delete" data-delete-schedule="'+id+'" '+(row.hasChildren?'disabled title="ابتدا زیر فعالیت‌ها را حذف کنید"':'')+'><span aria-hidden="true">×</span> حذف فعالیت</button>'+
 (row.hasChildren?'<small class="schedule-menu-note">برای حذف، ابتدا زیر فعالیت‌ها را حذف کنید.</small>':'');
 scheduleMenu.hidden=false;const rect=rowEl.getBoundingClientRect(),width=scheduleMenu.offsetWidth,height=scheduleMenu.offsetHeight;
 const pointer=event?.type==="click"&&event.detail>0;
 const x=pointer?event.clientX:rect.right-12,y=pointer?event.clientY:rect.bottom;
 scheduleMenu.style.left=Math.max(8,Math.min(x-width+12,window.innerWidth-width-8))+"px";
 scheduleMenu.style.top=Math.max(8,Math.min(y+6,window.innerHeight-height-8))+"px";
 scheduleMenu.querySelector("button")?.focus({preventScroll:true});
}
document.addEventListener("click",e=>{
 if(scheduleMenu.contains(e.target))return;
 const row=e.target.closest("#scheduleActivityRows tr[data-schedule-row]");
 if(row){openScheduleMenu(row,e);return;}closeScheduleMenu();
});
document.addEventListener("keydown",e=>{
 if(e.key==="Escape"&&!scheduleMenu.hidden){e.preventDefault();closeScheduleMenu(true);return;}
 const row=e.target.closest("#scheduleActivityRows tr[data-schedule-row]");
 if(row&&e.target===row&&(e.key==="Enter"||e.key===" ")){e.preventDefault();openScheduleMenu(row,e);return;}
 if(!scheduleMenu.hidden&&scheduleMenu.contains(e.target)&&["ArrowDown","ArrowUp","Home","End"].includes(e.key)){
  e.preventDefault();const buttons=[...scheduleMenu.querySelectorAll("button:not(:disabled)")],i=buttons.indexOf(document.activeElement);
  buttons[e.key==="Home"?0:e.key==="End"?buttons.length-1:(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
 }
});
document.addEventListener("scroll",e=>{if(!scheduleMenu.hidden&&!scheduleMenu.contains(e.target))closeScheduleMenu();},true);
window.addEventListener("resize",()=>closeScheduleMenu());
document.addEventListener("focusin",e=>{if(!scheduleMenu.hidden&&!scheduleMenu.contains(e.target)&&!scheduleMenuRow?.contains(e.target))closeScheduleMenu();});
function openScheduleEditor(row=null,mode="append",anchor=null){
 if(!canChangeSchedule(current()))return;
 if(mode==="child"&&anchor&&(anchor.predecessor_id||projectActivities(current()).some(x=>String(x.predecessor_id)===String(anchor.id))))return notifyResult("ابتدا وابستگی‌های این فعالیت را حذف کنید.",true);
 scheduleForm.reset();scheduleInsert={mode,anchor:anchor?.id??null};const f=scheduleForm.elements;f.phase_id.value=row?.id??"";f.progress.readOnly=isSummary(row);f.progress.step=f.progress.readOnly?"any":"1";f.start.disabled=isSummary(row);f.end.disabled=isSummary(row);if(anchor){f.start.value=displayDate(anchor.start_date);f.end.value=displayDate(anchor.end_date);}
 if(row){f.title.value=row.title||"";f.start.value=displayDate(row.start_date);f.end.value=displayDate(row.end_date);for(const key of ["weight","approver"])f[key].value=row[key]??"";f.progress.value=isSummary(row)?(phaseResult(row)?.actual_progress??""):(row.progress??0);if(row.assigned_user_id&&!Array.from(f.assigned_user_id.options).some(o=>o.value===row.assigned_user_id))f.assigned_user_id.add(new Option("مسئول قبلی (غیرفعال)",row.assigned_user_id));f.assigned_user_id.value=row.assigned_user_id??"";}
 const choice=f.predecessor_id;if(choice){choice.disabled=isSummary(row);choice.innerHTML='<option value="">بدون پیش‌نیاز</option>'+orderedActivities(projectActivities(current())).filter(x=>!isSummary(x)&&(!row||!hasDependencyOn(x,row.id))&&!(mode==="child"&&String(x.id)===String(anchor?.id))).map(x=>'<option value="'+safe(x.id)+'">'+safe(x.wbs+" — "+x.title)+'</option>').join("");choice.value=row?.predecessor_id??"";if(choice.value)f.start.disabled=true;}
 $("#scheduleEditStatus").textContent=(row?"در حال ویرایش: "+row.title:mode==="child"?"زیر فعالیتِ: "+anchor.title:mode==="after"?"فعالیت جدید بعد از: "+anchor.title:"فعالیت جدید")+(isSummary(row)?" — تاریخ‌ها و پیشرفت والد خودکار محاسبه می‌شوند.":"")+(directoryError?" — دریافت فهرست کاربران ناموفق بود.":"");
 updateSchedulePercentages();$("#scheduleEditorPanel").hidden=false;scheduleForm.scrollIntoView({behavior:"smooth",block:"start"});f.title.focus({preventScroll:true});
}
$("#scheduleAddActivity").addEventListener("click",()=>openScheduleEditor());
$("#scheduleClearForm").addEventListener("click",()=>openScheduleEditor());
$("#scheduleCancelForm").addEventListener("click",()=>{scheduleForm.reset();$("#scheduleEditorPanel").hidden=true;});
document.addEventListener("click",e=>{
 const button=e.target.closest("[data-edit-schedule],[data-delete-schedule],[data-add-after],[data-add-child]");if(!button||!canChangeSchedule(current()))return;
 const row=phases.find(x=>String(x.id)===(button.dataset.editSchedule||button.dataset.deleteSchedule||button.dataset.addAfter||button.dataset.addChild)&&String(x.project_id)===String(selected));if(!row)return;
 closeScheduleMenu(true);
 if(button.dataset.editSchedule){openScheduleEditor(row);return;}
 if(button.dataset.addAfter){openScheduleEditor(null,"after",row);return;}
 if(button.dataset.addChild){openScheduleEditor(null,"child",row);return;}
 if(phases.some(x=>phaseParent(x)===String(row.id))){fail(Error("ابتدا زیر فعالیت‌ها را حذف کنید"));return;}if(projectActivities(current()).some(x=>String(x.predecessor_id)===String(row.id))){fail(Error("ابتدا وابستگی فعالیت‌های بعدی را حذف کنید"));return;}
 if(!confirm("فعالیت «"+row.title+"» حذف شود؟ این فعالیت از گانت و کارتابل مسئول نیز حذف خواهد شد."))return;
 action(async()=>{const removed=await run(sb.from("project_phases").delete().eq("id",row.id).eq("project_id",row.project_id).select("id"));if(removed?.length!==1)throw Error("حذف فعالیت مجاز نبود");scheduleForm.reset();$("#scheduleEditorPanel").hidden=true;});
});
scheduleForm.addEventListener("input",updateSchedulePercentages);scheduleForm.addEventListener("change",e=>{if(e.target.name==="predecessor_id")syncPredecessorDates(scheduleForm.elements);updateSchedulePercentages()});
scheduleForm.addEventListener("submit",async e=>{e.preventDefault();if(scheduleSaving||!confirm("آیا از ذخیره فعالیت اطمینان دارید؟"))return;scheduleSaving=true;try{await action(async()=>{
 const p=current();if(!canChangeSchedule(p))throw Error("مجوز ثبت یا ویرایش فعالیت ندارید");
 const v=Object.fromEntries(new FormData(scheduleForm));
 const row=v.phase_id?phases.find(x=>String(x.id)===v.phase_id&&String(x.project_id)===String(p.id)):null;if(v.phase_id&&!row)throw Error("فعالیت پیدا نشد");
 const summary=isSummary(row),f=scheduleForm.elements,start=summary?row.start_date:gregorianDate(f.start.value),end=summary?row.end_date:gregorianDate(f.end.value);if(end<start)throw Error("تاریخ پایان نمی‌تواند قبل از شروع باشد");
 const data={title:v.title.trim(),approver:v.approver||null};if(!summary){data.start_date=start;data.end_date=end;data.progress=Number(v.progress||0);if(f.predecessor_id)data.predecessor_id=f.predecessor_id.value||null;}
 if(!directoryError)data.assigned_user_id=v.assigned_user_id||null;else if(!row)throw Error("فهرست کاربران در دسترس نیست؛ صفحه را به‌روزرسانی کنید.");
 if(!data.title)throw Error("شرح فعالیت الزامی است");if(!summary&&(!Number.isInteger(data.progress)||data.progress<0||data.progress>100))throw Error("تحقق باید عدد صحیح بین صفر تا صد باشد");
 data.weight=v.weight===""?null:Number(v.weight);if(data.weight!==null&&(!Number.isFinite(data.weight)||data.weight<0||data.weight>100))throw Error("وزن باید بین صفر تا صد باشد");data.planned=plannedProgress(start,end);if(!summary)data.actual=actualProgress(data.progress);
 const items=projectActivities(p),mode=scheduleInsert.mode,anchor=items.find(x=>String(x.id)===String(scheduleInsert.anchor));if(!row&&mode!=="append"&&!anchor)throw Error("ردیف مرجع دیگر وجود ندارد");
 const saved=row?await run(sb.from("project_phases").update(data).eq("id",row.id).eq("project_id",p.id).select("id")):await run(sb.from("project_phases").insert({...data,project_id:p.id,...activityInsertPosition(items,mode,anchor)}).select("id"));
 if(saved?.length!==1)throw Error("فعالیت ذخیره نشد؛ دسترسی را بررسی کنید.");
 scheduleForm.reset();$("#scheduleEditorPanel").hidden=true;$("#scheduleEditStatus").textContent="فعالیت ذخیره شد";
},"فعالیت ذخیره شد");}finally{scheduleSaving=false;}});
["publishScheduleButton","publishApprovalsButton"].forEach(id=>document.getElementById(id)?.addEventListener("click",()=>{if(!canPublish())return alert("مجوز انتشار ندارید");alert("انتشار این بخش فعلاً در دسترس نیست.")}));$("#publishProject").addEventListener("click",e=>publishSavedProject(current(),e.currentTarget));
setInterval(refreshTaskNotifications,15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshTaskNotifications()});window.addEventListener("focus",refreshTaskNotifications);setInterval(refreshApprovalNotifications,15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshApprovalNotifications()});window.addEventListener("focus",refreshApprovalNotifications);setInterval(refreshMembershipNotifications,15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshMembershipNotifications()});window.addEventListener("focus",refreshMembershipNotifications);
let authInitialized=false;
const finishAuthBoot=()=>{const boot=$("#authBoot");if(boot)boot.hidden=true;authInitialized=true};
const banner=new Image();banner.onload=()=>document.querySelector(".auth-backdrop")?.classList.add("image-ready");banner.src="home-banner.png";try{const {data,error}=await sb.auth.getUser();if(error&&/invalid.*token|session.*missing/i.test(error.message||""))await sb.auth.signOut();user=data?.user||null;if(recoveryMode||new URLSearchParams(location.search).get("auth")==="recovery"){showRecovery();return}await load()}catch(e){user=null;profile=null;try{render()}catch(renderError){console.error("Startup render failed",renderError);const screen=$("#authScreen");if(screen)screen.hidden=false;const layout=$(".layout"),header=$("header");if(layout)layout.style.visibility="hidden";if(header)header.style.visibility="hidden"}fail(e)}finally{finishAuthBoot()}
sb.auth.onAuthStateChange((event,session)=>{user=session?.user||null;if(event==="PASSWORD_RECOVERY"||new URLSearchParams(location.search).get("auth")==="recovery"){showRecovery();return}if(recoveryMode||!authInitialized)return;setTimeout(()=>load().catch(fail),0)});
});
})();