# PaletView 3D — Hand Gesture Edition

Aplikasi 3D configurator palet kayu yang bisa **dikontrol dengan gerakan tangan** menggunakan Machine Learning (MediaPipe Hands).

---
awalnya 3d palletnya ada, lalu saya nyalakan hand trackingnya maka pallet kan ilang tuh nah tapi setelah dimatikan hand trackingnya loh kenapa ga muncul lagi 3d pallet nya?? kenapa yaa?

## Struktur File

```
paletview-hands/
├── index.html          ← Main app (buka ini di browser)
├── hand-tracker.js     ← ML Hand Tracking (MediaPipe)
├── palet-builder.js    ← 3D Engine (Three.js)
├── ui-overlay.js       ← Overlay garis dimensi X/Y
└── README.md           ← Dokumentasi ini
```

---

## Teknologi yang Digunakan

| Komponen         | Teknologi                | Fungsi                     |
| ---------------- | ------------------------ | -------------------------- |
| 3D Rendering     | Three.js r128            | Render palet 3D            |
| Hand Tracking ML | MediaPipe Hands (Google) | Deteksi 21 landmark tangan |
| Dimensi Overlay  | Canvas 2D                | Garis X/Y + label ukuran   |
| Animation        | Anime.js                 | Splash screen              |
| Excel Export     | SheetJS (XLSX)           | Export RAB                 |

---

## Cara Menjalankan

### WAJIB: Server HTTPS (bukan file://)

MediaPipe Hands memerlukan akses kamera, yang hanya diizinkan di:

- `https://` (production)
- `http://localhost` (development)

### Opsi 1 — Node.js lokal (paling mudah)

```bash
# Install jika belum ada
npm install -g serve

# Masuk ke folder project
cd paletview-hands

# Jalankan server
serve .

# Buka browser: http://localhost:3000
```

### Opsi 2 — Python lokal

```bash
cd paletview-hands
python -m http.server 8080

# Buka: http://localhost:8080
```

### Opsi 3 — VS Code Live Server

Install extension "Live Server" di VS Code, klik kanan `index.html` → "Open with Live Server"

### Opsi 4 — Deploy ke Netlify / Vercel

Upload folder ke Netlify Drop (https://app.netlify.com/drop) — otomatis dapat HTTPS

---

## Cara Menggunakan Hand Tracking

### 1. Aktifkan Hand Tracking

Di panel kiri → bagian "Kontrol Tangan" → toggle "Hand Tracking (ML)"

Browser akan meminta izin kamera → klik **Izinkan**

### 2. Gesture yang Tersedia

| Gesture          | Cara                           | Fungsi                  |
| ---------------- | ------------------------------ | ----------------------- |
| 👌 **Pinch**     | Pertemukan ibu jari + telunjuk | Ukur dimensi axis aktif |
| ✋ **Open Hand** | Buka semua jari                | Rotate model 3D         |
| ✊ **Kepalan**   | Kepalkan semua jari            | Reset semua ukuran      |

### 3. Cara Mengukur Dimensi

1. Pilih axis di panel: **X (Panjang)**, **Y (Lebar)**, atau **Z (Tinggi)**
2. Lakukan gesture **Pinch** (ibu jari + telunjuk rapat)
3. **Gerakkan tangan** sambil tetap pinch untuk menentukan ukuran
4. **Lepaskan** pinch → dimensi tersimpan
5. Lihat garis berwarna di layar + label mm
6. Klik **"✓ Terapkan ke Palet"** untuk update model 3D

### 4. Sumbu X dan Y di Overlay

- **Garis MERAH** = Sumbu X (Panjang) — horizontal
- **Garis HIJAU** = Sumbu Y (Lebar) — vertikal
- **Garis BIRU** = Sumbu Z (Tinggi) — kedalaman
- Di kamera, sumbu X dan Y juga ditampilkan di **pergelangan tangan** sebagai garis pendek berwarna

### 5. Kalibrasi

Untuk akurasi lebih baik:

1. Ukur lebar telapak tangan kamu (dari jari kelingking ke telunjuk) = biasanya 7-9 cm
2. Masukkan nilai di field "Lebar tangan (cm)"
3. Klik "⚡ Update Kalibrasi"

---

## Cara Kerja ML (Teknis)

```
Webcam frame
    ↓
MediaPipe Hands ML Model
(model pre-trained dari Google, ~8MB, diunduh otomatis)
    ↓
21 Landmark Koordinat (x,y,z) per tangan
    ↓
hand-tracker.js:
  - Smoothing EWMA (α=0.45) untuk mengurangi jitter
  - Deteksi pinch: jarak landmark 4 (ibu jari) vs 8 (telunjuk) < 38px
  - Konversi pixel → cm: berdasarkan lebar tangan (landmark 5 ke 17)
  - Deteksi gesture: fist, open, partial
    ↓
Event: pinch-start, pinch-move, pinch-end, fist, open-hand
    ↓
ui-overlay.js: Gambar garis X/Y di canvas overlay
palet-builder.js: Rotate/update 3D model
```

---

## Troubleshooting

### "Kamera tidak muncul"

- Pastikan buka via `localhost` atau `https://`
- Buka browser hanya satu tab (konflik kamera)
- Cek izin kamera di Settings browser

### "Hand tracking lambat"

- Tutup tab lain yang berat
- Gunakan Chrome atau Edge (bukan Firefox)
- Pastikan pencahayaan cukup

### "Dimensi tidak akurat"

- Lakukan kalibrasi lebar tangan yang tepat
- Pastikan tangan terlihat penuh di kamera
- Jaga jarak ±40-60cm dari kamera

### "Error: no jsPDF" saat download PDF

- Fitur PDF sementara menggunakan browser print (Ctrl+P)
- Set ke "Save as PDF" di dialog print

---

## Pengembangan Lanjut (Roadmap)

### Bisa ditambahkan:

1. **Two-hand measurement** — kedua tangan untuk mengukur diagonal
2. **Gesture rekaman** — gerakan tertentu = shortcut (misal: kibas = build pallet)
3. **Voice command** — "buat palet", "explode", "reset"
4. **AR mode** — tampilkan palet 3D di atas meja nyata via WebXR
5. **Custom training** — train gesture custom dengan TensorFlow.js

### Tech stack alternatif untuk lebih powerful:

```
Python backend:
  - OpenCV + MediaPipe (lebih akurat)
  - FastAPI WebSocket → browser real-time
  - PyAutoGUI untuk kontrol desktop

Mobile:
  - React Native + TensorFlow.js
  - Native ARKit/ARCore
```

---

## Lisensi

Free untuk penggunaan pribadi dan komersial.
Kredit: MediaPipe (Google), Three.js, Anime.js, SheetJS
