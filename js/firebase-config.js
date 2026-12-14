/**
 * Konfigurasi Firebase untuk EduFunnel Polimedia
 *
 * CARA MENGISI:
 * 1. Buka Firebase Console (https://console.firebase.google.com/)
 * 2. Pilih project Anda -> klik ikon gerigi (Project settings) -> tab General
 * 3. Scroll ke bagian "Your apps" -> Web app -> salin isi objek `firebaseConfig`
 * 4. Ganti nilai placeholder di bawah ini dengan nilai asli dari Firebase Console Anda.
 *
 * CATATAN KEAMANAN:
 * Nilai firebaseConfig untuk Web App memang dirancang untuk ditaruh di frontend.
 * Keamanan data dijaga oleh Firebase Authentication & Firestore Security Rules (lihat file firestore.rules).
 */

export const firebaseConfig = {
  apiKey: "AIzaSyDMrCaqEf9BLWKRkHcCDR1GRfg49Ur2_1E",
  authDomain: "edufunnel-polimedia.firebaseapp.com",
  projectId: "edufunnel-polimedia",
  storageBucket: "edufunnel-polimedia.firebasestorage.app",
  messagingSenderId: "71058672381",
  appId: "1:71058672381:web:feb9760c350df719014c94",
  measurementId: "G-81J9BPHSYK"
};

/**
 * Daftar email admin default (selain akun yang field `role: "admin"` di koleksi Firestore `profiles`).
 */
export const ADMIN_EMAILS = [
  "edufunnelpolimedia@gmail.com"
];

/**
 * Mengecek apakah user sudah mengisi konfigurasi Firebase asli (bukan placeholder).
 */
export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    !firebaseConfig.apiKey.startsWith("ISI_DENGAN_") &&
    !firebaseConfig.projectId.startsWith("ISI_DENGAN_")
  );
}
