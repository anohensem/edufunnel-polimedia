/**
 * Vercel Serverless API: /api/trigger-weekly-report
 * Dipanggil dari tombol "Generate Laporan Mingguan Sekarang" di halaman khusus Admin.
 * Memverifikasi Firebase ID Token bahwa pemanggil adalah Admin, lalu meneruskan trigger ke Webhook n8n.
 */

const DEFAULT_PROJECT_ID = "edufunnel-polimedia";
const DEFAULT_WEB_API_KEY = "AIzaSyDMrCaqEf9BLWKRkHcCDR1GRfg49Ur2_1E";
const DEFAULT_ADMIN_EMAIL = "edufunnelpolimedia@gmail.com";

async function verifyAdminCaller(idToken) {
  const apiKey = process.env.FIREBASE_WEB_API_KEY || DEFAULT_WEB_API_KEY;
  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;

  const lookupResp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken })
    }
  );

  const lookupData = await lookupResp.json();
  if (!lookupResp.ok || !Array.isArray(lookupData.users) || !lookupData.users.length) {
    return { isAdmin: false, reason: "Sesi login Firebase tidak valid atau sudah kedaluwarsa." };
  }

  const fbUser = lookupData.users[0];
  const email = String(fbUser.email || "").toLowerCase();
  const uid = fbUser.localId;

  if (email === DEFAULT_ADMIN_EMAIL) {
    return { isAdmin: true, email, uid };
  }

  // Cek role di dokumen Firestore `profiles/{uid}`
  try {
    const profileResp = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/profiles/${uid}`,
      { headers: { Authorization: `Bearer ${idToken}` } }
    );
    if (profileResp.ok) {
      const profileJson = await profileResp.json();
      const role = profileJson?.fields?.role?.stringValue || "";
      if (role === "admin") {
        return { isAdmin: true, email, uid };
      }
    }
  } catch (err) {
    console.warn("Gagal memeriksa profil admin:", err.message);
  }

  return { isAdmin: false, reason: "Akses ditolak: hanya akun Admin yang dapat menjalankan laporan otomatis." };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const authHeader = req.headers.authorization || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) {
    return res.status(401).json({ success: false, error: "Token autentikasi Firebase tidak ditemukan." });
  }

  const verified = await verifyAdminCaller(idToken);
  if (!verified.isAdmin) {
    return res.status(403).json({ success: false, error: verified.reason });
  }

  const webhookUrl = process.env.N8N_WEEKLY_REPORT_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(503).json({
      success: false,
      error:
        "Environment variable N8N_WEEKLY_REPORT_WEBHOOK_URL belum diatur di Vercel. Ikuti panduan di ADMIN_AUTOMATION_GUIDE.md."
    });
  }

  const { days = 7 } = req.body || {};
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true"
      },
      body: JSON.stringify({
        action: "generate_weekly_report",
        trigger_source: "admin_manual",
        days: Number(days) >= 0 ? Number(days) : 7,
        requested_by: verified.email,
        requested_at: new Date().toISOString()
      }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    const rawText = await resp.text();
    if (!resp.ok) {
      return res.status(502).json({
        success: false,
        error: `Webhook laporan n8n merespons status ${resp.status}. Pastikan workflow laporan mingguan di n8n sudah Published dan ngrok menyala.`
      });
    }

    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { message: rawText.trim() };
    }

    const item = Array.isArray(parsed) ? parsed[0] : parsed;
    return res.status(200).json({
      success: true,
      message: item?.message || "Laporan mingguan berhasil diproses n8n, disimpan ke Firestore, dan dikirim ke Email Admin.",
      report_id: item?.report_id || null,
      email_sent: item?.email_sent !== undefined ? Boolean(item.email_sent) : true
    });
  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err.name === "AbortError";
    return res.status(isTimeout ? 504 : 502).json({
      success: false,
      error: isTimeout
        ? "Waktu tunggu habis (45 detik). Workflow n8n mungkin masih memproses laporan di latar belakang — coba klik Refresh beberapa detik lagi."
        : "Gagal menghubungi Webhook laporan mingguan n8n. Pastikan Docker n8n dan ngrok sedang menyala."
    });
  }
};
