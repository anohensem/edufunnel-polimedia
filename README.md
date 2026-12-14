# EduFunnel Polimedia Dashboard

EduFunnel adalah dashboard analitik & prediksi peluang penerimaan mahasiswa baru (PMB) Polimedia berbasis HTML, CSS, JavaScript vanilla, Chart.js, **Firebase (Authentication & Cloud Firestore)**, **Vercel Serverless Functions**, dan **Chatbot AI n8n**.

## Arsitektur Layanan

- **Frontend & Serverless API**: Vercel (`index.html`, `js/`, `css/`, `api/chatbot.js`, `api/hitung-peluang.js`)
- **Authentication**: Firebase Authentication (Email/Password)
- **Database**: Cloud Firestore dengan 4 koleksi utama:
  - `profiles` — profil pengguna & role (`admin` / `user`)
  - `edufunnel_data` — data analitik PMB Polimedia (`metadata`, `yearly_datasets`, `prodi_list`) dengan fallback otomatis ke `js/data_funnel.js`
  - `simulations` — riwayat kalkulator simulasi peluang per user
  - `chat_sessions` — riwayat percakapan Chatbot AI per user
- **AI & Automation**: n8n Webhook (`N8N_WEBHOOK_URL` & `N8N_CHAT_WEBHOOK_URL` di Vercel Environment Variables)

## Setup Firebase & Otomatisasi Admin

Untuk panduan lengkap langkah demi langkah, baca file berikut:

- **[FIREBASE_MIGRATION.md](./FIREBASE_MIGRATION.md)** — Setup Firebase Auth, Cloud Firestore, Security Rules, dan deploy Vercel.
- **[ADMIN_AUTOMATION_GUIDE.md](./ADMIN_AUTOMATION_GUIDE.md)** — Setup pembagian role Admin vs User, tracking aktivitas user, import workflow **`n8n_weekly_report_workflow.json`**, dan laporan mingguan otomatis ke Dashboard Admin + Gmail.

Ringkasan cepat:
1. Isi konfigurasi Web App Firebase Anda di `js/firebase-config.js`.
2. Aktifkan **Authentication -> Sign-in method -> Email/Password** di Firebase Console, lalu tambahkan domain Vercel Anda di **Authorized domains**.
3. Buat **Cloud Firestore** lalu salin isi `firestore.rules` ke tab **Rules** dan klik **Publish**.
4. Login sebagai Admin (`edufunnelpolimedia@gmail.com`), lalu klik tombol **Seed Data Awal ke Firestore** di halaman Dashboard.

## Menjalankan Secara Lokal

1. Buka folder project di VS Code.
2. Install extension **Live Server** jika belum ada.
3. Klik kanan `index.html` -> pilih **Open with Live Server**.
   > Jangan membuka `index.html` langsung via `file://` karena ES Modules dan Firebase Auth memerlukan server HTTP lokal (`localhost` / `127.0.0.1`).
4. Untuk menguji koneksi n8n secara lokal, jalankan `docker-compose up` agar backend lokal (`http://localhost:4000`) dan n8n aktif.

## Fitur Utama

- Login, Register, Logout & Persistent Session (Firebase Auth + Role Admin di Firestore)
- Dashboard Ringkasan PMB Polimedia (2022–Prediksi 2026) dengan filter Periode & Jalur
- Kalkulator Simulasi Peluang + Integrasi AI Agent n8n + Riwayat Simulasi tersimpan di Firestore
- Chatbot AI Assistant terhubung ke n8n + Riwayat Percakapan per user tersimpan di Firestore
- Tahapan Seleksi (Funnel), Perbandingan Jalur (Chart.js), & Tabel 16 Prodi dengan pencarian
- Ekspor Laporan ke PDF, Excel/CSV, dan JSON

## Catatan Keamanan

- `firebaseConfig` di `js/firebase-config.js` adalah konfigurasi publik Web App; keamanan akses data dijaga oleh `firestore.rules` dan Firebase Authentication.
- Jangan pernah menyimpan Admin SDK private key / service account JSON di repository frontend.
- Pastikan URL webhook n8n disimpan di **Environment Variables** Vercel (`N8N_WEBHOOK_URL`, `N8N_CHAT_WEBHOOK_URL`), bukan hardcoded di frontend.
