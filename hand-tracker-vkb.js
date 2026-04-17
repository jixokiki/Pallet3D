/**
 * hand-tracker-vkb.js
 * ══════════════════════════════════════════════════════════════
 * Virtual Keyboard Hand Tracking — PaletView 3D
 * Mode 2: Jari sebagai kursor, pinch sebagai klik.
 *
 * CARA PAKAI:
 *   var vkb = new HandTrackerVKB(videoEl, handCanvasEl, overlayCanvasEl);
 *   await vkb.init();
 *   vkb.start();
 *   vkb.stop();
 *
 * EVENT (addEventListener pada instance):
 *   'field-change'  → { fieldId, value }   saat nilai field berubah
 *   'option-select' → { fieldId, value }   saat opsi dipilih
 *   'build'         → {}                   saat tombol OK ditekan
 * ══════════════════════════════════════════════════════════════
 */

class HandTrackerVKB extends EventTarget {

  /* ───────────────────────────── CONSTRUCTOR ─────────────────── */
  constructor(videoEl, handCanvasEl, overlayCanvasEl) {
    super();
    this.video   = videoEl;
    this.hCanvas = handCanvasEl;        // preview kamera kecil
    this.oCanvas = overlayCanvasEl;     // canvas fullscreen overlay (id="chand")
    this.hCtx    = handCanvasEl.getContext('2d');
    this.oCtx    = overlayCanvasEl.getContext('2d');

    this.hands       = null;
    this.camera      = null;
    this.running     = false;
    this.landmarks   = null;

    /* ── Pinch state ── */
    this.pinching       = false;
    this.pinchCooldown  = 0;            // frame cooldown setelah pinch
    this.PINCH_THRESH   = 0.055;        // jarak normalised thumb-index

    /* ── Finger cursor ── */
    this.cursorX = -999;
    this.cursorY = -999;

    /* ── Keyboard state ── */
    this.kbVisible   = false;
    this.activeField = null;            // { id, label, type, options? }
    this.inputBuffer = '';              // nilai yang sedang diketik
    this.hoverKey    = null;            // key label yang sedang di-hover

    /* ── Selection card state ── */
    this.selVisible  = false;
    this.selOptions  = [];              // [{ label, value, color }]
    this.selFieldId  = null;
    this.hoverSelIdx = -1;

    /* ── Layout ── */
    this._kbLayout   = null;
    this._selLayout  = null;

    /* ── Feedback animation ── */
    this._ripples    = [];              // { x, y, r, alpha }
    this._flashKey   = null;           // key yang baru ditekan
    this._flashTimer = 0;

    /* ── Bind field definitions dari UI ── */
    this.FIELDS = this._buildFieldDefs();
  }

  /* ───────────────────────────── FIELD DEFINITIONS ───────────── */
  _buildFieldDefs() {
    return [
      /* DIMENSI PALET */
      { id:'palLen', label:'Panjang Palet (cm)', type:'number', min:1, max:300 },
      { id:'palWid', label:'Lebar Palet (cm)',   type:'number', min:1, max:300 },
      /* PAPAN ATAS */
      { id:'topH', label:'Papan Atas — Tebal (cm)',   type:'number', min:0.5, max:20 },
      { id:'topW', label:'Papan Atas — Lebar (cm)',   type:'number', min:1,   max:50 },
      { id:'topN', label:'Papan Atas — Jumlah (pcs)', type:'number', min:1,   max:50 },
      { id:'topGapIn', label:'Papan Atas — Gap (cm)', type:'number', min:0,   max:50 },
      { id:'topDir', label:'Arah Papan Atas', type:'option',
        options:[ {label:'↔ Melintang', value:'x', color:'#378ADD'},
                  {label:'↕ Membujur',  value:'z', color:'#1D9E75'} ] },
      /* LAPISAN TENGAH */
      { id:'strType', label:'Tipe Lapisan Tengah', type:'option',
        options:[ {label:'Balok (berdiri)',      value:'block', color:'#BA7517'},
                  {label:'Papan + Balok bawah',  value:'plank', color:'#D85A30'} ] },
      { id:'strH', label:'Balok — Tinggi (cm)', type:'number', min:1, max:50 },
      { id:'strW', label:'Balok — Lebar (cm)',  type:'number', min:1, max:50 },
      { id:'strN', label:'Balok — Jumlah',      type:'number', min:1, max:10 },
      { id:'strLayout', label:'Susunan Balok', type:'option',
        options:[ {label:'Jarak Rata',    value:'equal',       color:'#378ADD'},
                  {label:'Ujung+Tengah',  value:'edge-center', color:'#9F77DD'} ] },
      { id:'strDir', label:'Arah Balok', type:'option',
        options:[ {label:'↔ Melintang', value:'x', color:'#378ADD'},
                  {label:'↕ Membujur',  value:'z', color:'#1D9E75'} ] },
      /* PAPAN BAWAH */
      { id:'botH', label:'Papan Bawah — Tebal (cm)',   type:'number', min:0.5, max:20 },
      { id:'botW', label:'Papan Bawah — Lebar (cm)',   type:'number', min:1,   max:50 },
      { id:'botN', label:'Papan Bawah — Jumlah (pcs)', type:'number', min:1,   max:50 },
      { id:'botDir', label:'Arah Papan Bawah', type:'option',
        options:[ {label:'↔ Melintang', value:'x', color:'#378ADD'},
                  {label:'↕ Membujur',  value:'z', color:'#1D9E75'} ] },
      { id:'botPat', label:'Pola Susunan', type:'option',
        options:[ {label:'Jarak Sama',    value:'equal',  color:'#378ADD'},
                  {label:'2 Rapat+Tengah',value:'sketch', color:'#1D9E75'},
                  {label:'Gap Manual',    value:'custom', color:'#BA7517'},
                  {label:'3 Grup Rapat',  value:'3group', color:'#D85A30'} ] },
      { id:'botGapIn', label:'Gap Antar Papan (cm)', type:'number', min:0, max:100 },
    ];
  }

  /* ───────────────────────────── INIT MEDIAPIPE ───────────────── */
  async init() {
    const self = this;

    /* Load MediaPipe Hands via CDN */
    await this._loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils/camera_utils.js');
    await this._loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');

    return new Promise((resolve, reject) => {
      const H = new window.Hands({
        locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}`
      });
      H.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.7,
        minTrackingConfidence: 0.6
      });
      H.onResults(r => self._onResults(r));
      self.hands = H;

      self.camera = new window.Camera(self.video, {
        onFrame: async () => { if (self.running) await H.send({ image: self.video }); },
        width: 640, height: 480
      });
      resolve();
    });
  }

  _loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }

  start() { this.running = true; this.camera && this.camera.start(); }
  stop()  {
    this.running = false;
    this.camera && this.camera.stop();
    this.kbVisible  = false;
    this.selVisible = false;
    this.oCtx.clearRect(0, 0, this.oCanvas.width, this.oCanvas.height);
  }

  /* ───────────────────────────── MEDIAPIPE CALLBACK ───────────── */
  _onResults(results) {
    const W = this.video.videoWidth  || 640;
    const H = this.video.videoHeight || 480;

    /* ── Preview kamera kecil ── */
    this.hCtx.save();
    this.hCtx.clearRect(0, 0, this.hCanvas.width, this.hCanvas.height);
    this.hCtx.scale(-1, 1);
    this.hCtx.drawImage(results.image, -this.hCanvas.width, 0,
                        this.hCanvas.width, this.hCanvas.height);
    this.hCtx.restore();

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      this.landmarks = null;
      this._draw();
      return;
    }

    const lm = results.multiHandLandmarks[0];
    this.landmarks = lm;

    /* ── Finger tip position (index = landmark 8) ── */
    const OW = this.oCanvas.width  || window.innerWidth;
    const OH = this.oCanvas.height || window.innerHeight;
    /* Mirror X karena kamera di-flip */
    this.cursorX = (1 - lm[8].x) * OW;
    this.cursorY = lm[8].y * OH;

    /* ── Pinch detection (ibu jari tip=4, telunjuk tip=8) ── */
    const dist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
    const nowPinch = dist < this.PINCH_THRESH;

    if (this.pinchCooldown > 0) {
      this.pinchCooldown--;
    } else {
      if (nowPinch && !this.pinching) {
        this.pinching = true;
        this._onPinch();
      } else if (!nowPinch && this.pinching) {
        this.pinching = false;
      }
    }

    /* ── Draw skeleton di preview ── */
    this._drawHandSkeleton(lm, W, H);
    this._draw();
  }

  _drawHandSkeleton(lm, W, H) {
    const ctx = this.hCtx;
    const cw  = this.hCanvas.width;
    const ch  = this.hCanvas.height;
    const sx  = cw / W;
    const sy  = ch / H;

    const CONNECTIONS = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [5,9],[9,10],[10,11],[11,12],
      [9,13],[13,14],[14,15],[15,16],
      [13,17],[17,18],[18,19],[19,20],[0,17]
    ];

    ctx.strokeStyle = '#58a6ff';
    ctx.lineWidth = 1.5;
    CONNECTIONS.forEach(([a, b]) => {
      ctx.beginPath();
      ctx.moveTo((1 - lm[a].x) * cw, lm[a].y * ch);
      ctx.lineTo((1 - lm[b].x) * cw, lm[b].y * ch);
      ctx.stroke();
    });

    lm.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc((1 - p.x) * cw, p.y * ch, i === 8 ? 5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = i === 8 ? '#f5c842' : '#e07b39';
      ctx.fill();
    });
  }

  /* ───────────────────────────── PINCH ACTION ─────────────────── */
  _onPinch() {
    this.pinchCooldown = 18; // ~0.6 detik di 30fps

    /* ── Ripple effect ── */
    this._ripples.push({ x: this.cursorX, y: this.cursorY, r: 8, alpha: 1 });

    /* ── Cek apakah ada selection card aktif ── */
    if (this.selVisible && this._selLayout) {
      const hit = this._selLayout.findIndex(card =>
        this.cursorX >= card.x && this.cursorX <= card.x + card.w &&
        this.cursorY >= card.y && this.cursorY <= card.y + card.h
      );
      if (hit >= 0) {
        const opt = this.selOptions[hit];
        this._applyOption(this.selFieldId, opt.value, opt.label);
        this.selVisible  = false;
        this._selLayout  = null;
        this._flashKey   = opt.label;
        this._flashTimer = 20;
        return;
      }
      /* Pinch di luar → tutup */
      this.selVisible = false;
      this._selLayout = null;
      return;
    }

    /* ── Cek keyboard virtual ── */
    if (this.kbVisible && this._kbLayout) {
      const key = this._kbLayout.find(k =>
        this.cursorX >= k.x && this.cursorX <= k.x + k.w &&
        this.cursorY >= k.y && this.cursorY <= k.y + k.h
      );
      if (key) {
        this._flashKey   = key.label;
        this._flashTimer = 15;
        this._handleKeyPress(key.label);
        return;
      }
      /* Pinch di luar keyboard → tutup */
      this.kbVisible  = false;
      this.activeField = null;
      this.inputBuffer = '';
    }
  }

  _handleKeyPress(label) {
    switch (label) {
      case '⌫':
        this.inputBuffer = this.inputBuffer.slice(0, -1);
        break;
      case 'OK':
        if (this.activeField && this.inputBuffer !== '') {
          this._applyNumber(this.activeField.id, parseFloat(this.inputBuffer));
          this.dispatchEvent(new CustomEvent('build'));
        }
        this.kbVisible   = false;
        this.activeField = null;
        this.inputBuffer = '';
        break;
      case '.':
        if (!this.inputBuffer.includes('.')) this.inputBuffer += '.';
        break;
      case '+1':
        this._nudge(1);  break;
      case '-1':
        this._nudge(-1); break;
      default:
        if (this.inputBuffer.length < 6) this.inputBuffer += label;
    }
  }

  _nudge(delta) {
    if (!this.activeField) return;
    const el = document.getElementById(this.activeField.id);
    if (!el) return;
    const cur = parseFloat(el.value) || 0;
    const next = Math.max(this.activeField.min || 0, cur + delta);
    this.inputBuffer = String(next);
  }

  _applyNumber(fieldId, val) {
    const el = document.getElementById(fieldId);
    if (!el) return;
    const fd = this.FIELDS.find(f => f.id === fieldId);
    if (fd) val = Math.max(fd.min || 0, Math.min(fd.max || 9999, val));
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    this.dispatchEvent(new CustomEvent('field-change', { detail: { fieldId, value: val } }));
  }

  _applyOption(fieldId, value, label) {
    /* Mapping dari fieldId ke DOM action */
    const map = {
      topDir:    (v) => { if (typeof setLayerDir === 'function') setLayerDir('top', v); },
      strDir:    (v) => { if (typeof setLayerDir === 'function') setLayerDir('str', v); },
      botDir:    (v) => { if (typeof setLayerDir === 'function') setLayerDir('bot', v); },
      strType:   (v) => { const el = document.getElementById('strType'); if(el){el.value=v; el.dispatchEvent(new Event('change',{bubbles:true}));} if(typeof onStrTypeChange==='function') onStrTypeChange(); },
      strLayout: (v) => { const el = document.getElementById('strLayout'); if(el) el.value=v; },
      botPat:    (v) => { if (typeof selPat === 'function') selPat(v); },
    };
    if (map[fieldId]) map[fieldId](value);
    this.dispatchEvent(new CustomEvent('option-select', { detail: { fieldId, value, label } }));
    if (typeof showToast === 'function') showToast('✓ ' + label + ' dipilih');
  }

  /* ───────────────────────────── PUBLIC: Buka keyboard ────────── */
  openKeyboard(fieldId) {
    const fd = this.FIELDS.find(f => f.id === fieldId);
    if (!fd) return;

    this.selVisible = false;
    this._selLayout = null;

    if (fd.type === 'option') {
      /* Tampilkan selection card, bukan keyboard */
      this.kbVisible   = false;
      this.activeField = fd;
      this.selOptions  = fd.options;
      this.selFieldId  = fieldId;
      this.selVisible  = true;
      this._selLayout  = null; // akan dibuild saat draw
      if (typeof showToast === 'function')
        showToast('👆 Arahkan jari & pinch untuk memilih opsi');
      return;
    }

    /* Keyboard numerik */
    const el = document.getElementById(fieldId);
    this.activeField = fd;
    this.inputBuffer = el ? String(el.value) : '';
    this.kbVisible   = true;
    this._kbLayout   = null; // rebuild saat draw
    if (typeof showToast === 'function')
      showToast('⌨ Keyboard virtual aktif — pinch angka untuk mengetik');
  }

  closeAll() {
    this.kbVisible  = false;
    this.selVisible = false;
    this.activeField = null;
    this.inputBuffer = '';
  }

  /* ───────────────────────────── DRAW LOOP ────────────────────── */
  _draw() {
    const ctx = this.oCtx;
    const W   = this.oCanvas.width  || window.innerWidth;
    const H   = this.oCanvas.height || window.innerHeight;
    ctx.clearRect(0, 0, W, H);

    if (!this.running) return;

    /* ── Keyboard virtual ── */
    if (this.kbVisible) this._drawKeyboard(ctx, W, H);

    /* ── Selection cards ── */
    if (this.selVisible) this._drawSelectionCards(ctx, W, H);

    /* ── Cursor jari ── */
    if (this.landmarks) this._drawCursor(ctx);

    /* ── Ripples ── */
    this._drawRipples(ctx);
  }

  /* ───────────────────────────── KEYBOARD DRAW ───────────────── */
  _drawKeyboard(ctx, W, H) {
    /* ── Dimensi keyboard ── */
    const kbW  = Math.min(520, W * 0.82);
    const kbH  = 290;
    const kbX  = (W - kbW) / 2;
    const kbY  = H - kbH - 24;

    /* Panel background */
    ctx.save();
    ctx.fillStyle   = 'rgba(13,17,23,0.93)';
    ctx.strokeStyle = '#e07b39';
    ctx.lineWidth   = 1.5;
    this._roundRect(ctx, kbX, kbY, kbW, kbH, 12);
    ctx.fill(); ctx.stroke();

    /* Label field aktif */
    ctx.fillStyle  = '#7d8590';
    ctx.font       = '11px IBM Plex Mono, monospace';
    ctx.textAlign  = 'left';
    ctx.fillText('INPUT AKTIF', kbX + 16, kbY + 20);
    ctx.fillStyle  = '#e6edf3';
    ctx.font       = '13px IBM Plex Mono, monospace';
    ctx.fillText(this.activeField ? this.activeField.label : '', kbX + 16, kbY + 37);

    /* ── Display nilai ── */
    const dispX = kbX + 16;
    const dispY = kbY + 50;
    const dispW = kbW - 32;
    const dispH = 38;
    ctx.fillStyle   = 'rgba(28,33,40,0.9)';
    ctx.strokeStyle = '#f5c842';
    ctx.lineWidth   = 1;
    this._roundRect(ctx, dispX, dispY, dispW, dispH, 6);
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#f5c842';
    ctx.font      = 'bold 22px IBM Plex Mono, monospace';
    ctx.textAlign = 'center';
    const dispVal = this.inputBuffer === '' ? '—' : this.inputBuffer;
    ctx.fillText(dispVal, dispX + dispW / 2, dispY + 26);

    /* ── Tombol keyboard ── */
    const keys = [
      ['7','8','9','⌫'],
      ['4','5','6','+1'],
      ['1','2','3','-1'],
      ['.','0','OK','OK']  // OK span 2
    ];
    const pad  = 10;
    const cols = 4;
    const rows = 4;
    const btnArea = { x: kbX + pad, y: kbY + 100, w: kbW - pad*2, h: kbH - 110 };
    const bW = (btnArea.w - pad*(cols-1)) / cols;
    const bH = (btnArea.h - pad*(rows-1)) / rows;

    this._kbLayout = [];
    const drawn = {};

    keys.forEach((row, ri) => {
      row.forEach((label, ci) => {
        if (drawn[`${ri}-${ci}`]) return;
        /* OK spans 2 cells */
        const span = (label === 'OK' && ci === 2) ? 2 : 1;
        const bX = btnArea.x + ci * (bW + pad);
        const bY = btnArea.y + ri * (bH + pad);
        const bWS = bW * span + pad * (span - 1);

        if (label === 'OK' && span === 2) {
          drawn[`${ri}-${ci}`] = drawn[`${ri}-${ci+1}`] = true;
        }

        /* Cek hover */
        const isHover = this.cursorX >= bX && this.cursorX <= bX + bWS &&
                        this.cursorY >= bY && this.cursorY <= bY + bH;
        const isFlash = this._flashKey === label && this._flashTimer > 0;

        /* Background tombol */
        if (label === 'OK') {
          ctx.fillStyle = isFlash ? '#3fb950' : isHover ? '#27903a' : '#1a5e28';
          ctx.strokeStyle = '#3fb950';
        } else if (label === '⌫') {
          ctx.fillStyle = isFlash ? '#f85149' : isHover ? '#7a1e1e' : '#3d1010';
          ctx.strokeStyle = '#f85149';
        } else if (label === '+1' || label === '-1') {
          ctx.fillStyle = isFlash ? '#a371f7' : isHover ? '#4a2d7a' : '#261545';
          ctx.strokeStyle = '#a371f7';
        } else {
          ctx.fillStyle = isFlash ? '#e07b39' : isHover ? '#3a2210' : '#1c2128';
          ctx.strokeStyle = isHover ? '#e07b39' : '#21262d';
        }
        ctx.lineWidth = 1;
        this._roundRect(ctx, bX, bY, bWS, bH, 6);
        ctx.fill(); ctx.stroke();

        /* Label */
        ctx.fillStyle = label === 'OK' ? '#fff' :
                        label === '⌫' ? '#f85149' :
                        (label==='+1'||label==='-1') ? '#a371f7' :
                        isHover ? '#e07b39' : '#c9d1d9';
        ctx.font      = label === 'OK' ? 'bold 14px IBM Plex Mono, monospace'
                                       : '16px IBM Plex Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, bX + bWS/2, bY + bH/2 + 6);

        /* Hover ring */
        if (isHover) {
          ctx.strokeStyle = '#f5c842';
          ctx.lineWidth   = 2;
          this._roundRect(ctx, bX - 1, bY - 1, bWS + 2, bH + 2, 7);
          ctx.stroke();
        }

        /* Simpan ke layout untuk hit-test */
        this._kbLayout.push({ label, x: bX, y: bY, w: bWS, h: bH });
      });
    });

    /* Countdown hint */
    ctx.fillStyle = 'rgba(125,133,144,0.6)';
    ctx.font      = '10px IBM Plex Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PINCH untuk tekan tombol  ·  pinch di luar untuk tutup', W/2, kbY + kbH - 8);

    ctx.restore();
    if (this._flashTimer > 0) this._flashTimer--;
  }

  /* ───────────────────────────── SELECTION CARDS ─────────────── */
  _drawSelectionCards(ctx, W, H) {
    const N    = this.selOptions.length;
    const cols = Math.min(N, 2);
    const rows = Math.ceil(N / cols);

    const cardW = Math.min(220, (W * 0.8) / cols - 12);
    const cardH = 80;
    const gap   = 14;
    const totalW = cols * cardW + (cols - 1) * gap;
    const totalH = rows * cardH + (rows - 1) * gap + 100;
    const startX = (W - totalW) / 2;
    const startY = (H - totalH) / 2;

    /* Overlay gelap */
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);

    /* Panel judul */
    const panelW = totalW + 40;
    const panelH = totalH + 20;
    const panelX = (W - panelW) / 2;
    const panelY = startY - 50;
    ctx.fillStyle   = 'rgba(13,17,23,0.97)';
    ctx.strokeStyle = '#e07b39';
    ctx.lineWidth   = 1.5;
    this._roundRect(ctx, panelX, panelY, panelW, panelH, 14);
    ctx.fill(); ctx.stroke();

    /* Judul */
    ctx.fillStyle = '#7d8590';
    ctx.font      = '11px IBM Plex Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PILIH OPSI', W/2, panelY + 20);
    ctx.fillStyle = '#e6edf3';
    ctx.font      = 'bold 14px IBM Plex Mono, monospace';
    ctx.fillText(this.activeField ? this.activeField.label : '', W/2, panelY + 40);

    this._selLayout = [];

    this.selOptions.forEach((opt, i) => {
      const col  = i % cols;
      const row  = Math.floor(i / cols);
      const cx   = startX + col * (cardW + gap);
      const cy   = startY + row * (cardH + gap);

      const isHover = this.cursorX >= cx && this.cursorX <= cx + cardW &&
                      this.cursorY >= cy && this.cursorY <= cy + cardH;
      this.hoverSelIdx = isHover ? i : this.hoverSelIdx;

      const color = opt.color || '#e07b39';
      const alpha = isHover ? '33' : '14';

      /* Kartu */
      ctx.fillStyle   = color + alpha;
      ctx.strokeStyle = isHover ? color : '#21262d';
      ctx.lineWidth   = isHover ? 2 : 1;
      this._roundRect(ctx, cx, cy, cardW, cardH, 10);
      ctx.fill(); ctx.stroke();

      /* Teks opsi */
      ctx.fillStyle = isHover ? '#fff' : '#c9d1d9';
      ctx.font      = `${isHover ? 'bold ' : ''}15px IBM Plex Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(opt.label, cx + cardW/2, cy + cardH/2 + 6);

      /* Hover indicator */
      if (isHover) {
        ctx.strokeStyle = '#f5c842';
        ctx.lineWidth   = 2.5;
        this._roundRect(ctx, cx - 2, cy - 2, cardW + 4, cardH + 4, 12);
        ctx.stroke();
        ctx.fillStyle = '#f5c842';
        ctx.font      = '10px IBM Plex Mono, monospace';
        ctx.fillText('PINCH untuk pilih', cx + cardW/2, cy + cardH - 8);
      }

      this._selLayout.push({ x: cx, y: cy, w: cardW, h: cardH });
    });

    ctx.fillStyle = 'rgba(125,133,144,0.5)';
    ctx.font      = '10px IBM Plex Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Arahkan jari ke pilihan · pinch di luar untuk batal', W/2,
                  startY + rows*(cardH+gap) + 20);

    ctx.restore();
  }

  /* ───────────────────────────── CURSOR DRAW ─────────────────── */
  _drawCursor(ctx) {
    const x = this.cursorX;
    const y = this.cursorY;
    if (x < 0 || y < 0) return;

    ctx.save();
    /* Ring luar */
    ctx.beginPath();
    ctx.arc(x, y, this.pinching ? 14 : 18, 0, Math.PI * 2);
    ctx.strokeStyle = this.pinching ? '#3fb950' : '#f5c842';
    ctx.lineWidth   = 2;
    ctx.stroke();

    /* Titik tengah */
    ctx.beginPath();
    ctx.arc(x, y, this.pinching ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = this.pinching ? '#3fb950' : '#f5c842';
    ctx.fill();

    /* Crosshair */
    ctx.strokeStyle = this.pinching ? 'rgba(63,185,80,0.5)' : 'rgba(245,200,66,0.4)';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(x-26,y); ctx.lineTo(x-10,y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x+10,y); ctx.lineTo(x+26,y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x,y-26); ctx.lineTo(x,y-10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x,y+10); ctx.lineTo(x,y+26); ctx.stroke();

    ctx.restore();
  }

  /* ───────────────────────────── RIPPLE DRAW ─────────────────── */
  _drawRipples(ctx) {
    this._ripples = this._ripples.filter(r => r.alpha > 0.02);
    this._ripples.forEach(r => {
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(224,123,57,${r.alpha})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      r.r     += 4;
      r.alpha *= 0.82;
    });
  }

  /* ───────────────────────────── UTIL ─────────────────────────── */
  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}

window.HandTrackerVKB = HandTrackerVKB;