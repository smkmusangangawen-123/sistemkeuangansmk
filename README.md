# SisKeu Musanga

Sistem informasi manajemen keuangan dan tagihan siswa terpadu multi-kampus (**SMK Muhammadiyah Ngawen**) berbasis React, TypeScript, Tailwind CSS, Express, dan SQLite (`better-sqlite3`).

## Fitur Utama

- **Autentikasi & RBAC Dinamis**: Peran `Super Admin` dan `Bendahara` (PPDB, SPP Kampus 1, SPP Kampus 2, Dana Pengembangan) dengan delegasi modul dinamis dan penguncian akses per kampus.
- **Modul Keuangan Terpadu**: Pengelolaan tagihan & pembayaran PPDB/Seragam, SPP bulanan Kampus 1 & 2, serta Dana Pengembangan.
- **Master Data & Tagihan Admin**: Manajemen akun staf, jurusan, kelas, data siswa (tambah, edit, hapus, export `.xlsx`), kop surat & TTD digital, serta pengelolaan tagihan siswa khusus Super Admin.
- **Import & Export Excel**: Upload massal data siswa dan tagihan dengan validasi sebelum menimpa data lama, serta export laporan resmi ke format **PDF**, **Excel (.xlsx)**, dan **Word (.docx)**.
- **Kustomisasi Tampilan**: Pengaturan background dashboard per pengguna (tema gelap, tema terang soft, warna solid, atau gambar kustom).

## Persyaratan

- Node.js 20+ (disarankan Node.js 22 LTS)
- npm atau bun

## Instalasi & Menjalankan Secara Lokal

1. Salin berkas konfigurasi lingkungan:
   ```bash
   cp .env.example .env
   ```
   Ubah nilai `SESSION_SECRET` pada `.env` dengan string acak yang kuat.

2. Install dependensi:
   ```bash
   npm install
   ```

3. Jalankan mode pengembangan (`http://localhost:3000`):
   ```bash
   npm run dev
   ```
   Database SQLite akan otomatis dibuat dan diinisialisasi di folder `data/siakad_keuangan.db` saat server pertama kali dijalankan.

4. Build untuk produksi:
   ```bash
   npm run build
   NODE_ENV=production npx tsx server.ts
   ```

## Deploy ke Vercel

Aplikasi ini sudah dilengkapi Serverless Function `/api/index.mjs` (dibangun otomatis oleh `npm run build`) dan konfigurasi `/vercel.json` agar rute `/api/*` berjalan penuh di Vercel:

1. Push seluruh kode terbaru ke repository GitHub Anda.
2. Buka dashboard **Vercel**, pilih **Add New... -> Project**, lalu import repository tersebut.
3. Di menu **Project Settings -> Environment Variables**, tambahkan variabel berikut:
   - `SESSION_SECRET`: isi dengan string acak minimal 32 karakter.
   - `TURSO_DATABASE_URL`: URL database libSQL dari [Turso](https://turso.tech) (misal `libsql://nama-db.turso.io`).
   - `TURSO_AUTH_TOKEN`: token autentikasi database Turso Anda.
   > **Catatan:** Tanpa konfigurasi Turso, Vercel masih bisa dipakai login untuk uji coba menggunakan SQLite sementara di `/tmp`, namun data transaksi akan ter-reset setiap serverless instance restart. Gunakan Turso (paket gratis) agar data siswa, tagihan, dan pengaturan sekolah tersimpan permanen.
4. Klik **Deploy** (atau **Redeploy** jika sudah terhubung ke GitHub).

## Skrip Tambahan

- `npm run lint` — Pemeriksaan tipe TypeScript (`tsc --noEmit`)
- `npm test` — Menjalankan unit test aturan keuangan, tema, dan konfigurasi runtime (`tsx --test`)
- `npm run build` — Membangun bundle frontend produksi ke folder `dist/`
