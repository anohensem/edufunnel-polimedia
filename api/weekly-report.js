/**
 * Vercel Serverless API: /api/weekly-report
 * - GET  : Dipanggil oleh n8n (Schedule Trigger / Webhook) untuk mengambil rekap analitik user
 *          (kalkulator per prodi, prodi & kata kunci chatbot, pencarian & klik web) dari Cloud Firestore.
 * - POST : Dipanggil oleh n8n setelah AI Gemini membuat ringkasan laporan mingguan untuk menyimpannya
 *          ke koleksi Firestore `weekly_reports` agar tampil di menu Laporan Admin website.
 */

const DEFAULT_PROJECT_ID = "edufunnel-polimedia";
const DEFAULT_WEB_API_KEY = "AIzaSyDMrCaqEf9BLWKRkHcCDR1GRfg49Ur2_1E";
const DEFAULT_ADMIN_EMAIL = "edufunnelpolimedia@gmail.com";

const PRODI_ALIASES = [
  { prodi: "D3 Desain Grafis (PSDKU Medan/Makassar)", patterns: ["psdku", "medan", "makassar"] },
  { prodi: "D3 Desain Grafis", patterns: ["desain grafis", "dkv", "grafis"] },
  { prodi: "D4 Desain Mode", patterns: ["desain mode", "fashion", "tata busana", "busana", "mode"] },
  { prodi: "D4 Teknologi Rekayasa Multimedia", patterns: ["rekayasa multimedia", "multimedia", "trm"] },
  { prodi: "D4 Teknologi Permainan", patterns: ["teknologi permainan", "permainan", "game", "gim"] },
  { prodi: "D4 Animasi", patterns: ["animasi", "animator"] },
  { prodi: "D3 Penerbitan", patterns: ["penerbitan", "editorial", "penerbit"] },
  { prodi: "D3 Fotografi", patterns: ["fotografi", "fotografer", "foto"] },
  { prodi: "D3 Periklanan", patterns: ["periklanan", "advertising", "iklan"] },
  { prodi: "D3 Penyiaran", patterns: ["penyiaran", "broadcasting", "broadcast", "radio"] },
  { prodi: "D4 Produksi Film & TV", patterns: ["produksi film", "film", "perfilman", "sinematografi", "ftv"] },
  { prodi: "D3 Teknik Grafika", patterns: ["teknik grafika", "grafika", "percetakan", "cetak"] },
  { prodi: "D3 Pemeliharaan Mesin", patterns: ["pemeliharaan mesin", "teknik mesin", "mesin"] },
  { prodi: "D4 Teknologi Rekayasa Pengemasan", patterns: ["rekayasa pengemasan", "pengemasan", "packaging", "kemasan"] },
  { prodi: "D3 Seni Kuliner", patterns: ["seni kuliner", "kuliner", "tata boga", "boga", "chef"] },
  { prodi: "D4 Pengelolaan Perhotelan", patterns: ["pengelolaan perhotelan", "perhotelan", "hotel", "hospitality"] }
];

const PHRASE_KEYWORDS = [
  "peluang lolos", "peluang masuk", "nilai rapor", "skor utbk", "rasio keketatan",
  "daya tampung", "passing grade", "daftar ulang", "biaya kuliah", "prospek kerja",
  "program studi", "kalkulator simulasi", "jalur mandiri", "jalur snbp", "jalur snbt",
  "syarat daftar", "jadwal pmb"
];

const ID_STOPWORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "untuk", "pada", "dengan", "ini", "itu", "atau",
  "adalah", "apa", "saja", "bagaimana", "berapa", "dimana", "kapan", "siapa", "kenapa",
  "mengapa", "apakah", "bisa", "dapat", "akan", "sudah", "belum", "tidak", "bukan",
  "saya", "aku", "kamu", "anda", "kita", "kami", "mereka", "nya", "ya", "yah", "dong",
  "deh", "nih", "sih", "kak", "min", "halo", "hai", "hello", "selamat", "pagi", "siang",
  "sore", "malam", "tolong", "jelaskan", "tanya", "bertanya", "ingin", "mau", "kalau",
  "jika", "agar", "supaya", "tentang", "mengenai", "dalam", "oleh", "sebagai", "lebih",
  "paling", "sangat", "cukup", "hanya", "juga", "tetapi", "tapi", "namun", "karena",
  "sebab", "jadi", "maka", "cara", "bantu", "kasih", "terima", "makasih", "oke", "baik",
  "ada", "banyak", "sedikit", "semua", "setiap", "lain", "antara", "perbedaan", "sama",
  "polimedia", "edufunnel", "masuk", "kuliah", "daftar", "tahun", "orang"
]);

const PAGE_LABELS = {
  overview: "Dashboard Ringkasan",
  calculator: "Kalkulator Simulasi",
  chatbot: "Chatbot AI",
  funnel: "Tahapan Seleksi",
  channel: "Perbandingan Jalur",
  table: "Tabel Tahun & 16 Prodi"
};

function detectProdisInText(text) {
  const normalized = String(text || "").toLowerCase();
  if (!normalized.trim()) return [];
  const found = [];
  for (const entry of PRODI_ALIASES) {
    const matched = entry.patterns.some((pat) => {
      const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(normalized);
    });
    if (matched && !found.includes(entry.prodi)) found.push(entry.prodi);
  }
  return found;
}

function extractKeywordsFromText(text, maxKeywords = 6) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return [];
  const keywords = [];
  for (const phrase of PHRASE_KEYWORDS) {
    if (normalized.includes(phrase) && !keywords.includes(phrase)) keywords.push(phrase);
  }
  for (const token of normalized.split(/[\s/]+/)) {
    if (token.length < 3 || /^\d+$/.test(token) || ID_STOPWORDS.has(token)) continue;
    if (keywords.some((k) => k.includes(token))) continue;
    if (!keywords.includes(token)) keywords.push(token);
    if (keywords.length >= maxKeywords) break;
  }
  return keywords.slice(0, maxKeywords);
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== "object") return null;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ("mapValue" in val) {
    const obj = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  return null;
}

function fromFirestoreDoc(docObj) {
  const fields = docObj.fields || {};
  const result = { id: docObj.name ? docObj.name.split("/").pop() : "" };
  for (const [k, v] of Object.entries(fields)) {
    result[k] = fromFirestoreValue(v);
  }
  return result;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function signInAdminFirebase() {
  const apiKey = process.env.FIREBASE_WEB_API_KEY || DEFAULT_WEB_API_KEY;
  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const email = process.env.FIREBASE_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL;
  const password = process.env.FIREBASE_ADMIN_PASSWORD;

  if (!password) {
    throw new Error("Environment variable FIREBASE_ADMIN_PASSWORD belum diatur di Vercel.");
  }

  const resp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true })
    }
  );

  const data = await resp.json();
  if (!resp.ok || !data.idToken) {
    throw new Error(
      `Gagal login Admin Firebase di server: ${data?.error?.message || resp.status}`
    );
  }

  return { idToken: data.idToken, projectId, adminEmail: email };
}

async function listFirestoreCollection(projectId, idToken, collectionName) {
  const docs = [];
  let pageToken = "";
  let guard = 0;

  while (guard < 5) {
    guard += 1;
    const url = new URL(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}`
    );
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${idToken}` }
    });

    if (!resp.ok) {
      if (resp.status === 404) return [];
      const text = await resp.text();
      throw new Error(`Gagal membaca koleksi ${collectionName}: ${resp.status} ${text}`);
    }

    const json = await resp.json();
    if (Array.isArray(json.documents)) {
      for (const d of json.documents) {
        docs.push(fromFirestoreDoc(d));
      }
    }

    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return docs;
}

function getItemMs(item, tsField = "created_at", msField = "created_at_ms") {
  if (typeof item?.[msField] === "number") return item[msField];
  if (typeof item?.[tsField] === "string") {
    const parsed = Date.parse(item[tsField]);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

function sortCounts(map, limit = 10) {
  return Object.entries(map)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function aggregateAnalytics({ simulations, chatSessions, activities, profiles, days }) {
  const now = Date.now();
  const cutoffMs = days > 0 ? now - days * 24 * 60 * 60 * 1000 : 0;

  const filteredSims = simulations.filter((s) => !cutoffMs || getItemMs(s) >= cutoffMs);
  const filteredActs = activities.filter((a) => !cutoffMs || getItemMs(a) >= cutoffMs);
  const filteredChats = chatSessions.filter(
    (c) => !cutoffMs || getItemMs(c, "updated_at", "updated_at_ms") >= cutoffMs
  );

  const activeUsers = new Set();
  const calcProdi = {};
  const calcJalur = {};
  const chatProdi = {};
  const chatKeywords = {};
  const searchKeywords = {};
  const pageClicks = {};
  const sampleQuestions = [];

  for (const sim of filteredSims) {
    if (sim.uid) activeUsers.add(sim.uid);
    if (sim.prodi) calcProdi[sim.prodi] = (calcProdi[sim.prodi] || 0) + 1;
    if (sim.jalur) calcJalur[sim.jalur] = (calcJalur[sim.jalur] || 0) + 1;
  }

  let chatEventsCount = 0;
  for (const act of filteredActs) {
    if (act.uid) activeUsers.add(act.uid);
    if (act.event_type === "page_view" && act.page && act.page !== "admin_reports") {
      const label = PAGE_LABELS[act.page] || act.page;
      pageClicks[label] = (pageClicks[label] || 0) + 1;
    }
    if (act.event_type === "prodi_search") {
      const q = String(act.query_text || "").trim().toLowerCase();
      if (q.length >= 2) searchKeywords[q] = (searchKeywords[q] || 0) + 1;
      const prodis = Array.isArray(act.detected_prodis) && act.detected_prodis.length
        ? act.detected_prodis
        : detectProdisInText(q);
      for (const p of prodis) chatProdi[p] = (chatProdi[p] || 0) + 1;
    }
    if (act.event_type === "chatbot_question") {
      chatEventsCount += 1;
      const q = String(act.query_text || "").trim();
      if (q && sampleQuestions.length < 12) sampleQuestions.push(q);
      const prodis = Array.isArray(act.detected_prodis) && act.detected_prodis.length
        ? act.detected_prodis
        : detectProdisInText(q);
      for (const p of prodis) chatProdi[p] = (chatProdi[p] || 0) + 1;
      const kws = Array.isArray(act.keywords) && act.keywords.length
        ? act.keywords
        : extractKeywordsFromText(q);
      for (const kw of kws) chatKeywords[kw] = (chatKeywords[kw] || 0) + 1;
    }
  }

  let chatSessionMsgsCount = 0;
  for (const session of filteredChats) {
    if (session.uid) activeUsers.add(session.uid);
    const msgs = Array.isArray(session.messages) ? session.messages : [];
    const userMsgs = msgs.filter((m) => m && m.role === "user" && m.content);
    chatSessionMsgsCount += userMsgs.length;

    if (chatEventsCount === 0) {
      for (const m of userMsgs) {
        const text = String(m.content).trim();
        if (text && sampleQuestions.length < 12) sampleQuestions.push(text);
        for (const p of detectProdisInText(text)) chatProdi[p] = (chatProdi[p] || 0) + 1;
        for (const kw of extractKeywordsFromText(text)) chatKeywords[kw] = (chatKeywords[kw] || 0) + 1;
      }
    }
  }

  const endDate = new Date(now);
  const startDate = new Date(cutoffMs || now - 7 * 24 * 60 * 60 * 1000);
  const fmt = (d) =>
    d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });

  return {
    period_days: days,
    period_start: startDate.toISOString(),
    period_end: endDate.toISOString(),
    period_label: `${fmt(startDate)} – ${fmt(endDate)}`,
    total_registered_users: profiles.length,
    total_active_users: activeUsers.size,
    total_simulations: filteredSims.length,
    total_chat_questions: Math.max(chatEventsCount, chatSessionMsgsCount),
    total_activities: filteredActs.length,
    top_calculator_prodi: sortCounts(calcProdi, 10),
    top_calculator_jalur: sortCounts(calcJalur, 5),
    top_chatbot_prodi: sortCounts(chatProdi, 10),
    top_chatbot_keywords: sortCounts(chatKeywords, 15),
    top_search_keywords: sortCounts(searchKeywords, 10),
    top_pages: sortCounts(pageClicks, 10),
    sample_questions: sampleQuestions
  };
}

function isAuthorizedSecret(req) {
  const expected = process.env.ADMIN_REPORT_SECRET;
  if (!expected) return { ok: false, reason: "ADMIN_REPORT_SECRET belum diatur di Vercel Environment Variables." };
  const provided = req.headers["x-admin-secret"] || req.query?.secret || "";
  if (provided !== expected) return { ok: false, reason: "Unauthorized: x-admin-secret tidak valid." };
  return { ok: true };
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-secret");

  if (req.method === "OPTIONS") return res.status(200).end();

  const authCheck = isAuthorizedSecret(req);
  if (!authCheck.ok) {
    return res.status(authCheck.reason.includes("belum diatur") ? 503 : 401).json({
      success: false,
      error: authCheck.reason
    });
  }

  try {
    const { idToken, projectId, adminEmail } = await signInAdminFirebase();

    if (req.method === "GET") {
      const daysParam = Number(req.query?.days ?? 7);
      const days = Number.isFinite(daysParam) && daysParam >= 0 ? daysParam : 7;

      const [simulations, chatSessions, activities, profiles] = await Promise.all([
        listFirestoreCollection(projectId, idToken, "simulations"),
        listFirestoreCollection(projectId, idToken, "chat_sessions"),
        listFirestoreCollection(projectId, idToken, "user_activities"),
        listFirestoreCollection(projectId, idToken, "profiles")
      ]);

      const analytics = aggregateAnalytics({
        simulations,
        chatSessions,
        activities,
        profiles,
        days
      });

      const recipientEmail = process.env.ADMIN_REPORT_RECIPIENT_EMAIL || adminEmail;

      return res.status(200).json({
        success: true,
        generated_at: new Date().toISOString(),
        recipient_email: recipientEmail,
        report_title: `Laporan Mingguan EduFunnel (${analytics.period_label})`,
        analytics
      });
    }

    if (req.method === "POST") {
      const body = req.body || {};
      const nowMs = Date.now();
      const title =
        body.title ||
        `Laporan Mingguan EduFunnel (${new Date(nowMs).toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric"
        })})`;

      const summaryAi = String(body.summary_ai || body.output || body.reply || "").trim();
      if (!summaryAi) {
        return res.status(400).json({
          success: false,
          error: "Field summary_ai tidak boleh kosong saat menyimpan laporan mingguan."
        });
      }

      const docPayload = {
        fields: {
          title: toFirestoreValue(title),
          period_days: toFirestoreValue(Number(body.period_days ?? 7)),
          period_label: toFirestoreValue(String(body.period_label || "7 Hari Terakhir")),
          period_start: toFirestoreValue(String(body.period_start || "")),
          period_end: toFirestoreValue(String(body.period_end || new Date(nowMs).toISOString())),
          trigger_source: toFirestoreValue(String(body.trigger_source || "n8n_schedule")),
          summary_ai: toFirestoreValue(summaryAi),
          metrics: toFirestoreValue(body.metrics || {}),
          email_sent: toFirestoreValue(Boolean(body.email_sent)),
          recipient_email: toFirestoreValue(
            String(body.recipient_email || process.env.ADMIN_REPORT_RECIPIENT_EMAIL || adminEmail)
          ),
          created_by: toFirestoreValue(String(body.created_by || "n8n Automation")),
          created_at_ms: toFirestoreValue(nowMs),
          created_at: { timestampValue: new Date(nowMs).toISOString() }
        }
      };

      const writeResp = await fetch(
        `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/weekly_reports`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify(docPayload)
        }
      );

      const writeJson = await writeResp.json();
      if (!writeResp.ok) {
        throw new Error(
          `Gagal menyimpan laporan ke Firestore: ${writeJson?.error?.message || writeResp.status}`
        );
      }

      const reportId = writeJson.name ? writeJson.name.split("/").pop() : "";
      return res.status(200).json({
        success: true,
        report_id: reportId,
        title
      });
    }

    return res.status(405).json({ success: false, error: "Method not allowed" });
  } catch (err) {
    console.error("Error /api/weekly-report:", err);
    return res.status(500).json({
      success: false,
      error: err.message || "Terjadi kesalahan pada server weekly-report."
    });
  }
};
