/**
 * palet-builder.js
 * Modul 3D Three.js untuk membangun dan mengelola palet kayu.
 * Bisa di-trigger baik dari UI panel maupun dari HandGestureController.
 */

class PaletBuilder {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.THREE = window.THREE;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x0d1117, 1);

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1117);
    this.scene.fog = new THREE.FogExp2(0x0d1117, 0.00095);

    // Camera
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 8000);
    this.camera.position.set(230, 180, 320);
    this.camera.lookAt(0, 0, 0);

    // State
    this.parts = [];
    this.STATE = {};
    this.paletGroup = new THREE.Group();
    this.scene.add(this.paletGroup);

    // Orbit state
    this.rotX = 0.22;
    this.rotY = 0.4;
    this.targetRX = 0.22;
    this.targetRY = 0.4;
    this.velX = 0;
    this.velY = 0;
    this.isDrag = false;
    this.prevM = { x: 0, y: 0 };
    this.camDist = 1;
    this.camBase = this.camera.position.clone();
    this.currentView = 'free';
    this.explodeT = 0;
    this.targetExplode = 0;
    this._ck = 0;

    // Materials
    this._initMaterials();
    this._initLights();
    this._initGround();
    this._initEvents();

    // Mulai animasi
    this._animate();
  }

  _initMaterials() {
    const T = this.THREE;
    const M = (hex, r) => new T.MeshStandardMaterial({ color: hex, roughness: r || 0.82, metalness: 0 });
    this.MAT = {
      TOP_A: M(0xc87941), TOP_B: M(0xd98f50),
      STR: M(0x4a2810, 0.93),
      MID_A: M(0xb87040), MID_B: M(0xcc8050),
      BOT_A: M(0xb06d35), BOT_B: M(0x9a5c28, 0.88),
      END: M(0xe0a85a, 0.72)
    };
  }

  _initLights() {
    const T = this.THREE;
    const s = this.scene;
    s.add(new T.AmbientLight(0xfff0e0, 0.55));
    this.sun = new T.DirectionalLight(0xfff8e8, 1.3);
    this.sun.position.set(200, 280, 120);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.width = 2048;
    this.sun.shadow.mapSize.height = 2048;
    ['left', 'right', 'top', 'bottom'].forEach((k, i) => {
      this.sun.shadow.camera[k] = [-400, 400, 400, -400][i];
    });
    this.sun.shadow.camera.far = 3000;
    s.add(this.sun);
    // s.add(Object.assign(new T.DirectionalLight(0x4488cc, 0.3), { position: new T.Vector3(-100, 50, -100) }));
    // ✅ GANTI BARIS INI:
    const fillLight = new T.DirectionalLight(0x4488cc, 0.3);
    fillLight.position.set(-100, 50, -100);
    s.add(fillLight);
    this.warm = new T.PointLight(0xff8844, 0.65, 1500);
    this.warm.position.set(-80, 90, 80);
    s.add(this.warm);
  }

  _initGround() {
    const T = this.THREE;
    const M = (hex, r) => new T.MeshStandardMaterial({ color: hex, roughness: r || 0.82, metalness: 0 });
    this.gnd = new T.Mesh(new T.PlaneGeometry(3000, 3000), M(0x0a0e14, 1));
    this.gnd.rotation.x = -Math.PI / 2;
    this.gnd.receiveShadow = true;
    this.scene.add(this.gnd);
    this.grid = new T.GridHelper(3000, 120, 0x161b22, 0x161b22);
    this.scene.add(this.grid);
  }

  _initEvents() {
    const c = this.canvas;
    c.addEventListener('mousedown', e => {
      if (this.currentView !== 'free') return;
      this.isDrag = true;
      this.prevM = { x: e.clientX, y: e.clientY };
      this.velX = this.velY = 0;
    });
    window.addEventListener('mouseup', () => { this.isDrag = false; });
    window.addEventListener('mousemove', e => {
      if (!this.isDrag || this.currentView !== 'free') return;
      const dx = e.clientX - this.prevM.x;
      const dy = e.clientY - this.prevM.y;
      this.velY = dx * 0.007;
      this.velX = dy * 0.004;
      this.targetRY += this.velY;
      this.targetRX = Math.max(-0.5, Math.min(0.9, this.targetRX + this.velX));
      this.prevM = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('wheel', e => {
      if (e.shiftKey) this.camDist = Math.max(0.25, Math.min(5, this.camDist + e.deltaY * 0.001));
      else this.targetExplode = Math.max(0, Math.min(1, this.targetExplode + e.deltaY * 0.001));
    }, { passive: true });

    // Touch
    let lp = null;
    c.addEventListener('touchstart', e => {
      if (this.currentView !== 'free') return;
      this.isDrag = true;
      this.prevM = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    window.addEventListener('touchend', () => { this.isDrag = false; lp = null; });
    window.addEventListener('touchmove', e => {
      if (e.touches.length === 2) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        if (lp) this.targetExplode = Math.max(0, Math.min(1, this.targetExplode + (lp - d) * 0.003));
        lp = d;
        return;
      }
      lp = null;
      if (!this.isDrag || this.currentView !== 'free') return;
      const t = e.touches[0];
      this.targetRY += (t.clientX - this.prevM.x) * 0.007;
      this.targetRX = Math.max(-0.5, Math.min(0.9, this.targetRX + (t.clientY - this.prevM.y) * 0.004));
      this.prevM = { x: t.clientX, y: t.clientY };
    }, { passive: true });
  }

  // ── RESIZE ──────────────────────────────────────────────────
  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ── HELPERS POSISI ──────────────────────────────────────────
  _equalPos(n, w, span) {
    if (n <= 1) return [0];
    const gap = Math.max(0, (span - n * w) / (n - 1));
    return Array.from({ length: n }, (_, i) => -span / 2 + w / 2 + i * (w + gap));
  }
  _customGapPos(n, w, gap) {
    const total = n * w + (n - 1) * gap;
    return Array.from({ length: n }, (_, i) => -total / 2 + w / 2 + i * (w + gap));
  }
  _sketchPos(n, w, span) {
    const h = span / 2;
    if (n === 5) return [-h + w / 2, -h + w * 1.5, 0, h - w * 1.5, h - w / 2];
    if (n === 3) return [-h + w / 2, 0, h - w / 2];
    if (n === 7) return [-h + w / 2, -h + w * 1.5, -h + w * 2.5, 0, h - w * 2.5, h - w * 1.5, h - w / 2];
    return this._equalPos(n, w, span);
  }
  _group3Pos(n, w, span) {
    if (n < 4) return this._equalPos(n, w, span);
    const h = span / 2;
    const left = [-h + w / 2, -h + w * 1.5];
    const right = [h - w * 1.5, h - w / 2];
    const inner = n - 4 > 0 ? this._equalPos(n - 4, w, span - 4 * w * 1.5) : [];
    return [...left, ...inner, ...right];
  }
  _strPos(layout, n, w, span) {
    if (layout === 'edge-center') {
      const h = span / 2;
      if (n === 1) return [0];
      if (n === 2) return [-h + w / 2, h - w / 2];
      if (n === 3) return [-h + w / 2, 0, h - w / 2];
      return [-h + w / 2, ...this._equalPos(n - 2, w, span - 2 * w), h - w / 2];
    }
    return this._equalPos(n, w, span);
  }

  _mkBoard(W, H, D, matTop) {
    const T = this.THREE;
    const M = (hex) => new T.MeshStandardMaterial({ color: hex, roughness: 0.9 });
    const mats = [this.MAT.END, this.MAT.END, matTop, M(matTop.color.getHex()), this.MAT.END, this.MAT.END];
    const m = new T.Mesh(new T.BoxGeometry(W, H, D), mats);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  _addPart(mesh, px, py, pz, dx, dy, dz, dist) {
    mesh.position.set(px, py, pz);
    this.paletGroup.add(mesh);
    this.parts.push({
      mesh,
      origin: new this.THREE.Vector3(px, py, pz),
      dir: new this.THREE.Vector3(dx, dy, dz).normalize(),
      dist,
      t: 0
    });
  }

  // ── BUILD PALLET dari STATE object ─────────────────────────
  buildFromState(S) {
    // Clear
    while (this.paletGroup.children.length) this.paletGroup.remove(this.paletGroup.children[0]);
    this.parts.length = 0;

    const {
      palLen, palWid, topH, topW, topN, topGap,
      strType, strH, strW, strN, strLayout,
      midPH, midPN, strH2, strW2, strN2,
      botH, botW, botN, pat, botGapIn,
      dTop, dStr, dBot
    } = S;

    const yBot = botH / 2;
    const strLH = strType === 'block' ? strH : strH2 + midPH;
    const yStr = strType === 'block' ? botH + strH / 2 : botH + strH2 / 2;
    const yMid = botH + strH2 + midPH / 2;
    const yTop = botH + strLH + topH / 2;
    const totalH = botH + strLH + topH;

    this.gnd.position.y = -yTop * 0.5 - 2;
    this.grid.position.y = this.gnd.position.y + 0.1;

    // ── Papan bawah
    const botSpread = dBot === 'x' ? palWid : palLen;
    const botBoardLen = dBot === 'x' ? palLen : palWid;
    let bPos;
    if (pat === 'equal') bPos = this._equalPos(botN, botW, botSpread);
    else if (pat === 'sketch') bPos = this._sketchPos(botN, botW, botSpread);
    else if (pat === '3group') bPos = this._group3Pos(botN, botW, botSpread);
    else bPos = this._customGapPos(botN, botW, botGapIn);

    bPos.forEach((p, i) => {
      const mat = i % 2 === 0 ? this.MAT.BOT_A : this.MAT.BOT_B;
      const m = dBot === 'x'
        ? this._mkBoard(botBoardLen, botH, botW, mat)
        : this._mkBoard(botW, botH, botBoardLen, mat);
      this._addPart(m, dBot === 'x' ? 0 : p, yBot, dBot === 'x' ? p : 0, 0, -1, 0, 22 + i * 2);
    });

    // ── Balok / stringer
    const strSpread = dStr === 'x' ? palLen : palWid;
    const strBoardLen = dStr === 'x' ? palWid : palLen;

    if (strType === 'block') {
      this._strPos(strLayout, strN, strW, strSpread).forEach((p, i) => {
        const dEdge = strN === 1 ? 0 : (i / (strN - 1) - 0.5) * 2;
        const m = dStr === 'x'
          ? this._mkBoard(strBoardLen, strH, strW, this.MAT.STR)
          : this._mkBoard(strW, strH, strBoardLen, this.MAT.STR);
        this._addPart(m, dStr === 'x' ? 0 : p, yStr, dStr === 'x' ? p : 0, 0, 0.05, dEdge, 32);
      });
    } else {
      this._strPos('equal', strN2, strW2, strSpread).forEach((p, i) => {
        const dE = strN2 === 1 ? 0 : (i / (strN2 - 1) - 0.5) * 2;
        const m = dStr === 'x'
          ? this._mkBoard(strBoardLen, strH2, strW2, this.MAT.STR)
          : this._mkBoard(strW2, strH2, strBoardLen, this.MAT.STR);
        this._addPart(m, dStr === 'x' ? 0 : p, yStr, dStr === 'x' ? p : 0, dE, -0.1, 0, 30);
      });
      const midSpread = strBoardLen;
      const midBoardLen = strSpread;
      this._equalPos(midPN, topW, midSpread).forEach((p, i) => {
        const mat = i % 2 === 0 ? this.MAT.MID_A : this.MAT.MID_B;
        const m = dStr === 'x'
          ? this._mkBoard(midBoardLen, midPH, topW, mat)
          : this._mkBoard(topW, midPH, midBoardLen, mat);
        this._addPart(m, 0, yMid, p, 0, 0.2, 0, 18 + i * 1.2);
      });
    }

    // ── Papan atas
    const topSpread = dTop === 'x' ? palWid : palLen;
    const topBoardLen = dTop === 'x' ? palLen : palWid;
    const tPos = this._customGapPos(topN, topW, topGap);
    const tCenter = (tPos[0] + tPos[tPos.length - 1]) / 2;

    tPos.forEach((p, i) => {
      const pos = p - tCenter;
      const mat = i % 2 === 0 ? this.MAT.TOP_A : this.MAT.TOP_B;
      const m = dTop === 'x'
        ? this._mkBoard(topBoardLen, topH, topW, mat)
        : this._mkBoard(topW, topH, topBoardLen, mat);
      this._addPart(m, dTop === 'x' ? 0 : pos, yTop, dTop === 'x' ? pos : 0, 0, 1, 0, 12 + i * 1.4);
    });

    this.paletGroup.position.y = -yTop * 0.5;
    const maxD = Math.max(palLen, palWid) * 1.9;
    this.camera.position.set(maxD, maxD * 0.78, maxD * 1.55);
    this.camera.lookAt(0, 0, 0);
    this.camBase.copy(this.camera.position);
    this.camDist = 1;

    // Simpan STATE lengkap
    const strNv = strType === 'block' ? strN : strN2;
    const strHv = strType === 'block' ? strH : strH2;
    const strWv = strType === 'block' ? strW : strW2;
    this.STATE = {
      ...S, totalH, yBot, yStr, yMid, yTop,
      topBoardLen, topSpread, strNv, strHv, strWv,
      strBoardLen, strSpread, botBoardLen, botSpread
    };
    window.STATE = this.STATE;
    return this.STATE;
  }

  // ── VIEW PRESET ─────────────────────────────────────────────
  setView(v) {
    this.currentView = v;
    const d = Math.max(this.STATE.palLen || 110, this.STATE.palWid || 110) * 1.9;
    const presets = {
      free: [d, d * 0.78, d * 1.55],
      top: [0.01, d * 1.95, 0.1],
      front: [0.01, d * 0.2, d * 1.9],
      side: [d * 1.9, d * 0.2, 0.01],
      iso: [d, d, d],
      bottom: [0.01, -d * 1.95, 0.1]
    };
    const pos = presets[v] || presets.free;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(0, 0, 0);
    this.camBase.copy(this.camera.position);
    this.paletGroup.rotation.set(0, 0, 0);
    this.rotX = this.rotY = this.targetRX = this.targetRY = 0;
  }

  // ── EXPLODE CONTROL ─────────────────────────────────────────
  setExplode(val) { this.targetExplode = Math.max(0, Math.min(1, val)); }

  // ── ROTATE dari TANGAN ──────────────────────────────────────
  rotateByHand(dx, dy) {
    if (this.currentView !== 'free') return;
    this.targetRY += dx * 0.012;
    this.targetRX = Math.max(-0.5, Math.min(0.9, this.targetRX + dy * 0.008));
  }

  // ── ANIMATION LOOP ──────────────────────────────────────────
  _animate() {
    requestAnimationFrame(() => this._animate());
    this._ck += 0.01;

    if (this.currentView === 'free') {
      if (!this.isDrag) { this.velY *= 0.93; this.velX *= 0.93; this.targetRY += this.velY; }
      this.rotY += (this.targetRY - this.rotY) * 0.07;
      this.rotX += (this.targetRX - this.rotX) * 0.07;
      this.paletGroup.rotation.y = this.rotY;
      this.paletGroup.rotation.x = this.rotX;
    }

    this.paletGroup.position.y += (Math.sin(this._ck * 0.35) * 0.025 - this.paletGroup.position.y) * 0.012;

    const tLen = this.camBase.length() * this.camDist;
    this.camera.position.setLength(
      this.camera.position.length() + (tLen - this.camera.position.length()) * 0.06
    );

    this.warm.intensity = 0.55 + Math.sin(this._ck * 0.7) * 0.1;
    this._updateExplode();
    this.renderer.render(this.scene, this.camera);
  }

  _updateExplode() {
    this.explodeT += (this.targetExplode - this.explodeT) * 0.05;
    this.parts.forEach(p => {
      p.t += (this.explodeT - p.t) * 0.07;
      p.mesh.position.copy(p.origin).addScaledVector(p.dir, p.t * p.dist);
    });
    const pct = Math.round(this.explodeT * 100);
    const fill = document.getElementById('expFill');
    const val = document.getElementById('expVal');
    if (fill) fill.style.width = pct + '%';
    if (val) val.textContent = pct + '%';
  }

  // ── PROJECT 3D ke 2D ────────────────────────────────────────
  project(wx, wy, wz) {
    const v = new this.THREE.Vector3(wx, wy, wz).project(this.camera);
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    return { x: (v.x + 1) / 2 * W, y: (-v.y + 1) / 2 * H, z: v.z };
  }
}

window.PaletBuilder = PaletBuilder;