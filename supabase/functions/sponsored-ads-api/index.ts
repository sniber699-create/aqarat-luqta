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

    if (action === "active_ads") {
      const now = new Date().toISOString();
      await admin.from("sponsored_ads").update({ status: "expired", updated_at: now })
        .eq("status", "active").lte("ends_at", now);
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

    if (action === "create_upload") {
      const requestId = String(body.request_id || "");
      const fileName = String(body.file_name || "").split(/[\\/]/).pop() || "creative";
      const contentType = String(body.content_type || "").toLowerCase();
      const fileSize = Number(body.file_size || 0);
      if (!uuidPattern.test(requestId)) return respond({ error: "معرّف طلب الإعلان غير صالح." }, 400);
      if (!allowedMime.has(contentType)) return respond({ error: "نوع الملف غير مدعوم. استخدم صورة JPG أو PNG أو WebP أو فيديو MP4 أو WebM." }, 400);
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 10 * 1024 * 1024) return respond({ error: "حجم الملف يجب ألا يتجاوز 10 ميغابايت." }, 400);
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\\.[^.]*$/, "").slice(0, 70);
      const extension = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
      const path = `requests/${requestId}/${crypto.randomUUID()}-${safeName || "creative"}.${extension}`;
      const { data, error } = await admin.storage.from("sponsored-ads").createSignedUploadUrl(path);
      if (error) throw error;
      return respond({ request_id: requestId, path, token: data.token, signed_url: data.signedUrl });
    }

    if (action === "submit_request") {
      const requestId = String(body.request_id || "");
      const advertiserName = String(body.advertiser_name || "").trim();
      const email = String(body.advertiser_email || "").trim().toLowerCase();
      const phone = String(body.contact_phone || "").trim();
      const whatsapp = String(body.whatsapp || "").replace(/\\D/g, "").slice(0, 20);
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
      if (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return respond({ error: "البريد الإلكتروني غير صالح." }, 400);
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

      if (creativePath) {
        if (!creativePath.startsWith(`requests/${requestId}/`) || creativePath.includes("..")) return respond({ error: "مسار ملف الإعلان غير صالح." }, 400);
        const folder = `requests/${requestId}`;
        const { data: files, error: listError } = await admin.storage.from("sponsored-ads").list(folder);
        if (listError) throw listError;
        const leaf = creativePath.split("/").pop();
        if (!(files || []).some(file => file.name === leaf)) return respond({ error: "لم يتم العثور على الملف المرفق. أعد رفعه ثم أرسل الطلب." }, 400);
      }

      const { data, error } = await admin.from("sponsored_ads").insert({
        advertiser_name: advertiserName, advertiser_email: email || null,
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
