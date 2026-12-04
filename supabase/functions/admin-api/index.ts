import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveSiteUrlForSupabaseProject } from "../shared/site-url.ts";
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
    const safeSiteUrl=():string|null=>resolveSiteUrlForSupabaseProject(url);
    const {data:profile,error:profileError}=await admin.from("profiles").select("role").eq("id",authData.user.id).maybeSingle();
    if(profileError||profile?.role!=="admin") return respond({error:"غير مصرح: هذه الوظيفة لمدير المنصة فقط."},403);
    const body=await req.json().catch(()=>({})), action=String(body.action||"");
    async function findUserByEmail(email:string){
      for(let page=1;page<=10;page++){const {data,error}=await admin.auth.admin.listUsers({page,perPage:1000});if(error)throw error;
        const found=data.users.find(u=>String(u.email||"").toLowerCase()===email);if(found)return found;if(data.users.length<1000)break;}
      return null;
    }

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
            const {error}=await admin.storage.from("property-images-draft-qa").remove(draftRemovable);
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
          const path=propertyImagePaths([image])[0];if(!path)throw new Error("إحدى الصور القديمة ليست ضمن مخزن الصور المعروف؛ أوقفنا تغيير الحالة لحماية خصوصيتها.");
          const slash=path.lastIndexOf("/"),folder=path.slice(0,slash),name=path.slice(slash+1);
          const {data:found,error:listError}=await admin.storage.from("property-images-draft-qa").list(folder,{search:name});
          if(listError)throw new Error("تعذر التحقق من النسخة الخاصة للصورة: "+listError.message);
          if(!(found||[]).some((item:any)=>item.name===name)){
            const {error:copyError}=await admin.storage.from("property-images").copy(path,path,{destinationBucket:"property-images-draft-qa"});
            if(copyError)throw new Error("تعذر تحويل صورة الإعلان إلى مساحة المراجعة الخاصة: "+copyError.message);
            copied.push(path);
          }
          next.push("draft:"+path);publicSources.push({image,path});
        }
        return {images:next,copied,publicSources};
      }catch(error){if(copied.length){const {error:rollbackError}=await admin.storage.from("property-images-draft-qa").remove(copied);if(rollbackError)console.error("Draft image rollback failed:",rollbackError.message);}throw error;}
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
    switch(action){
      case "get_maintenance":{
        const {data,error}=await admin.from("site_settings").select("maintenance_enabled,maintenance_message,updated_at").eq("id",true).single();
        if(error)throw error;
        return respond({settings:data});
      }
      case "set_maintenance":{
        if(typeof body.enabled!=="boolean")return respond({error:"حدد ما إذا كانت المنصة متوقفة أو تعمل."},400);
        const message=String(body.message||"").trim();
        if(message.length<3||message.length>1000)return respond({error:"اكتب رسالة بين 3 و1000 حرف."},400);
        const {data,error}=await admin.from("site_settings").update({maintenance_enabled:body.enabled,maintenance_message:message,updated_at:new Date().toISOString(),updated_by:authData.user.id}).eq("id",true).select("maintenance_enabled,maintenance_message,updated_at").single();
        if(error)throw error;
        return respond({ok:true,settings:data,message:body.enabled?"تم إيقاف المنصة العامة مؤقتاً.":"تمت إعادة تشغيل المنصة العامة."});
      }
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
        const redirectTo=safeSiteUrl();if(!redirectTo)return respond({error:"تعذر تحديد رابط التأكيد الآمن لهذه البيئة؛ تم إيقاف إرسال التأكيد."},503);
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
        const {data:existing,error:lookupError}=await admin.from("listings").select("id,status,images").eq("id",listingId).maybeSingle();
        if(lookupError)throw lookupError;
        if(!existing)return respond({error:"الإعلان غير موجود."},404);
        if(status!=="published"){
            const moved=await privatizeListingImages(existing.images);
            try{
                const {data:updated,error:updateError}=await admin.from("listings").update({status,images:moved.images,updated_at:new Date().toISOString()}).eq("id",listingId).select("id,status").single();
                if(updateError)throw updateError;
                const cleanupOk=await cleanupPrivatizedPublicImages(moved.publicSources);
                return respond({ok:true,listing:updated,cleanup_warning:!cleanupOk});
            }catch(error){
                if(moved.copied.length){const {error:rollbackError}=await admin.storage.from("property-images-draft-qa").remove(moved.copied);if(rollbackError)console.error("Draft rollback after admin status change failed:",rollbackError.message);}
                throw error;
            }
        }
        const currentImages=Array.isArray(existing.images)?existing.images:[];
        const draftItems=currentImages.filter((image):image is string=>typeof image==="string"&&image.startsWith("draft:"));
        const draftPaths=draftItems.map(draftImagePath);
        if(draftPaths.some(path=>!path))return respond({error:"يحتوي الإعلان على مسار صورة مؤقتة غير صالح؛ لم يتم نشر الإعلان."},400);
        const copiedPaths:string[]=[],publishedImages:string[]=[];
        try{
            for(const image of currentImages){
                if(typeof image!=="string")continue;
                if(image.startsWith("draft:")){
                    const path=draftImagePath(image);
                    if(!path)throw new Error("مسار صورة مؤقتة غير صالح.");
                    const slash=path.lastIndexOf("/"),folder=path.slice(0,slash),name=path.slice(slash+1);
                    const {data:existingPublic,error:listError}=await admin.storage.from("property-images").list(folder,{search:name});
                    if(listError)throw new Error("تعذر التحقق من وجود الصورة ضمن الصور المنشورة: "+listError.message);
                    const alreadyPublic=(existingPublic||[]).some((item:any)=>item.name===name);
                    if(!alreadyPublic){
                        const {error:copyError}=await admin.storage.from("property-images-draft-qa").copy(path,path,{destinationBucket:"property-images"});
                        if(copyError)throw new Error("تعذر نقل إحدى الصور المؤقتة إلى صور الإعلانات المنشورة: "+copyError.message);
                        copiedPaths.push(path);
                    }
                    const {data}=admin.storage.from("property-images").getPublicUrl(path);
                    publishedImages.push(data.publicUrl);
                }else publishedImages.push(image);
            }
            const {data:updated,error:updateError}=await admin.from("listings").update({status,images:publishedImages,updated_at:new Date().toISOString()}).eq("id",listingId).select("id,status").single();
            if(updateError)throw updateError;
            let cleanupWarning=false;
            if(draftPaths.length){
                const removableDraftPaths:string[]=[];
                for(const draftImage of [...new Set(draftItems)]){
                    const {data:references,error:referenceError}=await admin.from("listings").select("id").contains("images",[draftImage]).limit(1);
                    if(referenceError){
                        cleanupWarning=true;
                        console.error("Published draft image shared-reference check failed:",referenceError.message);
                        continue;
                    }
                    if(!references?.length){
                        const path=draftImagePath(draftImage);
                        if(path)removableDraftPaths.push(path);
                    }
                }
                if(removableDraftPaths.length){
                    const {error:removeError}=await admin.storage.from("property-images-draft-qa").remove([...new Set(removableDraftPaths)]);
                    if(removeError){cleanupWarning=true;console.error("Published draft image cleanup failed:",removeError.message);}
                }
            }
            return respond({ok:true,listing:updated,cleanup_warning:cleanupWarning,message:cleanupWarning?"تم نشر الإعلان، لكن تعذر حذف بعض النسخ المؤقتة.":"تم نشر الإعلان."});
        }catch(error){
            if(copiedPaths.length){
                const {error:rollbackError}=await admin.storage.from("property-images").remove(copiedPaths);
                if(rollbackError)console.error("Public image rollback failed:",rollbackError.message);
            }
            throw error;
        }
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
          const redirectTarget=safeSiteUrl();
          if(!redirectTarget){await admin.from("offices").delete().eq("id",office.id);return respond({error:"تعذر تحديد رابط التأكيد الآمن لهذه البيئة؛ تم إيقاف إرسال الدعوة."},503);}
          redirectTo=redirectTarget;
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
      default:return respond({error:"طلب غير معروف."},400);
    }
  }catch(e){return respond({error:e instanceof Error?e.message:"حدث خطأ غير متوقع."},500);}
});