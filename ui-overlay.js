/**
 * ui-overlay.js
 * Menggambar overlay dimensi di atas viewport 3D:
 *   - Garis X (merah) dan Y (hijau) yang terintegrasi dengan gerakan tangan
 *   - Label ukuran real-time dalam mm
 *   - Panel status gesture
 *   - Crosshair pinch
 */

class UIOverlay {
  constructor(canvas3D, canvasOverlay) {
    this.c3d = canvas3D;
    this.canvas = canvasOverlay;
    this.ctx = canvasOverlay.getContext('2d');

    // State drawing
    this.drawing = false;
    this.drawStart = null; // { x, y, axis }
    this.drawCurrent = null;
    this.drawCm = 0;
    this.drawAxis = 'X'; // 'X' | 'Y' | 'Z'

    // Posisi tangan terakhir (untuk crosshair)
    this.handPos = null;
    this.isPinching = false;

    // History garis yang sudah selesai digambar
    this.drawnLines = [];

    // Animasi
    this._raf = null;
    this._pulse = 0;
  }

  resize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
  }

  startLoop() {
    const loop = () => {
      this._pulse += 0.05;
      this._render();
      this._raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stopLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
  }

  // ── STATE UPDATE dari HandTracker ──────────────────────────
  updateHand(x, y, isPinching) {
    this.handPos = { x, y };
    this.isPinching = isPinching;
  }

  beginDraw(x, y, axis) {
    this.drawing = true;
    this.drawAxis = axis;
    this.drawStart = { x, y };
    this.drawCurrent = { x, y };
    this.drawCm = 0;
  }

  updateDraw(x, y, cm) {
    if (!this.drawing) return;
    this.drawCurrent = { x, y };
    this.drawCm = cm;
  }

  endDraw(x, y, cm, label) {
    if (!this.drawing) return;
    this.drawnLines.push({
      start: { ...this.drawStart },
      end: { x, y },
      cm,
      axis: this.drawAxis,
      label: label || `${this.drawAxis}: ${cm.toFixed(0)} cm`,
      alpha: 1.0,
      ts: Date.now()
    });
    this.drawing = false;
    this.drawStart = null;
    this.drawCurrent = null;
    this.drawCm = 0;

    // Hapus garis lama setelah 8 detik
    setTimeout(() => this._fadeLine(), 8000);
  }

  clearLines() {
    this.drawnLines = [];
  }

  _fadeLine() {
    // Kurangi alpha garis paling lama
    if (this.drawnLines.length > 0) {
      const oldest = this.drawnLines[0];
      const fade = setInterval(() => {
        oldest.alpha -= 0.04;
        if (oldest.alpha <= 0) {
          this.drawnLines.shift();
          clearInterval(fade);
        }
      }, 50);
    }
  }

  // ── RENDER LOOP ─────────────────────────────────────────────
  _render() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Gambar garis yang sudah selesai
    this.drawnLines.forEach(line => this._drawFinishedLine(line, W, H));

    // Gambar garis aktif (sedang digambar)
    if (this.drawing && this.drawStart && this.drawCurrent) {
      this._drawActiveLine(W, H);
    }

    // Gambar crosshair di posisi tangan
    if (this.handPos) {
      this._drawCrosshair(W, H);
    }

    // Panel info
    this._drawInfoPanel(W, H);
  }

  // ── FINISHED LINE ───────────────────────────────────────────
  _drawFinishedLine(line, W, H) {
    const ctx = this.ctx;
    const a = line.alpha;
    const color = line.axis === 'X' ? `rgba(248,81,73,${a})` :
      line.axis === 'Y' ? `rgba(63,185,80,${a})` :
        `rgba(88,166,255,${a})`;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(line.start.x, line.start.y);
    ctx.lineTo(line.end.x, line.end.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrow heads
    this._drawArrow(line.start.x, line.start.y, line.end.x, line.end.y, color);

    // Label di tengah garis
    const mx = (line.start.x + line.end.x) / 2;
    const my = (line.start.y + line.end.y) / 2;
    const tw = ctx.measureText(line.label).width;
    ctx.font = 'bold 11px IBM Plex Mono, monospace';
    ctx.fillStyle = `rgba(13,17,23,${a * 0.88})`;
    ctx.fillRect(mx - tw / 2 - 6, my - 10, tw + 12, 20);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line.label, mx, my);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  // ── ACTIVE LINE ─────────────────────────────────────────────
  _drawActiveLine(W, H) {
    const ctx = this.ctx;
    const s = this.drawStart;
    const e = this.drawCurrent;
    const color = this.drawAxis === 'X' ? '#f85149' :
      this.drawAxis === 'Y' ? '#3fb950' : '#58a6ff';
    const pulse = 0.6 + 0.4 * Math.sin(this._pulse * 3);

    ctx.save();

    // Garis utama
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(e.x, e.y);
    ctx.stroke();

    // Arrows
    this._drawArrow(s.x, s.y, e.x, e.y, color);

    // Label dimensi live
    const mx = (s.x + e.x) / 2;
    const my = (s.y + e.y) / 2;
    const label = `${this.drawAxis}:  ${(this.drawCm * 10).toFixed(0)} mm`;
    ctx.font = 'bold 13px IBM Plex Mono, monospace';
    const tw = ctx.measureText(label).width;
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(13,17,23,0.9)';
    ctx.fillRect(mx - tw / 2 - 8, my - 13, tw + 16, 26);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(mx - tw / 2 - 8, my - 13, tw + 16, 26);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, mx, my);

    // Titik start
    ctx.beginPath();
    ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  // ── CROSSHAIR ───────────────────────────────────────────────
  _drawCrosshair(W, H) {
    const ctx = this.ctx;
    const { x, y } = this.handPos;
    const pulse = 0.5 + 0.5 * Math.sin(this._pulse * 4);
    const r = this.isPinching ? 18 : 12;
    const color = this.isPinching ? '#f5c842' : 'rgba(224,123,57,0.7)';

    ctx.save();

    // Lingkaran luar
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = this.isPinching ? 2.5 : 1.5;
    ctx.globalAlpha = pulse;
    ctx.stroke();

    // Cross hair lines (pendek)
    const cLen = 10;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(x - r - cLen, y);
    ctx.lineTo(x - r + 2, y);
    ctx.moveTo(x + r - 2, y);
    ctx.lineTo(x + r + cLen, y);
    ctx.moveTo(x, y - r - cLen);
    ctx.lineTo(x, y - r + 2);
    ctx.moveTo(x, y + r - 2);
    ctx.lineTo(x, y + r + cLen);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  // ── ARROW HEAD ──────────────────────────────────────────────
  _drawArrow(x1, y1, x2, y2, color) {
    const ctx = this.ctx;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const sz = 8;

    [[x1, y1, angle + Math.PI], [x2, y2, angle]].forEach(([ax, ay, ang]) => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.cos(ang + 0.4) * sz, ay + Math.sin(ang + 0.4) * sz);
      ctx.lineTo(ax + Math.cos(ang - 0.4) * sz, ay + Math.sin(ang - 0.4) * sz);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  // ── INFO PANEL ──────────────────────────────────────────────
  _drawInfoPanel(W, H) {
    const ctx = this.ctx;
    if (!this.drawing) return;

    const lines = [
      `Axis: ${this.drawAxis}`,
      `Jarak: ${(this.drawCm * 10).toFixed(0)} mm`,
      `( ${this.drawCm.toFixed(1)} cm )`
    ];

    const panX = W - 160;
    const panY = 60;
    const panW = 150;
    const panH = lines.length * 22 + 14;

    ctx.save();
    ctx.fillStyle = 'rgba(22,27,34,0.88)';
    ctx.strokeStyle = this.drawAxis === 'X' ? '#f85149' : this.drawAxis === 'Y' ? '#3fb950' : '#58a6ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(panX, panY, panW, panH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#7d8590';
    ctx.font = '7px IBM Plex Mono, monospace';
    ctx.fillText('DIMENSI AKTIF', panX + 8, panY + 13);

    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? '#e07b39' : '#e6edf3';
      ctx.font = i === 0 ? 'bold 11px IBM Plex Mono, monospace' : '10px IBM Plex Mono, monospace';
      ctx.fillText(line, panX + 8, panY + 28 + i * 22);
    });
    ctx.restore();
  }
}

window.UIOverlay = UIOverlay;