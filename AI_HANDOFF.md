# Handoff: MCCI Bearing Management System

Dokumen ini merangkum konteks proyek agar AI atau developer lain dapat melanjutkan pekerjaan tanpa mengulang analisis dari awal.

## Status (27 Desember 2026)

- Pengguna menolak SQL/Supabase dan tautan otomatis ke Excel/SharePoint. Data dari tiga workbook perusahaan sekarang ikut dipublikasikan bersama situs dalam `public/built-in-data.json`, terenkripsi dengan satu kata sandi tim. Lihat "Built-in data" di `README.md`.
- Jangan pernah commit workbook, data terbuka, atau kata sandi. Publikasi memerlukan persetujuan pengguna.
- Edit di satu perangkat tetap di perangkat itu sampai diekspor, dikunci dengan `npm run data`, dan dipublikasikan.
- Kolom tahun (2005–2026) pada tracker adalah catatan overhaul selesai (`O`). Kolom `SDM 2024`/`Daily 2024` adalah rencana dan tidak lagi dihitung sebagai histori.
- 912 dari 1.897 posisi bearing motor induksi belum terhubung ke stok, terutama karena data motor menulis `6308 ZZ` sedangkan stok punya `6308 ZZC3` dan `6308 ZZCM`. Kebutuhannya tidak dihitung. Keputusan pengguna (27 Desember 2026): biarkan dulu, jangan menebak CM atau C3.
- Angka pada "Status data impor terakhir" di bawah berasal dari versi lama. Hasil 27 Desember 2026: 47 kode perlu dibeli (134 unit), 31 stok kosong, 38 unit Daily, 128 unit SDM, 119 unit perlu review grade.
- Tes perbaikan ada di `src/lib/regressions.test.ts` dan `src/lib/builtInData.test.ts`.

## Proyek dan cara menjalankan

- Folder proyek: `C:\Users\hardi\Downloads\Spare Bearing Website\Codingan`
- Aplikasi: React + TypeScript + Vite.
- Jalankan di Windows:

  ```powershell
  Set-Location 'C:\Users\hardi\Downloads\Spare Bearing Website\Codingan'
  npm.cmd run dev
  ```

- URL lokal: `http://127.0.0.1:5173/#/`
- Ini alamat lokal, bukan situs publik. Versi yang sudah terverifikasi sebelumnya menyimpan data workspace di `localStorage` browser yang sama.
- Sumber Excel tetap berada di komputer pengguna dan perlu dipilih saat impor:
  - `C:\Users\hardi\Downloads\BEARINGS STOCK - REV 19-10-2026.xlsm`
  - `C:\Users\hardi\Downloads\Electrical Motor Data Base - MCCI ( All ).rev4.xlsx`
  - `C:\Users\hardi\Downloads\LONG TERM PM MOTOR OVERHAUL.xlsx`

## Tujuan utama

Sistem berfokus pada safety stock bearing: hubungkan posisi bearing di motor ke stok bearing, gunakan histori/jadwal overhaul untuk menghitung kebutuhan, lalu tunjukkan gap stok dan jumlah yang perlu dipenuhi. Menu equipment dan informasi lain adalah konteks pendukung. Jangan mengarang tanggal shutdown, lead time supplier, jumlah motor aktif, atau demand yang tidak tersedia di sumber.

## Aturan bisnis yang sudah dikonfirmasi

- Motor Grade A (termasuk `1A`/`2A`) = SDM.
- Motor Grade B/C/D (termasuk variasi bernomor) = Daily.
- Variasi angka diperlakukan mengikuti huruf grade dasarnya. Nilai grade campuran, kosong, atau tidak dikenal harus tetap `Grade review`, bukan diklasifikasikan otomatis.
- Label `Daily/SDM` dari tracker disimpan pada `Source Overhaul Class` untuk audit. Jika berbeda dari klasifikasi grade, gunakan grade dan beri warning; jangan hapus label sumber.
- Daily mengikuti jadwal rutin; SDM hanya dilakukan saat plant shutdown. SDM tanpa jadwal shutdown adalah demand kondisional dan belum masuk target pembelian.
- Bearing selalu diganti saat overhaul. Demand otomatis hanya untuk equipment bertipe Induction Motor.
- Cyclo adalah gearbox; Biere adalah kombinasi gearbox + induction motor. Keduanya tidak boleh dianggap sebagai induction motor.
- Posisi bearing perusahaan adalah Load Side/Fan Side; jangan konversi menjadi DE/NDE.
- Setiap overhaul menggunakan bearing mapping equipment. Bearing yang tidak cocok/ambigu dengan stok perlu direview; unidentified/OBS tidak dihitung sebagai kode stok.

## Model Safety Stock

- Inventory position = on hand + on order − reserved.
- Buffer rekomendasi = nilai tertinggi antara safety stock dari workbook dan buffer model tahunan.
- Buffer model tahunan = `ceil(Z × sample standard deviation)` dari demand overhaul bearing tahunan pada tahun tracker eksplisit.
- Stock target = buffer rekomendasi + demand Daily terjadwal + demand SDM yang telah memiliki shutdown terkonfirmasi dalam jendela perencanaan.
- Kekurangan pembelian = `max(0, stock target − inventory position)`. Ini rekomendasi, bukan purchase order otomatis.
- Jika histori/grade/pemetaan belum memadai, tampilkan sebagai review; jangan menganggap data kosong sebagai demand nol.
- Workbook sumber tidak memberi lead time supplier yang konsisten; model tahunan bukan reorder point berbasis lead time.

## Status data impor terakhir

Angka berikut berasal dari workbook yang saat ini tersedia saat sesi handoff dan dapat berubah jika sumber diperbarui:

- 1.312 equipment tag unik di register motor; 1.125 dikategorikan Induction Motor. Workbook tidak menyediakan flag aktif/in-service konsisten, sehingga jumlah itu bukan jumlah motor aktif yang terkonfirmasi.
- 260 kode bearing stok dianalisis; total on-hand yang ditampilkan 1.243 unit.
- 1.073 jadwal overhaul tracker: 237 Daily, 256 SDM, 580 `Grade review`. Dari jadwal review tersebut, 378 tertaut ke equipment dengan grade kosong/tidak didukung dan 202 tidak tertaut ke equipment.
- 151 label kelas tracker berbeda dari aturan grade; kelas grade digunakan dan label tracker tetap tersimpan untuk audit.
- Di Safety Stock: 27 unit demand Daily dalam jendela, 123 unit SDM menunggu shutdown, 93 unit demand perlu review grade, dan 48 kode bearing berada di bawah target.
- Dashboard: 48 alert pembelian, termasuk 31 bearing dengan net stock position nol/negatif; jumlah gap terhadap target 171 unit.
- Tracker mempunyai 6 tahun cakupan eksplisit. Tahun yang tidak memiliki kolom tracker bukan observasi nol.

## Perubahan UI terakhir

- Dashboard dipusatkan pada kondisi stok bearing, bukan statistik equipment.
- KPI: jumlah kode stok, bearing perlu tindakan pembelian, stok nol/negatif, demand Daily, SDM kondisional, dan demand perlu review grade.
- Daftar alert dapat difilter (semua/stok kosong/perlu beli) dan dicari dengan kode bearing. Tabel menampilkan 8 baris; sisanya digulir di dalam tabel.
- Grafik membandingkan net stock dengan stock target.
- Ikon lonceng global membuka notifikasi bearing dengan prioritas dan kuantitas kekurangan.
- Ringkasan equipment dipertahankan sebagai konteks sekunder.
- Pada halaman Safety Stock, expand kode bearing untuk melihat daftar ringkas motor induksi; pilih satu motor untuk membuka spesifikasi, posisi bearing, status verifikasi mapping, event overhaul individual (tahun, kategori, sumber, remarks), dan jadwal berikutnya.
- Filter Safety Stock mendukung pencarian kode bearing/motor, kondisi stok, area, serta kelas demand Daily/SDM/Grade review. Ringkasan, catatan, result count, dan tabel mengikuti filter yang dipilih; formula per bearing tidak berubah.
- Form Work Order memilih motor induksi dan mempratinjau kode/jumlah bearing dari Bearing_Mapping; Bearing, motor spare, dan equipment dipilih lewat pencarian nama (`ItemPicker`), dengan **Add new** bila belum ada; Halaman **Clock history** mencatat tanggal, jam, dan inisial setiap perubahan di perangkat (`src/lib/changeLog.ts`), dan kolom `Recorded At` mencatat jam transaksi dan histori baru; Tombol **Undo** (20 perubahan terakhir per perangkat, `src/lib/undo.ts`) dan **Undo completion** per Work Order (`undoWorkOrderCompletion`) mengembalikan stok, histori, dan jadwal; Nomor WO terisi otomatis `WO-2612-KN-001` (tahun-bulan, inisial, urutan per bulan) dan bisa diganti nomor resmi; daftar itu bisa diubah (hapus, tambah, ganti jumlah) dan disimpan di kolom `Bearing List` (kosong = ikut mapping motor, `None` = tanpa bearing); stok keluar persis sesuai daftar. Motor area PET tidak diimpor (`excludedAreas`). Bearing keluar dari stok saat Work Order disimpan (`syncOrderStock`), menyesuaikan saat diedit, dan kembali saat dibatalkan atau dihapus. Tombol **Complete** tidak memotong stok bearing lagi; tombol ini membuat Maintenance History, serta opsional mengeluarkan motor spare yang kompatibilitasnya sudah disetujui. Sistem menolak penyelesaian bila stok masih kurang, mapping belum jelas, atau Work Order sudah punya histori, agar tidak terjadi pengurangan ganda.
- Masuk dengan password tim, titik, dan ID, misalnya `password.bdw` (`src/lib/accounts.ts`, tambah rekan di sana); password tetap satu untuk semua. Tanpa ID, orang itu mengetik inisialnya. ID akun dipakai di nomor WO, Clock history, dan kolom `Recorded By`. Ganti akun lewat menu di kanan atas. `hiddenPages` menyembunyikan halaman per akun: BDW tidak punya Overhaul forecast, tetapi perhitungan tetap sama. Grup menu (Master data, Operations, Warehouse, Analysis) diatur di `src/data/sheets.ts`.
- Dashboard: **Project overhaul hari ini** berasal dari Work Order overhaul yang terbuka (hari ini dan terlambat). **Overhaul mendatang** dihitung dari Maintenance History (`src/lib/upcomingOverhauls.ts`): tahun berikutnya dari tracker, atau overhaul terakhir + cycle bila motor sudah di-overhaul lagi. Daftar dimulai dari 2027 (`firstListedYear`) atas permintaan tim. Tanpa cycle tidak ditampilkan. BDW juga melihat daftar ini.
- **Purchase list** (`src/lib/purchasing.ts`): cetak daftar pembelian, **Ordered** menambah `Quantity On Order`, **Receive order** membuat Stock In dan mengurangi order (boleh sebagian).
- Filter **Daily/SDM** di sebelah filter area (`src/lib/overhaulClasses.ts`, `src/lib/listFilter.ts`): motor dari grade lalu tracker, work order/history dari kategori, bearing dari demand terjadwal (aturan Safety stock). Yang belum jelas masuk *Grade review*.
- Filter area ada di halaman dan daftar Dashboard (`src/lib/areas.ts`). Area dari database motor; Overhaul forecast memakai `Source Area` dari tracker. Untuk bearing artinya dipakai motor di area itu. `UTT` dan `UTT-1` tidak digabung karena belum dikonfirmasi.
- Setiap halaman mengingat pencarian dan filternya selama tab browser terbuka (`src/lib/usePageState.ts`); ada pemberitahuan dan tombol hapus saat pencarian aktif.
- Workspace impor dan edit disimpan pada browser lokal yang sama.

## File kode yang relevan

- `src/components/Dashboard.tsx` — dashboard safety stock dan tabel alert.
- `src/components/SafetyStockPanel.tsx` — analisis stok serta detail motor dan event per bearing.
- `src/components/AppShell.tsx` — navigasi, impor/ekspor workbook, dan notifikasi global.
- `src/context/WorkspaceContext.tsx` — state workspace dan persistence `localStorage`.
- `src/lib/safetyStock.ts` — perhitungan safety stock dan daftar alert pembelian.
- `src/lib/companyImport.ts` — impor tiga workbook sumber, klasifikasi grade, histori, dan warning.
- `src/data/sheets.ts` — skema kolom worksheet.
- `src/index.css` — styling dashboard, responsif, dan popover notifikasi.

## Verifikasi

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run lint
```
