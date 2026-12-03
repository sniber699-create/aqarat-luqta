import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status,headers:{...cors,"Content-Type":"application/json"}});
  try {
    if (req.method !== "POST") return respond({error:"Method not allowed"},405);
    const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if(!url||!anon||!service) throw new Error("إعدادات الخدمة الخلفية غير مكتملة.");
    const authHeader=req.headers.get("Authorization")||"";
    if(!authHeader.startsWith("Bearer ")) return respond({error:"يلزم تسجيل الدخول."},401);
    const caller=createClient(url,anon,{global:{headers:{Authorization:authHeader}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:authData,error:authError}=await caller.auth.getUser();
    if(authError||!authData.user) return respond({error:"جلسة الدخول غير صالحة."},401);
    const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    const productionSiteUrl=():string=>"https://aqarat-luqta.sniber699.workers.dev/";
    const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",authData.user.id).maybeSingle();
    if(profileError||profile?.role!=="admin") return respond({error:"غير مصرح: هذه الوظيفة لمدير المنصة فقط."},403);
    const body=await req.json().catch(()=>({})), action=String(body.action||"");
    async function findUserByEmail(email:string){
      for(let page=1;page<=10;page++){const {data,error}=await admin.auth.admin.listUsers({page,perPage:1000});if(error)throw error;
        const found=data.users.find(u=>String(u.email||"").toLowerCase()===email);if(found)return found;if(data.users.length<1000)break;}
      return null;
    }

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
    switch(action){
      case "overview":{
        const [users,listings,pending,published,offices]=await Promise.all([
          admin.auth.admin.listUsers({page:1,perPage:1000}),
          admin.from("listings").select("id"),
          admin.from("listings").select("id").eq("status","pending"),
          admin.from("listings").select("id").eq("status","published"),
          admin.from("offices").select("id")]);
        if(users.error||listings.error||pending.error||published.error||offices.error)throw new Error("تعذر قراءة إحصائيات المنصة.");
        return respond({
          users:users.data.users.length,
          listings:(listings.data||[]).length,
          pending:(pending.data||[]).length,
          published:(published.data||[]).length,
          offices:(offices.data||[]).length
        });
      }
      case "list_users":{
        const {data,error}=await admin.auth.admin.listUsers({page:1,perPage:1000});if(error)throw error;
        const ids=data.users.map(u=>u.id);
        const [{data:profiles,error:pErr},{data:memberships,error:mErr}]=await Promise.all([
          admin.from("profiles").select("id,role,display_name").in("id",ids),
          admin.from("office_members").select("user_id,member_role,status,office_id,offices(name)").in("user_id",ids).in("status",["invited","active","suspended"])]);
        if(pErr)throw pErr;if(mErr)throw mErr;
        const roles=new Map((profiles||[]).map(p=>[p.id,p.role])), memberMap=new Map((memberships||[]).map(m=>[m.user_id,m]));
        return respond({users:data.users.map(u=>{const m:any=memberMap.get(u.id);return {id:u.id,email:u.email,created_at:u.created_at,confirmed:!!u.email_confirmed_at,role:roles.get(u.id)||"member",office_role:m?.member_role||null,office_status:m?.status||null,office_name:m?.offices?.name||null};})});
      }
      case "resend_confirmation":{
        const email=String(body.email||"").trim().toLowerCase();if(!email)return respond({error:"البريد الإلكتروني مطلوب."},400);
        const redirectTo=productionSiteUrl();if(!redirectTo)return respond({error:"إعداد تعذر تحديد رابط تأكيد الإنتاج؛ تم إيقاف إرسال التأكيد."},503);
        const {error}=await admin.auth.resend({type:"signup",email,options:{emailRedirectTo:redirectTo}});if(error)throw error;return respond({ok:true});
      }
      case "confirm_user":{
        const userId=String(body.user_id||"");if(!userId)return respond({error:"معرّف المستخدم مطلوب."},400);
        const {data:target,error:getErr}=await admin.auth.admin.getUserById(userId);
        if(getErr||!target.user)return respond({error:"لم يتم العثور على الحساب."},404);
        if(target.user.email_confirmed_at)return respond({ok:true,already_confirmed:true});
        const {error}=await admin.auth.admin.updateUserById(userId,{email_confirm:true});if(error)throw error;return respond({ok:true});
      }
      case "delete_listing":{
        const listingId=String(body.listing_id||"").trim();
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
        const {data:listing,error:lookupError}=await admin.from("listings").select("id,images").eq("id",listingId).maybeSingle();
        if(lookupError)throw lookupError;
        if(!listing)return respond({error:"الإعلان غير موجود."},404);
        const {error:deleteError}=await admin.from("listings").delete().eq("id",listingId);
        if(deleteError)throw deleteError;
        const cleanup=await cleanupListingImages(listing.images);
        return respond({ok:true,message:cleanup.ok?"تم حذف الإعلان، وتنظيف الصور غير المستخدمة مع الحفاظ على الصور المشتركة.":"تم حذف الإعلان، لكن تعذر تنظيف بعض الصور من التخزين.",cleanup_warning:!cleanup.ok});
      }
      case "set_listing_status":{
        const listingId=String(body.listing_id||"").trim();
        const status=String(body.status||"");
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId))return respond({error:"معرّف الإعلان غير صالح."},400);
        if(!["pending","published","rejected"].includes(status))return respond({error:"حالة الإعلان غير صحيحة."},400);
        const {data:existing,error:lookupError}=await admin.from("listings").select("id,status").eq("id",listingId).maybeSingle();
        if(lookupError)throw lookupError;
        if(!existing)return respond({error:"الإعلان غير موجود."},404);
        const {data:updated,error:updateError}=await admin.from("listings").update({status,updated_at:new Date().toISOString()}).eq("id",listingId).select("id,status").single();
        if(updateError)throw updateError;
        return respond({ok:true,listing:updated});
      }
      case "list_listings":{
        const {data,error}=await admin.from("listings").select("id,title,governorate,status,owner_id,office_id,assigned_to,created_at").order("created_at",{ascending:false}).limit(500);
        if(error)throw error;return respond({listings:data||[]});
      }
      case "list_offices":{
        const {data:offices,error}=await admin.from("offices").select("*").order("created_at",{ascending:false}).limit(500);if(error)throw error;
        const enriched=await Promise.all((offices||[]).map(async o=>{
          const [{count:memberCount,error:memberError},{count:listingCount,error:listingError},{data:manager}]=await Promise.all([
            admin.from("office_members").select("id",{count:"exact",head:true}).eq("office_id",o.id).eq("status","active"),
            admin.from("listings").select("id",{count:"exact",head:true}).eq("office_id",o.id),
            admin.from("office_members").select("invited_email,user_id,status").eq("office_id",o.id).eq("member_role","manager").in("status",["invited","active","suspended"]).maybeSingle()]);
          if(memberError)throw memberError;if(listingError)throw listingError;
          let managerEmail=manager?.invited_email||"—";if(manager?.user_id){const {data:managerUser}=await admin.auth.admin.getUserById(manager.user_id);managerEmail=managerUser?.user?.email||managerEmail;}
          return {...o,active_members:memberCount||0,listings_count:listingCount||0,manager_email:managerEmail,manager_status:manager?.status||"—"};
        }));return respond({offices:enriched});
      }
      case "create_office":{
        const name=String(body.name||"").trim(),email=String(body.manager_email||"").trim().toLowerCase();
        if(name.length<2||name.length>120)return respond({error:"اسم المكتب يجب أن يكون بين حرفين و120 حرفاً."},400);
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return respond({error:"اكتب بريد مدير المكتب بشكل صحيح."},400);
        let managerUser=await findUserByEmail(email);
        if(managerUser){const {data:managerProfile}=await admin.from("profiles").select("role").eq("id",managerUser.id).maybeSingle();
          if(managerProfile?.role==="admin")return respond({error:"لا يمكن استخدام حساب مدير المنصة كمدير مكتب."},409);
          const {data:existingMembership,error:memberCheckError}=await admin.from("office_members").select("id,status,office_id").eq("user_id",managerUser.id).in("status",["invited","active","suspended"]).maybeSingle();
          if(memberCheckError)throw memberCheckError;if(existingMembership)return respond({error:"هذا الحساب مرتبط بمكتب آخر أو لديه دعوة معلّقة."},409);}
        const contactPhone=String(body.contact_phone||"").trim().slice(0,40),whatsapp=String(body.whatsapp||"").replace(/\D/g,"").slice(0,20);
        if(!contactPhone&&!whatsapp)return respond({error:"أدخل رقم هاتف أو رقم واتساب واحداً على الأقل للمكتب."},400);
        const slug=`office-${crypto.randomUUID().slice(0,8)}`;
        const {data:office,error:officeError}=await admin.from("offices").insert({name,slug,contact_phone:contactPhone,whatsapp,created_by:authData.user.id,plan_code:"free_forever",subscription_status:"active"}).select("id,name,slug,status,subscription_status").single();
        if(officeError)throw officeError;
        let createdAuthUser=false,inviteSent=false;
        let redirectTo:string|null=null;
        if(!managerUser||!managerUser.email_confirmed_at){
          const safeProductionSiteUrl=productionSiteUrl();
          if(!safeProductionSiteUrl){await admin.from("offices").delete().eq("id",office.id);return respond({error:"تعذر تحديد رابط المنصة الأساسية لإرسال الدعوة؛ تم إيقاف إرسال الدعوة."},503);}
          redirectTo=safeProductionSiteUrl;
        }
        try{
          if(!managerUser){
            const {data,error}=await admin.auth.admin.createUser({email,email_confirm:false,user_metadata:{invited_to_manage_office:true}});
            if(error)throw error;managerUser=data.user;createdAuthUser=true;
          }
          if(!managerUser?.id)throw new Error("تعذر إنشاء أو تحديد حساب مدير المكتب.");
          const memberWrite=await admin.from("office_members").insert({office_id:office.id,user_id:managerUser.id,member_role:"manager",status:"invited",invited_email:email,invited_by:authData.user.id});
          if(memberWrite.error)throw memberWrite.error;
          if(!managerUser.email_confirmed_at){
            const {error}=await admin.auth.resend({type:"signup",email,options:{emailRedirectTo:redirectTo!}});
            if(error)throw error;inviteSent=true;
          }
        }catch(error){
          if(managerUser?.id)await admin.from("office_members").delete().eq("office_id",office.id).eq("user_id",managerUser.id).eq("status","invited");
          if(createdAuthUser&&managerUser?.id)await admin.auth.admin.deleteUser(managerUser.id);
          await admin.from("offices").delete().eq("id",office.id);
          throw error;
        }
        return respond({ok:true,office,invite_sent:inviteSent,message:inviteSent?"تم إنشاء المكتب وإرسال دعوة التسجيل إلى المدير. بعد الدخول يجب عليه قبول دعوة المكتب.":"تم إنشاء المكتب. الحساب موجود، وسيظهر لمديره طلب قبول دعوة المكتب عند تسجيل الدخول."});
      }
      case "update_office":{
        const officeId=String(body.office_id||"").trim();
        const name=String(body.name||"").trim();
        const slug=String(body.slug||"").trim().toLowerCase();
        if(!officeId)return respond({error:"معرّف المكتب مطلوب."},400);
        if(name.length<2||name.length>120)return respond({error:"اسم المكتب يجب أن يكون بين حرفين و120 حرفاً."},400);
        if(!/^[a-z0-9][a-z0-9-]{2,79}$/.test(slug))return respond({error:"رابط المكتب يجب أن يحتوي أحرفاً إنجليزية صغيرة وأرقاماً وشرطة فقط."},400);
        const {data:existing,error:lookupError}=await admin.from("offices").select("id").eq("id",officeId).maybeSingle();
        if(lookupError)throw lookupError;
        if(!existing)return respond({error:"المكتب غير موجود."},404);
        const validateAsset=(value:unknown):string|null|undefined=>{
          if(value===undefined)return undefined;
          if(value===null||value==="")return null;
          let parsed:URL;
          try{parsed=new URL(String(value));}catch{return null;}
          const prefix=`/storage/v1/object/public/office-assets/${officeId}/`;
          if(parsed.protocol!=="https:"||parsed.origin!==new URL(url).origin||!parsed.pathname.startsWith(prefix))return null;
          return parsed.toString();
        };
        const logo=validateAsset(body.logo_url),cover=validateAsset(body.cover_url);
        if(body.logo_url!==undefined&&logo===null&&body.logo_url!==null&&body.logo_url!=="")return respond({error:"رابط الشعار غير صالح أو لا ينتمي إلى ملفات هذا المكتب."},400);
        if(body.cover_url!==undefined&&cover===null&&body.cover_url!==null&&body.cover_url!=="")return respond({error:"رابط الغلاف غير صالح أو لا ينتمي إلى ملفات هذا المكتب."},400);
        if(body.is_public!==undefined&&typeof body.is_public!=="boolean")return respond({error:"قيمة إظهار المكتب يجب أن تكون نعم أو لا."},400);
        const patch:any={name,slug,description:String(body.description??"").slice(0,1200),updated_at:new Date().toISOString()};
        if(body.logo_url!==undefined)patch.logo_url=logo;
        if(body.cover_url!==undefined)patch.cover_url=cover;
        if(body.contact_phone!==undefined)patch.contact_phone=String(body.contact_phone).slice(0,40);
        if(body.whatsapp!==undefined)patch.whatsapp=String(body.whatsapp).replace(/\D/g,"").slice(0,20);
        if(body.is_public!==undefined)patch.is_public=body.is_public;
        const {data:updated,error}=await admin.from("offices").update(patch).eq("id",officeId).select("id,name,slug,description,logo_url,cover_url,contact_phone,whatsapp,is_public,status,updated_at").single();
        if(error){if(error.code==="23505")return respond({error:"رابط المكتب مستخدم من مكتب آخر. اختر رابطاً مختلفاً."},409);throw error;}
        return respond({ok:true,office:updated});
      }
      case "set_office_status":{
        const officeId=String(body.office_id||"").trim(),status=String(body.status||"");
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(officeId)||!["active","suspended","closed"].includes(status))return respond({error:"بيانات حالة المكتب غير صحيحة."},400);
        const {data:existing,error:lookupError}=await admin.from("offices").select("id,status").eq("id",officeId).maybeSingle();
        if(lookupError)throw lookupError;
        if(!existing)return respond({error:"المكتب غير موجود."},404);
        const {data:updated,error:updateError}=await admin.from("offices").update({status,updated_at:new Date().toISOString()}).eq("id",officeId).select("id,status,updated_at").single();
        if(updateError)throw updateError;
        return respond({ok:true,office:updated});
      }
      case "list_sponsored_ads":{
        const now=new Date().toISOString();
        const {error:expireError}=await admin.from("sponsored_ads").update({status:"expired",updated_at:now}).eq("status","active").lte("ends_at",now);
        if(expireError)throw expireError;
        const {data,error}=await admin.from("sponsored_ads").select("*").order("created_at",{ascending:false}).limit(500);
        if(error)throw error;
        const ads=await Promise.all((data||[]).map(async ad=>{
          let preview_url=ad.creative_url||null;
          if(ad.creative_storage_path){
            const {data:signed,error:signedError}=await admin.storage.from("sponsored-ads").createSignedUrl(ad.creative_storage_path,900);
            if(!signedError)preview_url=signed?.signedUrl||null;
          }
          return {...ad,preview_url,effective_status:ad.status==="active"&&ad.ends_at&&new Date(ad.ends_at)<=new Date()?"expired":ad.status};
        }));
        return respond({ads});
      }
      case "update_sponsored_ad":{
        const id=String(body.ad_id||"").trim();
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return respond({error:"معرّف الإعلان الممول غير صالح."},400);
        const status=String(body.status||"pending_review");
        const paymentStatus=String(body.payment_status||"unpaid");
        const placement=String(body.placement||"");
        const currency=String(body.currency||"ل.س");
        const rawPrice=body.price===""||body.price==null?null:Number(body.price);
        const duration=body.duration_days===""||body.duration_days==null?null:Number(body.duration_days);
        const allowedStatuses=["pending_review","approved","active","paused","rejected","expired"];
        if(!allowedStatuses.includes(status))return respond({error:"حالة الإعلان الممول غير صحيحة."},400);
        if(!["unpaid","paid"].includes(paymentStatus))return respond({error:"حالة الدفع غير صحيحة."},400);
        if(!["ل.س","$","€"].includes(currency))return respond({error:"العملة غير صحيحة."},400);
        if(rawPrice!==null&&(!Number.isFinite(rawPrice)||rawPrice<0))return respond({error:"السعر غير صالح."},400);
        if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>365))return respond({error:"المدة يجب أن تكون بين يوم و365 يوماً."},400);
        if(placement&&!["home_top","home_middle","home_bottom"].includes(placement))return respond({error:"مكان الظهور غير صالح."},400);
        const {data:existing,error:lookupError}=await admin.from("sponsored_ads").select("id").eq("id",id).maybeSingle();
        if(lookupError)throw lookupError;if(!existing)return respond({error:"الإعلان الممول غير موجود."},404);
        const patch:any={status,payment_status:paymentStatus,price:rawPrice,currency,duration_days:duration,placement:placement||null,admin_notes:String(body.admin_notes||"").slice(0,2000),reviewed_by:authData.user.id,updated_at:new Date().toISOString()};
        if(status==="active"){
          if(paymentStatus!=="paid")return respond({error:"لا يمكن تفعيل الإعلان قبل تأكيد استلام المبلغ."},409);
          if(rawPrice===null||rawPrice<=0)return respond({error:"حدد قيمة الإعلان قبل التفعيل."},400);
          if(!duration||!placement)return respond({error:"حدد مدة الإعلان ومكان ظهوره قبل التفعيل."},400);
          const startsAt=body.starts_at?new Date(String(body.starts_at)):new Date();
          if(Number.isNaN(startsAt.getTime()))return respond({error:"تاريخ بداية الإعلان غير صالح."},400);
          patch.starts_at=startsAt.toISOString();
          patch.ends_at=new Date(startsAt.getTime()+duration*86400000).toISOString();
        }else if(body.starts_at){
          const startsAt=new Date(String(body.starts_at));
          if(Number.isNaN(startsAt.getTime()))return respond({error:"تاريخ بداية الإعلان غير صالح."},400);
          patch.starts_at=startsAt.toISOString();
          if(duration)patch.ends_at=new Date(startsAt.getTime()+duration*86400000).toISOString();
        }
        const {data:updated,error:updateError}=await admin.from("sponsored_ads").update(patch).eq("id",id).select("*").single();
        if(updateError)throw updateError;
        return respond({ok:true,ad:updated,message:status==="active"?"تم تفعيل الإعلان الممول.":status==="rejected"?"تم رفض طلب الإعلان.":"تم حفظ بيانات الإعلان الممول."});
      }
      default:return respond({error:"طلب غير معروف."},400);
    }
  }catch(e){return respond({error:e instanceof Error?e.message:"حدث خطأ غير متوقع."},500);}
});