import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const allowedMime = new Set(["image/jpeg","image/png","image/webp","video/mp4","video/webm"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async (req) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: cors });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) throw new Error("إعدادات الخدمة الخلفية غير مكتملة.");
    const raw = await req.text();
    if (raw.length > 200_000) return respond({ error: "حجم الطلب أكبر من المسموح." }, 413);
    const body = JSON.parse(raw || "{}");
    const action = String(body.action || "");
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

    // Inspect the stored object itself; client-declared MIME type and size are not trusted.
    const inspectCreative = async (path: string, creativeType: string) => {
      const { data, error } = await admin.storage.from("sponsored-ads").info(path);
      if (error || !data) {
        return { valid: false, message: "تعذر التحقق من ملف المادة الإعلانية المخزّن." };
      }
      const contentType = String(data.contentType || "").toLowerCase();
      const size = Number(data.size || 0);
      const typeMatches = creativeType === "image"
        ? contentType.startsWith("image/")
        : creativeType === "video" ? contentType.startsWith("video/") : false;
      const valid = allowedMime.has(contentType)
        && typeMatches
        && Number.isFinite(size)
        && size > 0
        && size <= 10 * 1024 * 1024;
      return {
        valid,
        message: "نوع الملف الفعلي أو حجمه لا يطابق شروط الإعلان الممول.",
      };
    };

    if (action === "active_ads") {
      const now = new Date().toISOString();
      const { data, error } = await admin.from("sponsored_ads")
        .select("id,category,creative_type,title,content_text,creative_storage_path,creative_url,target_url,placement,starts_at,ends_at")
        .eq("status", "active").lte("starts_at", now).gt("ends_at", now)
        .order("placement", { ascending: true }).order("created_at", { ascending: false });
      if (error) throw error;
      const ads = await Promise.all((data || []).map(async (ad) => {
        let media_url = ad.creative_url || null;
        if (ad.creative_storage_path) {
          const { data: signed, error: signedError } = await admin.storage.from("sponsored-ads")
            .createSignedUrl(ad.creative_storage_path, 3600);
          if (!signedError) media_url = signed?.signedUrl || null;
        }
        return {
          id: ad.id, category: ad.category, creative_type: ad.creative_type,
          title: ad.title, content_text: ad.content_text, media_url,
          target_url: ad.target_url, placement: ad.placement
        };
      }));
      return respond({ ads });
    }

    if (action === "list_admin_ads" || action === "update_admin_ad" || action === "admin_create_upload" || action === "admin_cleanup_upload") {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return respond({ error: "يلزم تسجيل الدخول." }, 401);
      const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await caller.auth.getUser();
      if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة." }, 401);
      const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", authData.user.id).maybeSingle();
      if (profileError || profile?.role !== "admin") return respond({ error: "هذه الإدارة مخصصة لمدير المنصة فقط." }, 403);

      if (action === "admin_cleanup_upload") {
        const adId = String(body.ad_id || "").trim();
        const path = String(body.path || "");
        if (!uuidPattern.test(adId) || !path.startsWith(`approved/${adId}/`) || path.includes("..")) return respond({ error: "مسار المادة المصممة غير صالح." }, 400);
        const { data: used, error: usedError } = await admin.from("sponsored_ads").select("id").eq("creative_storage_path", path).maybeSingle();
        if (usedError) throw usedError;
        if (used) return respond({ error: "المادة مرتبطة بإعلان ولا يمكن حذفها." }, 409);
        const { error } = await admin.storage.from("sponsored-ads").remove([path]);
        if (error) throw error;
        return respond({ ok: true });
      }

      if (action === "admin_create_upload") {
        const adId = String(body.ad_id || "").trim();
        if (!uuidPattern.test(adId)) return respond({ error: "معرّف الإعلان غير صالح." }, 400);
        const { data: ad, error: adError } = await admin.from("sponsored_ads").select("id,creative_type").eq("id", adId).maybeSingle();
        if (adError) throw adError;
        if (!ad) return respond({ error: "الإعلان الممول غير موجود." }, 404);
        const fileName = String(body.file_name || "").split(/[\\/]/).pop() || "creative";
        const contentType = String(body.content_type || "").toLowerCase();
        const fileSize = Number(body.file_size || 0);
        if (!allowedMime.has(contentType)) return respond({ error: "نوع الملف غير مدعوم." }, 400);
        if (ad.creative_type === "image" && !contentType.startsWith("image/")) return respond({ error: "هذا الإعلان يحتاج إلى صورة." }, 400);
        if (ad.creative_type === "video" && !contentType.startsWith("video/")) return respond({ error: "هذا الإعلان يحتاج إلى فيديو." }, 400);
        if (ad.creative_type === "text") return respond({ error: "الإعلان النصي لا يحتاج إلى ملف." }, 400);
        if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 10 * 1024 * 1024) return respond({ error: "حجم الملف يجب ألا يتجاوز 10 ميغابايت." }, 400);
        const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.[^.]*$/, "").slice(0, 70);
        const extension = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
        const path = `approved/${adId}/${crypto.randomUUID()}-${safeName || "creative"}.${extension}`;
        const { data, error } = await admin.storage.from("sponsored-ads").createSignedUploadUrl(path);
        if (error) throw error;
        return respond({ ad_id: adId, path, token: data.token, signed_url: data.signedUrl });
      }

      if (action === "list_admin_ads") {
        const now = new Date().toISOString();
        const { error: expireError } = await admin.from("sponsored_ads").update({ status: "expired", updated_at: now }).eq("status", "active").lte("ends_at", now);
        if (expireError) throw expireError;
        const { data, error } = await admin.from("sponsored_ads").select("*").order("created_at", { ascending: false }).limit(500);
        if (error) throw error;
        const ads = await Promise.all((data || []).map(async (ad) => {
          let preview_url = ad.creative_url || null;
          if (ad.creative_storage_path) {
            const { data: signed, error: signedError } = await admin.storage.from("sponsored-ads").createSignedUrl(ad.creative_storage_path, 900);
            if (!signedError) preview_url = signed?.signedUrl || null;
          }
          return { ...ad, preview_url };
        }));
        return respond({ ads });
      }

      const id = String(body.ad_id || "").trim();
      if (!uuidPattern.test(id)) return respond({ error: "معرّف الإعلان الممول غير صالح." }, 400);
      const status = String(body.status || "pending_review");
      const paymentStatus = String(body.payment_status || "unpaid");
      const placement = String(body.placement || "");
      const currency = String(body.currency || "ل.س");
      const rawPrice = body.price === "" || body.price == null ? null : Number(body.price);
      const duration = body.duration_days === "" || body.duration_days == null ? null : Number(body.duration_days);
      if (!["pending_review","approved","active","paused","rejected","expired"].includes(status)) return respond({ error: "حالة الإعلان الممول غير صحيحة." }, 400);
      if (!["unpaid","paid"].includes(paymentStatus)) return respond({ error: "حالة الدفع غير صحيحة." }, 400);
      if (!["ل.س","$","€"].includes(currency)) return respond({ error: "العملة غير صحيحة." }, 400);
      if (rawPrice !== null && (!Number.isFinite(rawPrice) || rawPrice < 0)) return respond({ error: "السعر غير صالح." }, 400);
      if (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 365)) return respond({ error: "المدة يجب أن تكون بين يوم و365 يوماً." }, 400);
      if (placement && !["home_top","home_middle","home_bottom"].includes(placement)) return respond({ error: "مكان الظهور غير صالح." }, 400);
      const { data: existing, error: lookupError } = await admin.from("sponsored_ads").select("id,creative_type,content_text,creative_storage_path,creative_url").eq("id", id).maybeSingle();
      if (lookupError) throw lookupError;
      if (!existing) return respond({ error: "الإعلان الممول غير موجود." }, 404);
      const patch: Record<string, unknown> = {
        status, payment_status: paymentStatus, price: rawPrice, currency, duration_days: duration,
        placement: placement || null, admin_notes: String(body.admin_notes || "").slice(0, 2000),
        reviewed_by: authData.user.id, updated_at: new Date().toISOString()
      };
      if (status === "active") {
        if (paymentStatus !== "paid") return respond({ error: "لا يمكن تفعيل الإعلان قبل تأكيد استلام المبلغ." }, 409);
        if (rawPrice === null || rawPrice <= 0) return respond({ error: "حدد قيمة الإعلان قبل التفعيل." }, 400);
        if (!duration || !placement) return respond({ error: "حدد مدة الإعلان ومكان ظهوره قبل التفعيل." }, 400);
        const startsAt = body.starts_at ? new Date(String(body.starts_at)) : new Date();
        if (Number.isNaN(startsAt.getTime())) return respond({ error: "تاريخ بداية الإعلان غير صالح." }, 400);
        patch.starts_at = startsAt.toISOString();
        patch.ends_at = new Date(startsAt.getTime() + duration * 86400000).toISOString();
      } else if (body.starts_at) {
        const startsAt = new Date(String(body.starts_at));
        if (Number.isNaN(startsAt.getTime())) return respond({ error: "تاريخ بداية الإعلان غير صالح." }, 400);
        patch.starts_at = startsAt.toISOString();
        if (duration) patch.ends_at = new Date(startsAt.getTime() + duration * 86400000).toISOString();
      }
      if (body.creative_storage_path) {
        const creativePath = String(body.creative_storage_path);
        if (!creativePath.startsWith(`approved/${id}/`) || creativePath.includes("..")) return respond({ error: "مسار المادة الإعلانية غير صالح." }, 400);
        const folder = `approved/${id}`;
        const { data: files, error: filesError } = await admin.storage.from("sponsored-ads").list(folder);
        if (filesError) throw filesError;
        const leaf = creativePath.split("/").pop();
        if (!(files || []).some(file => file.name === leaf)) return respond({ error: "لم يتم العثور على الملف المصمم المرفق." }, 400);
        patch.creative_storage_path = creativePath;
        patch.creative_url = null;
      } else if (Object.prototype.hasOwnProperty.call(body, "creative_url") && String(body.creative_url || "").trim()) {
        const creativeUrl = String(body.creative_url).trim();
        let parsed: URL; try { parsed = new URL(creativeUrl); } catch { return respond({ error: "رابط المادة الإعلانية غير صالح." }, 400); }
        if (parsed.protocol !== "https:") return respond({ error: "يجب أن يبدأ رابط المادة الإعلانية بـ HTTPS." }, 400);
        patch.creative_url = creativeUrl;
        patch.creative_storage_path = null;
      }
      if (status === "active") {
        const finalPath = Object.prototype.hasOwnProperty.call(patch, "creative_storage_path")
          ? patch.creative_storage_path as string | null
          : existing.creative_storage_path;
        const finalUrl = Object.prototype.hasOwnProperty.call(patch, "creative_url")
          ? patch.creative_url as string | null
          : existing.creative_url;

        if (existing.creative_type === "text") {
          if (String(existing.content_text || "").trim().length < 3) {
            return respond({ error: "لا يمكن تفعيل الإعلان النصي قبل وجود نص نهائي." }, 409);
          }
        } else {
          if (!finalPath && !finalUrl) {
            return respond({ error: "لا يمكن تفعيل الإعلان قبل إرفاق المادة الإعلانية النهائية." }, 409);
          }
          if (finalPath) {
            const inspected = await inspectCreative(String(finalPath), existing.creative_type);
            if (!inspected.valid) return respond({ error: inspected.message }, 400);
          }
        }
      }

      const { data: updated, error: updateError } = await admin.from("sponsored_ads").update(patch).eq("id", id).select("*").single();
      if (updateError) throw updateError;
      return respond({ ok: true, ad: updated, message: status === "active" ? "تم تفعيل الإعلان الممول." : status === "rejected" ? "تم رفض طلب الإعلان." : "تم حفظ بيانات الإعلان الممول." });
    }

    if (action === "create_upload") {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return respond({ error: "سجّل الدخول بحسابك المجاني قبل إرسال طلب الإعلان." }, 401);
      const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await caller.auth.getUser();
      if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة. سجّل الدخول مجدداً." }, 401);
      const userId = authData.user.id;
      const requestId = String(body.request_id || "");
      const fileName = String(body.file_name || "").split(/[\\/]/).pop() || "creative";
      const contentType = String(body.content_type || "").toLowerCase();
      const creativeType = String(body.creative_type || "");
      const fileSize = Number(body.file_size || 0);
      if (!uuidPattern.test(requestId)) return respond({ error: "معرّف طلب الإعلان غير صالح." }, 400);
      if (!["image", "video"].includes(creativeType)) return respond({ error: "نوع الإعلان لا يقبل ملفاً مرفقاً." }, 400);
      if (!allowedMime.has(contentType)) return respond({ error: "نوع الملف غير مدعوم. استخدم صورة JPG أو PNG أو WebP أو فيديو MP4 أو WebM." }, 400);
      if (creativeType === "image" && !contentType.startsWith("image/")) return respond({ error: "نوع الإعلان صورة؛ ارفع ملف صورة." }, 400);
      if (creativeType === "video" && !contentType.startsWith("video/")) return respond({ error: "نوع الإعلان فيديو؛ ارفع ملف فيديو." }, 400);
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 10 * 1024 * 1024) return respond({ error: "حجم الملف يجب ألا يتجاوز 10 ميغابايت." }, 400);
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.[^.]*$/, "").slice(0, 70);
      const extension = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
      const path = `requests/${userId}/${requestId}/${crypto.randomUUID()}-${safeName || "creative"}.${extension}`;
      const { data, error } = await admin.storage.from("sponsored-ads").createSignedUploadUrl(path);
      if (error) throw error;
      return respond({ request_id: requestId, path, token: data.token, signed_url: data.signedUrl });
    }

    if (action === "cleanup_upload") {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return respond({ error: "يلزم تسجيل الدخول." }, 401);
      const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await caller.auth.getUser();
      if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة." }, 401);
      const userId = authData.user.id;
      const path = String(body.path || "");
      if (!path.startsWith(`requests/${userId}/`) || !/^requests\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,140}$/.test(path) || path.includes("..")) return respond({ error: "مسار الملف غير صالح." }, 400);
      const { data: used, error: usedError } = await admin.from("sponsored_ads").select("id").eq("creative_storage_path", path).maybeSingle();
      if (usedError) throw usedError;
      if (used) return respond({ error: "الملف مرتبط بطلب إعلان ولا يمكن حذفه." }, 409);
      const { error } = await admin.storage.from("sponsored-ads").remove([path]);
      if (error) throw error;
      return respond({ ok: true });
    }

    if (action === "submit_request") {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return respond({ error: "سجّل الدخول بحسابك المجاني قبل إرسال طلب الإعلان." }, 401);
      const caller = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await caller.auth.getUser();
      if (authError || !authData.user) return respond({ error: "جلسة الدخول غير صالحة. سجّل الدخول مجدداً." }, 401);
      const userId = authData.user.id;
      const requestId = String(body.request_id || "");
      const advertiserName = String(body.advertiser_name || "").trim();
      const email = String(body.advertiser_email || "").trim().toLowerCase();
      const phone = String(body.contact_phone || "").trim();
      const whatsapp = String(body.whatsapp || "").replace(/\D/g, "").slice(0, 20);
      const category = String(body.category || "other");
      const creativeType = String(body.creative_type || "");
      const title = String(body.title || "").trim();
      const contentText = String(body.content_text || "").trim();
      const creativePath = String(body.creative_storage_path || "");
      const creativeUrl = String(body.creative_url || "").trim();
      const targetUrl = String(body.target_url || "").trim();
      const needsDesign = body.needs_design === true;
      const requestedPlacement = String(body.requested_placement || "").trim().slice(0, 100);
      const requestedDuration = body.requested_duration_days === "" || body.requested_duration_days == null
        ? null : Number(body.requested_duration_days);

      if (!uuidPattern.test(requestId)) return respond({ error: "معرّف الطلب غير صالح." }, 400);
      if (advertiserName.length < 2 || advertiserName.length > 120) return respond({ error: "اكتب اسم المعلن بشكل صحيح." }, 400);
      if (phone.replace(/[^0-9+]/g, "").length < 6) return respond({ error: "رقم التواصل مطلوب." }, 400);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respond({ error: "البريد الإلكتروني غير صالح." }, 400);
      if (!["real_estate","clothing","perfumes","services","other"].includes(category)) return respond({ error: "تصنيف الإعلان غير صالح." }, 400);
      if (!["image","video","text"].includes(creativeType)) return respond({ error: "نوع الإعلان غير صالح." }, 400);
      if (title.length < 2 || title.length > 140) return respond({ error: "عنوان الإعلان مطلوب (2 إلى 140 حرفاً)." }, 400);
      if (contentText.length > 5000) return respond({ error: "نص الإعلان أطول من المسموح." }, 400);
      if (requestedDuration !== null && (!Number.isInteger(requestedDuration) || requestedDuration < 1 || requestedDuration > 365)) return respond({ error: "المدة المطلوبة يجب أن تكون بين يوم و365 يوماً." }, 400);
      if (creativeUrl) {
        let parsed: URL; try { parsed = new URL(creativeUrl); } catch { return respond({ error: "رابط المادة الإعلانية غير صالح." }, 400); }
        if (parsed.protocol !== "https:") return respond({ error: "يجب أن يبدأ رابط المادة الإعلانية بـ HTTPS." }, 400);
      }
      if (targetUrl) {
        let parsed: URL; try { parsed = new URL(targetUrl); } catch { return respond({ error: "رابط وجهة الإعلان غير صالح." }, 400); }
        if (parsed.protocol !== "https:") return respond({ error: "يجب أن يبدأ رابط وجهة الإعلان بـ HTTPS." }, 400);
      }
      if (creativeType === "text" && contentText.length < 3) return respond({ error: "اكتب نص الإعلان." }, 400);
      if (creativeType !== "text" && !needsDesign && !creativePath && !creativeUrl) return respond({ error: "أرفق صورة أو فيديو جاهزاً، أو اختر طلب تجهيز الإعلان." }, 400);
      if (creativeType !== "text" && needsDesign && !creativePath && !creativeUrl && contentText.length < 5) return respond({ error: "اكتب وصفاً مختصراً للمادة التي تريد تجهيزها." }, 400);

      if (creativePath) {
        if (!creativePath.startsWith(`requests/${userId}/${requestId}/`) || creativePath.includes("..")) return respond({ error: "مسار ملف الإعلان غير صالح." }, 400);
        const inspected = await inspectCreative(creativePath, creativeType);
        if (!inspected.valid) return respond({ error: inspected.message }, 400);
      }

      const { data, error } = await admin.from("sponsored_ads").insert({
        advertiser_name: advertiserName, advertiser_email: email || null, requested_by: userId,
        contact_phone: phone, whatsapp: whatsapp || null, category,
        creative_type: creativeType, title, content_text: contentText || null,
        creative_storage_path: creativePath || null, creative_url: creativeUrl || null,
        target_url: targetUrl || null, needs_design: needsDesign,
        requested_placement: requestedPlacement || null,
        requested_duration_days: requestedDuration, status: "pending_review", payment_status: "unpaid"
      }).select("id").single();
      if (error) throw error;
      return respond({ ok: true, id: data.id, message: "وصل طلب الإعلان الممول. سيُراجع أولاً، وسنتواصل معك لتحديد السعر والمدة ومكان الظهور. لن يُنشر قبل الموافقة." });
    }

    return respond({ error: "طلب غير معروف." }, 400);
  } catch (error) {
    console.error("Sponsored ads API:", error);
    return respond({ error: error instanceof Error ? error.message : "حدث خطأ غير متوقع." }, 500);
  }
});
