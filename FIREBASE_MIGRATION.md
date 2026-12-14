# Panduan Migrasi EduFunnel: Supabase ke Firebase (Vercel + n8n)

Panduan ini menjelaskan langkah demi langkah cara membuat project Firebase, mengonfigurasi **Firebase Authentication** & **Cloud Firestore**, memasang keamanan (**Security Rules**), melakukan **seeding data awal**, dan **deploy ulang ke Vercel** tanpa mengganggu koneksi Chatbot AI **n8n**.

---

## Ringkasan Perubahan Arsitektur

| Komponen | Sebelumnya (Supabase) | Sekarang (Firebase) |
| :--- | :--- | :--- |
| **Login / Register / Sesi** | Supabase Auth (`@supabase/supabase-js`) | **Firebase Authentication** (Email/Password) |
| **Profil & Role Admin** | Tabel Postgres `profiles` | Koleksi Firestore `profiles/{uid}` |
| **Data Analitik PMB** | File lokal / tabel SQL | Koleksi Firestore `edufunnel_data` (+ fallback otomatis ke `js/data_funnel.js`) |
| **Riwayat Kalkulator** | Tidak tersimpan di DB | Koleksi Firestore `simulations` (per user) |
| **Riwayat Chatbot AI** | Hanya `sessionStorage` browser | Koleksi Firestore `chat_sessions` (per user, tetap tersimpan lintas sesi/perangkat) |
| **Chatbot AI & Webhook n8n** | Vercel Serverless (`api/chatbot.js`, `api/hitung-peluang.js`) | **Tetap sama** (tidak berubah, env var n8n di Vercel tetap dipakai) |

---

## Langkah 1: Buat Project Baru di Firebase Console

1. Buka [Firebase Console](https://console.firebase.google.com/) dan login dengan akun Google Anda.
2. Klik **Create a project** (atau **Add project**).
3. Masukkan nama project, misalnya: `edufunnel-polimedia`, lalu klik **Continue**.
4. Google Analytics bersifat opsional (boleh dimatikan agar lebih cepat), lalu klik **Create project**.
5. Setelah selesai, klik **Continue** untuk masuk ke dashboard project Firebase Anda.

---

## Langkah 2: Daftarkan Web App & Salin `firebaseConfig`

1. Di halaman utama Project Overview, klik ikon Web **`</>`** (*Add app -> Web*).
2. Isi **App nickname**, misalnya `EduFunnel Web`.
3. **Jangan centang** Firebase Hosting (karena Anda sudah deploy menggunakan **Vercel**).
4. Klik **Register app**.
5. Firebase akan menampilkan potongan kode `firebaseConfig` seperti ini:
   ```js
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "edufunnel-polimedia.firebaseapp.com",
     projectId: "edufunnel-polimedia",
     storageBucket: "edufunnel-polimedia.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef123456"
   };
   ```
6. Buka file **`js/firebase-config.js`** di proyek Anda, lalu ganti nilai placeholder pada `firebaseConfig` dengan nilai asli dari Firebase Console Anda.
7. Simpan file `js/firebase-config.js`.

> **Catatan Keamanan:** Berbeda dengan `service_role` key atau secret key server, nilai `firebaseConfig` untuk Web App **memang aman** ditaruh di kode frontend. Keamanan data Anda dikontrol penuh oleh **Firebase Authentication** dan **Firestore Security Rules** (Langkah 4).

---

## Langkah 3: Aktifkan Firebase Authentication

1. Di menu sebelah kiri Firebase Console, klik **Build** -> **Authentication** -> klik **Get started**.
2. Buka tab **Sign-in method**.
3. Pilih **Email/Password**.
4. Aktifkan toggle **Email/Password** (toggle pertama *Enable*), biarkan *Email link (passwordless)* nonaktif, lalu klik **Save**.

### Penting untuk Vercel — Tambahkan Authorized Domain:
5. Masih di menu **Authentication**, buka tab **Settings** -> bagian **Authorized domains**.
6. Secara default `localhost` sudah ada. Klik **Add domain** lalu masukkan domain Vercel Anda (contoh: `edufunnel-polimedia.vercel.app` atau custom domain Anda).
7. Klik **Add**.

---

## Langkah 4: Aktifkan Cloud Firestore & Pasang Security Rules

1. Di menu sebelah kiri Firebase Console, klik **Build** -> **Firestore Database** -> klik **Create database**.
2. Pilih **Standard edition** (gratis di paket Spark).
3. Pilih lokasi server terdekat, misalnya **`asia-southeast2` (Jakarta)** atau **`asia-southeast1` (Singapore)**, lalu klik **Next**.
4. Pilih **Start in production mode**, lalu klik **Create**.
5. Setelah database selesai dibuat, buka tab **Rules** di halaman Firestore Database.
6. Buka file **`firestore.rules`** dari proyek ini, salin seluruh isinya, lalu tempelkan ke editor Rules di Firebase Console (menggantikan rules bawaan).
7. Klik **Publish**.

### Penjelasan Keamanan Rules yang Dipasang:
- **`profiles/{uid}`**: User hanya bisa membaca profilnya sendiri dan membuat akun dengan role `"user"` (tidak bisa mengubah role sendiri menjadi `"admin"`). Email default `edufunnelpolimedia@gmail.com` otomatis diizinkan menjadi `"admin"`.
- **`edufunnel_data/{docId}`**: Semua user yang login bisa membaca data analitik PMB; hanya **Admin** yang bisa mengubah/mengunggah data awal (seed).
- **`simulations/{id}`**: User hanya bisa membaca & membuat riwayat simulasi miliknya sendiri; Admin bisa melihat semua.
- **`chat_sessions/{id}`**: User hanya bisa membaca, menyimpan, dan menghapus riwayat chat miliknya sendiri.

---

## Langkah 5: Uji Lokal & Seed Data Awal ke Firestore (1-Klik)

1. Jalankan proyek secara lokal dengan **VS Code Live Server** (klik kanan `index.html` -> *Open with Live Server*).
   > **Catatan:** Jangan membuka `index.html` dengan double-click (`file://...`) karena ES Modules dan Firebase Auth memerlukan `http://localhost` / `http://127.0.0.1` atau `https://`.
2. Di halaman **Daftar Akun**, daftarkan akun Admin menggunakan email `edufunnelpolimedia@gmail.com` (password minimal 6 karakter).
3. Login dengan akun Admin tersebut.
4. Di pojok kanan atas halaman Dashboard Ringkasan, Anda akan melihat tombol **"Seed Data Awal ke Firestore"**.
5. Klik tombol tersebut! Dalam 1 detik, seluruh data PMB (`metadata`, `yearly_datasets`, `prodi_list`) akan otomatis terunggah ke Cloud Firestore di koleksi `edufunnel_data`.
6. Status badge di atas dashboard akan berubah menjadi **`Database Aktif: Firebase Firestore`**.
7. Coba buka **Kalkulator Simulasi** lalu klik **Cek Peluang Saya** -> hasil simulasi akan otomatis muncul di tabel **Riwayat Simulasi Anda** dan tersimpan di koleksi `simulations` di Firebase Console.
8. Coba buka **Chatbot AI** dan kirim pesan ke AI n8n -> riwayat percakapan akan tersimpan di koleksi `chat_sessions` di Firebase Console. Coba refresh browser, chat Anda tetap muncul!

### Cara Menjadikan Akun Lain Sebagai Admin:
1. Daftarkan akun tersebut seperti biasa lewat halaman Register.
2. Buka Firebase Console -> **Firestore Database** -> koleksi **`profiles`** -> klik dokumen UID akun tersebut.
3. Ubah field `role` dari `"user"` menjadi `"admin"`, lalu klik **Update**.

---

## Langkah 6: Deploy Ulang ke Vercel (Koneksi n8n Tetap Aman)

1. Pastikan file **`js/firebase-config.js`** sudah terisi konfigurasi asli Anda.
2. Commit dan push perubahan ke repository GitHub Anda (jika Vercel terhubung ke GitHub), atau jalankan `vercel --prod`.
3. **Cek Environment Variables di Vercel** (*Project Settings -> Environment Variables*):
   - Pastikan variabel n8n Anda tetap ada:
     - `N8N_WEBHOOK_URL` (untuk `/api/hitung-peluang` & fallback `/api/chatbot`)
     - `N8N_CHAT_WEBHOOK_URL` (jika dipisah untuk `/api/chatbot`)
   - Anda **tidak perlu** menambahkan environment variable Firebase di Vercel karena Web SDK berjalan di sisi browser melalui `js/firebase-config.js`.
   - Jika sebelumnya ada env var Supabase lama (`SUPABASE_URL`, dll.) di Vercel, Anda boleh menghapusnya setelah memastikan Firebase berjalan lancar.
4. Buka URL produksi Vercel Anda, lalu uji:
   - Register & Login user baru
   - Cek Dashboard memuat data dari Firestore
   - Cek Kalkulator Simulasi -> n8n merespons & riwayat tersimpan di Firestore
   - Cek Chatbot AI -> n8n merespons & chat tetap ada setelah halaman di-refresh

---

## Catatan Tentang User Lama di Supabase

Karena Supabase Auth mengenkripsi password menggunakan hash `bcrypt` internal, user lama tidak otomatis pindah ke Firebase:
- **Cara paling praktis (untuk proyek kampus/skala kecil):** Minta pengguna mendaftar ulang di halaman Register baru (atau buat akun manual di Firebase Console -> Authentication -> Users -> **Add user**).
- **File lama:** File `supabase_schema.sql` sengaja masih disimpan sementara sebagai arsip. Setelah migrasi Firebase di Vercel berhasil dan stabil, Anda boleh menghapus `supabase_schema.sql` dan mem-pause/menghapus project Supabase lama Anda.

---

## Troubleshooting Umum

| Pesan Error / Gejala | Penyebab | Solusi |
| :--- | :--- | :--- |
| `Konfigurasi Firebase belum diisi` | `js/firebase-config.js` masih berisi nilai `ISI_DENGAN_...` | Salin `firebaseConfig` asli dari Firebase Console ke `js/firebase-config.js`. |
| `auth/operation-not-allowed` | Provider Email/Password belum diaktifkan | Buka Firebase Console -> Authentication -> Sign-in method -> aktifkan **Email/Password**. |
| `auth/unauthorized-domain` | Domain Vercel belum terdaftar | Buka Authentication -> Settings -> Authorized domains -> tambahkan domain `*.vercel.app` Anda. |
| `permission-denied` / gagal seed | `firestore.rules` belum di-publish atau login bukan Admin | Salin isi `firestore.rules` ke Firestore Database -> tab Rules -> klik **Publish**. Login dengan akun Admin (`edufunnelpolimedia@gmail.com`). |
| Chatbot AI error `Gagal menghubungi server n8n` | Tunnel/ngrok/workflow n8n lokal sedang mati | Pastikan Docker/n8n & Cloudflare Tunnel / ngrok aktif dan URL di env var Vercel sudah sesuai. |
