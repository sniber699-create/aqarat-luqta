import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveSiteUrlForSupabaseProject } from "../shared/site-url.ts";
import { resolveListingEditScope } from "./listing-edit-access.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async(req)=>{
 const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return respond({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service)throw new Error("إعدادات الخدمة الخلفية غير مكتملة.");
  const authHeader=req.headers.get("Authorization")||"";
  if(!authHeader.startsWith("Bearer "))return respond({error:"يلزم تسجيل الدخول."},401);
  const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError}=await caller.auth.getUser();
  if(authError||!authData.user)return respond({error:"جلسة الدخول غير صالحة."},401);
  const user=authData.user,admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const safeSiteUrl=():string|null=>resolveSiteUrlForSupabaseProject(url);
  const safeOfficeAssetUrl=(value:unknown,officeId:string):string|null=>{
   if(value===null||value===undefined||value==="")return null;
   const raw=String(value);let parsed:URL;try{parsed=new URL(raw)}catch{throw new Error("رابط شعار أو غلاف المكتب غير صالح.");}
   const projectOrigin=new URL(url).origin,officeAssetPrefix=`/storage/v1/object/public/office-assets/${officeId}/`;
   const filename=parsed.pathname.startsWith(officeAssetPrefix)?parsed.pathname.slice(officeAssetPrefix.length):"";
   if(parsed.protocol!=="https:"||parsed.origin!==projectOrigin||parsed.search||parsed.hash||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/i.test(filename))throw new Error("يجب أن تكون صور المكتب مرفوعة ضمن مجلد هذا المكتب فقط وباسم ملف صالح.");
   return parsed.toString();
  };
  const body=await req.json().catch(()=>({})),action=String(body.action||"");

  const draftImagePath=(value:unknown):string|null=>{
    if(typeof value!=="string"||!value.startsWith("draft:"))return null;
    const path=value.slice(6),parts=path.split("/");
    if(parts.length!==2||parts.some(part=>!part||part==="."||part===".."||!/^[A-Za-z0-9._-]+$/.test(part)))return null;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parts[0]))return null;
    return path;
  };
  const propertyImagePaths=(images:unknown):string[]=>{
    if(!Array.isArray(images))return [];
    const origin=new URL(url).origin,prefix="/storage/v1/object/public/property-images/",paths=new Set<string>();
    for(const item of images){
      if(typeof item!=="string")continue;
      try{
        const parsed=new URL(item);
        if(parsed.origin!==origin||!parsed.pathname.startsWith(prefix))continue;
        const segments=parsed.pathname.slice(prefix.length).split("/").map(part=>decodeURIComponent(part));
        if(segments.length!==2||segments.some(part=>!part||part==="."||part===".."||!/^[A-Za-z0-9._-]+$/.test(part)))continue;
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segments[0]))continue;
        paths.add(segments.join("/"));
      }catch{}
    }
    return [...paths];
  };
  const cleanupListingImages=async(images:unknown)=>{
    if(!Array.isArray(images))return {ok:true,count:0};
    const candidates=[...new Set(images.filter((item):item is string=>typeof item==="string"))];
    const publicRemovable:string[]=[],draftRemovable:string[]=[];
    for(const image of candidates){
      const draftPath=draftImagePath(image),publicPath=propertyImagePaths([image])[0];
      const path=draftPath||publicPath;
      if(!path)continue;
      const {data:references,error:referenceError}=await admin.from("listings").select("id").contains("images",[image]).limit(1);
      if(referenceError){console.error("Property image reference check failed:",referenceError.message);return {ok:false,count:0};}
      if(!references?.length)(draftPath?draftRemovable:publicRemovable).push(path);
    }
    let removed=0;
    if(draftRemovable.length){
      const {error}=await admin.storage.from("property-images-draft").remove(draftRemovable);
      if(error){console.error("Draft property image cleanup failed:",error.message);return {ok:false,count:draftRemovable.length};}
      removed+=draftRemovable.length;
    }
    if(publicRemovable.length){
      const {error}=await admin.storage.from("property-images").remove(publicRemovable);
      if(error){console.error("Public property image cleanup failed:",error.message);return {ok:false,count:publicRemovable.length};}
      removed+=publicRemovable.length;
    }
    return {ok:true,count:removed};
  };
  const privatizeListingImages=async(images:unknown)=>{
    const current=Array.isArray(images)?images.filter((v):v is string=>typeof v==="string"):[];
    const next:string[]=[],copied:string[]=[],publicSources:{image:string,path:string}[]=[];
    try{
      for(const image of current){
        if(image.startsWith("draft:")){
          const path=draftImagePath(image);if(!path)throw new Error("مسار صورة مؤقتة غير صالح.");next.push(image);continue;
        }
        const path=propertyImagePaths([image])[0];if(!path)throw new Error("إحدى الصور القديمة ليست ضمن مخزن الصور المعروف؛ أوقفنا التعديل لحماية خصوصيتها.");
        const slash=path.lastIndexOf("/"),folder=path.slice(0,slash),name=path.slice(slash+1);
        const {data:found,error:listError}=await admin.storage.from("property-images-draft").list(folder,{search:name});
        if(listError)throw new Error("تعذر التحقق من النسخة الخاصة للصورة: "+listError.message);
        if(!(found||[]).some((item:any)=>item.name===name)){
          const {error:copyError}=await admin.storage.from("property-images").copy(path,path,{destinationBucket:"property-images-draft"});
          if(copyError)throw new Error("تعذر تحويل صورة الإعلان إلى مساحة المراجعة الخاصة: "+copyError.message);
          copied.push(path);
        }
        next.push("draft:"+path);publicSources.push({image,path});
      }
      return {images:next,copied,publicSources};
    }catch(error){if(copied.length){const {error:rollbackError}=await admin.storage.from("property-images-draft").remove(copied);if(rollbackError)console.error("Draft image rollback failed:",rollbackError.message);}throw error;}
  };
  const cleanupPrivatizedPublicImages=async(sources:{image:string,path:string}[])=>{
    const removable:string[]=[];let ok=true;
    for(const source of sources){
      const {data:references,error}=await admin.from("listings").select("id").contains("images",[source.image]).limit(1);
      if(error){ok=false;console.error("Shared image reference check failed:",error.message);continue;}
      if(!references?.length)removable.push(source.path);
    }
    if(removable.length){const {error}=await admin.storage.from("property-images").remove([...new Set(removable)]);if(error){ok=false;console.error("Old public image cleanup failed:",error.message);}}
    return ok;
  };
  if(action==="cleanup_my_images"){
   const requested:unknown[]=Array.isArray(body.images)?body.images:[];
   if(requested.length>5||requested.some(item=>typeof item!=="string"))return respond({error:"قائمة الصور المطلوب تنظيفها غير صحيحة."},400);
   const unique=[...new Set(requested as string[])];
   const paths=unique.map(image=>draftImagePath(image)||propertyImagePaths([image])[0]||null);
   if(paths.some(path=>!path))return respond({error:"تحتوي القائمة على روابط صور أو مسارات مؤقتة غير صالحة."},400);
   if(paths.some(path=>!path!.startsWith(user.id+"/")))return respond({error:"لا يمكنك حذف صور تخص مستخدماً آخر."},403);
   const cleanup=await cleanupListingImages(unique);
   if(!cleanup.ok)return respond({error:"تعذر تنظيف الصور المرفوعة."},500);
   return respond({ok:true,removed:cleanup.count});
  }
  if(action==="update_my_listing"){
   const listingId=String(body.listing_id||""),requested=body.listing&&typeof body.listing==="object"?body.listing:{};
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
   const {data:existing,error:lookupError}=await admin.from("listings").select("id,images,owner_id,office_id,assigned_to,status").eq("id",listingId).maybeSingle();
   if(lookupError)throw lookupError;if(!existing)return respond({error:"الإعلان غير موجود."},404);
   const isPersonal=existing.office_id===null&&existing.owner_id===user.id;
   const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",user.id).maybeSingle();
   if(profileError)throw profileError;
   const isPlatformAdmin=profile?.role==="admin";
   const isAdminPendingEdit=isPlatformAdmin&&existing.status==="pending";
   let activeEmployee=false,activeEmployeeOfficeId:string|null=null;
   if(!isPersonal&&!isAdminPendingEdit){
    const {data:membership,error:membershipError}=await admin.from("office_members").select("office_id,member_role,status").eq("user_id",user.id).eq("member_role","employee").eq("status","active").maybeSingle();
    if(membershipError)throw membershipError;
    if(membership&&membership.office_id===existing.office_id&&existing.assigned_to===user.id){
     const {data:officeState,error:officeStateError}=await admin.from("offices").select("status").eq("id",existing.office_id).maybeSingle();
     if(officeStateError)throw officeStateError;
     if(officeState?.status==="active"){activeEmployee=true;activeEmployeeOfficeId=membership.office_id;}
    }
   }
   const editScope=resolveListingEditScope({
    userId:user.id,listingOwnerId:existing.owner_id,listingOfficeId:existing.office_id,
    listingAssigneeId:existing.assigned_to,listingStatus:existing.status,
    isPlatformAdmin,activeEmployee,activeEmployeeOfficeId
   });
   if(!editScope)return respond({error:"لا يمكنك تعديل هذا الإعلان أو لم يعد مسنداً إليك."},403);
   const current=Array.isArray(existing.images)?existing.images:[];
   const images=Array.isArray(requested.images)?requested.images:[];
   if(images.length>5||images.some((v:any)=>typeof v!=="string"))return respond({error:"قائمة الصور غير صحيحة؛ الحد الأقصى خمس صور."},400);
   for(const image of images){
    if(current.includes(image))continue;
    const path=draftImagePath(image);
    if(!path||!path.startsWith(user.id+"/"))return respond({error:"تحتوي قائمة الصور على صورة لا تملك صلاحية استخدامها."},403);
   }
   const title=String(requested.title||"").trim(),governorate=String(requested.governorate||""),dealType=String(requested.deal_type||""),price=Number(requested.price),currency=String(requested.currency||"ل.س");
   const validGovernorates=["دمشق","ريف دمشق","حلب","حمص","حماة","اللاذقية","طرطوس","إدلب","درعا","السويداء","القنيطرة","دير الزور","الرقة","الحسكة"];
   if(title.length<3||title.length>110)return respond({error:"عنوان الإعلان يجب أن يكون بين 3 و110 أحرف."},400);
   if(!validGovernorates.includes(governorate))return respond({error:"اختر محافظة صحيحة."},400);
   if(!["للبيع","للإيجار"].includes(dealType))return respond({error:"نوع العرض غير صحيح."},400);
   if(!Number.isFinite(price)||price<0)return respond({error:"السعر غير صحيح."},400);
   if(!["ل.س","$","€"].includes(currency))return respond({error:"العملة غير صحيحة."},400);
   const areaM2=requested.area_m2===null||requested.area_m2===""?null:Number(requested.area_m2),rooms=requested.rooms===null||requested.rooms===""?null:Number(requested.rooms),salonCount=requested.salon_count===null||requested.salon_count===""||requested.salon_count===undefined?null:Number(requested.salon_count);
   if(areaM2!==null&&(!Number.isFinite(areaM2)||areaM2<0))return respond({error:"المساحة غير صحيحة."},400);
   if(rooms!==null&&(!Number.isInteger(rooms)||rooms<0))return respond({error:"عدد الغرف غير صحيح."},400);
   if(salonCount!==null&&(!Number.isInteger(salonCount)||salonCount<0||salonCount>20))return respond({error:"عدد الصالونات غير صحيح."},400);
   const moved=await privatizeListingImages(images);
   const patch:any={title,governorate,area:String(requested.area||"").slice(0,150),property_type:String(requested.property_type||"شقة").slice(0,60),deal_type:dealType,price,currency,area_m2:areaM2,rooms,floor:String(requested.floor||"").slice(0,40)||null,ownership_type:String(requested.ownership_type||"").slice(0,80)||null,salon_count:salonCount,balcony:String(requested.balcony||"").slice(0,160)||null,description:String(requested.description||"").slice(0,1800),images:moved.images,status:"pending",updated_at:new Date().toISOString()};
   // Office contact details belong to the office and are stored separately; never overwrite them from an employee edit form.
   if(editScope==="personal"||(editScope==="platform_admin"&&existing.office_id===null))patch.whatsapp=String(requested.whatsapp||"").replace(/\D/g,"").slice(0,20);
   try{
    let updateQuery:any=admin.from("listings").update(patch).eq("id",listingId);
    if(editScope==="personal")updateQuery=updateQuery.eq("owner_id",user.id).is("office_id",null);
    else if(editScope==="office_employee")updateQuery=updateQuery.eq("office_id",existing.office_id).eq("assigned_to",user.id);
    else updateQuery=updateQuery.eq("status","pending");
    const {data:updated,error:updateError}=await updateQuery.select("id,status").maybeSingle();
    if(updateError)throw updateError;if(!updated)throw new Error("تعذر تحديث الإعلان؛ ربما لم يعد مسنداً إليك.");
   }catch(error){if(moved.copied.length){const {error:rollbackError}=await admin.storage.from("property-images-draft").remove(moved.copied);if(rollbackError)console.error("Draft rollback after owner update failed:",rollbackError.message);}throw error;}
   const cleanupOk=await cleanupPrivatizedPublicImages(moved.publicSources);
   return respond({ok:true,message:cleanupOk?"تم حفظ التعديلات وإعادة الإعلان للمراجعة.":"تم حفظ التعديلات وإعادة الإعلان للمراجعة، لكن تعذر حذف بعض النسخ العامة القديمة.",cleanup_warning:!cleanupOk});
  }
  if(action==="delete_my_listing"){
   const listingId=String(body.listing_id||"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
   const {data:listing,error:lookupError}=await admin.from("listings").select("id,images,owner_id,office_id").eq("id",listingId).maybeSingle();
   if(lookupError)throw lookupError;
   if(!listing)return respond({error:"الإعلان غير موجود."},404);
   if(listing.owner_id!==user.id||listing.office_id!==null)return respond({error:"لا يمكنك حذف هذا الإعلان."},403);
   const {error:deleteError}=await admin.from("listings").delete().eq("id",listingId).eq("owner_id",user.id).is("office_id",null);
   if(deleteError)throw deleteError;
   const cleanup=await cleanupListingImages(listing.images);
   return respond({ok:true,message:cleanup.ok?"تم حذف الإعلان، وتنظيف الصور غير المستخدمة مع الحفاظ على الصور المشتركة.":"تم حذف الإعلان، لكن تعذر تنظيف بعض الصور من التخزين.",cleanup_warning:!cleanup.ok});
  }

  if(action==="accept_invite"){
   const {data:pending,error}=await admin.from("office_members").select("id,office_id,invited_email,status").eq("user_id",user.id).eq("status","invited").maybeSingle();
   if(error)throw error;if(!pending)return respond({error:"لا توجد دعوة مكتب معلّقة لهذا الحساب."},404);
   if(pending.invited_email&&pending.invited_email.toLowerCase()!==String(user.email||"").toLowerCase())return respond({error:"يجب تسجيل الدخول بالبريد الإلكتروني الذي استلم الدعوة."},403);
   if(!user.email_confirmed_at)return respond({error:"يجب تأكيد البريد الإلكتروني أولاً قبل قبول دعوة المكتب."},403);
   const {data:invitedOffice,error:invitedOfficeError}=await admin.from("offices").select("status").eq("id",pending.office_id).single();
   if(invitedOfficeError||invitedOffice?.status!=="active")return respond({error:"المكتب موقوف حالياً. تواصل مع مدير المنصة قبل قبول الدعوة."},403);
   const {data:accepted,error:updateError}=await admin.from("office_members").update({status:"active",accepted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",pending.id).eq("status","invited").select("id").maybeSingle();
   if(updateError)throw updateError;if(!accepted)return respond({error:"انتهت صلاحية هذه الدعوة أو تمت إزالتها. اطلب دعوة جديدة من مدير المكتب."},409);
   return respond({ok:true,message:"تم قبول دعوة المكتب."});
  }
  if(action==="request_delete_listing"){
   const {data:em,error:ee}=await admin.from("office_members").select("office_id,member_role,status").eq("user_id",user.id).eq("status","active").maybeSingle();
   if(ee)throw ee;if(!em||em.member_role!=="employee")return respond({error:"طلب الحذف متاح لموظف المكتب فقط."},403);
   const {data:officeState,error:officeStateError}=await admin.from("offices").select("status").eq("id",em.office_id).maybeSingle();
   if(officeStateError)throw officeStateError;
   if(officeState?.status!=="active")return respond({error:"المكتب غير مفعّل حالياً."},403);
   const listingId=String(body.listing_id||"");
   const {data:listing,error:le}=await admin.from("listings").select("id").eq("id",listingId).eq("office_id",em.office_id).eq("assigned_to",user.id).maybeSingle();
   if(le)throw le;if(!listing)return respond({error:"لا يمكنك طلب حذف إعلان غير مسند إليك."},403);
   const {data:pending,error:pe}=await admin.from("office_listing_delete_requests").select("id").eq("listing_id",listingId).eq("status","pending").maybeSingle();
   if(pe)throw pe;if(pending)return respond({error:"يوجد طلب حذف معلّق لهذا الإعلان."},409);
   const {error:ie}=await admin.from("office_listing_delete_requests").insert({listing_id:listingId,office_id:em.office_id,requested_by:user.id,reason:String(body.reason||"طلب حذف من الموظف").slice(0,500)});
   if(ie)throw ie;return respond({ok:true,message:"تم إرسال طلب الحذف إلى مدير المكتب."});
  }
  const {data:membership,error:membershipError}=await admin.from("office_members").select("office_id,member_role,status").eq("user_id",user.id).eq("status","active").maybeSingle();
  if(membershipError)throw membershipError;
  if(!membership||membership.member_role!=="manager")return respond({error:"هذه الخدمة مخصصة لمدير مكتب فعّال."},403);
  const officeId=membership.office_id;
  const {data:office,error:officeError}=await admin.from("offices").select("id,name,slug,status,description,logo_url,cover_url,contact_phone,whatsapp,is_public,plan_code,subscription_status").eq("id",officeId).single();
  if(officeError||!office||office.status!=="active")return respond({error:"المكتب غير فعّال حالياً. راجع مدير المنصة."},403);
  if(action==="get_dashboard"){
   const [{data:members,error:membersError},{data:listings,error:listingsError},{data:requests,error:requestError}]=await Promise.all([
    admin.from("office_members").select("id,user_id,member_role,status,invited_email,created_at,accepted_at").eq("office_id",officeId).order("created_at",{ascending:true}),
    admin.from("listings").select("id,title,governorate,area,property_type,deal_type,status,price,currency,area_m2,rooms,floor,ownership_type,salon_count,balcony,description,assigned_to,owner_id,created_at").eq("office_id",officeId).order("created_at",{ascending:false}).limit(500),
    admin.from("office_listing_delete_requests").select("id,listing_id,requested_by,status,reason,requested_at").eq("office_id",officeId).eq("status","pending").order("requested_at",{ascending:false})]);
   if(membersError)throw membersError;if(listingsError)throw listingsError;if(requestError)throw requestError;
   const enrichedMembers=await Promise.all((members||[]).map(async m=>{const {data}=await admin.auth.admin.getUserById(m.user_id);return {...m,email:data?.user?.email||m.invited_email||"—"};}));
   const enrichedRequests=await Promise.all((requests||[]).map(async q=>{
    const [{data:l},{data:u}]=await Promise.all([q.listing_id?admin.from("listings").select("title").eq("id",q.listing_id).maybeSingle():Promise.resolve({data:null}),admin.auth.admin.getUserById(q.requested_by)]);
    return {...q,listing_title:l?.title||"إعلان غير متاح",requester_email:u?.user?.email||"—"};
   }));
   return respond({office,members:enrichedMembers,listings:listings||[],delete_requests:enrichedRequests});
  }
  if(action==="update_office"){
   const name=String(body.name||"").trim(),slug=String(body.slug||"").trim().toLowerCase();
   if(name.length<2||name.length>120)return respond({error:"اسم المكتب يجب أن يكون بين حرفين و120 حرفاً."},400);
   if(!/^[a-z0-9][a-z0-9-]{2,79}$/.test(slug))return respond({error:"رابط المكتب يجب أن يحتوي أحرفاً إنجليزية صغيرة وأرقاماً وشرطة فقط."},400);
   const contactPhone=String(body.contact_phone||"").trim().slice(0,40),whatsapp=String(body.whatsapp||"").replace(/\D/g,"").slice(0,20);
   if(!contactPhone&&!whatsapp)return respond({error:"أدخل رقم هاتف أو رقم واتساب واحداً على الأقل ليتمكن الزوار من التواصل مع المكتب."},400);
   const patch={name,slug,description:String(body.description||"").slice(0,1200),logo_url:safeOfficeAssetUrl(body.logo_url,officeId),cover_url:safeOfficeAssetUrl(body.cover_url,officeId),contact_phone:contactPhone,whatsapp,is_public:body.is_public===undefined?office.is_public:body.is_public!==false,updated_at:new Date().toISOString()};
   const {data,error}=await admin.from("offices").update(patch).eq("id",officeId).select("id,name,slug,description,logo_url,cover_url,contact_phone,whatsapp,is_public,status,plan_code,subscription_status").single();
   if(error){if(error.code==="23505")return respond({error:"رابط المكتب مستخدم من مكتب آخر. اختر رابطاً مختلفاً."},409);throw error;}
   return respond({ok:true,office:data});
  }
  if(action==="invite_employee"){
   const email=String(body.email||"").trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return respond({error:"اكتب بريداً إلكترونياً صحيحاً."},400);
   let targetUser:any=null;
   for(let page=1;page<=10&&!targetUser;page++){const {data,error}=await admin.auth.admin.listUsers({page,perPage:1000});if(error)throw error;targetUser=data.users.find(u=>String(u.email||"").toLowerCase()===email)||null;if(data.users.length<1000)break;}
   // Check existing-account eligibility before sending any email or creating side effects.
   let removedMembership:any=null;
   if(targetUser){
    const {data:targetProfile,error:profileError}=await admin.from("profiles").select("role").eq("id",targetUser.id).maybeSingle();
    if(profileError)throw profileError;
    if(targetProfile?.role==="admin")return respond({error:"لا يمكن إضافة مدير المنصة كموظف في مكتب."},409);
    const {data:currentMembership,error:existingError}=await admin.from("office_members").select("id,office_id,status,member_role").eq("user_id",targetUser.id).in("status",["invited","active","suspended"]).maybeSingle();
    if(existingError)throw existingError;
    if(currentMembership)return respond({error:currentMembership.office_id===officeId?"هذا المستخدم لديه عضوية أو دعوة في مكتبك بالفعل.":"هذا المستخدم مرتبط بمكتب آخر حالياً."},409);
    const {data:removed,error:removedError}=await admin.from("office_members").select("id").eq("office_id",officeId).eq("user_id",targetUser.id).eq("status","removed").maybeSingle();
    if(removedError)throw removedError;
    removedMembership=removed;
   }else{
    const {data:pendingEmail,error:pendingEmailError}=await admin.from("office_members").select("id,office_id").eq("invited_email",email).in("status",["invited","active","suspended"]).limit(1).maybeSingle();
    if(pendingEmailError)throw pendingEmailError;
    if(pendingEmail)return respond({error:pendingEmail.office_id===officeId?"هذا البريد لديه دعوة أو عضوية في مكتبك بالفعل.":"هذا البريد مرتبط بدعوة أو عضوية في مكتب آخر حالياً."},409);
   }
   let sentInvite=false,createdAuthUser=false;
   let redirectTo:string|null=null;
   if(!targetUser||!targetUser.email_confirmed_at){
    // Resolve the confirmation destination from the Supabase project, never from the request origin.
    const redirectTarget=safeSiteUrl();
    if(!redirectTarget)return respond({error:"تعذر تحديد رابط التأكيد الآمن لهذه البيئة؛ تم إيقاف إرسال الدعوة."},503);
    redirectTo=redirectTarget;
   }
   if(!targetUser){
    const {data,error}=await admin.auth.admin.createUser({email,email_confirm:false,user_metadata:{invited_to_office:officeId}});
    if(error)throw error;
    targetUser=data.user;createdAuthUser=true;
   }
   if(!targetUser?.id)throw new Error("تعذر تحديد حساب الموظف.");
   const row={office_id:officeId,user_id:targetUser.id,member_role:"employee",status:"invited",invited_email:email,invited_by:user.id,accepted_at:null,updated_at:new Date().toISOString()};
   const write=removedMembership?await admin.from("office_members").update(row).eq("id",removedMembership.id):await admin.from("office_members").insert(row);
   if(write.error){
    if(createdAuthUser&&targetUser?.id)await admin.auth.admin.deleteUser(targetUser.id);
    if(write.error.code==="23505")return respond({error:"الموظف لديه دعوة أو عضوية حالية في مكتب آخر."},409);
    throw write.error;
   }
   if(!targetUser.email_confirmed_at){
    const {error}=await admin.auth.resend({type:"signup",email,options:{emailRedirectTo:redirectTo!}});
    if(error){
     if(createdAuthUser){
      await admin.from("office_members").delete().eq("office_id",officeId).eq("user_id",targetUser.id).eq("status","invited");
      await admin.auth.admin.deleteUser(targetUser.id);
     }else{
      await admin.from("office_members").update({status:"removed",updated_at:new Date().toISOString()}).eq("office_id",officeId).eq("user_id",targetUser.id).eq("status","invited");
     }
     throw error;
    }
    sentInvite=true;
   }
   return respond({ok:true,sent_invite:sentInvite,email,message:sentInvite?"تم إرسال دعوة التسجيل إلى البريد الإلكتروني. بعد الدخول يجب على الموظف قبول دعوة المكتب.":"الحساب موجود. سيظهر له طلب قبول دعوة المكتب عند دخوله إلى المنصة."});
  }
  if(action==="set_member_status"){
   const memberId=String(body.member_id||""),nextStatus=String(body.status||"");
   if(!memberId||!["suspended","removed","active"].includes(nextStatus))return respond({error:"طلب تغيير حالة العضوية غير صحيح."},400);
   const {data:result,error:rpcError}=await admin.rpc("manager_set_member_status_safe",{p_office_id:officeId,p_member_id:memberId,p_next_status:nextStatus});
   if(rpcError)throw rpcError;if(!result?.ok)return respond({error:result?.error||"تعذر تحديث عضوية الموظف."},result?.status||409);
   return respond({ok:true,message:result.message||"تم تحديث حالة عضوية الموظف."});
  }
  if(action==="update_listing"){
   const listingId=String(body.listing_id||""),title=String(body.title||"").trim(),governorate=String(body.governorate||""),dealType=String(body.deal_type||""),price=Number(body.price),currency=String(body.currency||"ل.س");
   const validGovernorates=["دمشق","ريف دمشق","حلب","حمص","حماة","اللاذقية","طرطوس","إدلب","درعا","السويداء","القنيطرة","دير الزور","الرقة","الحسكة"];
   if(!listingId)return respond({error:"معرّف الإعلان مطلوب."},400);
   if(title.length<3||title.length>110)return respond({error:"عنوان الإعلان يجب أن يكون بين 3 و110 أحرف."},400);
   if(!validGovernorates.includes(governorate))return respond({error:"اختر محافظة صحيحة."},400);
   if(!["للبيع","للإيجار"].includes(dealType))return respond({error:"نوع العرض غير صحيح."},400);
   if(!Number.isFinite(price)||price<0)return respond({error:"السعر يجب أن يكون رقماً موجباً أو صفراً."},400);
   if(!["ل.س","$","€"].includes(currency))return respond({error:"العملة غير صحيحة."},400);
   const areaM2=body.area_m2===null||body.area_m2===undefined||body.area_m2===""?null:Number(body.area_m2),rooms=body.rooms===null||body.rooms===undefined||body.rooms===""?null:Number(body.rooms);
   const salonCount=body.salon_count===null||body.salon_count===""||body.salon_count===undefined?null:Number(body.salon_count);
   if(salonCount!==null&&(!Number.isInteger(salonCount)||salonCount<0||salonCount>20))return respond({error:"عدد الصالونات غير صحيح."},400);
   if(areaM2!==null&&(!Number.isFinite(areaM2)||areaM2<0))return respond({error:"المساحة غير صحيحة."},400);
   if(rooms!==null&&(!Number.isInteger(rooms)||rooms<0))return respond({error:"عدد الغرف غير صحيح."},400);
   const patch={title,governorate,area:String(body.area||"").slice(0,150),property_type:String(body.property_type||"شقة").slice(0,60),deal_type:dealType,price,currency,area_m2:areaM2,rooms,floor:String(body.floor||"").slice(0,40)||null,ownership_type:String(body.ownership_type||"").slice(0,80)||null,salon_count:salonCount,balcony:String(body.balcony||"").slice(0,160)||null,description:String(body.description||"").slice(0,1800),status:"pending",updated_at:new Date().toISOString()};
   const {data:existing,error:lookupError}=await admin.from("listings").select("id,images").eq("id",listingId).eq("office_id",officeId).maybeSingle();
   if(lookupError)throw lookupError;if(!existing)return respond({error:"الإعلان غير موجود ضمن إعلانات مكتبك."},404);
   const moved=await privatizeListingImages(existing.images);
   try{
    const {data:updated,error}=await admin.from("listings").update({...patch,images:moved.images}).eq("id",listingId).eq("office_id",officeId).select("id").maybeSingle();
    if(error)throw error;if(!updated)throw new Error("تعذر تحديث الإعلان.");
   }catch(error){if(moved.copied.length){const {error:rollbackError}=await admin.storage.from("property-images-draft").remove(moved.copied);if(rollbackError)console.error("Draft rollback after manager update failed:",rollbackError.message);}throw error;}
   const cleanupOk=await cleanupPrivatizedPublicImages(moved.publicSources);
   return respond({ok:true,message:"تم حفظ التعديلات وإعادة الإعلان للمراجعة.",cleanup_warning:!cleanupOk});
  }
  if(action==="review_delete_request"){
   const requestId=String(body.request_id||""),decision=String(body.decision||"");
   if(!requestId||!["approved","rejected"].includes(decision))return respond({error:"بيانات القرار غير مكتملة."},400);
   const {data:q,error:qe}=await admin.from("office_listing_delete_requests").select("id,listing_id,status").eq("id",requestId).eq("office_id",officeId).single();
   if(qe||!q)return respond({error:"طلب الحذف غير موجود."},404);if(q.status!=="pending")return respond({error:"تمت معالجة الطلب مسبقاً."},409);
   let imagesToClean:unknown=null;
   if(decision==="approved"){
    const {data:listing,error:listingError}=await admin.from("listings").select("id,images").eq("id",q.listing_id).eq("office_id",officeId).maybeSingle();
    if(listingError)throw listingError;
    imagesToClean=listing?.images??null;
   }
   const {error:reviewError}=await admin.rpc("review_office_listing_delete_request",{p_request_id:requestId,p_office_id:officeId,p_reviewer_id:user.id,p_decision:decision,p_note:String(body.note||"").slice(0,500)});
   if(reviewError)throw reviewError;
   const cleanup=decision==="approved"?await cleanupListingImages(imagesToClean):{ok:true,count:0};
   const message=decision==="approved"?(cleanup.ok?"تمت الموافقة على الحذف، وتنظيف الصور غير المستخدمة مع الحفاظ على الصور المشتركة.":"تم حذف الإعلان، لكن تعذر تنظيف بعض الصور من التخزين."):"تم رفض طلب الحذف.";
   return respond({ok:true,message,cleanup_warning:!cleanup.ok});
  }
  if(action==="delete_listing"){
   const listingId=String(body.listing_id||"");if(!listingId)return respond({error:"معرّف الإعلان مطلوب."},400);
   const {data:listing,error:listingError}=await admin.from("listings").select("id,images").eq("id",listingId).eq("office_id",officeId).maybeSingle();
   if(listingError)throw listingError;if(!listing)return respond({error:"الإعلان غير موجود ضمن إعلانات مكتبك."},404);
   const {error}=await admin.from("listings").delete().eq("id",listingId).eq("office_id",officeId);if(error)throw error;
   const cleanup=await cleanupListingImages(listing.images);
   return respond({ok:true,message:cleanup.ok?"تم حذف الإعلان، وتنظيف الصور غير المستخدمة مع الحفاظ على الصور المشتركة.":"تم حذف الإعلان، لكن تعذر تنظيف بعض الصور من التخزين.",cleanup_warning:!cleanup.ok});
  }
  if(action==="reassign_listing"){
   const listingId=String(body.listing_id||""),returnToOwner=body.return_to_owner===true,targetUserId=String(body.target_user_id||"");
   if(!listingId||(!returnToOwner&&!targetUserId))return respond({error:"اختر إعلاناً وموظفاً جديداً أو اختر إعادته إلى صاحبه."},400);
   const {data:result,error:rpcError}=await admin.rpc("manager_reassign_listing_safe",{p_office_id:officeId,p_listing_id:listingId,p_target_user_id:returnToOwner?null:targetUserId,p_return_to_owner:returnToOwner});
   if(rpcError)throw rpcError;if(!result?.ok)return respond({error:result?.error||"تعذر تحديث إسناد الإعلان."},result?.status||409);
   return respond({ok:true,message:result.message||(returnToOwner?"أُعيد الإعلان إلى حساب صاحبه.":"تم إسناد الإعلان إلى الموظف الجديد.")});
  }
  return respond({error:"طلب غير معروف."},400);
 }catch(e){return respond({error:e instanceof Error?e.message:"حدث خطأ غير متوقع."},500);}
});