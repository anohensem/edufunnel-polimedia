/**
 * Layanan Firebase Authentication & Cloud Firestore untuk EduFunnel Polimedia
 * Menggunakan Firebase Modular Web SDK via CDN resmi Google (gstatic.com)
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

import { firebaseConfig, ADMIN_EMAILS, isFirebaseConfigured } from "./firebase-config.js";

let firebaseApp = null;
let authInstance = null;
let dbInstance = null;

export { isFirebaseConfigured };

/**
 * Inisialisasi lazy Firebase App, Auth, dan Firestore.
 */
export function getFirebaseInstances() {
  if (!isFirebaseConfigured()) {
    throw new Error(
      "Konfigurasi Firebase belum diisi. Silakan lengkapi file js/firebase-config.js sesuai panduan di FIREBASE_MIGRATION.md."
    );
  }
  if (!firebaseApp) {
    firebaseApp = initializeApp(firebaseConfig);
    authInstance = getAuth(firebaseApp);
    dbInstance = getFirestore(firebaseApp);
  }
  return { app: firebaseApp, auth: authInstance, db: dbInstance };
}

/**
 * Memetakan kode error Firebase Auth ke pesan Bahasa Indonesia yang jelas.
 */
export function getFriendlyFirebaseError(error) {
  const code = error && error.code ? error.code : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email atau password salah. Periksa kembali akun Anda.";
    case "auth/email-already-in-use":
      return "Email ini sudah terdaftar. Silakan masuk menggunakan halaman Login.";
    case "auth/weak-password":
      return "Password terlalu lemah. Gunakan minimal 6 karakter.";
    case "auth/invalid-email":
      return "Format email tidak valid.";
    case "auth/too-many-requests":
      return "Terlalu banyak percobaan login. Tunggu beberapa menit lalu coba lagi.";
    case "auth/network-request-failed":
      return "Koneksi internet bermasalah saat menghubungi Firebase.";
    case "auth/unauthorized-domain":
      return "Domain website ini belum didaftarkan di Firebase Authentication > Settings > Authorized domains.";
    case "auth/operation-not-allowed":
      return "Login Email/Password belum diaktifkan di Firebase Console (Authentication > Sign-in method).";
    case "permission-denied":
      return "Akses Firestore ditolak. Pastikan Firestore Security Rules (firestore.rules) sudah dipasang.";
    default:
      return error && error.message ? error.message : "Terjadi kesalahan pada layanan Firebase.";
  }
}

function isDefaultAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || "").trim().toLowerCase());
}

/**
 * Mengambil atau membuat dokumen profil user di koleksi Firestore `profiles/{uid}`.
 */
export async function getOrCreateUserProfile(user, fallbackFullName = "") {
  const { db } = getFirebaseInstances();
  const profileRef = doc(db, "profiles", user.uid);
  const defaultRole = isDefaultAdminEmail(user.email) ? "admin" : "user";

  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        email: data.email || user.email || "",
        full_name: data.full_name || user.displayName || fallbackFullName || "",
        role: isDefaultAdminEmail(user.email) ? "admin" : (data.role || "user")
      };
    }

    const newProfile = {
      uid: user.uid,
      email: user.email || "",
      full_name: fallbackFullName || user.displayName || "",
      role: defaultRole,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp()
    };
    await setDoc(profileRef, newProfile, { merge: true });
    return {
      uid: user.uid,
      email: newProfile.email,
      full_name: newProfile.full_name,
      role: newProfile.role
    };
  } catch (err) {
    console.warn("Gagal membaca/membuat dokumen profiles di Firestore:", err);
    return {
      uid: user.uid,
      email: user.email || "",
      full_name: fallbackFullName || user.displayName || "",
      role: defaultRole
    };
  }
}

/* ================= AUTHENTICATION ================= */

export async function registerWithFirebase(name, email, password) {
  const { auth } = getFirebaseInstances();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const user = credential.user;

  if (name) {
    try {
      await updateProfile(user, { displayName: name });
    } catch (err) {
      console.warn("Gagal menyimpan displayName:", err);
    }
  }

  const profile = await getOrCreateUserProfile(user, name);
  // Sign out setelah register agar perilaku sama dengan flow sebelumnya (mengarahkan ke halaman login)
  await signOut(auth);

  return { user, profile };
}

export async function loginWithFirebase(email, password) {
  const { auth } = getFirebaseInstances();
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const user = credential.user;
  const profile = await getOrCreateUserProfile(user);
  const isAdmin = profile.role === "admin" || isDefaultAdminEmail(user.email);

  return { user, profile, isAdmin };
}

export async function logoutFromFirebase() {
  if (!isFirebaseConfigured()) return;
  const { auth } = getFirebaseInstances();
  await signOut(auth);
}

/**
 * Memperbarui Nama Lengkap user di Firebase Auth dan Firestore `profiles/{uid}`.
 */
export async function updateUserProfileName(user, newFullName) {
  const { db } = getFirebaseInstances();
  const cleanName = String(newFullName || "").trim();
  if (!cleanName) {
    throw new Error("Nama lengkap tidak boleh kosong.");
  }
  await updateProfile(user, { displayName: cleanName });
  await setDoc(
    doc(db, "profiles", user.uid),
    {
      full_name: cleanName,
      updated_at: serverTimestamp()
    },
    { merge: true }
  );
  return cleanName;
}

export function subscribeAuthState(onChange) {
  if (!isFirebaseConfigured()) {
    onChange(null, null, false);
    return () => {};
  }

  const { auth } = getFirebaseInstances();
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      onChange(null, null, false);
      return;
    }
    const profile = await getOrCreateUserProfile(user);
    const isAdmin = profile.role === "admin" || isDefaultAdminEmail(user.email);
    onChange(user, profile, isAdmin);
  });
}

/* ================= DATA ANALITIK PMB (FIRESTORE) ================= */

/**
 * Memuat data analitik EduFunnel dari koleksi Firestore `edufunnel_data`.
 * Jika belum di-seed atau gagal diakses, otomatis fallback ke data lokal (`js/data_funnel.js`).
 */
export async function loadEduFunnelDataFromFirestore(fallbackData) {
  if (!isFirebaseConfigured()) {
    return {
      data: JSON.parse(JSON.stringify(fallbackData)),
      source: "local_unconfigured"
    };
  }

  try {
    const { db } = getFirebaseInstances();
    const [metaSnap, yearlySnap, prodiSnap] = await Promise.all([
      getDoc(doc(db, "edufunnel_data", "metadata")),
      getDoc(doc(db, "edufunnel_data", "yearly_datasets")),
      getDoc(doc(db, "edufunnel_data", "prodi_list"))
    ]);

    if (metaSnap.exists() && yearlySnap.exists() && prodiSnap.exists()) {
      const metaDoc = metaSnap.data();
      const yearlyDoc = yearlySnap.data();
      const prodiDoc = prodiSnap.data();

      const mergedData = {
        metadata: metaDoc.metadata || fallbackData.metadata,
        multi_year_chart: Array.isArray(metaDoc.multi_year_chart)
          ? metaDoc.multi_year_chart
          : fallbackData.multi_year_chart,
        yearly_datasets: yearlyDoc.datasets || fallbackData.yearly_datasets,
        prodi_list: Array.isArray(prodiDoc.items)
          ? prodiDoc.items
          : fallbackData.prodi_list
      };

      return { data: mergedData, source: "firestore" };
    }

    return {
      data: JSON.parse(JSON.stringify(fallbackData)),
      source: "local_not_seeded"
    };
  } catch (err) {
    console.warn("Gagal membaca data analitik dari Firestore, menggunakan fallback lokal:", err);
    return {
      data: JSON.parse(JSON.stringify(fallbackData)),
      source: "local_fallback"
    };
  }
}

/**
 * Mengunggah data awal dari `js/data_funnel.js` ke koleksi Firestore `edufunnel_data` (1-klik seed untuk Admin).
 */
export async function seedEduFunnelDataToFirestore(localData, updatedByEmail = "") {
  const { db } = getFirebaseInstances();
  const batch = writeBatch(db);

  batch.set(doc(db, "edufunnel_data", "metadata"), {
    metadata: localData.metadata || {},
    multi_year_chart: localData.multi_year_chart || [],
    updated_at: serverTimestamp(),
    updated_by: updatedByEmail
  });

  batch.set(doc(db, "edufunnel_data", "yearly_datasets"), {
    datasets: localData.yearly_datasets || {},
    updated_at: serverTimestamp(),
    updated_by: updatedByEmail
  });

  batch.set(doc(db, "edufunnel_data", "prodi_list"), {
    items: localData.prodi_list || [],
    updated_at: serverTimestamp(),
    updated_by: updatedByEmail
  });

  await batch.commit();
}

/* ================= RIWAYAT KALKULATOR SIMULASI (FIRESTORE) ================= */

export async function saveSimulationToFirestore(user, simData) {
  if (!isFirebaseConfigured() || !user) return null;
  const { db } = getFirebaseInstances();

  const docRef = await addDoc(collection(db, "simulations"), {
    uid: user.uid,
    user_email: user.email || "",
    nama: simData.nama,
    email: simData.email,
    prodi: simData.prodi,
    jalur: simData.jalur,
    nilai: simData.nilai,
    tahun_acuan: simData.tahun_acuan,
    peluang_lolos: simData.peluang_lolos,
    peluang_tidak_lolos: simData.peluang_tidak_lolos,
    ai_analysis: simData.ai_analysis || null,
    n8n_sent: Boolean(simData.n8n_sent),
    created_at_ms: Date.now(),
    created_at: serverTimestamp()
  });

  return docRef.id;
}

export async function getUserSimulationsFromFirestore(uid, maxItems = 5) {
  if (!isFirebaseConfigured() || !uid) return [];
  try {
    const { db } = getFirebaseInstances();
    const q = query(collection(db, "simulations"), where("uid", "==", uid));
    const snap = await getDocs(q);
    const rows = [];
    snap.forEach((docSnap) => {
      rows.push({ id: docSnap.id, ...docSnap.data() });
    });

    // Urutkan di client agar tidak membutuhkan Composite Index manual di Firestore
    rows.sort((a, b) => {
      const timeA = a.created_at?.toMillis ? a.created_at.toMillis() : (a.created_at_ms || 0);
      const timeB = b.created_at?.toMillis ? b.created_at.toMillis() : (b.created_at_ms || 0);
      return timeB - timeA;
    });

    return rows.slice(0, maxItems);
  } catch (err) {
    console.warn("Gagal memuat riwayat simulasi dari Firestore:", err);
    return [];
  }
}

/* ================= RIWAYAT CHATBOT AI PER USER (FIRESTORE) ================= */

export async function loadLatestChatSessionFromFirestore(uid) {
  if (!isFirebaseConfigured() || !uid) return null;
  try {
    const { db } = getFirebaseInstances();
    const q = query(collection(db, "chat_sessions"), where("uid", "==", uid));
    const snap = await getDocs(q);

    const sessions = [];
    snap.forEach((docSnap) => {
      sessions.push({ id: docSnap.id, ...docSnap.data() });
    });

    if (!sessions.length) return null;

    // Pilih sesi percakapan paling baru (sorting di client -> bebas composite index)
    sessions.sort((a, b) => {
      const timeA = a.updated_at?.toMillis ? a.updated_at.toMillis() : (a.updated_at_ms || 0);
      const timeB = b.updated_at?.toMillis ? b.updated_at.toMillis() : (b.updated_at_ms || 0);
      return timeB - timeA;
    });

    const latest = sessions[0];
    return {
      sessionId: latest.session_id || latest.id,
      messages: Array.isArray(latest.messages) ? latest.messages : []
    };
  } catch (err) {
    console.warn("Gagal memuat riwayat chat dari Firestore:", err);
    return null;
  }
}

export async function saveChatSessionToFirestore(uid, sessionId, messages) {
  if (!isFirebaseConfigured() || !uid || !sessionId) return;
  try {
    const { db } = getFirebaseInstances();
    // Simpan maksimal 60 pesan terakhir & bersihkan flag internal retry yang tidak perlu
    const sanitizedMessages = (messages || [])
      .filter((m) => !m.isError)
      .slice(-60)
      .map((m) => ({
        role: m.role,
        content: m.content,
        time: m.time || ""
      }));

    await setDoc(
      doc(db, "chat_sessions", sessionId),
      {
        uid,
        session_id: sessionId,
        messages: sanitizedMessages,
        message_count: sanitizedMessages.length,
        updated_at_ms: Date.now(),
        updated_at: serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Gagal menyimpan riwayat chat ke Firestore:", err);
  }
}

export async function deleteChatSessionFromFirestore(sessionId) {
  if (!isFirebaseConfigured() || !sessionId) return;
  try {
    const { db } = getFirebaseInstances();
    await deleteDoc(doc(db, "chat_sessions", sessionId));
  } catch (err) {
    console.warn("Gagal menghapus riwayat chat di Firestore:", err);
  }
}

/* ================= TOKEN AUTH & TRACKING AKTIVITAS USER ================= */

export async function getCurrentUserIdToken() {
  if (!isFirebaseConfigured()) return null;
  const { auth } = getFirebaseInstances();
  if (!auth.currentUser) return null;
  return await auth.currentUser.getIdToken();
}

/**
 * Mencatat klik menu, pencarian prodi, pertanyaan chatbot, dan interaksi user ke `user_activities`.
 * Bersifat non-blocking agar tidak mengganggu performa UI.
 */
export async function logUserActivity(user, userRole, eventPayload = {}) {
  if (!isFirebaseConfigured() || !user) return null;
  try {
    const { db } = getFirebaseInstances();
    const docRef = await addDoc(collection(db, "user_activities"), {
      uid: user.uid,
      user_email: user.email || "",
      user_role: userRole || "user",
      event_type: eventPayload.event_type || "interaction",
      page: eventPayload.page || "",
      prodi: eventPayload.prodi || null,
      detected_prodis: Array.isArray(eventPayload.detected_prodis) ? eventPayload.detected_prodis : [],
      jalur: eventPayload.jalur || null,
      keywords: Array.isArray(eventPayload.keywords) ? eventPayload.keywords : [],
      query_text: eventPayload.query_text ? String(eventPayload.query_text).slice(0, 220) : null,
      metadata: eventPayload.metadata || {},
      created_at_ms: Date.now(),
      created_at: serverTimestamp()
    });
    return docRef.id;
  } catch (err) {
    console.warn("Tracking aktivitas dilewati:", err);
    return null;
  }
}

/* ================= ANALITIK & ARSIP LAPORAN MINGGUAN (KHUSUS ADMIN) ================= */

export async function fetchAdminAnalyticsDataset() {
  const { db } = getFirebaseInstances();
  const [simsSnap, chatsSnap, actsSnap, profilesSnap] = await Promise.all([
    getDocs(collection(db, "simulations")),
    getDocs(collection(db, "chat_sessions")),
    getDocs(collection(db, "user_activities")),
    getDocs(collection(db, "profiles"))
  ]);

  const toArray = (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    return list;
  };

  return {
    simulations: toArray(simsSnap),
    chatSessions: toArray(chatsSnap),
    activities: toArray(actsSnap),
    profiles: toArray(profilesSnap)
  };
}

export async function fetchWeeklyReportsFromFirestore(maxItems = 15) {
  if (!isFirebaseConfigured()) return [];
  try {
    const { db } = getFirebaseInstances();
    const snap = await getDocs(collection(db, "weekly_reports"));
    const reports = [];
    snap.forEach((docSnap) => {
      reports.push({ id: docSnap.id, ...docSnap.data() });
    });

    reports.sort((a, b) => {
      const timeA = a.created_at?.toMillis ? a.created_at.toMillis() : (a.created_at_ms || 0);
      const timeB = b.created_at?.toMillis ? b.created_at.toMillis() : (b.created_at_ms || 0);
      return timeB - timeA;
    });

    return reports.slice(0, maxItems);
  } catch (err) {
    console.warn("Gagal memuat arsip laporan mingguan dari Firestore:", err);
    return [];
  }
}

export async function deleteWeeklyReportFromFirestore(reportId) {
  if (!isFirebaseConfigured() || !reportId) return;
  const { db } = getFirebaseInstances();
  await deleteDoc(doc(db, "weekly_reports", reportId));
}
