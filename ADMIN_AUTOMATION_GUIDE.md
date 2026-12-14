# Panduan Setup Role Admin vs User & Otomatisasi Laporan Mingguan (n8n Schedule + Gmail + Firestore)

Panduan ini melengkapi migrasi Firebase EduFunnel agar:
- **User biasa** hanya melihat 6 menu utama (Dashboard, Kalkulator Simulasi, Chatbot AI, Tahapan Seleksi, Perbandingan Jalur, Tabel Tahun & 16 Prodi).
- **Admin** (`edufunnelpolimedia@gmail.com` atau akun ber-role `admin`) otomatis mendapat **1 menu baru: Laporan Admin** di sidebar.
- **n8n on a Schedule** otomatis berjalan setiap minggu (Senin 08:00 WIB) untuk mengambil rekap klik, pencarian, penggunaan kalkulator per prodi, dan kata kunci Chatbot AI, merangkumnya dengan **Gemini AI**, mengirimkannya ke **Email Gmail Admin**, dan menyimpannya ke **Dashboard Admin (Firestore `weekly_reports`)**.

---

## Langkah 1: Update Security Rules di Firebase Console (Wajib!)

Karena kita menambahkan 2 koleksi baru (`user_activities` dan `weekly_reports`), rules di Firebase harus diperbarui:
1. Buka **Firebase Console -> Firestore Database -> tab Rules**.
2. Salin seluruh isi file **`firestore.rules`** yang baru dari proyek ini, tempelkan menggantikan isi lama di Firebase Console.
3. Klik **Publish**.

---

## Langkah 2: Tambahkan Environment Variables di Vercel

Buka **Vercel Dashboard (`edufunnel-polimedia`) -> Settings -> Environment Variables**, lalu tambahkan **4 variabel baru** berikut:

| Key | Value (Isi) | Keterangan |
| :--- | :--- | :--- |
| `FIREBASE_ADMIN_EMAIL` | `edufunnelpolimedia@gmail.com` | Email akun Admin Firebase Anda |
| `FIREBASE_ADMIN_PASSWORD` | *(password akun Admin Firebase Anda)* | Password yang Anda buat saat daftar akun Admin tadi |
| `ADMIN_REPORT_SECRET` | *(buat kata rahasia bebas, misal: `edufunnel-rahasia-2026`)* | Kunci keamanan agar hanya n8n Anda yang bisa memanggil `/api/weekly-report` |
| `N8N_WEEKLY_REPORT_WEBHOOK_URL` | `https://amusable-smartness-partake.ngrok-free.dev/webhook/laporan-mingguan-edufunnel` | URL Webhook workflow laporan mingguan di n8n Anda |

*(Opsional: tambahkan `ADMIN_REPORT_RECIPIENT_EMAIL` jika ingin laporan Gmail dikirim ke alamat email berbeda dari `FIREBASE_ADMIN_EMAIL`.)*

---

## Langkah 3: Commit & Push ke GitHub (Deploy Otomatis ke Vercel)

1. Di Antigravity IDE / VS Code, klik ikon **Source Control** (sebelah kiri).
2. Ketik pesan commit: `Tambah role admin, tracking aktivitas & otomatisasi laporan mingguan n8n`.
3. Klik **Commit** -> klik **Sync Changes**.
4. Tunggu status deployment terbaru di **Vercel** menjadi **Ready** (hijau).

---

## Langkah 4: Import Workflow Laporan Mingguan ke n8n (1-Klik!)

Tidak perlu merangkai node dari nol! Saya sudah menyiapkan template lengkapnya di file **`n8n_weekly_report_workflow.json`**:

1. Buka n8n lokal Anda (`http://localhost:5678`).
2. Klik tombol **`+`** (Create Workflow) di kiri atas untuk membuat workflow baru.
3. Klik ikon titik tiga (**`...`**) di pojok kanan atas editor workflow -> pilih **Import from File...**.
4. Pilih file **`n8n_weekly_report_workflow.json`** dari folder proyek `edufunnel` Anda.
5. Setelah semua node muncul, lengkapi **4 titik kecil** ini:
   - **Node `Ambil Data Analitik (Vercel API)`**: ganti nilai header `x-admin-secret` dari `GANTI_DENGAN_ADMIN_REPORT_SECRET_ANDA` menjadi nilai yang **sama persis** dengan `ADMIN_REPORT_SECRET` di Vercel.
   - **Node `Simpan Laporan ke Firestore (Vercel API)`**: ganti juga header `x-admin-secret` dengan nilai rahasia yang sama.
   - **Node `Google Gemini Chat Model`**: pilih credential **`Google Gemini(PaLM) Api account`** yang sudah Anda punya.
   - **Node `Kirim Email Laporan (Gmail)`**: pilih/hubungkan akun **Gmail OAuth2** Anda (klik *Create new credential -> Sign in with Google* jika belum ada).
     > *(Tips: jika Anda belum sempat menghubungkan Gmail, workflow tetap aman menyimpan laporan ke Dashboard Admin karena node Gmail sudah diatur `Continue on Error`.)*
6. Klik tombol **Publish** di pojok kanan atas n8n!

---

## Langkah 5: Uji Coba Pembagian Role & Laporan Otomatis!

1. **Uji sebagai User Biasa:**
   - Daftar/login menggunakan email biasa (selain `edufunnelpolimedia@gmail.com`).
   - Pastikan di sidebar kiri bawah muncul badge **`USER`** dan menu **`Laporan Admin` TIDAK muncul**.
   - Coba klik beberapa menu, cari prodi di **Tabel 16 Prodi**, hitung 1x di **Kalkulator Simulasi**, dan tanya 1–2 prodi (misal *"Bagaimana peluang masuk D4 Animasi dan Desain Grafis?"*) di **Chatbot AI**.
2. **Uji sebagai Admin:**
   - Logout, lalu login kembali pakai **`edufunnelpolimedia@gmail.com`**.
   - Pastikan di sidebar kiri bawah muncul badge emas **`ADMIN`** dan menu baru **`Laporan Admin`** muncul!
   - Buka menu **Laporan Admin**: Anda akan langsung melihat grafik ranking Prodi di Kalkulator, Prodi yang ditanyakan di Chatbot, Kata Kunci terbanyak, dan Klik Menu.
   - Klik tombol biru **"Generate Laporan Mingguan (n8n + Email)"** (pastikan Docker n8n + ngrok menyala).
   - Dalam ±10 detik, laporan eksekutif dari **AI Gemini** akan langsung muncul di bagian **Arsip Laporan Periodik Mingguan** sekaligus masuk ke **inbox Gmail Admin**!
