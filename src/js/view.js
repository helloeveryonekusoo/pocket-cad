/* 3D 表示・視点操作・当たり判定。画面座標は CSS ピクセル。 */
const View = (() => {
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const wrap = document.getElementById('stage'), gl = document.getElementById('gl'), ov = document.getElementById('ov'), g = ov.getContext('2d');
  const cam = { q: new Q(), t: new V3(0, 0, 10), s: 4 }, inset = { l: 0, r: 0, t: 0, b: 0 };
  let W = 1, H = 1, dpr = 1, dirty = true, anim = null, lm = null, renderer = null, failed = false;
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  try { renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true, powerPreference: 'low-power' }); } catch (e) { failed = true; }

  const mat = new THREE.MeshStandardMaterial({ color: 0xf25c1f, roughness: .62, metalness: .04, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: .9, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  const hiMat = new THREE.MeshBasicMaterial({ color: 0x1a4dff, transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 0 });
  const edgeMat = new THREE.LineMaterial({ color: 0x111317, linewidth: 1.6 });
  const gridMat = new THREE.LineBasicMaterial({ color: 0xdddddd }), gridMat2 = new THREE.LineBasicMaterial({ color: 0xbbbbbb });
  const body = new THREE.Mesh(new THREE.BufferGeometry(), [mat, capMat]), hi = new THREE.Mesh(new THREE.BufferGeometry(), hiMat);
  let edges = null; const grid = new THREE.Group();
  scene.add(grid, body, hi);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f9c, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.1), fill = new THREE.DirectionalLight(0xffffff, .5); scene.add(key, key.target, fill, fill.target);

  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let C = {};
  function theme() {
    const probe = document.createElement('i'); document.body.append(probe);
    const get = n => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; };
    C = { ink: get('--ink'), mute: get('--mute'), line: get('--line'), acc: get('--acc'), ground: get('--ground'), grid: get('--grid'), grid2: get('--grid2'), warn: get('--warn'), edge: get('--edge') };
    probe.remove(); const c = (m, v) => m.color.set(v.replace(/color\(srgb.*\)/, '#888')); c(gridMat, C.grid); c(gridMat2, C.grid2); c(edgeMat, C.edge); c(hiMat, C.acc); c(capMat, C.mute); inv();
  }

  /* ---------- 座標変換 ---------- */
  const ax = () => ({ r: new V3(1, 0, 0).applyQuaternion(cam.q), u: new V3(0, 1, 0).applyQuaternion(cam.q), b: new V3(0, 0, 1).applyQuaternion(cam.q) });
  const mid = () => [(inset.l + W - inset.r) / 2, (inset.t + H - inset.b) / 2];
  let A = ax(), Mx = mid();
  const scr = p => { const x = p[0] - cam.t.x, y = p[1] - cam.t.y, z = p[2] - cam.t.z; return [Mx[0] + (x * A.r.x + y * A.r.y + z * A.r.z) * cam.s, Mx[1] - (x * A.u.x + y * A.u.y + z * A.u.z) * cam.s, x * A.b.x + y * A.b.y + z * A.b.z]; };
  const ray = (x, y) => { const a = (x - Mx[0]) / cam.s, b = -(y - Mx[1]) / cam.s, p = cam.t.clone().addScaledVector(A.r, a).addScaledVector(A.u, b); return { o: [p.x, p.y, p.z], d: [-A.b.x, -A.b.y, -A.b.z] }; };
  const onPlane = (x, y, pl) => { const r = ray(x, y), dn = Kernel.v.dot(r.d, pl.n); if (Math.abs(dn) < 1e-4) return null; const t = Kernel.v.dot(Kernel.v.sub(pl.o, r.o), pl.n) / dn, q = Kernel.toLocal(pl, Kernel.v.mad(r.o, r.d, t)); return [q[0], q[1]]; };

  function resize() {
    const b = wrap.getBoundingClientRect(); W = Math.max(1, b.width); H = Math.max(1, b.height); dpr = Math.min(3, devicePixelRatio || 1);
    ov.width = W * dpr; ov.height = H * dpr; if (renderer) { renderer.setPixelRatio(Math.min(2, dpr)); renderer.setSize(W, H, false); edgeMat.resolution.set(W, H); } inv();
  }
  const inv = () => { dirty = true; };
  let painter = () => {};
  function frame(now) {
    requestAnimationFrame(frame);
    if (anim) { const k = Math.min(1, (now - anim.t0) / anim.ms), e = 1 - (1 - k) ** 3; cam.q.slerpQuaternions(anim.q0, anim.q1, e); cam.t.lerpVectors(anim.p0, anim.p1, e); cam.s = anim.s0 * (anim.s1 / anim.s0) ** e; if (k >= 1) anim = null; dirty = true; }
    if (!dirty) return; dirty = false; A = ax(); Mx = mid();
    if (renderer) {
      const D = 4000; camera.left = -Mx[0] / cam.s; camera.right = (W - Mx[0]) / cam.s; camera.top = Mx[1] / cam.s; camera.bottom = -(H - Mx[1]) / cam.s; camera.near = 0; camera.far = 2 * D;
      camera.quaternion.copy(cam.q); camera.position.copy(cam.t).addScaledVector(A.b, D); camera.updateProjectionMatrix();
      key.position.copy(cam.t).addScaledVector(A.b, 100).addScaledVector(A.u, 90).addScaledVector(A.r, -55); key.target.position.copy(cam.t);
      fill.position.copy(cam.t).addScaledVector(A.b, 40).addScaledVector(A.r, 100); fill.target.position.copy(cam.t); renderer.render(scene, camera);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (failed) { g.fillStyle = C.ink; g.font = '16px sans-serif'; g.fillText('この端末では 3D 表示（WebGL）を使えません', 20, 100); }
    painter(g, C); drawCube();
  }

  /* ---------- 形状 ---------- */
  function setBody(m, o = {}) {
    lm = m; body.geometry.dispose(); if (edges) { scene.remove(edges); edges.geometry.dispose(); edges = null; }
    const geo = new THREE.BufferGeometry(); body.geometry = geo; if (!m) { inv(); return; }
    const { nt, T, P, N, lab, area } = m, pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9), at = new Map(), cap = m.labels.indexOf('cap/section');
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) { const v = T[t * 3 + k]; at.has(v) ? at.get(v).push(t) : at.set(v, [t]); }
    const ord = [...Array(nt).keys()]; if (cap >= 0) ord.sort((a, b) => (lab[a] === cap) - (lab[b] === cap));
    let nc = 0; ord.forEach((t, i) => {
      if (lab[t] === cap) nc++;
      for (let k = 0; k < 3; k++) {
        const v = T[t * 3 + k]; let x = 0, y = 0, z = 0;
        for (const o of at.get(v)) if (lab[o] === lab[t] && N[o * 3] * N[t * 3] + N[o * 3 + 1] * N[t * 3 + 1] + N[o * 3 + 2] * N[t * 3 + 2] > .75) { const w = area[o] + 1e-9; x += N[o * 3] * w; y += N[o * 3 + 1] * w; z += N[o * 3 + 2] * w; }
        const l = Math.hypot(x, y, z) || 1, j = i * 9 + k * 3; pos[j] = P[v * 3]; pos[j + 1] = P[v * 3 + 1]; pos[j + 2] = P[v * 3 + 2]; nor[j] = x / l; nor[j + 1] = y / l; nor[j + 2] = z / l;
      }
    });
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.addGroup(0, (nt - nc) * 3, 0); geo.addGroup((nt - nc) * 3, nc * 3, 1);
    if (m.hard.length) { const e = new Float32Array(m.hard.length * 6); m.hard.forEach(([a, b], i) => { for (let k = 0; k < 3; k++) { e[i * 6 + k] = P[a * 3 + k]; e[i * 6 + 3 + k] = P[b * 3 + k]; } }); const lg = new THREE.LineSegmentsGeometry(); lg.setPositions(e); edges = new THREE.LineSegments2(lg, edgeMat); edges.frustumCulled = false; scene.add(edges); }
    inv();
  }
  function look(style) { // 'shade' | 'ghost' | 'wire'
    const ghost = style !== 'shade'; mat.transparent = ghost; mat.opacity = style === 'wire' ? .04 : ghost ? .3 : 1; mat.depthWrite = !ghost; mat.needsUpdate = true; inv();
  }
  function setColor(c) { mat.color.set(c); inv(); }
  function setHi(tris) {
    hi.geometry.dispose(); const geo = new THREE.BufferGeometry(); hi.geometry = geo;
    if (tris && tris.length && lm) { const p = new Float32Array(tris.length * 9); tris.forEach((t, i) => { for (let k = 0; k < 9; k++) p[i * 9 + k] = lm.P[lm.T[t * 3 + (k / 3 | 0)] * 3 + k % 3]; }); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); } hi.visible = !!(tris && tris.length); inv();
  }
  function setGrid(on, size = 100) {
    grid.clear(); if (on) {
      const st = size > 400 ? 50 : 10, n = Math.ceil(size / st), a = [], b = [];
      for (let i = -n; i <= n; i++) (i % 5 ? a : b).push(i * st, -n * st, 0, i * st, n * st, 0, -n * st, i * st, 0, n * st, i * st, 0);
      for (const [p, m] of [[a, gridMat], [b, gridMat2]]) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); grid.add(new THREE.LineSegments(geo, m)); }
      grid.position.z = -.02;
    } inv();
  }

  /* ---------- 当たり判定 ---------- */
  function pickFace(x, y, m = lm) { if (!m) return null; const r = ray(x, y), o = Kernel.v.mad(r.o, r.d, -4000); let best = 1e18, t = -1; Kernel.rayHits(m, o, r.d, (s, i, det) => { if (det > 0 && s < best) { best = s; t = i; } }); return t < 0 ? null : { tri: t, label: m.lab[t], p: Kernel.v.mad(o, r.d, best) }; }
  function pickEdge(x, y, tol = 14, m = lm) {
    if (!m) return null; const c = [];
    for (const ch of m.chains) { let b = null; let p = scr(m.pos(ch.vs[0])); for (let i = 1; i < ch.vs.length; i++) { const q = scr(m.pos(ch.vs[i])), ex = q[0] - p[0], ey = q[1] - p[1], l = ex * ex + ey * ey, t = l ? Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / l)) : 0, d = Math.hypot(p[0] + ex * t - x, p[1] + ey * t - y); if (d < tol && (!b || d < b.d)) b = { d, ch, w: Kernel.v.add(m.pos(ch.vs[i - 1]), Kernel.v.mul(Kernel.v.sub(m.pos(ch.vs[i]), m.pos(ch.vs[i - 1])), t)) }; p = q; } if (b) c.push(b); }
    c.sort((a, b) => a.d - b.d); const B = [A.b.x, A.b.y, A.b.z];
    for (const e of c) { let hid = false; Kernel.rayHits(m, Kernel.v.mad(e.w, B, Math.max(.05, 1.5 / cam.s)), B, s => { if (s > 0) hid = true; }); if (!hid) return e; }
    return null;
  }

  /* ---------- 視点 ---------- */
  function go(q, t, s, ms = 320) { if (reduce.matches) ms = 1; anim = { q0: cam.q.clone(), q1: q || cam.q.clone(), p0: cam.t.clone(), p1: t || cam.t.clone(), s0: cam.s, s1: s || cam.s, t0: performance.now(), ms }; inv(); }
  const frameQ = (u, v, n) => new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3(...u), new V3(...v), new V3(...n)));
  const isoQ = () => { const b = Kernel.v.norm([-.62, -1, .72]), u = Kernel.v.norm(Kernel.v.cross([0, 0, 1], b)); return frameQ(u, Kernel.v.cross(b, u), b); };
  function fit(q, pts, ms) {
    q = q || (anim ? anim.q1 : cam.q).clone(); if (!pts || !pts.length) { pts = []; if (lm) for (let i = 0; i < lm.P.length; i += 3) pts.push([lm.P[i], lm.P[i + 1], lm.P[i + 2]]); if (!pts.length) pts = [[-40, -40, 0], [40, 40, 0], [-40, 40, 0], [40, -40, 40]]; }
    const r = new V3(1, 0, 0).applyQuaternion(q), u = new V3(0, 1, 0).applyQuaternion(q), b = new V3(0, 0, 1).applyQuaternion(q), lo = [1e9, 1e9, 1e9], up = [-1e9, -1e9, -1e9];
    for (const p of pts) [r, u, b].forEach((e, i) => { const d = p[0] * e.x + p[1] * e.y + p[2] * e.z; lo[i] = Math.min(lo[i], d); up[i] = Math.max(up[i], d); });
    const m = [0, 1, 2].map(i => (lo[i] + up[i]) / 2), t = new V3().addScaledVector(r, m[0]).addScaledVector(u, m[1]).addScaledVector(b, m[2]);
    const w = Math.max(60, W - inset.l - inset.r - 56), h = Math.max(60, H - inset.t - inset.b - 56); go(q, t, Math.min(60, w / Math.max(4, up[0] - lo[0]), h / Math.max(4, up[1] - lo[1])), ms);
  }
  function orbit(dx, dy) { anim = null; cam.q.premultiply(new Q().setFromAxisAngle(new V3(0, 0, 1), -dx * .0095)); const k = new Q().setFromAxisAngle(new V3(1, 0, 0), -dy * .0095), q = cam.q.clone().multiply(k), up = new V3(0, 1, 0).applyQuaternion(q); if (up.z > -.02 || up.z > new V3(0, 1, 0).applyQuaternion(cam.q).z) cam.q.copy(q); inv(); }
  function pan(dx, dy) { anim = null; A = ax(); cam.t.addScaledVector(A.r, -dx / cam.s).addScaledVector(A.u, dy / cam.s); inv(); }
  function zoom(k, x, y) { anim = null; const s = Math.max(.15, Math.min(400, cam.s * k)); k = s / cam.s; A = ax(); Mx = mid(); const a = (x - Mx[0]) / cam.s, b = -(y - Mx[1]) / cam.s; cam.t.addScaledVector(A.r, a * (1 - 1 / k)).addScaledVector(A.u, b * (1 - 1 / k)); cam.s = s; inv(); }

  /* ---------- ビューキューブ ---------- */
  const FACES = [['上', [0, 0, 1]], ['下', [0, 0, -1]], ['前', [0, -1, 0]], ['後', [0, 1, 0]], ['右', [1, 0, 0]], ['左', [-1, 0, 0]]]; let cubeHit = [];
  function drawCube() {
    const R = 21, cx = W - 46, cy = inset.t + 48; cubeHit = []; const pr = p => [cx + (p[0] * A.r.x + p[1] * A.r.y + p[2] * A.r.z) * R, cy - (p[0] * A.u.x + p[1] * A.u.y + p[2] * A.u.z) * R];
    g.lineJoin = 'round';
    for (const [name, n] of FACES) {
      const z = n[0] * A.b.x + n[1] * A.b.y + n[2] * A.b.z; if (z < .02) continue; const b = Kernel.basis(n, 0), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => pr(Kernel.v.mad(n, b.u, i, b.v, j)));
      g.beginPath(); q.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fillStyle = C.ground; g.fill(); g.globalAlpha = .06 + .16 * (1 - z); g.fillStyle = C.ink; g.fill(); g.globalAlpha = 1; g.strokeStyle = C.ink; g.lineWidth = 1.3; g.stroke();
      const o = pr(n), e = pr(Kernel.v.add(n, b.u)), f = pr(Kernel.v.add(n, b.v)); g.save(); g.setTransform(dpr * (e[0] - o[0]) / R, dpr * (e[1] - o[1]) / R, -dpr * (f[0] - o[0]) / R, -dpr * (f[1] - o[1]) / R, dpr * o[0], dpr * o[1]); g.fillStyle = C.ink; g.font = '700 20px "BIZ UDPGothic",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 0, 1); g.restore(); cubeHit.push({ q, n });
    }
  }
  function cubeAt(x, y) { for (const { q, n } of cubeHit) { let s = 0, ok = true; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (s && c * s < 0) ok = false; s = s || Math.sign(c); } if (ok) return n; } return null; }

  new ResizeObserver(resize).observe(wrap);
  return { ov, cam, inset, inv, theme, resize, start: () => { theme(); resize(); cam.q.copy(isoQ()); requestAnimationFrame(frame); }, setPainter: f => { painter = f; }, setBody, look, setColor, setHi, setGrid, scr, ray, onPlane, pickFace, pickEdge, go, fit, frameQ, isoQ, orbit, pan, zoom, cubeAt, get lm() { return lm; }, get size() { return [W, H]; }, get back() { return [A.b.x, A.b.y, A.b.z]; }, get noGL() { return failed; }, snapshot: w => { if (!renderer || failed) return null; dirty = true; A = ax(); renderer.render(scene, camera); const c = document.createElement('canvas'), k = Math.min(W, H); c.width = c.height = w; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, w); const m = mid(), r = gl.width / W; x.drawImage(gl, (m[0] - k * .5) * r, (m[1] - k * .5) * r, k * r, k * r, 0, 0, w, w); return c.toDataURL('image/jpeg', .7); } };
})();
