import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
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
  const testSiteUrl=():string|null=>{
   const configured=Deno.env.get("SITE_URL");if(!configured)return null;
   try{
    const parsed=new URL(configured),host=parsed.hostname.toLowerCase();
    const allowed=host==="aqarat-luqta-test-ui.pages.dev"||host.endsWith(".aqarat-luqta-test-ui.pages.dev");
    if(parsed.protocol!=="https:"||!allowed||parsed.username||parsed.password||parsed.port||parsed.pathname!=="/"||parsed.search||parsed.hash)return null;
    return parsed.origin+"/";
   }catch{return null;}
  };
  const safeOfficeAssetUrl=(value:unknown,officeId:string):string|null=>{
   if(value===null||value===undefined||value==="")return null;
   const raw=String(value);let parsed:URL;try{parsed=new URL(raw)}catch{throw new Error("رابط شعار أو غلاف المكتب غير صالح.");}
   const projectOrigin=new URL(url).origin,officeAssetPrefix=`/storage/v1/object/public/office-assets/${officeId}/`;
   if(parsed.protocol!=="https:"||parsed.origin!==projectOrigin||!parsed.pathname.startsWith(officeAssetPrefix))throw new Error("يجب أن تكون صور المكتب مرفوعة ضمن مجلد هذا المكتب فقط.");
   return parsed.toString();
  };
  const body=await req.json().catch(()=>({})),action=String(body.action||"");

  const propertyImagePaths=(images:unknown):string[]=>{
    if(!Array.isArray(images))return [];
    const origin=new URL(url).origin,prefix="/storage/v1/object/public/property-images/",paths=new Set<string>();
    for(const item of images){
      if(typeof item!=="string")continue;
      try{
        const parsed=new URL(item);
        if(parsed.origin!==origin||!parsed.pathname.startsWith(prefix))continue;
        const segments=parsed.pathname.slice(prefix.length).split("/").map(part=>decodeURIComponent(part));
        if(segments.length<2||segments.some(part=>!part||part==="."||part===".."||!/^[A-Za-z0-9._-]+$/.test(part)))continue;
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segments[0]))continue;
        paths.add(segments.join("/"));
      }catch{}
    }
    return [...paths];
  };
  const cleanupListingImages=async(images:unknown)=>{
    if(!Array.isArray(images))return {ok:true,count:0};
    const candidates=[...new Set(images.filter((item):item is string=>typeof item==="string"))];
    const removable:string[]=[];
    for(const image of candidates){
      const path=propertyImagePaths([image])[0];
      if(!path)continue;
      const {data:references,error:referenceError}=await admin.from("listings").select("id").contains("images",[image]).limit(1);
      if(referenceError){console.error("Property image reference check failed:",referenceError.message);return {ok:false,count:0};}
      if(!references?.length)removable.push(path);
    }
    if(!removable.length)return {ok:true,count:0};
    const {error}=await admin.storage.from("property-images").remove(removable);
    if(error){console.error("Property image cleanup failed:",error.message);return {ok:false,count:removable.length};}
    return {ok:true,count:removable.length};
  };
  if(action==="cleanup_my_images"){
   const requested:unknown[]=Array.isArray(body.images)?body.images:[];
   if(requested.length>5||requested.some(item=>typeof item!=="string"))return respond({error:"قائمة الصور المطلوب تنظيفها غير صحيحة."},400);
   const unique=[...new Set(requested as string[])],paths=propertyImagePaths(unique);
   if(paths.length!==unique.length)return respond({error:"تحتوي القائمة على روابط صور غير صالحة."},400);
   if(paths.some(path=>!path.startsWith(user.id+"/")))return respond({error:"لا يمكنك حذف صور تخص مستخدماً آخر."},403);
   const cleanup=await cleanupListingImages(unique);
   if(!cleanup.ok)return respond({error:"تعذر تنظيف الصور المرفوعة."},500);
   return respond({ok:true,removed:cleanup.count});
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

  if(action==="mark_listing_sold"){
   const listingId=String(body.listing_id||"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
   const {data:listing,error:listingError}=await admin.from("listings").select("id,owner_id,office_id,assigned_to,deal_type,sold_at,rented_at").eq("id",listingId).maybeSingle();
   if(listingError)throw listingError;
   if(!listing)return respond({error:"الإعلان غير موجود."},404);
   if(listing.deal_type!=="للبيع")return respond({error:"زر تم البيع متاح لإعلانات العقارات المعروضة للبيع فقط."},400);
   if(listing.sold_at)return respond({error:"تم تسجيل هذا العقار كمباع مسبقاً."},409);
   if(listing.rented_at)return respond({error:"تم تسجيل هذا العقار كمؤجر، ولا يمكن تسجيله كمباع أيضاً."},409);
   if(listing.office_id===null){
    if(listing.owner_id!==user.id)return respond({error:"يمكن لصاحب الإعلان فقط تسجيل بيعه."},403);
   }else{
    const {data:member,error:memberError}=await admin.from("office_members").select("office_id,member_role,status").eq("user_id",user.id).eq("office_id",listing.office_id).eq("status","active").maybeSingle();
    if(memberError)throw memberError;
    if(!member||!["manager","employee"].includes(member.member_role))return respond({error:"يجب أن تكون عضواً فعالاً في المكتب لتسجيل بيع هذا العقار."},403);
    const {data:officeState,error:officeStateError}=await admin.from("offices").select("status").eq("id",listing.office_id).single();
    if(officeStateError||officeState?.status!=="active")return respond({error:"المكتب غير فعّال حالياً."},403);
    if(member.member_role==="employee"&&listing.assigned_to!==user.id)return respond({error:"يمكن للموظف تسجيل بيع الإعلانات المسندة إليه فقط."},403);
   }
   const soldAt=new Date().toISOString();
   const {data:updated,error:updateError}=await admin.from("listings").update({sold_at:soldAt,sold_by:user.id,updated_at:soldAt}).eq("id",listingId).is("sold_at",null).is("rented_at",null).select("id,sold_at").maybeSingle();
   if(updateError)throw updateError;
   if(!updated)return respond({error:"تغيّرت حالة الإعلان أثناء العملية. حدّث القائمة وحاول مجدداً."},409);
   return respond({ok:true,message:"تم تسجيل العقار كمباع، وأصبح بانتظار مراجعة مدير المنصة للحذف.",listing:updated});
  }

  if(action==="mark_listing_rented"){
   const listingId=String(body.listing_id||"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
   const {data:listing,error:listingError}=await admin.from("listings").select("id,owner_id,office_id,assigned_to,deal_type,sold_at,rented_at").eq("id",listingId).maybeSingle();
   if(listingError)throw listingError;
   if(!listing)return respond({error:"الإعلان غير موجود."},404);
   if(listing.deal_type!=="للإيجار")return respond({error:"زر تم التأجير متاح لإعلانات العقارات المعروضة للإيجار فقط."},400);
   if(listing.rented_at)return respond({error:"تم تسجيل هذا العقار كمؤجر مسبقاً."},409);
   if(listing.sold_at)return respond({error:"تم تسجيل هذا العقار كمباع، ولا يمكن تسجيله كمؤجر أيضاً."},409);
   if(listing.office_id===null){
    if(listing.owner_id!==user.id)return respond({error:"يمكن لصاحب الإعلان فقط تسجيل تأجيره."},403);
   }else{
    const {data:member,error:memberError}=await admin.from("office_members").select("office_id,member_role,status").eq("user_id",user.id).eq("office_id",listing.office_id).eq("status","active").maybeSingle();
    if(memberError)throw memberError;
    if(!member||!["manager","employee"].includes(member.member_role))return respond({error:"يجب أن تكون عضواً فعالاً في المكتب لتسجيل تأجير هذا العقار."},403);
    const {data:officeState,error:officeStateError}=await admin.from("offices").select("status").eq("id",listing.office_id).single();
    if(officeStateError||officeState?.status!=="active")return respond({error:"المكتب غير فعّال حالياً."},403);
    if(member.member_role==="employee"&&listing.assigned_to!==user.id)return respond({error:"يمكن للموظف تسجيل تأجير الإعلانات المسندة إليه فقط."},403);
   }
   const rentedAt=new Date().toISOString();
   const {data:updated,error:updateError}=await admin.from("listings").update({rented_at:rentedAt,rented_by:user.id,updated_at:rentedAt}).eq("id",listingId).is("rented_at",null).is("sold_at",null).select("id,rented_at").maybeSingle();
   if(updateError)throw updateError;
   if(!updated)return respond({error:"تغيّرت حالة الإعلان أثناء العملية. حدّث القائمة وحاول مجدداً."},409);
   return respond({ok:true,message:"تم تسجيل العقار كمؤجر، وأصبح بانتظار مراجعة مدير المنصة للحذف.",listing:updated});
  }

  if(action==="accept_invite"){
   const {data:pending,error}=await admin.from("office_members").select("id,office_id,invited_email,status,member_role,created_at").eq("user_id",user.id).eq("status","invited").maybeSingle();
   if(error)throw error;if(!pending)return respond({error:"لا توجد دعوة مكتب معلّقة لهذا الحساب."},404);
   if(pending.member_role==="manager"&&pending.created_at&&Date.now()-new Date(pending.created_at).getTime()>7*24*60*60*1000){
    await admin.from("office_members").update({status:"removed",updated_at:new Date().toISOString()}).eq("id",pending.id).eq("status","invited");
    return respond({error:"انتهت صلاحية دعوة مدير المكتب بعد 7 أيام. اطلب من مدير المنصة إصدار دعوة جديدة."},410);
   }
   if(pending.invited_email&&pending.invited_email.toLowerCase()!==String(user.email||"").toLowerCase())return respond({error:"يجب تسجيل الدخول بالبريد الإلكتروني الذي استلم الدعوة."},403);
   if(!user.email_confirmed_at)return respond({error:"يجب تأكيد البريد الإلكتروني أولاً قبل قبول دعوة المكتب."},403);
   const {data:invitedOffice,error:invitedOfficeError}=await admin.from("offices").select("status").eq("id",pending.office_id).single();
   if(invitedOfficeError||invitedOffice?.status!=="active")return respond({error:"المكتب موقوف حالياً. تواصل مع مدير المنصة قبل قبول الدعوة."},403);
   const {data:accepted,error:updateError}=await admin.from("office_members").update({status:"active",accepted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",pending.id).eq("status","invited").select("id").maybeSingle();
   if(updateError)throw updateError;if(!accepted)return respond({error:"انتهت صلاحية هذه الدعوة أو تمت إزالتها. اطلب دعوة جديدة من مدير المكتب."},409);
   return respond({ok:true,message:"تم قبول دعوة المكتب."});
  }
  if(action==="request_delete_listing"){
   const {data:em,error:ee}=await admin.from("office_members").select("office_id,member_role,status,offices(status)").eq("user_id",user.id).eq("status","active").maybeSingle();
   if(ee)throw ee;if(!em||em.member_role!=="employee")return respond({error:"طلب الحذف متاح لموظف المكتب فقط."},403);
   if(em.offices?.status!=="active")return respond({error:"المكتب غير مفعّل حالياً."},403);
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
    admin.from("listings").select("id,title,governorate,area,property_type,deal_type,status,sold_at,sold_by,rented_at,rented_by,price,currency,area_m2,rooms,floor,ownership_type,salon_count,balcony,description,assigned_to,owner_id,created_at").eq("office_id",officeId).order("created_at",{ascending:false}).limit(500),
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
    // Require an explicit per-environment redirect URL; never fall back to another environment.
    const safeTestSiteUrl=testSiteUrl();
    if(!safeTestSiteUrl)return respond({error:"إعداد SITE_URL يجب أن يشير إلى نطاق معاينة aqarat-luqta-test-ui.pages.dev عبر HTTPS؛ تم إيقاف إرسال الدعوة."},503);
    redirectTo=safeTestSiteUrl;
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
   const areaM2=body.area_m2===null||body.area_m2===""?null:Number(body.area_m2),rooms=body.rooms===null||body.rooms===""?null:Number(body.rooms);
   const salonCount=body.salon_count===null||body.salon_count===""||body.salon_count===undefined?null:Number(body.salon_count);
   if(salonCount!==null&&(!Number.isInteger(salonCount)||salonCount<0||salonCount>20))return respond({error:"عدد الصالونات غير صحيح."},400);
   if(areaM2!==null&&(!Number.isFinite(areaM2)||areaM2<0))return respond({error:"المساحة غير صحيحة."},400);
   if(rooms!==null&&(!Number.isInteger(rooms)||rooms<0))return respond({error:"عدد الغرف غير صحيح."},400);
   const patch={title,governorate,area:String(body.area||"").slice(0,150),property_type:String(body.property_type||"شقة").slice(0,60),deal_type:dealType,price,currency,area_m2:areaM2,rooms,floor:String(body.floor||"").slice(0,40)||null,ownership_type:String(body.ownership_type||"").slice(0,80)||null,salon_count:salonCount,balcony:String(body.balcony||"").slice(0,160)||null,description:String(body.description||"").slice(0,1800),updated_at:new Date().toISOString()};
   const {data:updated,error}=await admin.from("listings").update(patch).eq("id",listingId).eq("office_id",officeId).select("id").maybeSingle();
   if(error)throw error;if(!updated)return respond({error:"الإعلان غير موجود ضمن إعلانات مكتبك."},404);
   return respond({ok:true,message:"تم حفظ تعديلات الإعلان."});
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