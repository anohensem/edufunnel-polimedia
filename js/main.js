import {
  isFirebaseConfigured,
  registerWithFirebase,
  loginWithFirebase,
  logoutFromFirebase,
  updateUserProfileName,
  subscribeAuthState,
  getFriendlyFirebaseError,
  loadEduFunnelDataFromFirestore,
  seedEduFunnelDataToFirestore,
  saveSimulationToFirestore,
  getUserSimulationsFromFirestore,
  loadLatestChatSessionFromFirestore,
  saveChatSessionToFirestore,
  deleteChatSessionFromFirestore,
  getCurrentUserIdToken,
  logUserActivity,
  fetchAdminAnalyticsDataset,
  fetchWeeklyReportsFromFirestore,
  deleteWeeklyReportFromFirestore
} from "./firebase-service.js";
import {
  detectProdisInText,
  extractKeywordsFromText,
  buildAdminAnalyticsSummary
} from "./analytics-utils.js";

let appData = null;
let monthlyChart = null;
let currentPage = "overview";
let currentChannel = "all";
let currentDateRange = "2025"; // Default langsung menampilkan Tahun 2025
let currentUser = null;
let currentUserProfile = null;
let isAdminUser = false;
let dataSourceStatus = "local_fallback";
let chatLoadedFromCloud = false;
let isManualLoginFlow = false;
let adminAnalyticsRangeDays = 7;
let lastTrackedPage = null;
let prodiSearchDebounceTimer = null;

/* ================= ELEMENTS ================= */
const registerPage = document.getElementById("registerPage");
const loginPage = document.getElementById("loginPage");
const dashboardPage = document.getElementById("dashboardPage");
const app = document.getElementById("app");
const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");
const goToLogin = document.getElementById("goToLogin");
const goToRegister = document.getElementById("goToRegister");
const logoutButton = document.getElementById("logoutButton");
const channelFilter = document.getElementById("channelFilter");
const channelFilterWrap = document.getElementById("channelFilterWrap");
const dateFilter = document.getElementById("dateFilter");
const topbarFilters = document.getElementById("topbarFilters");
const topbarBreadcrumb = document.getElementById("topbarBreadcrumb");
const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebarOverlay");
const openSidebarBtn = document.getElementById("openSidebarBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");
const floatingAiBtn = document.getElementById("floatingAiBtn");
const adminNavSection = document.getElementById("adminNavSection");
const sidebarUserCard = document.getElementById("sidebarUserCard");
const sidebarUserAvatar = document.getElementById("sidebarUserAvatar");
const sidebarUserName = document.getElementById("sidebarUserName");
const sidebarUserEmail = document.getElementById("sidebarUserEmail");
const sidebarUserRoleBadge = document.getElementById("sidebarUserRoleBadge");
const topbarProfileBtn = document.getElementById("topbarProfileBtn");
const topbarProfileAvatar = document.getElementById("topbarProfileAvatar");
const topbarProfileName = document.getElementById("topbarProfileName");
const topbarProfileRole = document.getElementById("topbarProfileRole");

const SIDEBAR_COLLAPSE_KEY = "edufunnel_sidebar_collapsed_v1";

const PAGE_TITLES = {
  overview: "Dashboard Ringkasan",
  calculator: "Kalkulator Simulasi Peluang",
  chatbot: "EduFunnel AI Assistant",
  funnel: "Tahapan Seleksi",
  channel: "Perbandingan Jalur",
  table: "Tabel Tahun & 16 Prodi",
  admin_reports: "Laporan Analitik & Otomatisasi Admin",
  profile: "Profil & Hak Akses Akun"
};

function getUserInitials(name, email) {
  const source = String(name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getCurrentDisplayName() {
  return (
    (currentUserProfile && currentUserProfile.full_name) ||
    (currentUser && currentUser.displayName) ||
    (isAdminUser ? "Admin Polimedia" : "Pengguna")
  );
}

function updateRoleBasedUI() {
  if (adminNavSection) {
    adminNavSection.classList.toggle("hidden", !isAdminUser);
  }

  const hasUser = Boolean(currentUser);
  const displayName = getCurrentDisplayName();
  const email = currentUser ? (currentUser.email || "-") : "-";
  const initials = getUserInitials(displayName, email);

  if (sidebarUserCard) {
    sidebarUserCard.classList.toggle("hidden", !hasUser);
    if (hasUser) {
      if (sidebarUserAvatar) {
        sidebarUserAvatar.textContent = initials;
        sidebarUserAvatar.className = isAdminUser
          ? "user-avatar user-avatar-admin"
          : "user-avatar user-avatar-user";
      }
      if (sidebarUserName) sidebarUserName.textContent = displayName;
      if (sidebarUserEmail) sidebarUserEmail.textContent = email;
      if (sidebarUserRoleBadge) {
        sidebarUserRoleBadge.textContent = isAdminUser ? "ADMIN" : "USER";
        sidebarUserRoleBadge.className = isAdminUser ? "role-badge-admin" : "role-badge-user";
      }
    }
  }

  if (topbarProfileBtn) {
    topbarProfileBtn.classList.toggle("hidden", !hasUser);
    topbarProfileBtn.classList.toggle("is-admin", hasUser && isAdminUser);
    if (hasUser) {
      if (topbarProfileAvatar) {
        topbarProfileAvatar.textContent = initials;
        topbarProfileAvatar.className = isAdminUser
          ? "user-avatar user-avatar-admin"
          : "user-avatar user-avatar-user";
      }
      if (topbarProfileName) topbarProfileName.textContent = displayName;
      if (topbarProfileRole) {
        topbarProfileRole.textContent = isAdminUser ? "ADMIN" : "USER";
        topbarProfileRole.className = isAdminUser
          ? "topbar-role-pill admin"
          : "topbar-role-pill user";
      }
    }
  }
}

if (topbarProfileBtn) {
  topbarProfileBtn.addEventListener("click", function () {
    closeMobileSidebar();
    renderPage("profile");
  });
}

if (sidebarUserCard) {
  sidebarUserCard.addEventListener("click", function () {
    closeMobileSidebar();
    renderPage("profile");
  });
}

function trackActivity(eventType, payload = {}) {
  if (!currentUser || !isFirebaseConfigured()) return;
  const role = isAdminUser ? "admin" : "user";
  logUserActivity(currentUser, role, {
    event_type: eventType,
    page: payload.page || currentPage,
    ...payload
  });
}

if (floatingAiBtn) {
  floatingAiBtn.addEventListener("click", function () {
    closeMobileSidebar();
    renderPage("chatbot");
  });
}

/* ================= SIDEBAR TOGGLE (DESKTOP COLLAPSE & MOBILE DRAWER) ================= */
function isDesktopViewport() {
  return window.innerWidth > 1024;
}

function applySavedDesktopSidebarState() {
  if (!dashboardPage) return;
  const savedCollapsed = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "true";
  dashboardPage.classList.toggle("sidebar-collapsed", savedCollapsed);
}

function closeMobileSidebar() {
  if (sidebar) sidebar.classList.remove("open");
  if (sidebarOverlay) sidebarOverlay.classList.remove("open");
}

function toggleSidebar() {
  if (isDesktopViewport()) {
    if (!dashboardPage) return;
    const isNowCollapsed = dashboardPage.classList.toggle("sidebar-collapsed");
    localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(isNowCollapsed));
    return;
  }
  if (sidebar && sidebar.classList.contains("open")) {
    closeMobileSidebar();
  } else {
    if (sidebar) sidebar.classList.add("open");
    if (sidebarOverlay) sidebarOverlay.classList.add("open");
  }
}

function handleSidebarCloseButton() {
  if (isDesktopViewport()) {
    if (dashboardPage) {
      dashboardPage.classList.add("sidebar-collapsed");
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, "true");
    }
    return;
  }
  closeMobileSidebar();
}

if (openSidebarBtn) openSidebarBtn.addEventListener("click", toggleSidebar);
if (closeSidebarBtn) closeSidebarBtn.addEventListener("click", handleSidebarCloseButton);
if (sidebarOverlay) sidebarOverlay.addEventListener("click", closeMobileSidebar);
applySavedDesktopSidebarState();

/* ================= PAGE SWITCHING & HELPERS ================= */
function showRegisterPage() {
  if (registerPage) registerPage.classList.remove("hidden");
  if (loginPage) loginPage.classList.add("hidden");
  if (dashboardPage) dashboardPage.classList.add("hidden");
}

function showLoginPage() {
  if (registerPage) registerPage.classList.add("hidden");
  if (loginPage) loginPage.classList.remove("hidden");
  if (dashboardPage) dashboardPage.classList.add("hidden");
}

function showDashboardPage() {
  if (registerPage) registerPage.classList.add("hidden");
  if (loginPage) loginPage.classList.add("hidden");
  if (dashboardPage) dashboardPage.classList.remove("hidden");
  if (dateFilter) dateFilter.value = currentDateRange;
  if (app) {
    app.innerHTML = `<div class="card"><p style="color:var(--text-muted); font-size:13.5px;">Memuat data dashboard...</p></div>`;
  }
  fetchEduFunnelData();
}

function setButtonLoading(button, isLoading, loadingText) {
  if (!button) return;
  if (isLoading) {
    button.dataset.defaultText = button.textContent;
    button.textContent = loadingText;
    button.disabled = true;
    return;
  }
  button.textContent = button.dataset.defaultText || button.textContent;
  button.disabled = false;
}

function showFirebaseConfigNoticeIfNeeded() {
  if (isFirebaseConfigured()) return;
  const existing = document.getElementById("firebaseConfigNotice");
  if (existing) return;
  const authCard = loginPage ? loginPage.querySelector(".auth-card") : null;
  if (!authCard) return;
  const notice = document.createElement("div");
  notice.id = "firebaseConfigNotice";
  notice.className = "info-banner";
  notice.style.marginBottom = "16px";
  notice.innerHTML = `
    <strong>Konfigurasi Firebase Belum Diisi:</strong>
    Lengkapi objek <code>firebaseConfig</code> di file <code>js/firebase-config.js</code>
    sesuai panduan di <code>FIREBASE_MIGRATION.md</code> agar login &amp; Firestore aktif.
  `;
  authCard.insertBefore(notice, authCard.querySelector("h3"));
}

/* ================= AUTH (FIREBASE AUTH + PROFILES FIRESTORE) ================= */
if (goToLogin) goToLogin.addEventListener("click", showLoginPage);
if (goToRegister) goToRegister.addEventListener("click", showRegisterPage);

if (registerForm) {
  registerForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    const nameEl = document.getElementById("registerName");
    const name = nameEl ? nameEl.value.trim() : "";
    const email = document.getElementById("registerEmail").value.trim();
    const password = document.getElementById("registerPassword").value;
    const confirmPasswordEl = document.getElementById("confirmPassword");
    const submitBtn = registerForm.querySelector("button[type='submit']");

    if (confirmPasswordEl && password !== confirmPasswordEl.value) {
      alert("Password dan Konfirmasi Password tidak sama!");
      return;
    }

    try {
      isManualLoginFlow = true;
      setButtonLoading(submitBtn, true, "Mendaftarkan...");
      await registerWithFirebase(name, email, password);
      registerForm.reset();
      alert("Pendaftaran berhasil! Akun Anda tersimpan di Firebase. Silakan masuk dengan akun Anda.");
      showLoginPage();
    } catch (err) {
      alert("Gagal mendaftar: " + getFriendlyFirebaseError(err));
    } finally {
      isManualLoginFlow = false;
      setButtonLoading(submitBtn, false);
    }
  });
}

if (loginForm) {
  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const submitBtn = loginForm.querySelector("button[type='submit']");

    try {
      isManualLoginFlow = true;
      setButtonLoading(submitBtn, true, "Memeriksa...");
      const { user, profile, isAdmin } = await loginWithFirebase(email, password);
      currentUser = user;
      currentUserProfile = profile;
      isAdminUser = isAdmin;
      chatLoadedFromCloud = false;
      chatConnectionState = "idle";
      lastTrackedPage = null;
      currentPage = "overview";
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
      sessionStorage.removeItem(CHAT_SESSION_KEY);
      if (app) app.innerHTML = "";

      if (isAdmin) {
        alert("Selamat datang, Admin Polimedia (" + email + ")!");
      } else {
        alert("Selamat datang di EduFunnel Polimedia!");
      }
      loginForm.reset();
      updateRoleBasedUI();
      showDashboardPage();
    } catch (err) {
      alert("Login gagal: " + getFriendlyFirebaseError(err));
    } finally {
      isManualLoginFlow = false;
      setButtonLoading(submitBtn, false);
    }
  });
}

if (logoutButton) {
  logoutButton.addEventListener("click", async function (e) {
    e.preventDefault();
    try {
      await logoutFromFirebase();
    } catch (err) {
      console.warn("Gagal sign out dari Firebase:", err);
    }
    currentUser = null;
    currentUserProfile = null;
    isAdminUser = false;
    chatLoadedFromCloud = false;
    chatConnectionState = "idle";
    lastTrackedPage = null;
    currentPage = "overview";
    if (monthlyChart) {
      monthlyChart.destroy();
      monthlyChart = null;
    }
    if (app) app.innerHTML = "";
    updateRoleBasedUI();
    sessionStorage.removeItem(CHAT_STORAGE_KEY);
    sessionStorage.removeItem(CHAT_SESSION_KEY);
    closeMobileSidebar();
    showLoginPage();
  });
}

/* ================= RUMUS PERHITUNGAN PERSENTASE AKURAT ================= */
function hitungPersenLolos(pendaftar, diterima) {
  const p = Number(pendaftar || 0);
  const d = Number(diterima || 0);
  if (p <= 0) return 0;
  return Number(((d / p) * 100).toFixed(2));
}

function hitungPersenTidakLolos(pendaftar, diterima) {
  const p = Number(pendaftar || 0);
  if (p <= 0) return 0;
  const lolos = hitungPersenLolos(pendaftar, diterima);
  return Number((100 - lolos).toFixed(2));
}

function formatPersen(angka) {
  return `${Number(angka || 0).toFixed(2)}%`;
}

/* ================= AMBIL DATA BERDASARKAN FILTER TAHUN & JALUR ================= */
function getMetricsByRangeAndChannel(yearKey = currentDateRange, channel = currentChannel) {
  const datasets = appData && appData.yearly_datasets ? appData.yearly_datasets : {};
  const selectedYearObj = datasets[yearKey] || datasets["2025"];
  const rawSources = Array.isArray(selectedYearObj.sources) ? selectedYearObj.sources : [];

  const filteredSources = rawSources
    .filter(function (item) {
      return channel === "all" || item.name.toLowerCase() === channel.toLowerCase();
    })
    .map(function (item) {
      const pendaftar = Number(item.pengunjung || 0);
      const diterima = Number(item.berkuliah || 0);
      const tidakLolosCount = Math.max(0, pendaftar - diterima);
      const persenLolos = hitungPersenLolos(pendaftar, diterima);
      const persenTidakLolos = hitungPersenTidakLolos(pendaftar, diterima);
      return {
        ...item,
        pengunjung: pendaftar,
        daftar: Number(item.daftar || 0),
        test: Number(item.test || 0),
        daftar_ulang: Number(item.daftar_ulang || 0),
        berkuliah: diterima,
        ditolak: tidakLolosCount,
        conversion_rate: persenLolos,
        drop_off: persenTidakLolos
      };
    });

  const summary = filteredSources.reduce(
    function (acc, row) {
      acc.total_pengunjung += row.pengunjung;
      acc.total_daftar += row.daftar;
      acc.total_test += row.test;
      acc.total_daftar_ulang += row.daftar_ulang;
      acc.total_berkuliah += row.berkuliah;
      acc.total_ditolak += row.ditolak;
      return acc;
    },
    {
      total_pengunjung: 0,
      total_daftar: 0,
      total_test: 0,
      total_daftar_ulang: 0,
      total_berkuliah: 0,
      total_ditolak: 0
    }
  );

  const totalPersenLolos = hitungPersenLolos(summary.total_pengunjung, summary.total_berkuliah);
  const totalPersenTidakLolos = hitungPersenTidakLolos(summary.total_pengunjung, summary.total_berkuliah);

  return {
    yearKey,
    yearLabel: selectedYearObj.label,
    catatan: selectedYearObj.catatan,
    is_na: selectedYearObj.is_na,
    channel,
    sources: filteredSources,
    summary,
    conversion_rate: totalPersenLolos,
    fail_rate: totalPersenTidakLolos
  };
}

function getSummaryStages(summary) {
  const totalPendaftar = Number(summary.total_pengunjung || 0);
  return [
    { label: "1. Total Pendaftar Masuk", count: totalPendaftar },
    { label: "2. Lolos Seleksi Berkas", count: Number(summary.total_daftar || 0) },
    { label: "3. Mengikuti Tes / Penilaian", count: Number(summary.total_test || 0) },
    { label: "4. Masuk Kuota Daya Tampung", count: Number(summary.total_daftar_ulang || 0) },
    { label: "5. Resmi Diterima (Lulus)", count: Number(summary.total_berkuliah || 0) }
  ];
}

/* ================= FETCH & SETUP AWAL (FIRESTORE + FALLBACK LOKAL) ================= */
async function fetchEduFunnelData() {
  setupNavigation();
  setupFilters();
  if (!window.eduFunnelData) {
    app.innerHTML = `<div class="info-banner"><strong>Perhatian:</strong> File data sumber (<code>js/data_funnel.js</code>) belum terbaca.</div>`;
    return;
  }

  const loaded = await loadEduFunnelDataFromFirestore(window.eduFunnelData);
  appData = loaded.data;
  dataSourceStatus = loaded.source;
  renderPage(currentPage);
}

function getDataSourceBadgeText() {
  if (dataSourceStatus === "firestore") {
    return "Database Aktif: Firebase Firestore";
  }
  if (dataSourceStatus === "local_not_seeded") {
    return "Sumber Data: Lokal (Firestore belum di-seed)";
  }
  return "Sumber Data: Fallback Lokal";
}

function setupAdminSeedButton() {
  const btn = document.getElementById("btnSeedFirestore");
  if (!btn) return;
  btn.addEventListener("click", async function () {
    if (!window.eduFunnelData) {
      alert("Data lokal js/data_funnel.js tidak ditemukan.");
      return;
    }
    try {
      setButtonLoading(btn, true, "Menyimpan ke Firestore...");
      await seedEduFunnelDataToFirestore(
        window.eduFunnelData,
        currentUser ? currentUser.email : ""
      );
      dataSourceStatus = "firestore";
      appData = JSON.parse(JSON.stringify(window.eduFunnelData));
      alert("Berhasil! Data analitik PMB Polimedia sudah tersimpan di Cloud Firestore (koleksi edufunnel_data).");
      renderPage(currentPage);
    } catch (err) {
      alert("Gagal menyimpan data ke Firestore: " + getFriendlyFirebaseError(err));
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

function setupNavigation() {
  document.querySelectorAll(".menu-item").forEach(function (item) {
    item.onclick = function () {
      document.querySelectorAll(".menu-item").forEach(el => el.classList.remove("active"));
      item.classList.add("active");
      closeMobileSidebar();
      renderPage(item.dataset.page);
    };
  });
}

function setupFilters() {
  if (channelFilter) {
    channelFilter.onchange = function () {
      currentChannel = channelFilter.value;
      trackActivity("filter_change", {
        jalur: currentChannel,
        metadata: { filter: "jalur", value: currentChannel }
      });
      renderPage(currentPage);
    };
  }
  if (dateFilter) {
    dateFilter.onchange = function () {
      currentDateRange = dateFilter.value;
      trackActivity("filter_change", {
        metadata: { filter: "periode", value: currentDateRange }
      });
      renderPage(currentPage);
    };
  }
}

/* ================= RENDER HALAMAN UTAMA ================= */
function renderPage(page) {
  // Proteksi role: hanya Admin yang boleh membuka halaman Laporan Analitik Admin
  if (page === "admin_reports" && !isAdminUser) {
    page = "overview";
  }
  currentPage = page;

  if (monthlyChart) {
    monthlyChart.destroy();
    monthlyChart = null;
  }

  if (topbarBreadcrumb) {
    topbarBreadcrumb.textContent = PAGE_TITLES[page] || "Dashboard";
  }

  // Sembunyikan filter topbar PMB pada halaman khusus Admin Reports atau Profil
  if (topbarFilters) {
    topbarFilters.style.display = (page === "admin_reports" || page === "profile") ? "none" : "flex";
  }

  // Sembunyikan filter jalur global di halaman Kalkulator agar tidak bentrok dengan input jalur kalkulator
  if (channelFilterWrap) {
    channelFilterWrap.style.display = page === "calculator" ? "none" : "flex";
  }

  // Sembunyikan tombol floating saat berada di halaman Chatbot AI, Laporan Admin, atau Profil
  if (floatingAiBtn) {
    floatingAiBtn.classList.toggle(
      "hidden",
      page === "chatbot" || page === "admin_reports" || page === "profile"
    );
  }

  // Sinkronkan status aktif sidebar
  document.querySelectorAll(".menu-item").forEach(el => {
    el.classList.toggle("active", el.dataset.page === page);
  });

  // Catat klik/kunjungan halaman (hindari duplikasi jika halaman yang sama dirender ulang)
  if (page !== "admin_reports" && page !== "profile" && page !== lastTrackedPage) {
    lastTrackedPage = page;
    trackActivity("page_view", { page });
  }

  if (page === "overview") renderOverview();
  if (page === "calculator") renderCalculator();
  if (page === "chatbot") renderChatbot();
  if (page === "funnel") renderFunnelDepth();
  if (page === "channel") renderChannelAnalysis();
  if (page === "table") renderDataTable();
  if (page === "admin_reports") renderAdminReports();
  if (page === "profile") renderProfile();

  setupReportExport();
}

/* ================= 1. HALAMAN DASHBOARD (OVERVIEW) ================= */
function renderOverview() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const s = metrics.summary;
  const stages = getSummaryStages(s);
  const bestSource = [...metrics.sources].sort((a, b) => b.conversion_rate - a.conversion_rate)[0];
  const rasio = s.total_berkuliah > 0 ? Math.round(s.total_pengunjung / s.total_berkuliah) : 0;

  app.innerHTML = `
    <header class="page-header">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px;">
        <div>
          <div class="page-kicker">Laporan Analitik Peluang Masuk Polimedia</div>
          <h1>${metrics.yearLabel}</h1>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="badge-neutral">${getDataSourceBadgeText()}</span>
          ${isAdminUser ? `
            <button type="button" id="btnSeedFirestore" class="btn-secondary" style="padding:6px 12px; font-size:12px;">
              ${dataSourceStatus === "firestore" ? "Sinkronkan Ulang ke Firestore" : "Seed Data Awal ke Firestore"}
            </button>
          ` : ""}
        </div>
      </div>
      <p class="page-desc">${metrics.catatan}</p>
    </header>

    ${metrics.is_na ? `
      <div class="info-banner">
        <strong>Catatan Data 2022:</strong> Pada dokumen resmi Polimedia, rincian angka pendaftar tahun 2022 tertulis <b>N/A</b> (belum terpublikasi). Data di bawah menggunakan angka estimasi baseline. Pilih tahun <b>2023, 2024, atau 2025</b> untuk melihat angka resmi PMB.
      </div>
    ` : ""}

    <section class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Pendaftar</div>
        <div class="kpi-value">${s.total_pengunjung.toLocaleString("id-ID")}</div>
        <div class="kpi-meta">Peserta terdaftar</div>
      </div>
      <div class="kpi-card kpi-pass">
        <div class="kpi-label">Total Diterima (Lolos)</div>
        <div class="kpi-value text-pass">${s.total_berkuliah.toLocaleString("id-ID")}</div>
        <div class="kpi-meta">Peluang lolos ${formatPersen(metrics.conversion_rate)}</div>
      </div>
      <div class="kpi-card kpi-fail">
        <div class="kpi-label">Total Tidak Lolos (Gugur)</div>
        <div class="kpi-value text-fail">${s.total_ditolak.toLocaleString("id-ID")}</div>
        <div class="kpi-meta">Risiko gagal ${formatPersen(metrics.fail_rate)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rasio Keketatan</div>
        <div class="kpi-value">1 : ${rasio}</div>
        <div class="kpi-meta">Pesaing per 1 kursi</div>
      </div>
    </section>

    <section class="card" style="margin-bottom: 20px;">
      <h2 class="card-title">Perbandingan Peluang Lolos vs Tidak Lolos</h2>
      <p class="card-subtitle">Proporsi peserta diterima dibandingkan tidak lolos dari total ${s.total_pengunjung.toLocaleString("id-ID")} pendaftar pada ${metrics.yearLabel}.</p>
      <div class="prob-bar-wrap">
        <div class="prob-bar-pass" style="width: ${Math.max(metrics.conversion_rate, 10)}%;">
          Lolos ${formatPersen(metrics.conversion_rate)} (${s.total_berkuliah.toLocaleString("id-ID")})
        </div>
        <div class="prob-bar-fail">
          Tidak Lolos ${formatPersen(metrics.fail_rate)} (${s.total_ditolak.toLocaleString("id-ID")})
        </div>
      </div>
    </section>

    <section class="two-col-grid">
      <div class="card">
        <h2 class="card-title">Alur Penyaringan Peserta (Funnel Seleksi)</h2>
        <p class="card-subtitle">Persentase peserta yang bertahan di setiap tahapan terhadap total pendaftar awal.</p>
        <div id="overviewFunnel"></div>
      </div>

      <aside class="card">
        <h2 class="card-title">Kesimpulan &amp; Insight Singkat</h2>
        <div style="display:flex; flex-direction:column; gap:8px; margin: 12px 0 14px;">
          <div><span class="pill-pass">Peluang Lolos: ${formatPersen(metrics.conversion_rate)}</span></div>
          <div><span class="pill-fail">Risiko Tidak Lolos: ${formatPersen(metrics.fail_rate)}</span></div>
        </div>
        <p style="font-size:13.5px; color:var(--text-secondary);">
          Dari setiap <strong>100 pendaftar</strong> di Polimedia pada periode ini, rata-rata sekitar
          <strong>${Math.round(metrics.conversion_rate)} orang diterima</strong> dan
          <strong>${100 - Math.round(metrics.conversion_rate)} orang tidak lolos</strong>.
        </p>
        <hr class="divider" />
        <p style="font-size:13.5px; color:var(--text-secondary);">
          Jalur dengan peluang tertinggi:
          <strong>Jalur ${bestSource ? bestSource.name : "-"}</strong>
          (${bestSource ? formatPersen(bestSource.conversion_rate) : "0%"}).
        </p>
        ${getReportExportMarkup()}
      </aside>
    </section>
  `;

  renderFunnelBars("overviewFunnel", stages);
  setupAdminSeedButton();
}

/* ================= 2. HALAMAN KALKULATOR SIMULASI ================= */
function renderCalculator() {
  const metricsTahun = getMetricsByRangeAndChannel(currentDateRange, "all");
  const prodiOptions = (appData.prodi_list || [])
    .map(p => `<option value="${p.prodi}">${p.prodi} (${p.kategori})</option>`)
    .join("");

  app.innerHTML = `
    <header class="page-header">
      <div class="page-kicker">Simulasi &amp; Integrasi AI Agent n8n</div>
      <h1>Kalkulator Simulasi Peluang Masuk Polimedia</h1>
      <p class="page-desc">Hitung estimasi persentase lolos dan tidak lolos berdasarkan kuota program studi, rasio jalur seleksi (${metricsTahun.yearLabel}), dan nilai Anda.</p>
    </header>

    <div class="stack-gap">
      <section class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:16px;">
          <div>
            <h2 class="card-title">Formulir Data Calon Mahasiswa</h2>
            <p class="card-subtitle" style="margin-bottom:0;">Acuan data aktif: <strong>${metricsTahun.yearLabel}</strong></p>
          </div>
          <span class="badge-neutral">Terhubung ke API &amp; Webhook n8n</span>
        </div>

        <form id="simulasiForm" class="form-grid">
          <div class="form-group">
            <label for="inputNama">Nama Calon Mahasiswa</label>
            <input type="text" id="inputNama" placeholder="Contoh: Budi Santoso" required />
          </div>

          <div class="form-group">
            <label for="inputEmail">Email Aktif</label>
            <input type="email" id="inputEmail" placeholder="nama@email.com" required />
          </div>

          <div class="form-group">
            <label for="inputProdi">Pilih Program Studi (16 Prodi)</label>
            <select id="inputProdi" required>
              ${prodiOptions}
            </select>
          </div>

          <div class="form-group">
            <label for="inputJalur">Jalur Seleksi</label>
            <select id="inputJalur" required>
              <option value="SNBP">Jalur SNBP (Prestasi Rapor)</option>
              <option value="SNBT">Jalur SNBT (Skor UTBK)</option>
              <option value="Mandiri">Jalur Mandiri Polimedia</option>
            </select>
          </div>

          <div class="form-group full-span">
            <label for="inputNilai">Rata-rata Nilai Rapor (70–100) atau Skor UTBK (300–800)</label>
            <input type="number" step="0.01" id="inputNilai" placeholder="Masukkan nilai rapor (misal: 86) atau skor UTBK (misal: 580)" required />
          </div>

          <div class="form-group full-span">
            <button type="submit" id="btnHitungSimulasi" class="btn-primary">Cek Peluang Saya</button>
          </div>
        </form>
      </section>

      <section id="hasilSimulasi" class="card hidden"></section>

      <section class="card" id="riwayatSimulasiSection">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <div>
            <h2 class="card-title" style="margin-bottom:2px;">Riwayat Simulasi Anda</h2>
            <p class="card-subtitle" style="margin-bottom:0;">5 hasil kalkulasi terakhir yang tersimpan di Firebase Firestore.</p>
          </div>
          <span class="badge-neutral">Firebase Firestore</span>
        </div>
        <div id="riwayatSimulasiList">
          <p style="font-size:13px; color:var(--text-muted);">Memuat riwayat simulasi...</p>
        </div>
      </section>
    </div>
  `;

  setupCalculatorForm();
  loadSimulationHistoryUI();
}

/* ================= 3. HALAMAN TAHAPAN SELEKSI (FUNNEL DEPTH) ================= */
function renderFunnelDepth() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const stages = getSummaryStages(metrics.summary);

  app.innerHTML = `
    <header class="page-header">
      <div class="page-kicker">Detail Penyaringan Peserta</div>
      <h1>Tahapan Seleksi &amp; Eliminasi (${metrics.yearLabel})</h1>
      <p class="page-desc">Rincian peserta yang bertahan dan tereliminasi secara kumulatif pada lima tahapan seleksi Polimedia.</p>
    </header>

    <section class="two-col-grid">
      <div class="card">
        <h2 class="card-title">Detail Konversi Tahap demi Tahap</h2>
        <p class="card-subtitle">Persentase dihitung terhadap total pendaftar awal.</p>
        <div id="depthFunnel"></div>
      </div>

      <aside class="card">
        <h2 class="card-title">Ringkasan Akhir Seleksi</h2>
        <p class="card-subtitle">Dari total <strong>${metrics.summary.total_pengunjung.toLocaleString("id-ID")} pendaftar</strong>:</p>
        <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:16px;">
          <div class="pill-pass" style="padding:8px 12px;">
            Lolos Diterima: ${metrics.summary.total_berkuliah.toLocaleString("id-ID")} orang (${formatPersen(metrics.conversion_rate)})
          </div>
          <div class="pill-fail" style="padding:8px 12px;">
            Gugur / Tidak Lolos: ${metrics.summary.total_ditolak.toLocaleString("id-ID")} orang (${formatPersen(metrics.fail_rate)})
          </div>
        </div>
        <hr class="divider" />
        <h3 style="font-size:14px; font-weight:600; margin-bottom:4px;">Unduh Laporan Analitik</h3>
        <p style="font-size:12.5px; color:var(--text-muted);">Simpan rekapitulasi periode ini ke format PDF, Excel/CSV, atau JSON.</p>
        ${getReportExportMarkup()}
      </aside>
    </section>
  `;

  renderFunnelBars("depthFunnel", stages);
}

/* ================= 4. HALAMAN PERBANDINGAN JALUR (CHANNEL ANALYSIS) ================= */
function renderChannelAnalysis() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);

  const channelCards = metrics.sources.map(function (source) {
    const rasio = source.berkuliah > 0 ? Math.round(source.pengunjung / source.berkuliah) : 0;
    return `
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <h2 class="card-title" style="margin:0;">Jalur ${source.name}</h2>
          <span class="badge-neutral">${source.status || "Aktif"}</span>
        </div>

        <div class="kpi-label" style="margin-bottom:2px;">Total Pendaftar</div>
        <div class="kpi-value" style="font-size:20px; margin-bottom:12px;">${source.pengunjung.toLocaleString("id-ID")} <span style="font-size:12px; font-weight:500; color:var(--text-muted);">Orang</span></div>

        <div class="prob-bar-wrap" style="height:22px; font-size:11px; margin-bottom:14px;">
          <div class="prob-bar-pass" style="width:${Math.max(source.conversion_rate, 14)}%">${formatPersen(source.conversion_rate)}</div>
          <div class="prob-bar-fail">${formatPersen(source.drop_off)}</div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; font-size:12.5px;">
          <div style="background:var(--pass-bg); padding:8px 10px; border-radius:6px;">
            <span style="color:var(--pass); display:block;">Diterima (Lolos)</span>
            <strong style="color:var(--pass); font-size:14px;">${source.berkuliah.toLocaleString("id-ID")} (${formatPersen(source.conversion_rate)})</strong>
          </div>
          <div style="background:var(--fail-bg); padding:8px 10px; border-radius:6px;">
            <span style="color:var(--fail); display:block;">Tidak Lolos</span>
            <strong style="color:var(--fail); font-size:14px;">${source.ditolak.toLocaleString("id-ID")} (${formatPersen(source.drop_off)})</strong>
          </div>
        </div>

        <div style="margin-top:12px; font-size:12.5px; color:var(--text-secondary); display:flex; justify-content:space-between;">
          <span>Rasio Persaingan</span>
          <strong>1 : ${rasio}</strong>
        </div>
      </div>
    `;
  }).join("");

  app.innerHTML = `
    <header class="page-header">
      <div class="page-kicker">Perbandingan Jalur Masuk Polimedia</div>
      <h1>Analisis Jalur SNBP, SNBT &amp; Mandiri (${metrics.yearLabel})</h1>
      <p class="page-desc">Perbandingan langsung jumlah pendaftar, kelulusan, rasio persaingan, dan tren lintas tahun.</p>
    </header>

    <section class="channel-grid">
      ${channelCards}
    </section>

    <section class="card">
      <h2 class="card-title">Grafik Tren Pendaftar &amp; Mahasiswa Diterima (2022 – Prediksi 2026)</h2>
      <p class="card-subtitle">Perbandingan volume pendaftar tiap jalur dan total kelulusan lintas tahun.</p>
      <div style="position:relative; height:360px;">
        <canvas id="monthlyChart"></canvas>
      </div>
    </section>
  `;

  renderMultiYearChart();
}

/* ================= 5. HALAMAN TABEL DATA LENGKAP ================= */
function renderDataTable() {
  const metrics = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  const s = metrics.summary;

  const rowsJalur = metrics.sources.map(function (src) {
    return `
      <tr>
        <td><strong>Jalur ${src.name}</strong></td>
        <td>${src.pengunjung.toLocaleString("id-ID")}</td>
        <td style="color:var(--pass); font-weight:600;">${src.berkuliah.toLocaleString("id-ID")}</td>
        <td style="color:var(--fail); font-weight:600;">${src.ditolak.toLocaleString("id-ID")}</td>
        <td><span class="pill-pass">${formatPersen(src.conversion_rate)}</span></td>
        <td><span class="pill-fail">${formatPersen(src.drop_off)}</span></td>
        <td>1 : ${src.berkuliah > 0 ? Math.round(src.pengunjung / src.berkuliah) : 0}</td>
      </tr>
    `;
  }).join("");

  const yearOrder = ["2022", "2023", "2024", "2025", "all_years", "prediksi_2026"];
  const rowsTahun = yearOrder.map(function (yKey) {
    const m = getMetricsByRangeAndChannel(yKey, currentChannel);
    const activeClass = yKey === currentDateRange ? "active-year-row" : "";
    return `
      <tr class="${activeClass}">
        <td><strong>${m.yearLabel}</strong></td>
        <td>${m.summary.total_pengunjung.toLocaleString("id-ID")}</td>
        <td style="color:var(--pass); font-weight:600;">${m.summary.total_berkuliah.toLocaleString("id-ID")}</td>
        <td style="color:var(--fail);">${m.summary.total_ditolak.toLocaleString("id-ID")}</td>
        <td><span class="pill-pass">${formatPersen(m.conversion_rate)}</span></td>
        <td><span class="pill-fail">${formatPersen(m.fail_rate)}</span></td>
      </tr>
    `;
  }).join("");

  const scaleFactor = s.total_pengunjung / 11058;
  const rowsProdi = (appData.prodi_list || []).map(function (p) {
    const peminat = Math.max(10, Math.round(p.peminat_2025 * scaleFactor));
    const kuota = currentDateRange === "all_years" ? p.kuota * 3 : p.kuota;
    const diterima = Math.min(peminat, kuota);
    const ditolak = Math.max(0, peminat - diterima);
    const persenLolos = hitungPersenLolos(peminat, diterima);
    const persenGagal = hitungPersenTidakLolos(peminat, diterima);
    return `
      <tr class="prodi-row">
        <td>${p.kategori}</td>
        <td><strong>${p.prodi}</strong></td>
        <td>${peminat.toLocaleString("id-ID")}</td>
        <td style="color:var(--pass); font-weight:600;">${diterima.toLocaleString("id-ID")}</td>
        <td style="color:var(--fail);">${ditolak.toLocaleString("id-ID")}</td>
        <td><span class="pill-pass">${formatPersen(persenLolos)}</span></td>
        <td><span class="pill-fail">${formatPersen(persenGagal)}</span></td>
        <td>Min. Rapor ${p.min_rapor} / UTBK ${p.min_utbk}</td>
      </tr>
    `;
  }).join("");

  app.innerHTML = `
    <header class="page-header">
      <div class="page-kicker">Tabel Rekapitulasi Lengkap</div>
      <h1>Data Tahun, Jalur &amp; 16 Program Studi (${metrics.yearLabel})</h1>
      <p class="page-desc">Rekapitulasi terperinci per jalur seleksi, perbandingan lintas tahun (2022–2026), dan estimasi 16 program studi Polimedia.</p>
    </header>

    <div class="stack-gap">
      <section class="card">
        <h2 class="card-title" style="margin-bottom:12px;">Tabel 1 — Rekapitulasi per Jalur Seleksi (${metrics.yearLabel})</h2>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Jalur Seleksi</th>
                <th>Total Pendaftar</th>
                <th>Diterima (Lolos)</th>
                <th>Tidak Lolos</th>
                <th>% Peluang Lolos</th>
                <th>% Risiko Tidak Lolos</th>
                <th>Rasio Persaingan</th>
              </tr>
            </thead>
            <tbody>
              ${rowsJalur}
              <tr class="total-row">
                <td>TOTAL KESELURUHAN</td>
                <td>${s.total_pengunjung.toLocaleString("id-ID")}</td>
                <td>${s.total_berkuliah.toLocaleString("id-ID")}</td>
                <td>${s.total_ditolak.toLocaleString("id-ID")}</td>
                <td>${formatPersen(metrics.conversion_rate)}</td>
                <td>${formatPersen(metrics.fail_rate)}</td>
                <td>1 : ${s.total_berkuliah > 0 ? Math.round(s.total_pengunjung / s.total_berkuliah) : 0}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:12px;">Tabel 2 — Perbandingan Lintas Tahun (2022–2026)</h2>
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th>Periode Tahun</th>
                <th>Total Pendaftar</th>
                <th>Total Diterima</th>
                <th>Total Tidak Lolos</th>
                <th>% Peluang Lolos</th>
                <th>% Tidak Lolos</th>
              </tr>
            </thead>
            <tbody>
              ${rowsTahun}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="table-toolbar">
          <div>
            <h2 class="card-title">Tabel 3 — Estimasi Peluang 16 Program Studi Polimedia</h2>
            <p class="card-subtitle" style="margin-bottom:0;">Menampilkan seluruh 16 program studi beserta rekomendasi nilai aman.</p>
          </div>
          <input type="text" id="prodiSearchInput" class="table-search" placeholder="Cari jurusan atau prodi..." />
        </div>
        <div class="table-responsive">
          <table class="data-table" id="prodiTable">
            <thead>
              <tr>
                <th>Jurusan</th>
                <th>Program Studi</th>
                <th>Estimasi Peminat</th>
                <th>Kuota Diterima</th>
                <th>Tidak Lolos</th>
                <th>% Lolos</th>
                <th>% Tidak Lolos</th>
                <th>Rekomendasi Nilai Aman</th>
              </tr>
            </thead>
            <tbody>
              ${rowsProdi}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  const searchInput = document.getElementById("prodiSearchInput");
  if (searchInput) {
    searchInput.addEventListener("input", function () {
      const keyword = searchInput.value.toLowerCase().trim();
      document.querySelectorAll("#prodiTable tbody tr.prodi-row").forEach(function (row) {
        row.style.display = row.textContent.toLowerCase().includes(keyword) ? "" : "none";
      });

      if (prodiSearchDebounceTimer) clearTimeout(prodiSearchDebounceTimer);
      if (keyword.length >= 2) {
        prodiSearchDebounceTimer = setTimeout(function () {
          trackActivity("prodi_search", {
            page: "table",
            query_text: keyword,
            detected_prodis: detectProdisInText(keyword),
            keywords: extractKeywordsFromText(keyword)
          });
        }, 850);
      }
    });
  }
}

/* ================= FUNNEL BAR & GRAFIK MULTI-TAHUN ================= */
function renderFunnelBars(containerId, stages) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const totalAwal = stages[0].count;

  container.innerHTML = stages.map(function (stage, index) {
    const persenTerhadapAwal = totalAwal === 0 ? 0 : Number(((stage.count / totalAwal) * 100).toFixed(2));
    const gugurDariAwal = Math.max(0, totalAwal - stage.count);
    const persenGugur = totalAwal === 0 ? 0 : Number((100 - persenTerhadapAwal).toFixed(2));

    let keteranganTahap = `<div class="stage-meta"><span style="color:var(--text-muted);">Basis Pendaftar Awal: 100% (${stage.count.toLocaleString("id-ID")} peserta)</span></div>`;
    if (index > 0) {
      keteranganTahap = `
        <div class="stage-meta">
          <span style="color:var(--pass);">Bertahan: <b>${persenTerhadapAwal}%</b> (${stage.count.toLocaleString("id-ID")} org)</span>
          <span style="color:var(--fail);">Tereliminasi Kumulatif: <b>${persenGugur}%</b> (${gugurDariAwal.toLocaleString("id-ID")} org)</span>
        </div>
      `;
    }

    return `
      <div class="funnel-stage">
        <div class="stage-header">
          <strong>${stage.label}</strong>
          <span><b>${stage.count.toLocaleString("id-ID")}</b> Peserta (${persenTerhadapAwal}%)</span>
        </div>
        <div class="bar-bg">
          <div class="bar-fill" style="width: ${persenTerhadapAwal}%"></div>
        </div>
        ${keteranganTahap}
      </div>
    `;
  }).join("");
}

function renderMultiYearChart() {
  const canvas = document.getElementById("monthlyChart");
  if (!canvas || typeof Chart === "undefined") return;
  const chartRows = appData.multi_year_chart || [];
  const labels = chartRows.map(r => r.tahun);
  const ctx = canvas.getContext("2d");

  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Pendaftar SNBP",
          data: chartRows.map(r => r.snbp_p),
          backgroundColor: "#2563eb",
          borderRadius: 4
        },
        {
          label: "Pendaftar SNBT",
          data: chartRows.map(r => r.snbt_p),
          backgroundColor: "#4f46e5",
          borderRadius: 4
        },
        {
          label: "Pendaftar Mandiri",
          data: chartRows.map(r => r.mandiri_p),
          backgroundColor: "#d97706",
          borderRadius: 4
        },
        {
          label: "Total Diterima (Lulus)",
          data: chartRows.map(r => r.snbp_d + r.snbt_d + r.mandiri_d),
          backgroundColor: "#16a34a",
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          labels: { color: "#334155", font: { family: "Inter", size: 12 } }
        }
      },
      scales: {
        x: {
          ticks: { color: "#475569" },
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          ticks: { color: "#475569" },
          grid: { color: "#e2e8f0" }
        }
      }
    }
  });
}

/* ================= LOGIKA KALKULATOR PELUANG (RUMUS ASLI DIPERTAHANKAN) ================= */
function setupCalculatorForm() {
  const form = document.getElementById("simulasiForm");
  if (!form) return;

  form.onsubmit = async function (e) {
    e.preventDefault();
    const nama = document.getElementById("inputNama").value.trim();
    const email = document.getElementById("inputEmail").value.trim();
    const prodiName = document.getElementById("inputProdi").value;
    const jalur = document.getElementById("inputJalur").value;
    const nilaiInput = parseFloat(document.getElementById("inputNilai").value);
    const boxHasil = document.getElementById("hasilSimulasi");
    const submitBtn = document.getElementById("btnHitungSimulasi");

    const metricsTahun = getMetricsByRangeAndChannel(currentDateRange, "all");
    const dataJalur = metricsTahun.sources.find(s => s.name === jalur) || metricsTahun.sources[0];
    const baseRateJalur = dataJalur.conversion_rate;

    const prodiObj = (appData.prodi_list || []).find(p => p.prodi === prodiName) || {
      faktor_prodi: 1.0,
      min_rapor: 82,
      min_utbk: 540,
      kuota: 100,
      peminat_2025: 650,
      keketatan: "Ketat"
    };

    let rasioNilai = 1.0;
    let kategoriNilai = "";
    if (nilaiInput <= 100) {
      rasioNilai = nilaiInput / prodiObj.min_rapor;
      kategoriNilai = `Rata-rata Rapor ${nilaiInput} (Standar Aman Prodi: ${prodiObj.min_rapor})`;
    } else {
      rasioNilai = nilaiInput / prodiObj.min_utbk;
      kategoriNilai = `Skor UTBK ${nilaiInput} (Standar Aman Prodi: ${prodiObj.min_utbk})`;
    }

    let modifierNilai = Math.pow(rasioNilai, 2.2);
    let peluangLolos = baseRateJalur * prodiObj.faktor_prodi * modifierNilai;
    if (rasioNilai >= 1.0) {
      peluangLolos = Math.min(92.5, peluangLolos + 28);
    } else if (rasioNilai >= 0.92) {
      peluangLolos = Math.min(75.0, peluangLolos + 12);
    }
    peluangLolos = Number(Math.max(3.5, Math.min(94.0, peluangLolos)).toFixed(2));
    const peluangTidakLolos = Number((100 - peluangLolos).toFixed(2));

    let statusWebhook = "Dihitung dengan Mesin Analitik Polimedia";
    let statusFirestore = "";
    let aiAnalysisText = null;
    let n8nSent = false;

    try {
      setButtonLoading(submitBtn, true, "Menganalisis & Menghubungi AI...");
      const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
      const apiUrl = isLocal ? "http://localhost:4000/api/hitung-peluang" : "/api/hitung-peluang";

      const resp = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prediction",
          nama,
          email,
          prodi: prodiName,
          jalur,
          nilai: nilaiInput,
          tahun_acuan: metricsTahun.yearLabel,
          persentase_lolos: `${peluangLolos}%`,
          persentase_tidak_lolos: `${peluangTidakLolos}%`
        })
      });

      if (resp.ok) {
        const resData = await resp.json();
        n8nSent = Boolean(resData.n8n_sent);
        statusWebhook = n8nSent
          ? "Data berhasil diproses Server & dikirim ke Webhook n8n."
          : "Data diproses Server (Webhook n8n belum merespons).";
        if (resData.ai_analysis) {
          aiAnalysisText = resData.ai_analysis;
        }
      } else {
        statusWebhook = "Peringatan: Server gagal meneruskan data ke n8n.";
      }
    } catch (err) {
      statusWebhook = "Gagal menghubungi server API (hasil simulasi lokal tetap ditampilkan).";
    }

    try {
      if (currentUser && isFirebaseConfigured()) {
        await saveSimulationToFirestore(currentUser, {
          nama,
          email,
          prodi: prodiName,
          jalur,
          nilai: nilaiInput,
          tahun_acuan: metricsTahun.yearLabel,
          peluang_lolos: peluangLolos,
          peluang_tidak_lolos: peluangTidakLolos,
          ai_analysis: aiAnalysisText,
          n8n_sent: n8nSent
        });
        statusFirestore = " • Riwayat tersimpan di Firebase Firestore.";
        trackActivity("calculator_submit", {
          page: "calculator",
          prodi: prodiName,
          detected_prodis: [prodiName],
          jalur,
          metadata: { nilai: nilaiInput, peluang_lolos: peluangLolos }
        });
        loadSimulationHistoryUI();
      }
    } catch (fsErr) {
      console.warn("Gagal menyimpan riwayat simulasi ke Firestore:", fsErr);
      statusFirestore = " • Gagal menyimpan riwayat ke Firestore.";
    } finally {
      setButtonLoading(submitBtn, false);
    }

    boxHasil.classList.remove("hidden");
    boxHasil.innerHTML = `
      <div class="result-panel">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <h2 class="card-title" style="margin:0;">Hasil Analisis Peluang: ${escapeHtml(nama)}</h2>
          <span class="badge-neutral">Acuan: ${escapeHtml(metricsTahun.yearLabel)}</span>
        </div>

        <div style="font-size:13.5px; color:var(--text-secondary); margin-bottom:14px; display:flex; flex-direction:column; gap:4px;">
          <div><strong>Program Studi &amp; Jalur:</strong> ${escapeHtml(prodiName)} — Jalur ${escapeHtml(jalur)}</div>
          <div><strong>Rasio Dasar Jalur ${escapeHtml(jalur)}:</strong> ${dataJalur.berkuliah.toLocaleString("id-ID")} diterima dari ${dataJalur.pengunjung.toLocaleString("id-ID")} pendaftar (Peluang dasar: <strong>${formatPersen(baseRateJalur)}</strong>)</div>
          <div><strong>Evaluasi Nilai:</strong> ${escapeHtml(kategoriNilai)} — Tingkat Persaingan: <strong>${escapeHtml(prodiObj.keketatan)}</strong></div>
        </div>

        <div class="prob-bar-wrap" style="margin-bottom:12px;">
          <div class="prob-bar-pass" style="width: ${Math.max(peluangLolos, 14)}%;">
            Peluang Lolos: ${formatPersen(peluangLolos)}
          </div>
          <div class="prob-bar-fail">
            Risiko Tidak Lolos: ${formatPersen(peluangTidakLolos)}
          </div>
        </div>

        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
          <span class="pill-pass">Potensi Diterima (Lolos): ${formatPersen(peluangLolos)}</span>
          <span class="pill-fail">Potensi Gugur (Tidak Lolos): ${formatPersen(peluangTidakLolos)}</span>
        </div>

        ${aiAnalysisText ? `
          <div class="ai-analysis-box">
            <strong class="ai-title">Rekomendasi Konselor AI Polimedia (Gemini via n8n)</strong>
            <div>${formatAiReply(aiAnalysisText)}</div>
          </div>
        ` : ""}

        <p style="margin-top:12px; font-size:12px; color:var(--text-muted);">Status Integrasi: ${escapeHtml(statusWebhook + statusFirestore)}</p>
      </div>
    `;
  };
}

async function loadSimulationHistoryUI() {
  const container = document.getElementById("riwayatSimulasiList");
  if (!container) return;

  if (!currentUser || !isFirebaseConfigured()) {
    container.innerHTML = `<p style="font-size:13px; color:var(--text-muted);">Riwayat simulasi akan otomatis tersimpan setelah Firebase dikonfigurasi.</p>`;
    return;
  }

  const requestedUid = currentUser.uid;
  const requestedEmail = currentUser.email || "";
  container.innerHTML = `<p style="font-size:13px; color:var(--text-muted);">Memuat riwayat simulasi akun ${escapeHtml(requestedEmail)}...</p>`;

  const rawRows = await getUserSimulationsFromFirestore(requestedUid, 5);

  // Pastikan user tidak sempat berganti akun saat query Firestore berjalan
  if (!currentUser || currentUser.uid !== requestedUid) return;

  const rows = rawRows.filter((item) => item && item.uid === requestedUid);
  if (!rows.length) {
    container.innerHTML = `<p style="font-size:13px; color:var(--text-muted);">Belum ada riwayat simulasi tersimpan untuk akun <strong>${escapeHtml(requestedEmail)}</strong>. Coba hitung peluang Anda di atas.</p>`;
    return;
  }

  const tableRows = rows.map(function (item) {
    const waktu = item.created_at && item.created_at.toDate
      ? item.created_at.toDate().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
      : (item.created_at_ms ? new Date(item.created_at_ms).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-");
    return `
      <tr>
        <td>${escapeHtml(waktu)}</td>
        <td><strong>${escapeHtml(item.prodi || "-")}</strong></td>
        <td>${escapeHtml(item.jalur || "-")}</td>
        <td>${escapeHtml(String(item.nilai ?? "-"))}</td>
        <td><span class="pill-pass">${formatPersen(item.peluang_lolos)}</span></td>
        <td><span class="pill-fail">${formatPersen(item.peluang_tidak_lolos)}</span></td>
      </tr>
    `;
  }).join("");

  container.innerHTML = `
    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr>
            <th>Waktu</th>
            <th>Program Studi</th>
            <th>Jalur</th>
            <th>Nilai</th>
            <th>% Lolos</th>
            <th>% Tidak Lolos</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  `;
}

/* ================= EXPORT LAPORAN ================= */
function getReportExportMarkup() {
  return `
    <div class="report-export">
      <button class="btn-secondary" type="button" data-report-toggle>
        Unduh Laporan Lengkap
      </button>
      <div class="export-menu" hidden>
        <button type="button" data-export-type="pdf">Download PDF</button>
        <button type="button" data-export-type="csv">Download Excel/CSV</button>
        <button type="button" data-export-type="json">Download JSON</button>
      </div>
    </div>
  `;
}

function setupReportExport() {
  document.querySelectorAll("[data-report-toggle]").forEach(function (toggle) {
    toggle.onclick = function () {
      const menu = toggle.closest(".report-export").querySelector(".export-menu");
      menu.hidden = !menu.hidden;
    };
  });

  document.querySelectorAll("[data-export-type]").forEach(function (btn) {
    btn.onclick = function () {
      const type = btn.dataset.exportType;
      btn.closest(".export-menu").hidden = true;
      trackActivity("report_export", {
        page: currentPage,
        metadata: { format: type, periode: currentDateRange, jalur: currentChannel }
      });
      const m = getMetricsByRangeAndChannel(currentDateRange, currentChannel);

      if (type === "json") {
        const blob = new Blob([JSON.stringify(m, null, 2)], { type: "application/json" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `polimedia-${currentDateRange}.json`;
        link.click();
      } else if (type === "csv") {
        const rows = [
          ["Periode", m.yearLabel],
          ["Jalur", "Pendaftar", "Diterima (Lolos)", "Tidak Lolos", "% Lolos", "% Tidak Lolos"]
        ];
        m.sources.forEach(s => {
          rows.push([s.name, s.pengunjung, s.berkuliah, s.ditolak, `${s.conversion_rate}%`, `${s.drop_off}%`]);
        });
        const blob = new Blob([rows.map(r => r.join(",")).join("\n")], { type: "text/csv" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `polimedia-${currentDateRange}.csv`;
        link.click();
      } else if (type === "pdf" && window.jspdf) {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        doc.setFontSize(14);
        doc.text(`Laporan PMB Polimedia - ${m.yearLabel}`, 14, 18);
        doc.setFontSize(10);
        doc.text(`Total Pendaftar: ${m.summary.total_pengunjung.toLocaleString("id-ID")}`, 14, 28);
        doc.text(`Total Diterima (Lolos): ${m.summary.total_berkuliah.toLocaleString("id-ID")} (${formatPersen(m.conversion_rate)})`, 14, 35);
        doc.text(`Total Tidak Lolos: ${m.summary.total_ditolak.toLocaleString("id-ID")} (${formatPersen(m.fail_rate)})`, 14, 42);
        let y = 54;
        m.sources.forEach(s => {
          doc.text(`- Jalur ${s.name}: Pendaftar ${s.pengunjung} | Lolos ${s.berkuliah} (${s.conversion_rate}%) | Gagal ${s.ditolak} (${s.drop_off}%)`, 14, y);
          y += 8;
        });
        doc.save(`polimedia-${currentDateRange}.pdf`);
      }
    };
  });
}

/* ================= HALAMAN CHATBOT AI ASSISTANT ================= */
const CHAT_STORAGE_KEY = "edufunnel_chat_messages_v1";
const CHAT_SESSION_KEY = "edufunnel_chat_session_v1";
let chatConnectionState = "idle"; // "idle" | "connected" | "error"
let isChatSending = false;

const CHAT_SUGGESTIONS = [
  "Berapa peluang masuk Polimedia?",
  "Jelaskan perbedaan SNBP dan SNBT.",
  "Bagaimana cara membaca rasio keketatan?",
  "Program studi apa saja yang tersedia?",
  "Bagaimana cara menggunakan kalkulator simulasi?"
];

function getChatSessionId() {
  let sid = sessionStorage.getItem(CHAT_SESSION_KEY);
  if (!sid) {
    const userPrefix = currentUser && currentUser.uid ? currentUser.uid.slice(0, 8) + "-" : "";
    sid = "edufunnel-" + userPrefix + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem(CHAT_SESSION_KEY, sid);
  }
  return sid;
}

function getChatMessages() {
  try {
    const raw = sessionStorage.getItem(CHAT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveChatMessages(messages) {
  sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
}

function startNewChatSession() {
  // Percakapan baru: membuat session_id baru tanpa menghapus sesi lama di Firestore
  sessionStorage.removeItem(CHAT_STORAGE_KEY);
  sessionStorage.removeItem(CHAT_SESSION_KEY);
  getChatSessionId();
  renderChatbot();
}

async function clearCurrentChatSession() {
  // Hapus chat saat ini dari Firestore & sessionStorage
  const activeSessionId = sessionStorage.getItem(CHAT_SESSION_KEY);
  if (activeSessionId && currentUser && isFirebaseConfigured()) {
    await deleteChatSessionFromFirestore(activeSessionId);
  }
  sessionStorage.removeItem(CHAT_STORAGE_KEY);
  sessionStorage.removeItem(CHAT_SESSION_KEY);
  getChatSessionId();
  renderChatbot();
}

async function hydrateChatHistoryFromFirestore() {
  if (chatLoadedFromCloud || !currentUser || !isFirebaseConfigured()) return;
  chatLoadedFromCloud = true;

  const cloudSession = await loadLatestChatSessionFromFirestore(currentUser.uid);
  if (cloudSession && cloudSession.messages.length > 0) {
    sessionStorage.setItem(CHAT_SESSION_KEY, cloudSession.sessionId);
    saveChatMessages(cloudSession.messages);
    if (currentPage === "chatbot") {
      renderChatMessagesList(cloudSession.messages);
    }
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAiReply(text) {
  let safe = escapeHtml(text);
  safe = safe.replace(/^###\s+(.+)$/gm, "<h4>$1</h4>");
  safe = safe.replace(/^##\s+(.+)$/gm, "<h4>$1</h4>");
  safe = safe.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/^\*\s+(.+)$/gm, "• $1");
  safe = safe.replace(/^-\s+(.+)$/gm, "• $1");
  safe = safe.replace(/\n/g, "<br>");
  safe = safe.replace(/<\/h4><br>/g, "</h4>");
  return safe;
}

function getCurrentTimeLabel() {
  const now = new Date();
  return now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function buildEduFunnelContext() {
  const m = getMetricsByRangeAndChannel(currentDateRange, currentChannel);
  return {
    application: "EduFunnel Polimedia",
    current_page: "chatbot",
    selected_year: currentDateRange,
    selected_year_label: m.yearLabel,
    selected_channel: currentChannel,
    summary_data: {
      total_pendaftar: m.summary.total_pengunjung,
      total_diterima: m.summary.total_berkuliah,
      total_tidak_lolos: m.summary.total_ditolak,
      peluang_lolos_persen: m.conversion_rate,
      risiko_gagal_persen: m.fail_rate,
      jalur_stats: m.sources.map(s => ({
        jalur: s.name,
        pendaftar: s.pengunjung,
        diterima: s.berkuliah,
        peluang_lolos_persen: s.conversion_rate
      }))
    }
  };
}

function getStatusBadgeMarkup() {
  if (chatConnectionState === "connected") {
    return `<span class="chat-status-badge connected"><span class="status-dot"></span>Terhubung ke AI n8n</span>`;
  }
  if (chatConnectionState === "error") {
    return `<span class="chat-status-badge error"><span class="status-dot"></span>Koneksi Terputus</span>`;
  }
  return `<span class="chat-status-badge"><span class="status-dot"></span>Belum Diuji</span>`;
}

function renderChatbot() {
  const messages = getChatMessages();

  app.innerHTML = `
    <section class="chat-shell">
      <header class="chat-header">
        <div class="chat-header-info">
          <div class="chat-avatar-lg">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="8" width="18" height="12" rx="3"/>
              <path d="M12 8V4"/><circle cx="12" cy="3" r="1"/>
              <circle cx="9" cy="14" r="1.2" fill="currentColor"/>
              <circle cx="15" cy="14" r="1.2" fill="currentColor"/>
            </svg>
          </div>
          <div>
            <h1>EduFunnel AI Assistant</h1>
            <p>Asisten virtual untuk membantu Anda memahami data, peluang, dan informasi penerimaan Polimedia.</p>
          </div>
        </div>
        <div class="chat-header-actions">
          <div id="chatStatusWrap">${getStatusBadgeMarkup()}</div>
          <button type="button" id="btnNewChat" class="btn-secondary">Percakapan Baru</button>
          <button type="button" id="btnClearChat" class="btn-secondary">Hapus Chat</button>
        </div>
      </header>

      <div id="chatMessagesContainer" class="chat-messages"></div>

      <div class="chat-input-area">
        <form id="chatForm" class="chat-form">
          <textarea
            id="chatInput"
            class="chat-textarea"
            rows="1"
            maxlength="1000"
            placeholder="Tanyakan sesuatu tentang EduFunnel..."
            required
          ></textarea>
          <button type="submit" id="chatSendBtn" class="chat-send-btn">
            <span>Kirim</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="22" y1="2" x2="11" y2="13"/>
              <polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </form>
        <div class="chat-input-hint">
          <span>Enter untuk kirim • Shift + Enter untuk baris baru</span>
          <span id="chatCharCount">0 / 1000</span>
        </div>
      </div>
    </section>
  `;

  renderChatMessagesList(messages);
  setupChatbotEvents();
  hydrateChatHistoryFromFirestore();
}

function renderChatMessagesList(messages) {
  const container = document.getElementById("chatMessagesContainer");
  if (!container) return;

  if (!messages.length) {
    const chipsHtml = CHAT_SUGGESTIONS.map(
      q => `<button type="button" class="suggestion-chip" data-suggestion="${escapeHtml(q)}">${escapeHtml(q)}</button>`
    ).join("");

    container.innerHTML = `
      <div class="chat-welcome">
        <h2>Halo! Saya EduFunnel AI Assistant.</h2>
        <p>Saya siap membantu Anda memahami peluang masuk, data penerimaan, jalur seleksi, dan informasi program studi Polimedia.</p>
        <div class="suggestion-chips">${chipsHtml}</div>
      </div>
    `;

    container.querySelectorAll(".suggestion-chip").forEach(btn => {
      btn.addEventListener("click", function () {
        const suggestion = btn.dataset.suggestion;
        trackActivity("suggestion_click", {
          page: "chatbot",
          query_text: suggestion,
          detected_prodis: detectProdisInText(suggestion),
          keywords: extractKeywordsFromText(suggestion)
        });
        sendChatMessage(suggestion);
      });
    });
    return;
  }

  container.innerHTML = "";
  messages.forEach((msg, idx) => {
    const row = document.createElement("div");
    row.className = `msg-row ${msg.role}${msg.isError ? " error" : ""}`;

    if (msg.role === "assistant") {
      const avatar = document.createElement("div");
      avatar.className = "msg-avatar";
      avatar.textContent = "AI";
      row.appendChild(avatar);
    }

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";

    const contentDiv = document.createElement("div");
    if (msg.role === "user") {
      contentDiv.textContent = msg.content;
    } else {
      contentDiv.innerHTML = formatAiReply(msg.content);
    }
    bubble.appendChild(contentDiv);

    if (msg.isError && msg.retryMessage) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "msg-retry-btn";
      retryBtn.textContent = "Coba Lagi";
      retryBtn.onclick = function () {
        const current = getChatMessages();
        current.splice(idx, 1);
        saveChatMessages(current);
        sendChatMessage(msg.retryMessage, true);
      };
      bubble.appendChild(retryBtn);
    }

    const timeEl = document.createElement("span");
    timeEl.className = "msg-time";
    timeEl.textContent = msg.time || "";
    bubble.appendChild(timeEl);

    row.appendChild(bubble);
    container.appendChild(row);
  });

  container.scrollTop = container.scrollHeight;
}

function showTypingIndicator() {
  const container = document.getElementById("chatMessagesContainer");
  if (!container) return;

  const existing = document.getElementById("chatTypingRow");
  if (existing) existing.remove();

  const row = document.createElement("div");
  row.id = "chatTypingRow";
  row.className = "msg-row assistant";
  row.innerHTML = `
    <div class="msg-avatar">AI</div>
    <div class="msg-bubble">
      <div class="typing-indicator">
        <span>EduFunnel AI sedang mengetik</span>
        <span class="typing-dots"><span></span><span></span><span></span></span>
      </div>
    </div>
  `;
  container.appendChild(row);
  container.scrollTop = container.scrollHeight;
}

function setupChatbotEvents() {
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatInput");
  const charCount = document.getElementById("chatCharCount");
  const btnNewChat = document.getElementById("btnNewChat");
  const btnClearChat = document.getElementById("btnClearChat");

  if (btnNewChat) btnNewChat.onclick = startNewChatSession;
  if (btnClearChat) btnClearChat.onclick = clearCurrentChatSession;

  if (input) {
    input.addEventListener("input", function () {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 130) + "px";
      if (charCount) charCount.textContent = `${input.value.length} / 1000`;
    });

    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (form) form.requestSubmit();
      }
    });
  }

  if (form) {
    form.onsubmit = function (e) {
      e.preventDefault();
      const text = input ? input.value.trim() : "";
      if (!text || isChatSending) return;
      input.value = "";
      input.style.height = "auto";
      if (charCount) charCount.textContent = "0 / 1000";
      sendChatMessage(text);
    };
  }
}

async function sendChatMessage(text, isRetry = false) {
  if (isChatSending || !text || !text.trim()) return;
  isChatSending = true;

  const sendBtn = document.getElementById("chatSendBtn");
  const input = document.getElementById("chatInput");
  if (sendBtn) sendBtn.disabled = true;
  if (input) input.disabled = true;

  const messages = getChatMessages();
  if (!isRetry) {
    const cleanText = text.trim();
    messages.push({
      role: "user",
      content: cleanText,
      time: getCurrentTimeLabel()
    });
    saveChatMessages(messages);
    trackActivity("chatbot_question", {
      page: "chatbot",
      query_text: cleanText,
      detected_prodis: detectProdisInText(cleanText),
      keywords: extractKeywordsFromText(cleanText)
    });
  }

  renderChatMessagesList(messages);
  showTypingIndicator();

  const historyForPayload = messages
    .filter(m => !m.isError)
    .slice(0, -1)
    .slice(-8)
    .map(m => ({ role: m.role, content: m.content }));

  try {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    const apiUrl = isLocal ? "http://localhost:4000/api/chatbot" : "/api/chatbot";

    const resp = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "chat",
        message: text.trim(),
        session_id: getChatSessionId(),
        history: historyForPayload,
        context: buildEduFunnelContext()
      })
    });

    const data = await resp.json();
    if (!resp.ok || !data.success || !data.reply) {
      throw new Error(data.error || "Respons AI tidak valid.");
    }

    chatConnectionState = "connected";
    messages.push({
      role: "assistant",
      content: data.reply,
      time: getCurrentTimeLabel()
    });
  } catch (err) {
    chatConnectionState = "error";
    messages.push({
      role: "assistant",
      content: `Gagal menerima jawaban AI: ${err.message}`,
      time: getCurrentTimeLabel(),
      isError: true,
      retryMessage: text.trim()
    });
  } finally {
    isChatSending = false;
    saveChatMessages(messages);
    if (currentUser && isFirebaseConfigured()) {
      saveChatSessionToFirestore(currentUser.uid, getChatSessionId(), messages);
    }
    if (currentPage === "chatbot") {
      const statusWrap = document.getElementById("chatStatusWrap");
      if (statusWrap) statusWrap.innerHTML = getStatusBadgeMarkup();
      renderChatMessagesList(messages);
      if (sendBtn) sendBtn.disabled = false;
      if (input) {
        input.disabled = false;
        input.focus();
      }
    }
  }
}

/* ================= 6. HALAMAN LAPORAN ANALITIK & OTOMATISASI ADMIN ================= */
function renderRankBarsMarkup(items, unitLabel = "kali", colorClass = "") {
  if (!items || !items.length) {
    return `<div class="empty-state-box">Belum ada data aktivitas pada periode ini.</div>`;
  }
  const maxVal = Math.max(...items.map((i) => i.count), 1);
  return `
    <div class="rank-list">
      ${items
        .map((item, idx) => {
          const pct = Math.max(8, Math.round((item.count / maxVal) * 100));
          return `
            <div class="rank-row">
              <div class="rank-row-head">
                <strong>${idx + 1}. ${escapeHtml(item.name)}</strong>
                <span><b>${item.count.toLocaleString("id-ID")}</b> ${escapeHtml(unitLabel)}</span>
              </div>
              <div class="rank-bar-bg">
                <div class="rank-bar-fill ${colorClass}" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderKeywordCloudMarkup(items) {
  if (!items || !items.length) {
    return `<div class="empty-state-box">Belum ada kata kunci yang tercatat pada periode ini.</div>`;
  }
  return `
    <div class="keyword-cloud">
      ${items
        .map(
          (item) => `
            <span class="keyword-chip">
              <span>${escapeHtml(item.name)}</span>
              <span class="kw-count">${item.count}</span>
            </span>
          `
        )
        .join("")}
    </div>
  `;
}

function renderAdminReports() {
  if (!isAdminUser) {
    renderPage("overview");
    return;
  }

  app.innerHTML = `
    <header class="page-header">
      <div class="page-kicker">Portal Khusus Admin • Firebase Firestore + n8n Schedule</div>
      <h1>Laporan Analitik &amp; Otomatisasi Mingguan</h1>
      <p class="page-desc">
        Pantau minat Program Studi dari Kalkulator Simulasi, pertanyaan &amp; kata kunci terbanyak di Chatbot AI, serta arsip laporan mingguan otomatis dari <strong>n8n on a Schedule</strong> (dikirim juga ke Email Admin).
      </p>
    </header>

    <div class="admin-toolbar">
      <div class="filter-group">
        <label for="adminRangeSelect">Rentang Analitik Live</label>
        <select id="adminRangeSelect" class="filter-select">
          <option value="7" ${adminAnalyticsRangeDays === 7 ? "selected" : ""}>7 Hari Terakhir (Mingguan)</option>
          <option value="30" ${adminAnalyticsRangeDays === 30 ? "selected" : ""}>30 Hari Terakhir (Bulanan)</option>
          <option value="0" ${adminAnalyticsRangeDays === 0 ? "selected" : ""}>Keseluruhan Waktu</option>
        </select>
      </div>

      <div class="admin-toolbar-actions">
        <button type="button" id="btnRefreshAdminAnalytics" class="btn-secondary">Muat Ulang Data</button>
        <button type="button" id="btnTriggerWeeklyReport" class="btn-primary">
          Generate Laporan Mingguan (n8n + Email)
        </button>
      </div>
    </div>

    <div id="adminReportStatusBanner" class="info-banner hidden" style="margin-bottom:18px;"></div>

    <div id="adminAnalyticsContent">
      <div class="card">
        <p style="color:var(--text-muted); font-size:13.5px;">Memuat data analitik aktivitas pengguna dari Firebase Firestore...</p>
      </div>
    </div>

    <section class="card" style="margin-top:20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
        <div>
          <h2 class="card-title" style="margin-bottom:2px;">Arsip Laporan Periodik Mingguan (n8n Schedule &amp; AI Gemini)</h2>
          <p class="card-subtitle" style="margin-bottom:0;">
            Jadwal otomatis: setiap <strong>Senin 08:00 WIB</strong> via n8n Schedule Trigger -> dianalisis AI Gemini -> disimpan ke Firestore &amp; dikirim ke Email Admin.
          </p>
        </div>
        <span class="badge-neutral">Koleksi: weekly_reports</span>
      </div>
      <div id="weeklyReportsArchive">
        <p style="color:var(--text-muted); font-size:13px;">Memuat arsip laporan mingguan...</p>
      </div>
    </section>
  `;

  const rangeSelect = document.getElementById("adminRangeSelect");
  if (rangeSelect) {
    rangeSelect.onchange = function () {
      adminAnalyticsRangeDays = Number(rangeSelect.value);
      loadAdminReportsData();
    };
  }

  const refreshBtn = document.getElementById("btnRefreshAdminAnalytics");
  if (refreshBtn) {
    refreshBtn.onclick = function () {
      loadAdminReportsData();
    };
  }

  const triggerBtn = document.getElementById("btnTriggerWeeklyReport");
  if (triggerBtn) {
    triggerBtn.onclick = triggerWeeklyReportViaN8n;
  }

  loadAdminReportsData();
}

function showAdminBanner(htmlText, isError = false) {
  const banner = document.getElementById("adminReportStatusBanner");
  if (!banner) return;
  banner.classList.remove("hidden");
  banner.style.borderLeftColor = isError ? "#dc2626" : "#16a34a";
  banner.style.background = isError ? "#fef2f2" : "#f0fdf4";
  banner.innerHTML = htmlText;
}

async function loadAdminReportsData() {
  const analyticsContainer = document.getElementById("adminAnalyticsContent");
  const archiveContainer = document.getElementById("weeklyReportsArchive");
  if (!analyticsContainer || !archiveContainer) return;

  try {
    const [dataset, weeklyReports] = await Promise.all([
      fetchAdminAnalyticsDataset(),
      fetchWeeklyReportsFromFirestore(15)
    ]);

    const summary = buildAdminAnalyticsSummary({
      ...dataset,
      days: adminAnalyticsRangeDays
    });

    const jalurPills = (summary.top_calculator_jalur || [])
      .map((j) => `<span class="badge-neutral">Jalur ${escapeHtml(j.name)}: <strong>${j.count}</strong></span>`)
      .join(" ");

    const recentQuestionsHtml = (summary.sample_questions || []).length
      ? `
        <ul style="margin:10px 0 0 18px; font-size:13px; color:var(--text-secondary); display:flex; flex-direction:column; gap:6px;">
          ${summary.sample_questions.slice(0, 6).map((q) => `<li>"${escapeHtml(q)}"</li>`).join("")}
        </ul>
      `
      : `<div class="empty-state-box" style="margin-top:8px;">Belum ada pertanyaan Chatbot AI pada periode ini.</div>`;

    analyticsContainer.innerHTML = `
      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Pengguna Aktif / Terdaftar</div>
          <div class="kpi-value">${summary.total_active_users} <span style="font-size:14px; color:var(--text-muted);">/ ${summary.total_registered_users}</span></div>
          <div class="kpi-meta">${escapeHtml(summary.period_label)}</div>
        </div>
        <div class="kpi-card kpi-pass">
          <div class="kpi-label">Penggunaan Kalkulator</div>
          <div class="kpi-value text-pass">${summary.total_simulations.toLocaleString("id-ID")}</div>
          <div class="kpi-meta">Simulasi peluang dijalankan</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pertanyaan Chatbot AI</div>
          <div class="kpi-value" style="color:var(--accent);">${summary.total_chat_questions.toLocaleString("id-ID")}</div>
          <div class="kpi-meta">Interaksi tanya-jawab user</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Klik &amp; Pencarian</div>
          <div class="kpi-value">${summary.total_activities.toLocaleString("id-ID")}</div>
          <div class="kpi-meta">Event terekam di Firestore</div>
        </div>
      </section>

      <section class="two-col-grid" style="margin-bottom:20px;">
        <div class="card">
          <h2 class="card-title">Prodi Paling Banyak Disimulasikan (Kalkulator)</h2>
          <p class="card-subtitle">Jumlah penggunaan kalkulator peluang berdasarkan Program Studi.</p>
          ${jalurPills ? `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">${jalurPills}</div>` : ""}
          ${renderRankBarsMarkup(summary.top_calculator_prodi, "simulasi")}
        </div>

        <div class="card">
          <h2 class="card-title">Prodi Paling Diminati &amp; Ditanyakan di Chatbot</h2>
          <p class="card-subtitle">Deteksi otomatis dari pertanyaan Chatbot AI dan pencarian user.</p>
          ${renderRankBarsMarkup(summary.top_chatbot_prodi, "sebutan", "green")}
        </div>
      </section>

      <section class="two-col-grid">
        <div class="card">
          <h2 class="card-title">Kata Kunci Terbanyak Ditanyakan ke Chatbot</h2>
          <p class="card-subtitle">Topik &amp; keyword populer yang sering ditanyakan calon mahasiswa.</p>
          ${renderKeywordCloudMarkup(summary.top_chatbot_keywords)}

          <hr class="divider" />
          <h3 style="font-size:13.5px; font-weight:600; margin-bottom:8px;">Kata Kunci Pencarian Tabel 16 Prodi</h3>
          ${renderKeywordCloudMarkup(summary.top_search_keywords)}
        </div>

        <div class="card">
          <h2 class="card-title">Aktivitas Klik Menu &amp; Contoh Pertanyaan Terbaru</h2>
          <p class="card-subtitle">Halaman/fitur yang paling sering diakses user pada periode ini.</p>
          ${renderRankBarsMarkup(summary.top_pages, "klik", "amber")}

          <hr class="divider" />
          <h3 style="font-size:13.5px; font-weight:600; margin-bottom:4px;">Contoh Pertanyaan Terbaru ke Chatbot</h3>
          ${recentQuestionsHtml}
        </div>
      </section>
    `;

    renderWeeklyReportsArchiveUI(archiveContainer, weeklyReports);
  } catch (err) {
    console.error("Gagal memuat analitik admin:", err);
    analyticsContainer.innerHTML = `
      <div class="info-banner">
        <strong>Gagal memuat data analitik Admin:</strong> ${escapeHtml(getFriendlyFirebaseError(err))}
        <br />Pastikan file <code>firestore.rules</code> terbaru (termasuk koleksi <code>user_activities</code> dan <code>weekly_reports</code>) sudah di-<b>Publish</b> di Firebase Console.
      </div>
    `;
  }
}

function renderWeeklyReportsArchiveUI(container, reports) {
  if (!reports || !reports.length) {
    container.innerHTML = `
      <div class="empty-state-box">
        Belum ada arsip laporan mingguan dari n8n.<br />
        Klik tombol <strong>Generate Laporan Mingguan (n8n + Email)</strong> di atas untuk membuat laporan pertama sekaligus menguji alur otomatisasi n8n!
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="weekly-report-list">
      ${reports
        .map((rep) => {
          const waktu =
            rep.created_at && rep.created_at.toDate
              ? rep.created_at.toDate().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })
              : rep.created_at_ms
                ? new Date(rep.created_at_ms).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })
                : "-";
          const triggerLabel =
            rep.trigger_source === "admin_manual"
              ? "Trigger Manual Admin"
              : "Otomatis Jadwal Mingguan (n8n)";
          const emailBadge = rep.email_sent
            ? `<span class="pill-pass">Email Terkirim (${escapeHtml(rep.recipient_email || "Admin")})</span>`
            : `<span class="badge-neutral">Tersimpan di Dashboard</span>`;
          const m = rep.metrics || {};

          return `
            <article class="weekly-report-item">
              <div class="weekly-report-header">
                <div>
                  <div class="weekly-report-title">${escapeHtml(rep.title || "Laporan Mingguan EduFunnel")}</div>
                  <div class="weekly-report-meta">
                    <span>Dibuat: ${escapeHtml(waktu)}</span>
                    <span>•</span>
                    <span>${escapeHtml(triggerLabel)}</span>
                    ${m.total_simulations !== undefined ? `<span>• Kalkulator: <b>${m.total_simulations}</b></span>` : ""}
                    ${m.total_chat_questions !== undefined ? `<span>• Chat AI: <b>${m.total_chat_questions}</b></span>` : ""}
                  </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  ${emailBadge}
                  <button type="button" class="btn-secondary" style="padding:5px 10px; font-size:12px;" data-export-weekly-pdf="${escapeHtml(rep.id)}">Unduh PDF</button>
                  <button type="button" class="btn-secondary" style="padding:5px 10px; font-size:12px; color:var(--fail);" data-delete-weekly-report="${escapeHtml(rep.id)}">Hapus</button>
                </div>
              </div>
              <div class="weekly-report-body">
                ${formatAiReply(rep.summary_ai || "Tidak ada ringkasan AI.")}
              </div>
            </article>
          `;
        })
        .join("")}
    </div>
  `;

  container.querySelectorAll("[data-export-weekly-pdf]").forEach((btn) => {
    btn.onclick = function () {
      const rep = reports.find((r) => r.id === btn.dataset.exportWeeklyPdf);
      if (!rep || !window.jspdf) return;
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF();
      doc.setFontSize(14);
      doc.text(rep.title || "Laporan Mingguan EduFunnel", 14, 18);
      doc.setFontSize(10);
      const plainText = String(rep.summary_ai || "").replace(/\*\*/g, "").replace(/###\s*/g, "");
      const lines = doc.splitTextToSize(plainText, 180);
      doc.text(lines, 14, 30);
      doc.save(`laporan-mingguan-edufunnel-${rep.id.slice(0, 6)}.pdf`);
    };
  });

  container.querySelectorAll("[data-delete-weekly-report]").forEach((btn) => {
    btn.onclick = async function () {
      const id = btn.dataset.deleteWeeklyReport;
      if (!confirm("Hapus arsip laporan mingguan ini dari Firestore?")) return;
      try {
        await deleteWeeklyReportFromFirestore(id);
        loadAdminReportsData();
      } catch (err) {
        alert("Gagal menghapus laporan: " + getFriendlyFirebaseError(err));
      }
    };
  });
}

async function triggerWeeklyReportViaN8n() {
  const btn = document.getElementById("btnTriggerWeeklyReport");
  if (!btn || !currentUser || !isAdminUser) return;

  try {
    setButtonLoading(btn, true, "Menghubungi n8n & Gemini AI...");
    const idToken = await getCurrentUserIdToken();
    if (!idToken) throw new Error("Token autentikasi tidak ditemukan. Silakan login ulang.");

    const resp = await fetch("/api/trigger-weekly-report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ days: adminAnalyticsRangeDays || 7 })
    });

    const data = await resp.json();
    if (!resp.ok || !data.success) {
      throw new Error(data.error || "Gagal memicu workflow laporan mingguan di n8n.");
    }

    showAdminBanner(
      `<strong>Berhasil!</strong> ${escapeHtml(data.message || "Laporan mingguan telah dibuat oleh n8n dan disimpan ke Firestore.")}`,
      false
    );
    await loadAdminReportsData();
  } catch (err) {
    showAdminBanner(
      `<strong>Gagal menjalankan otomatisasi laporan n8n:</strong> ${escapeHtml(err.message)}`,
      true
    );
  } finally {
    setButtonLoading(btn, false);
  }
}

/* ================= 7. HALAMAN PROFIL & HAK AKSES AKUN (ADMIN VS USER) ================= */
async function renderProfile() {
  if (!currentUser) {
    showLoginPage();
    return;
  }

  const displayName = getCurrentDisplayName();
  const email = currentUser.email || "-";
  const initials = getUserInitials(displayName, email);
  const roleTitle = isAdminUser ? "Administrator Sistem" : "Pengguna (Calon Mahasiswa)";
  const roleDesc = isAdminUser
    ? "Akun ini memiliki akses penuh ke seluruh fitur pengguna, seeding data Firestore, analitik aktivitas user, dan otomatisasi laporan mingguan n8n."
    : "Akun ini dapat menggunakan seluruh fitur analitik PMB Polimedia, Kalkulator Simulasi Peluang, dan Chatbot AI Assistant.";

  const permissions = [
    { label: "Dashboard Ringkasan, Tahapan Seleksi, Jalur & Tabel 16 Prodi", allowed: true },
    { label: "Kalkulator Simulasi Peluang & Riwayat Simulasi Pribadi", allowed: true },
    { label: "Chatbot AI Assistant (Terhubung n8n & Tersimpan di Firestore)", allowed: true },
    { label: "Menu Khusus Laporan Analitik Aktivitas Semua Pengguna", allowed: isAdminUser },
    { label: "Otomatisasi Laporan Mingguan n8n Schedule + Kirim Email Admin", allowed: isAdminUser },
    { label: "Sinkronisasi / Seed Data PMB ke Cloud Firestore", allowed: isAdminUser }
  ];

  const permissionItemsHtml = permissions
    .map(
      (p) => `
        <li class="permission-item ${p.allowed ? "" : "locked"}">
          <span>${escapeHtml(p.label)}</span>
          <span class="${p.allowed ? "pill-pass" : "badge-neutral"}">
            ${p.allowed ? "Aktif" : "Khusus Admin"}
          </span>
        </li>
      `
    )
    .join("");

  app.innerHTML = `
    <section class="profile-hero-card ${isAdminUser ? "is-admin" : "is-user"}">
      <div class="profile-hero-left">
        <div class="profile-avatar-lg ${isAdminUser ? "user-avatar-admin" : "user-avatar-user"}">
          ${escapeHtml(initials)}
        </div>
        <div>
          <span class="profile-role-tag ${isAdminUser ? "admin" : "user"}">
            ${isAdminUser ? "ADMIN • HAK AKSES PENUH" : "USER • AKUN STANDAR"}
          </span>
          <h1 style="font-size:22px; margin:0 0 4px; color:#ffffff;">${escapeHtml(displayName)}</h1>
          <p style="font-size:13px; color:rgba(255,255,255,0.82); margin:0;">${escapeHtml(email)}</p>
        </div>
      </div>

      <div style="display:flex; gap:10px; flex-wrap:wrap;">
        ${isAdminUser
          ? `<button type="button" id="btnProfileGoAdmin" class="btn-primary" style="background:#f59e0b; border:none;">Buka Laporan Admin</button>`
          : `<button type="button" id="btnProfileGoCalc" class="btn-secondary">Buka Kalkulator Simulasi</button>`
        }
      </div>
    </section>

    <section class="two-col-grid">
      <div class="card">
        <h2 class="card-title">Informasi Profil Akun</h2>
        <p class="card-subtitle">${escapeHtml(roleDesc)}</p>

        <form id="profileUpdateForm" class="auth-form">
          <div class="form-group">
            <label for="profileNameInput">Nama Lengkap</label>
            <input type="text" id="profileNameInput" value="${escapeHtml(displayName)}" required />
          </div>
          <div class="form-group">
            <label>Email Terdaftar</label>
            <input type="email" value="${escapeHtml(email)}" disabled style="background:#f1f5f9; color:var(--text-muted);" />
          </div>
          <div class="form-group">
            <label>Peran Akun (Role)</label>
            <input type="text" value="${escapeHtml(roleTitle)}" disabled style="background:#f1f5f9; color:var(--text-muted); font-weight:600;" />
          </div>
          <div class="form-group">
            <label>Firebase User ID (UID)</label>
            <input type="text" value="${escapeHtml(currentUser.uid)}" disabled style="background:#f1f5f9; color:var(--text-muted); font-size:12px;" />
          </div>
          <button type="submit" id="btnSaveProfileName" class="btn-primary">Simpan Perubahan Nama</button>
        </form>
      </div>

      <div class="card">
        <h2 class="card-title">Hak Akses &amp; Aktivitas Akun Anda</h2>
        <p class="card-subtitle">Perbandingan fitur yang tersedia untuk peran <strong>${isAdminUser ? "Admin" : "User"}</strong>.</p>

        <div id="profilePersonalStats" style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
          <span class="badge-neutral">Memuat statistik pribadi...</span>
        </div>

        <ul class="permission-list">
          ${permissionItemsHtml}
        </ul>
      </div>
    </section>
  `;

  const goAdminBtn = document.getElementById("btnProfileGoAdmin");
  if (goAdminBtn) goAdminBtn.onclick = () => renderPage("admin_reports");

  const goCalcBtn = document.getElementById("btnProfileGoCalc");
  if (goCalcBtn) goCalcBtn.onclick = () => renderPage("calculator");

  const profileForm = document.getElementById("profileUpdateForm");
  if (profileForm) {
    profileForm.onsubmit = async function (e) {
      e.preventDefault();
      const input = document.getElementById("profileNameInput");
      const saveBtn = document.getElementById("btnSaveProfileName");
      const newName = input ? input.value.trim() : "";
      if (!newName) return;

      try {
        setButtonLoading(saveBtn, true, "Menyimpan...");
        const updatedName = await updateUserProfileName(currentUser, newName);
        if (!currentUserProfile) currentUserProfile = {};
        currentUserProfile.full_name = updatedName;
        updateRoleBasedUI();
        alert("Nama profil berhasil diperbarui di Firebase!");
        renderProfile();
      } catch (err) {
        alert("Gagal menyimpan nama profil: " + getFriendlyFirebaseError(err));
      } finally {
        setButtonLoading(saveBtn, false);
      }
    };
  }

  // Muat statistik simulasi pribadi akun ini
  const statsBox = document.getElementById("profilePersonalStats");
  if (statsBox && currentUser) {
    const requestedUid = currentUser.uid;
    const sims = await getUserSimulationsFromFirestore(requestedUid, 50);
    if (!currentUser || currentUser.uid !== requestedUid) return;
    statsBox.innerHTML = `
      <span class="pill-pass">Role Aktif: ${isAdminUser ? "ADMIN" : "USER"}</span>
      <span class="badge-neutral">Total Simulasi Pribadi: <strong>${sims.length}</strong></span>
      <span class="badge-neutral">Autentikasi: <strong>Firebase Auth</strong></span>
    `;
  }
}

/* ================= INIT (FIREBASE AUTH LISTENER) ================= */
function initApp() {
  showFirebaseConfigNoticeIfNeeded();

  if (!isFirebaseConfigured()) {
    showLoginPage();
    return;
  }

  subscribeAuthState(function (user, profile, isAdmin) {
    if (isManualLoginFlow) return;

    if (user) {
      currentUser = user;
      currentUserProfile = profile;
      isAdminUser = isAdmin;
      chatLoadedFromCloud = false;
      updateRoleBasedUI();
      showDashboardPage();
    } else {
      currentUser = null;
      currentUserProfile = null;
      isAdminUser = false;
      chatLoadedFromCloud = false;
      lastTrackedPage = null;
      currentPage = "overview";
      updateRoleBasedUI();
      showLoginPage();
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}