/**
 * hand-tracker.js
 * MediaPipe Hands wrapper — deteksi 21 landmark tangan dari webcam
 * Mengeluarkan event: gesture, pinch-start, pinch-move, pinch-end, fist, open-hand
 */

class HandTracker extends EventTarget {
  constructor(videoEl, canvasEl) {
    super();
    this.video = videoEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.hands = null;
    this.camera = null;
    this.running = false;

    // State gesture
    this.pinching = false;
    this.prevPinchDist = null;
    this.pinchStart = null;
    this.pinchAccumX = 0;
    this.pinchAccumY = 0;
    this.smoothLandmarks = null;

    // Kalibrasi: 1 unit landmark ≈ berapa cm (dihitung dari lebar tangan)
    // Rata2 lebar tangan orang dewasa = 8cm = jarak antara landmark 5 dan 17
    this.calibrationCm = 8.0;
    this.pixelPerUnit = null; // diupdate tiap frame

    // Smoothing EWMA
    this.ALPHA = 0.45;
  }

  async init() {
    // Load MediaPipe dari CDN
    await this._loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');
    await this._loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js');
    await this._loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/drawing_utils/drawing_utils.js');

    this.hands = new window.Hands({
      locateFile: (file) =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    this.hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.72,
      minTrackingConfidence: 0.65
    });

    this.hands.onResults((results) => this._onResults(results));

    this.camera = new window.Camera(this.video, {
      onFrame: async () => {
        if (this.running) await this.hands.send({ image: this.video });
      },
      width: 640,
      height: 480
    });
  }

  start() {
    this.running = true;
    this.camera.start();
  }

  stop() {
    this.running = false;
    this.camera.stop();
  }

  _loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // ── SMOOTHING ──────────────────────────────────────────────
  _smooth(newLm) {
    if (!this.smoothLandmarks) {
      this.smoothLandmarks = newLm.map(p => ({ ...p }));
      return this.smoothLandmarks;
    }
    for (let i = 0; i < newLm.length; i++) {
      this.smoothLandmarks[i].x += this.ALPHA * (newLm[i].x - this.smoothLandmarks[i].x);
      this.smoothLandmarks[i].y += this.ALPHA * (newLm[i].y - this.smoothLandmarks[i].y);
      this.smoothLandmarks[i].z += this.ALPHA * (newLm[i].z - this.smoothLandmarks[i].z);
    }
    return this.smoothLandmarks;
  }

  // ── KALKULASI JARAK PIXEL ──────────────────────────────────
  _dist(a, b, W, H) {
    const dx = (a.x - b.x) * W;
    const dy = (a.y - b.y) * H;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // ── KONVERSI ke CM ─────────────────────────────────────────
  _toCm(pixels) {
    if (!this.pixelPerUnit) return 0;
    // pixelPerUnit = pixels per "lebar tangan unit"
    // lebar tangan = 8 cm rata-rata
    const handWidthPx = this.pixelPerUnit;
    return (pixels / handWidthPx) * this.calibrationCm;
  }

  // ── GESTURE DETECTION ──────────────────────────────────────
  _detectGesture(lm) {
    // Landmark indeks: 4=ibu jari tip, 8=telunjuk tip, 12=tengah tip
    // Buku jari: 5,9,13,17
    const fingerTips = [8, 12, 16, 20];
    const fingerMCP = [5, 9, 13, 17];
    const fingerPIP = [6, 10, 14, 18];

    // Cek apakah jari terlipat (tip lebih dekat ke wrist dibanding PIP)
    const wrist = lm[0];
    let foldCount = 0;
    fingerTips.forEach((tip, i) => {
      const dTip = Math.hypot(lm[tip].x - wrist.x, lm[tip].y - wrist.y);
      const dPip = Math.hypot(lm[fingerPIP[i]].x - wrist.x, lm[fingerPIP[i]].y - wrist.y);
      if (dTip < dPip) foldCount++;
    });

    // Ibu jari: bandingkan tip ke MCP jari telunjuk
    const thumbFolded = lm[4].x > lm[3].x; // untuk tangan kanan (flipped)

    if (foldCount === 4 && thumbFolded) return 'fist';
    if (foldCount === 0) return 'open';
    return 'partial';
  }

  // ── MAIN RESULTS HANDLER ───────────────────────────────────
  _onResults(results) {
    const W = this.canvas.width;
    const H = this.canvas.height;

    // Clear & draw video mirror
    this.ctx.save();
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(results.image, -W, 0, W, H);
    this.ctx.restore();

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      // Tidak ada tangan — reset state
      if (this.pinching) {
        this.pinching = false;
        this.dispatchEvent(new CustomEvent('pinch-end', { detail: { totalX: this.pinchAccumX, totalY: this.pinchAccumY } }));
        this.pinchAccumX = 0;
        this.pinchAccumY = 0;
      }
      this.smoothLandmarks = null;
      this._drawStatus('Arahkan tangan ke kamera', '#f85149');
      return;
    }

    const rawLm = results.multiHandLandmarks[0];
    const lm = this._smooth(rawLm);

    // Kalkulasi pixel per unit (lebar tangan = landmark 5 ke 17)
    const handWidthPx = this._dist(lm[5], lm[17], W, H);
    if (handWidthPx > 20) this.pixelPerUnit = handWidthPx;

    // Gambar skeleton tangan
    this._drawHand(lm, W, H);

    // Deteksi jarak ibu jari - telunjuk (PINCH)
    const pinchPx = this._dist(lm[4], lm[8], W, H);
    const pinchCm = this._toCm(pinchPx);
    const isPinching = pinchPx < 38; // threshold dalam pixel

    // Hitung titik tengah pinch
    const midX = ((1 - lm[4].x) + (1 - lm[8].x)) / 2 * W; // mirror
    const midY = (lm[4].y + lm[8].y) / 2 * H;

    // Gambar pinch indicator
    this._drawPinchIndicator(lm, W, H, isPinching, pinchCm);

    // ── EVENT DISPATCH ──
    const gesture = this._detectGesture(lm);

    if (isPinching && !this.pinching) {
      // Pinch dimulai
      this.pinching = true;
      this.pinchStart = { x: midX, y: midY };
      this.prevPinch = { x: midX, y: midY };
      this.pinchAccumX = 0;
      this.pinchAccumY = 0;
      this.dispatchEvent(new CustomEvent('pinch-start', {
        detail: { x: midX, y: midY, cm: pinchCm, landmarks: lm, W, H }
      }));
    } else if (isPinching && this.pinching) {
      // Pinch bergerak
      const dx = midX - this.prevPinch.x;
      const dy = midY - this.prevPinch.y;
      this.pinchAccumX += dx;
      this.pinchAccumY += dy;
      const totalDist = Math.sqrt(
        (midX - this.pinchStart.x) ** 2 +
        (midY - this.pinchStart.y) ** 2
      );
      const totalCm = this._toCm(totalDist);
      this.prevPinch = { x: midX, y: midY };
      this.dispatchEvent(new CustomEvent('pinch-move', {
        detail: {
          x: midX, y: midY,
          dx, dy,
          totalDist,
          totalCm,
          accumX: this.pinchAccumX,
          accumY: this.pinchAccumY,
          landmarks: lm, W, H
        }
      }));
    } else if (!isPinching && this.pinching) {
      // Pinch selesai
      this.pinching = false;
      const totalDist = Math.sqrt(this.pinchAccumX ** 2 + this.pinchAccumY ** 2);
      const finalCm = this._toCm(totalDist);
      this.dispatchEvent(new CustomEvent('pinch-end', {
        detail: {
          totalX: this.pinchAccumX,
          totalY: this.pinchAccumY,
          totalDist,
          finalCm,
          landmarks: lm, W, H
        }
      }));
      this.pinchAccumX = 0;
      this.pinchAccumY = 0;
    }

    if (gesture === 'fist') {
      this.dispatchEvent(new CustomEvent('fist', { detail: { landmarks: lm } }));
    } else if (gesture === 'open') {
      this.dispatchEvent(new CustomEvent('open-hand', { detail: { landmarks: lm } }));
    }

    // Dispatch raw landmarks setiap frame
    this.dispatchEvent(new CustomEvent('frame', {
      detail: { landmarks: lm, gesture, isPinching, pinchCm, W, H }
    }));

    this._drawStatus(`Tangan terdeteksi · ${gesture}`, '#3fb950');
  }

  // ── DRAW HAND SKELETON ──────────────────────────────────────
  _drawHand(lm, W, H) {
    const CONNECTIONS = [
      [0,1],[1,2],[2,3],[3,4],        // ibu jari
      [0,5],[5,6],[6,7],[7,8],        // telunjuk
      [0,9],[9,10],[10,11],[11,12],   // tengah
      [0,13],[13,14],[14,15],[15,16], // manis
      [0,17],[17,18],[18,19],[19,20], // kelingking
      [5,9],[9,13],[13,17]            // telapak
    ];

    // Gambar connections
    this.ctx.strokeStyle = 'rgba(88,166,255,0.55)';
    this.ctx.lineWidth = 1.8;
    CONNECTIONS.forEach(([a, b]) => {
      const ax = (1 - lm[a].x) * W;
      const ay = lm[a].y * H;
      const bx = (1 - lm[b].x) * W;
      const by = lm[b].y * H;
      this.ctx.beginPath();
      this.ctx.moveTo(ax, ay);
      this.ctx.lineTo(bx, by);
      this.ctx.stroke();
    });

    // Gambar titik landmark
    lm.forEach((p, i) => {
      const px = (1 - p.x) * W;
      const py = p.y * H;
      const isTip = [4, 8, 12, 16, 20].includes(i);
      this.ctx.beginPath();
      this.ctx.arc(px, py, isTip ? 5 : 3, 0, Math.PI * 2);
      this.ctx.fillStyle = isTip ? '#f5c842' : 'rgba(88,166,255,0.8)';
      this.ctx.fill();
    });

    // Gambar garis X dan Y di telapak
    this._drawAxes(lm, W, H);
  }

  // ── DRAW X/Y AXES ───────────────────────────────────────────
  _drawAxes(lm, W, H) {
    // Titik referensi: wrist (0) dan tengah telapak (9)
    const wx = (1 - lm[0].x) * W;
    const wy = lm[0].y * H;
    const mx = (1 - lm[9].x) * W;
    const my = lm[9].y * H;

    // Arah Y (membujur tangan)
    const angleY = Math.atan2(my - wy, mx - wx);
    // Arah X (melintang tangan, tegak lurus Y)
    const angleX = angleY + Math.PI / 2;

    const len = 80;

    // Sumbu Y (merah = panjang)
    this.ctx.beginPath();
    this.ctx.moveTo(wx, wy);
    this.ctx.lineTo(wx + Math.cos(angleY) * len, wy + Math.sin(angleY) * len);
    this.ctx.strokeStyle = '#f85149';
    this.ctx.lineWidth = 2.5;
    this.ctx.stroke();
    this.ctx.fillStyle = '#f85149';
    this.ctx.font = 'bold 11px IBM Plex Mono, monospace';
    this.ctx.fillText('Y', wx + Math.cos(angleY) * (len + 10), wy + Math.sin(angleY) * (len + 10));

    // Sumbu X (hijau = lebar)
    this.ctx.beginPath();
    this.ctx.moveTo(wx, wy);
    this.ctx.lineTo(wx + Math.cos(angleX) * len, wy + Math.sin(angleX) * len);
    this.ctx.strokeStyle = '#3fb950';
    this.ctx.lineWidth = 2.5;
    this.ctx.stroke();
    this.ctx.fillStyle = '#3fb950';
    this.ctx.fillText('X', wx + Math.cos(angleX) * (len + 10), wy + Math.sin(angleX) * (len + 10));
  }

  // ── DRAW PINCH INDICATOR ────────────────────────────────────
  _drawPinchIndicator(lm, W, H, isPinching, pinchCm) {
    const tx = (1 - lm[4].x) * W;
    const ty = lm[4].y * H;
    const ix = (1 - lm[8].x) * W;
    const iy = lm[8].y * H;
    const mx = (tx + ix) / 2;
    const my = (ty + iy) / 2;

    // Garis antara ibu jari dan telunjuk
    this.ctx.beginPath();
    this.ctx.setLineDash([4, 3]);
    this.ctx.strokeStyle = isPinching ? '#f5c842' : 'rgba(245,200,66,0.4)';
    this.ctx.lineWidth = isPinching ? 2.5 : 1.5;
    this.ctx.moveTo(tx, ty);
    this.ctx.lineTo(ix, iy);
    this.ctx.stroke();
    this.ctx.setLineDash([]);

    // Lingkaran di titik tengah
    this.ctx.beginPath();
    this.ctx.arc(mx, my, isPinching ? 10 : 6, 0, Math.PI * 2);
    this.ctx.strokeStyle = isPinching ? '#f5c842' : 'rgba(245,200,66,0.5)';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();

    // Label jarak CM
    if (isPinching) {
      this.ctx.fillStyle = 'rgba(13,17,23,0.88)';
      this.ctx.fillRect(mx - 28, my - 22, 56, 18);
      this.ctx.fillStyle = '#f5c842';
      this.ctx.font = 'bold 10px IBM Plex Mono, monospace';
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(pinchCm.toFixed(1) + ' cm', mx, my - 13);
      this.ctx.textAlign = 'left';
      this.ctx.textBaseline = 'alphabetic';
    }
  }

  // ── STATUS TEXT ─────────────────────────────────────────────
  _drawStatus(text, color) {
    this.ctx.fillStyle = 'rgba(13,17,23,0.75)';
    this.ctx.fillRect(8, this.canvas.height - 26, 260, 20);
    this.ctx.fillStyle = color;
    this.ctx.font = '9px IBM Plex Mono, monospace';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(text, 14, this.canvas.height - 16);
    this.ctx.textBaseline = 'alphabetic';
  }
}

window.HandTracker = HandTracker;