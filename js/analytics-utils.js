/**
 * Utilitas Analitik Aktivitas User untuk EduFunnel Polimedia
 * - Mendeteksi 16 Program Studi Polimedia dari pertanyaan Chatbot / pencarian
 * - Mengekstrak kata kunci (keywords) berbahasa Indonesia
 * - Mengagregasi data aktivitas, simulasi kalkulator, dan chat untuk Laporan Admin
 */

export const PRODI_ALIASES = [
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
  "peluang lolos",
  "peluang masuk",
  "nilai rapor",
  "skor utbk",
  "rasio keketatan",
  "daya tampung",
  "passing grade",
  "daftar ulang",
  "biaya kuliah",
  "prospek kerja",
  "program studi",
  "kalkulator simulasi",
  "jalur mandiri",
  "jalur snbp",
  "jalur snbt",
  "syarat daftar",
  "jadwal pmb"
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

export const PAGE_LABELS = {
  overview: "Dashboard Ringkasan",
  calculator: "Kalkulator Simulasi",
  chatbot: "Chatbot AI",
  funnel: "Tahapan Seleksi",
  channel: "Perbandingan Jalur",
  table: "Tabel Tahun & 16 Prodi",
  admin_reports: "Laporan Analitik Admin"
};

/**
 * Mendeteksi nama Program Studi Polimedia yang disebut dalam teks pertanyaan/pencarian.
 */
export function detectProdisInText(text) {
  const normalized = String(text || "").toLowerCase();
  if (!normalized.trim()) return [];

  const found = [];
  for (const entry of PRODI_ALIASES) {
    const matched = entry.patterns.some((pat) => {
      const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
      return regex.test(normalized);
    });
    if (matched && !found.includes(entry.prodi)) {
      found.push(entry.prodi);
    }
  }
  return found;
}

/**
 * Mengekstrak kata kunci penting dari pertanyaan Chatbot atau kotak pencarian.
 */
export function extractKeywordsFromText(text, maxKeywords = 6) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return [];

  const keywords = [];

  // 1. Cek frasa penting PMB terlebih dahulu
  for (const phrase of PHRASE_KEYWORDS) {
    if (normalized.includes(phrase) && !keywords.includes(phrase)) {
      keywords.push(phrase);
    }
  }

  // 2. Cek kata tunggal bermakna (kecuali stopwords)
  const tokens = normalized.split(/[\s/]+/);
  for (const token of tokens) {
    if (token.length < 3) continue;
    if (/^\d+$/.test(token)) continue;
    if (ID_STOPWORDS.has(token)) continue;
    if (keywords.some((k) => k.includes(token))) continue;
    if (!keywords.includes(token)) {
      keywords.push(token);
    }
    if (keywords.length >= maxKeywords) break;
  }

  return keywords.slice(0, maxKeywords);
}

function sortCountsDescending(countMap, limit = 10) {
  return Object.entries(countMap)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/**
 * Mengagregasi data mentah Firestore menjadi statistik siap tampil & siap dikirim ke n8n.
 */
export function buildAdminAnalyticsSummary({
  simulations = [],
  chatSessions = [],
  activities = [],
  profiles = [],
  days = 7
}) {
  const now = Date.now();
  const cutoffMs = days > 0 ? now - days * 24 * 60 * 60 * 1000 : 0;

  const getMs = (item, fieldA = "created_at", fieldB = "created_at_ms") => {
    if (item && item[fieldA] && typeof item[fieldA].toMillis === "function") {
      return item[fieldA].toMillis();
    }
    if (item && typeof item[fieldB] === "number") return item[fieldB];
    return 0;
  };

  const filteredSims = simulations.filter((s) => !cutoffMs || getMs(s) >= cutoffMs);
  const filteredActivities = activities.filter((a) => !cutoffMs || getMs(a) >= cutoffMs);
  const filteredChats = chatSessions.filter(
    (c) => !cutoffMs || getMs(c, "updated_at", "updated_at_ms") >= cutoffMs
  );

  const activeUserIds = new Set();
  const calcProdiCounts = {};
  const calcJalurCounts = {};
  const chatProdiCounts = {};
  const chatKeywordCounts = {};
  const searchKeywordCounts = {};
  const pageClickCounts = {};
  const sampleQuestions = [];

  // 1. Agregasi Kalkulator Simulasi
  for (const sim of filteredSims) {
    if (sim.uid) activeUserIds.add(sim.uid);
    if (sim.prodi) {
      calcProdiCounts[sim.prodi] = (calcProdiCounts[sim.prodi] || 0) + 1;
    }
    if (sim.jalur) {
      calcJalurCounts[sim.jalur] = (calcJalurCounts[sim.jalur] || 0) + 1;
    }
  }

  // 2. Agregasi Aktivitas Klik, Pencarian & Chatbot Events
  let totalChatEventsFromLog = 0;
  for (const act of filteredActivities) {
    if (act.uid) activeUserIds.add(act.uid);

    if (act.event_type === "page_view" && act.page && act.page !== "admin_reports") {
      const label = PAGE_LABELS[act.page] || act.page;
      pageClickCounts[label] = (pageClickCounts[label] || 0) + 1;
    }

    if (act.event_type === "prodi_search") {
      const q = String(act.query_text || "").trim().toLowerCase();
      if (q.length >= 2) {
        searchKeywordCounts[q] = (searchKeywordCounts[q] || 0) + 1;
      }
      const prodis = Array.isArray(act.detected_prodis) && act.detected_prodis.length
        ? act.detected_prodis
        : detectProdisInText(q);
      for (const p of prodis) {
        chatProdiCounts[p] = (chatProdiCounts[p] || 0) + 1;
      }
    }

    if (act.event_type === "chatbot_question") {
      totalChatEventsFromLog += 1;
      const qText = String(act.query_text || "").trim();
      if (qText && sampleQuestions.length < 15) {
        sampleQuestions.push(qText);
      }
      const prodis = Array.isArray(act.detected_prodis) && act.detected_prodis.length
        ? act.detected_prodis
        : detectProdisInText(qText);
      for (const p of prodis) {
        chatProdiCounts[p] = (chatProdiCounts[p] || 0) + 1;
      }
      const kws = Array.isArray(act.keywords) && act.keywords.length
        ? act.keywords
        : extractKeywordsFromText(qText);
      for (const kw of kws) {
        chatKeywordCounts[kw] = (chatKeywordCounts[kw] || 0) + 1;
      }
    }
  }

  // 3. Lengkapi dari `chat_sessions` (untuk pesan lama sebelum `user_activities` aktif)
  let totalChatMessagesFromSessions = 0;
  for (const session of filteredChats) {
    if (session.uid) activeUserIds.add(session.uid);
    const msgs = Array.isArray(session.messages) ? session.messages : [];
    const userMsgs = msgs.filter((m) => m && m.role === "user" && m.content);
    totalChatMessagesFromSessions += userMsgs.length;

    // Jika log event belum mencatat sesi lama ini, ekstrak langsung dari isi chat_sessions
    if (totalChatEventsFromLog === 0) {
      for (const m of userMsgs) {
        const text = String(m.content).trim();
        if (text && sampleQuestions.length < 15) {
          sampleQuestions.push(text);
        }
        for (const p of detectProdisInText(text)) {
          chatProdiCounts[p] = (chatProdiCounts[p] || 0) + 1;
        }
        for (const kw of extractKeywordsFromText(text)) {
          chatKeywordCounts[kw] = (chatKeywordCounts[kw] || 0) + 1;
        }
      }
    }
  }

  const totalChatQuestions = Math.max(totalChatEventsFromLog, totalChatMessagesFromSessions);
  const periodEndDate = new Date(now);
  const periodStartDate = cutoffMs ? new Date(cutoffMs) : new Date(now - 30 * 24 * 60 * 60 * 1000);

  return {
    period_days: days,
    period_start: periodStartDate.toISOString(),
    period_end: periodEndDate.toISOString(),
    period_label:
      days === 7
        ? "7 Hari Terakhir (Laporan Mingguan)"
        : days === 30
          ? "30 Hari Terakhir (Laporan Bulanan)"
          : "Keseluruhan Waktu",
    total_registered_users: profiles.length,
    total_active_users: activeUserIds.size,
    total_simulations: filteredSims.length,
    total_chat_questions: totalChatQuestions,
    total_activities: filteredActivities.length,
    top_calculator_prodi: sortCountsDescending(calcProdiCounts, 10),
    top_calculator_jalur: sortCountsDescending(calcJalurCounts, 5),
    top_chatbot_prodi: sortCountsDescending(chatProdiCounts, 10),
    top_chatbot_keywords: sortCountsDescending(chatKeywordCounts, 15),
    top_search_keywords: sortCountsDescending(searchKeywordCounts, 10),
    top_pages: sortCountsDescending(pageClickCounts, 10),
    sample_questions: sampleQuestions.slice(0, 10)
  };
}
