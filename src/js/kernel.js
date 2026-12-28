/* 形状エンジン: 履歴（フィーチャー列）→ ソリッド。面・エッジには履歴由来の名前（ラベル）を付け、
   寸法を変えても丸みやスケッチ面が同じ場所へ追従するようにしている。単位は mm。 */
const Kernel = (() => {
  let M = null;
  const pool = new Set();                 // WASM 側に確保したオブジェクト
  const track = o => (pool.add(o), o);
  const reg = new Map();                  // originalID → ラベル関数
  let cache = {};                         // 分割数ごとの再計算キャッシュ

  /* ---------- ベクトル ---------- */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mad = (p, ...r) => { let o = p; for (let i = 0; i < r.length; i += 2) o = add(o, mul(r[i], r[i + 1])); return o; };
  const DEG = Math.PI / 180;

  /* ---------- 平面 ---------- */
  const DATUM = { XY: [0, 0, 1], XZ: [0, -1, 0], YZ: [1, 0, 0] };
  const clean = n => norm(n.map(x => Math.abs(x) < 1e-5 ? 0 : Math.abs(Math.abs(x) - 1) < 1e-5 ? Math.sign(x) : x));
  function basis(n, d) {
    n = clean(n);
    const v = Math.abs(n[2]) > .9 ? norm(sub([0, 1, 0], mul(n, n[1]))) : norm(sub([0, 0, 1], mul(n, n[2])));
    return { n, v, u: cross(v, n), o: mul(n, d) };
  }
  function planeOf(ref, lm, warn) {
    const off = ref.off || 0;
    if (ref.t === 'datum') return basis(DATUM[ref.p], off);
    let n = ref.n, d = ref.d, hit = null;
    if (lm) {
      const li = lm.labels.indexOf(ref.label);
      const best = { a: 0 };
      for (let t = 0; li >= 0 && t < lm.nt; t++) {
        if (lm.lab[t] !== li) continue;
        const tn = lm.nrm(t), same = dot(tn, ref.n) > .999, dd = dot(lm.pos(lm.T[t * 3]), tn);
        const score = (same ? 1e9 : 0) + lm.area[t] - Math.abs(dd - ref.d);
        if (!hit || score > best.a) { best.a = score; hit = { n: tn, d: dd }; }
      }
      if (!hit && warn) warn('参照していた面が見つからないため、元の位置を使っています');
    }
    if (hit) { n = clean(hit.n); d = Math.round(hit.d * 1e4) / 1e4; }
    return basis(n, d + off);
  }
  const toWorld = (pl, x, y, z = 0) => mad(pl.o, pl.u, x, pl.v, y, pl.n, z);
  const toLocal = (pl, p) => { const q = sub(p, pl.o); return [dot(q, pl.u), dot(q, pl.v), dot(q, pl.n)]; };
  const mat = (x, y, z, o) => [...x, 0, ...y, 0, ...z, 0, ...o, 1];

  /* ---------- スケッチ → 輪郭 ---------- */
  const rot2 = (x, y, a) => { const c = Math.cos(a * DEG), s = Math.sin(a * DEG); return [x * c - y * s, x * s + y * c]; };
  function arcPts(a, b, bulge, segs) {
    const th = 4 * Math.atan(bulge), ch = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (Math.abs(th) < 1e-6 || ch < 1e-9) return [a, b];
    const r = ch / 2 / Math.sin(th / 2), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, h = r * Math.cos(th / 2);
    const cx = mx - (b[1] - a[1]) / ch * h, cy = my + (b[0] - a[0]) / ch * h;
    const n = Math.max(3, Math.ceil(Math.abs(th) / (2 * Math.PI) * segs)), a0 = Math.atan2(a[1] - cy, a[0] - cx), out = [a];
    for (let i = 1; i < n; i++) { const t = a0 + th * i / n; out.push([cx + Math.abs(r) * Math.cos(t), cy + Math.abs(r) * Math.sin(t)]); }
    out.push(b); return out;
  }
  function polyParts(p, b, r, closed, segs) {
    const n = p.length, parts = [], inn = [], out = [], cor = [];
    for (let i = 0; i < n; i++) {
      inn[i] = out[i] = p[i];
      const R = r && r[i] || 0; if (!(R > 0) || (!closed && (i === 0 || i === n - 1))) continue;
      const h = (i - 1 + n) % n, j = (i + 1) % n; if ((b && b[h]) || (b && b[i])) continue;
      const e1 = [p[h][0] - p[i][0], p[h][1] - p[i][1]], e2 = [p[j][0] - p[i][0], p[j][1] - p[i][1]];
      const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2); if (l1 < 1e-9 || l2 < 1e-9) continue;
      const c = (e1[0] * e2[0] + e1[1] * e2[1]) / l1 / l2, phi = Math.acos(Math.max(-1, Math.min(1, c)));
      if (phi > Math.PI - 1e-3 || phi < 1e-3) continue;
      const t = Math.min(R / Math.tan(phi / 2), l1 / 2, l2 / 2);
      inn[i] = [p[i][0] + e1[0] / l1 * t, p[i][1] + e1[1] / l1 * t]; out[i] = [p[i][0] + e2[0] / l2 * t, p[i][1] + e2[1] / l2 * t];
      const turn = e1[0] * e2[1] - e1[1] * e2[0] < 0 ? 1 : -1;
      cor[i] = turn * Math.tan((Math.PI - phi) / 4);
    }
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n;
      if (Math.hypot(out[i][0] - inn[j][0], out[i][1] - inn[j][1]) > 1e-7) parts.push({ id: 's' + i, pts: b && b[i] ? arcPts(out[i], inn[j], b[i], segs) : [out[i], inn[j]] });
      if (cor[j]) parts.push({ id: 'c' + j, pts: arcPts(inn[j], out[j], cor[j], segs) });
    }
    return parts;
  }
  function entVerts(e) {
    if (e.t === 'line') return e.p;
    let v = [];
    if (e.t === 'rect') { const w = e.w / 2, h = e.h / 2; v = [[-w, -h], [w, -h], [w, h], [-w, h]]; }
    if (e.t === 'slot') { const l = e.l / 2, w = e.w / 2; v = [[-l, -w], [l, -w], [l, w], [-l, w]]; }
    if (e.t === 'ngon') { const R = e.d / 2 / Math.cos(Math.PI / e.n); for (let i = 0; i < e.n; i++) { const a = -Math.PI / 2 - Math.PI / e.n + 2 * Math.PI * i / e.n; v.push([R * Math.cos(a), R * Math.sin(a)]); } }
    return v.map(q => { const s = rot2(q[0], q[1], e.a || 0); return [s[0] + e.x, s[1] + e.y]; });
  }
  /* ---------- 平歯車（インボリュート歯形） ----------
     e: m モジュール, z 歯数, pa 圧力角, xs 転位係数, bl バックラッシュ（同じ値の相手と組んだときの合計）, bore 軸穴径
     歯元は、先端を丸めたラック工具で創成したときの形（歯数が少ないと切り下げも入る） */
  const inva = a => Math.tan(a) - a;
  function gearDims(e) {
    const m = e.m, z = e.z, al = e.pa * DEG, r = m * z / 2, rb = r * Math.cos(al), psi = (Math.PI / 2 + 2 * e.xs * Math.tan(al)) / z - e.bl / (4 * r);
    const th = R => psi + inva(al) - inva(Math.acos(Math.min(1, rb / R)));          // 半径 R での歯厚の半角
    let ra = r + m * (1 + e.xs); if (ra * th(ra) < .06 * m) { let lo = Math.max(rb, r - m), hi = ra; for (let i = 0; i < 50; i++) { const c = (lo + hi) / 2; c * th(c) < .06 * m ? hi = c : lo = c; } ra = lo; }   // 歯先がとがる手前で止める
    return { r, rb, ra, rf: r - m * (1.25 - e.xs), th, al, psi };
  }
  function gearHalf(e, segs) {   // 歯みぞの中心から歯先までの半分。[半径, 角度] の列
    const { r, rb, ra, th, al, psi } = gearDims(e), m = e.m, half = Math.PI / e.z, hf = m * (1.25 - e.xs), w = r * (half - psi), n = Math.max(5, Math.round(segs / 10));
    const rho = Math.max(1e-3 * m, Math.min(.38 * m, .98 * (w - hf * Math.tan(al)) / (1 / Math.cos(al) - Math.tan(al)))), hc = hf - rho, xc = Math.max(0, w - hc * Math.tan(al) - rho / Math.cos(al));
    const tro = u => { const l = Math.hypot(u, hc) || 1e-9, x = u + rho * u / l, y = r - hc - rho * hc / l; return [Math.hypot(x, y), Math.atan2(x, y) - (u - xc) / r]; };
    let end = Math.max(0, hc / Math.tan(al)), cut = hc / Math.sin(al) + rho > r * Math.sin(al);
    if (cut) { let lo = 0, hi = end; for (let i = 0; i < 60; i++) { const c = (lo + hi) / 2, q = tro(c); q[0] < rb || q[1] > half - th(q[0]) ? lo = c : hi = c; } end = hi; }
    const lim = q => [q[0], Math.max(0, Math.min(half * .97, q[1]))], root = [], fl = []; for (let i = 0; i <= n; i++) root.push(lim(tro(end * Math.pow(i / n, 1.5))));
    const Rs = Math.min(ra * .999, Math.max(rb, root[n][0])), t0 = Math.sqrt(Math.max(0, Rs * Rs / rb / rb - 1)), t1 = Math.sqrt(ra * ra / rb / rb - 1);
    for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n, R = rb * Math.sqrt(1 + t * t); fl.push(lim([R, half - th(R)])); } fl[0] = root[n]; return { root, fl, half };
  }
  const gears = new Map();
  function gearParts(e, segs) {
    const key = JSON.stringify([e.x, e.y, e.a, e.m, e.z, e.pa, e.xs, e.bl, e.bore, segs]); if (gears.has(key)) return gears.get(key);
    const { root, fl, half } = gearHalf(e, segs), parts = [], P = (R, a) => { const t = a + (e.a || 0) * DEG; return [e.x + R * Math.cos(t), e.y + R * Math.sin(t)]; };
    for (let i = 0; i < e.z; i++) {                // 歯 0 の中心が +X を向く
      const c = 2 * half * i - half, run = (l, s) => l.map(q => P(q[0], c + s * q[1])), rr = run(root, -1).reverse().concat(run(root, 1)), ra = fl[fl.length - 1];
      const tip = []; for (let k = 0; k <= 2; k++) tip.push(P(ra[0], c + ra[1] + (2 * half - 2 * ra[1]) * k / 2));
      parts.push({ id: 'r' + i, pts: rr }, { id: 'a' + i, pts: run(fl, 1) }, { id: 't' + i, pts: tip }, { id: 'b' + i, pts: fl.slice().reverse().map(q => P(q[0], c + 2 * half - q[1])) });
    }
    if (e.bore > 0) { const pts = []; for (let i = 0; i <= segs; i++) pts.push(P(e.bore / 2, 2 * Math.PI * (i % segs) / segs)); parts.push({ id: 'bore', pts, loop: 1 }); }
    if (gears.size > 40) gears.clear(); gears.set(key, parts); return parts;
  }
  /** かみ合う 2 枚の中心距離（転位も考慮） */
  function gearDist(a, b) {
    const al = a.pa * DEG, s = a.z + b.z, v = inva(al) + 2 * (a.xs + b.xs) * Math.tan(al) / s; let lo = 0, hi = 1.4; for (let i = 0; i < 60; i++) { const c = (lo + hi) / 2; inva(c) < v ? lo = c : hi = c; }
    return a.m * s / 2 * Math.cos(al) / Math.cos(lo);
  }
  function tess(e, segs = 72) {
    if (e.t === 'gear') return { closed: true, parts: gearParts(e, segs) };
    if (e.t === 'circ') { const pts = []; for (let i = 0; i < segs; i++) { const a = 2 * Math.PI * i / segs; pts.push([e.x + e.d / 2 * Math.cos(a), e.y + e.d / 2 * Math.sin(a)]); } pts.push(pts[0]); return { closed: true, parts: [{ id: 's0', pts }] }; }
    const v = entVerts(e);
    if (e.t === 'line') return { closed: !!e.closed, parts: polyParts(v, e.b, e.r, e.closed, segs) };
    return { closed: true, parts: polyParts(v, e.t === 'slot' ? [0, 1, 0, 1] : null, e.r ? v.map(() => e.r) : null, true, segs) };
  }
  function profile(sk, segs) {
    const loops = [], parts = []; let open = [];
    for (const e of sk.ents) {
      const t = tess(e, segs), pts = [];
      for (const p of t.parts) if (p.loop) { parts.push({ id: e.id + '.' + p.id, pts: p.pts }); loops.push(p.pts.slice()); } else { parts.push({ id: e.id + '.' + p.id, pts: p.pts }); for (const q of p.pts) { const l = pts[pts.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-7) pts.push(q); } }
      if (pts.length < 2) continue;
      if (t.closed) loops.push(pts); else open.push(pts);
    }
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2e-3;
    for (let go = true; go;) {                 // 端点が重なる線どうしをつなぐ
      go = false;
      outer: for (let i = 0; i < open.length; i++) for (let j = 0; j < open.length; j++) {
        if (i === j) continue; const a = open[i], b = open[j], e = a[a.length - 1];
        const m = near(e, b[0]) ? b : near(e, b[b.length - 1]) ? b.slice().reverse() : null;
        if (m) { open[i] = a.concat(m.slice(1)); open.splice(j, 1); go = true; break outer; }
        if (near(a[0], b[0])) { open[i] = a.slice().reverse().concat(b.slice(1)); open.splice(j, 1); go = true; break outer; }
      }
    }
    const still = [];
    for (const o of open) (o.length > 2 && near(o[0], o[o.length - 1]) ? loops : still).push(o);
    for (const l of loops) if (near(l[0], l[l.length - 1])) l.pop();
    return { loops: loops.filter(l => l.length > 2), parts, open: still.length };
  }
  function section(sk, segs, map) {
    const pr = profile(sk, segs);
    if (!pr.loops.length) throw Error(sk.ents.length ? '輪郭が閉じていません' : 'スケッチが空です');
    const f = map || (q => q);
    for (const e of sk.ents) if (e.t === 'gear' && e.bore / 2 >= gearDims(e).rf - .1) throw Error('歯車の軸穴が大きすぎます。歯の根元より小さくしてください');
    const cs = track(new M.CrossSection(pr.loops.map(l => l.map(f)), 'EvenOdd'));
    if (cs.isEmpty() || cs.area() < 1e-9) throw Error('輪郭の面積がありません');
    return { cs, parts: pr.parts.map(p => ({ id: p.id, pts: p.pts.map(f) })) };
  }
  function closest(parts, x, y, nx, ny) {
    let best = 1e18, id = '?', dist = 0; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    for (const p of parts) {
      const B = p.box || (p.box = p.pts.reduce((o, q) => [Math.min(o[0], q[0]), Math.min(o[1], q[1]), Math.max(o[2], q[0]), Math.max(o[3], q[1])], [1e18, 1e18, -1e18, -1e18]));
      if (Math.hypot(Math.max(0, B[0] - x, x - B[2]), Math.max(0, B[1] - y, y - B[3])) >= best) continue;   // 遠い部分は調べない
      for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], b = p.pts[i], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey); if (l < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l / l));
      const d = Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y), al = Math.abs((ey * nx - ex * ny) / l);
      const s = d + (al > .95 ? 0 : 1e6 * (1 - al)); if (s < best) { best = s; id = p.id; dist = d; }
      }
    }
    return { id, d: dist };
  }

  /* ---------- 工具形状（フィーチャー単体のソリッド） ---------- */
  function own(man, fn) { const o = track(track(man).asOriginal()); reg.set(o.originalID(), fn); return o; }

  function extrudeTool(f, pl, segs, size) {
    const { cs, parts } = section(f.sk, segs), cut = f.op === 'cut', eps = cut ? .005 : 0;
    const thru = f.ext === 'thru' || f.ext === 'thru2', far = size * 2 + 10;
    const H = thru ? far : +f.depth; if (!(H > 0)) throw Error('深さは 0 より大きくしてください');
    let z0 = 0, z1 = H;
    if (f.ext === 'sym') { z0 = -H / 2; z1 = H / 2; } else if (f.ext === 'thru2') { z0 = -far; z1 = far; }
    const start = (f.ext === 'one' || f.ext === 'thru') ? z0 - eps : z0;
    let shape = cs, thick = 0;
    if (f.thin) {
      thick = +f.thick; const inner = track(cs.offset(-thick, 'Miter', 4));
      if (inner.isEmpty()) throw Error('肉厚が大きすぎます');
      shape = track(cs.subtract(inner));
    }
    let man = track(M.Manifold.extrude(shape, z1 - start));
    if (f.taper && !f.thin) {
      const off = new Map(), key = (x, y) => x.toFixed(5) + ',' + y.toFixed(5), dl = -(z1 - z0) * Math.tan(f.taper * DEG);
      for (const l of cs.toPolygons()) {
        const n = l.length, nn = l.map((p, i) => { const q = l[(i + 1) % n], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey) || 1; return [ey / L, -ex / L]; });
        const m = l.map((p, i) => { const a = nn[(i - 1 + n) % n], b = nn[i], k = dl / Math.max(.05, 1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]; });
        l.forEach((p, i) => { const j = (i + 1) % n; if ((l[j][0] - p[0]) * (m[j][0] - m[i][0]) + (l[j][1] - p[1]) * (m[j][1] - m[i][1]) <= 0) throw Error('勾配が大きすぎます'); off.set(key(...p), m[i]); });
      }
      man = track(man.warp(v => { if (v[2] > (z1 - start) / 2) { const o = off.get(key(v[0], v[1])); if (o) { v[0] = o[0]; v[1] = o[1]; } } }));
    }
    let floorZ = null;
    if (f.thin && +f.floor > 0 && f.op !== 'cut') { floorZ = Math.min(+f.floor, z1 - z0); man = track(man.add(track(M.Manifold.extrude(cs, floorZ)))); }
    man = track(man.translate([0, 0, start]));
    const s = f.rev ? -1 : 1; if (f.rev) man = track(man.mirror([0, 0, 1]));
    man = track(man.transform(mat(pl.u, pl.v, pl.n, pl.o)));
    const fn = (c, n) => {
      const q = toLocal(pl, c), z = q[2] * s, nz = dot(n, pl.n);
      if (Math.abs(nz) > .999) return `${f.id}/${floorZ !== null && Math.abs(z - floorZ) < 1e-3 ? 'floor' : Math.abs(z - z0) < Math.abs(z - z1) ? 'bot' : 'top'}`;
      const k = closest(parts, q[0], q[1], dot(n, pl.u), dot(n, pl.v));
      return `${f.id}/side/${k.id}${f.thin && k.d > thick / 2 ? 'i' : ''}`;
    };
    return [{ man: own(man, fn), fn }];
  }

  function spin(X, Y, Z, O, cs, parts, segs, ang, a0, tag) {
    let man = track(cs.revolve(segs, ang)); if (a0) man = track(man.rotate([0, 0, a0]));
    man = track(man.transform(mat(X, Y, Z, O)));
    const fn = (c, n) => {
      const q = sub(c, O), x = dot(q, X), y = dot(q, Y), z = dot(q, Z), r = Math.hypot(x, y) || 1e-9, cx = x / r, cy = y / r, nx = dot(n, X), ny = dot(n, Y);
      if (ang < 360 && Math.abs(ny * cx - nx * cy) > .9) { let t = Math.atan2(y, x) / DEG - a0; t = ((t + 1) % 360 + 360) % 360 - 1; return `${tag}/cap${t < ang / 2 ? 0 : 1}`; }
      return `${tag}/rev/${closest(parts, r, z, nx * cx + ny * cy, dot(n, Z)).id}`;
    };
    return { man: own(man, fn), fn };
  }
  function revolveTool(f, pl, segs) {
    const h = f.axis === 'h', off = +f.off || 0, pr = profile(f.sk, segs);
    let lo = 1e18, hi = -1e18; for (const l of pr.loops) for (const q of l) { const r = (h ? q[1] : q[0]) - off; lo = Math.min(lo, r); hi = Math.max(hi, r); }
    if (lo < -1e-6 && hi > 1e-6) throw Error('輪郭が回転軸をまたいでいます。軸の片側だけに描いてください');
    const s = hi > 1e-6 ? 1 : -1, map = q => h ? [Math.max(0, s * (q[1] - off)), q[0]] : [Math.max(0, s * (q[0] - off)), q[1]];
    const { cs, parts } = section(f.sk, segs, map);
    const X = mul(h ? pl.v : pl.u, s), Z = h ? pl.u : pl.v, O = mad(pl.o, h ? pl.v : pl.u, off), a = Math.min(360, Math.abs(+f.angle) || 360);
    return [spin(X, cross(Z, X), Z, O, cs, parts, segs, a, a >= 360 ? 0 : f.sym ? -a / 2 : f.rev ? -a : 0, f.id)];
  }
  function holeTool(f, pl, segs, size) {
    const R = f.d / 2, D = f.thru ? size * 2 + 10 : +f.depth, e = .01, out = [];
    if (!(R > 0) || !(D > 0)) throw Error('穴の寸法を確認してください');
    if (!f.pos.length) throw Error('面をタップして穴の位置を決めてください');
    const p = [[0, e]], id = [];
    const to = (x, y, n) => { p.push([x, y]); id.push(n); };
    if (f.kind === 'cb') { if (f.cd <= f.d) throw Error('ザグリ径は穴径より大きくしてください'); to(f.cd / 2, e, 'open'); to(f.cd / 2, -f.ch, 'cbore'); to(R, -f.ch, 'seat'); }
    else if (f.kind === 'cs') { if (f.cd <= f.d) throw Error('皿径は穴径より大きくしてください'); to(f.cd / 2 + e, e, 'open'); to(R, -(f.cd / 2 - R), 'sink'); }
    else to(R, e, 'open');
    to(R, -D, 'wall'); to(0, -D - (f.tip && !f.thru ? R / Math.tan(59 * DEG) : 0), 'end');
    const parts = id.map((n, i) => ({ id: n, pts: [p[i], p[i + 1]] })), cs = track(new M.CrossSection([p], 'EvenOdd'));
    for (const q of f.pos) out.push(spin(pl.u, pl.v, pl.n, toWorld(pl, q.x, q.y), cs, parts, segs, 360, 0, f.id + '/' + q.id));
    return out;
  }

  /* ---------- ラベル付きメッシュ ---------- */
  function labelMesh(man, segs = 72) {
    const me = man.getMesh(), np = me.numProp, V = me.vertProperties, T0 = me.triVerts, nt = T0.length / 3, nv = V.length / np;
    const root = new Uint32Array(nv); for (let i = 0; i < nv; i++) root[i] = i;
    const mf = me.mergeFromVert, mt = me.mergeToVert; if (mf) for (let i = 0; i < mf.length; i++) root[mf[i]] = mt[i];
    const T = new Uint32Array(T0.length); for (let i = 0; i < T.length; i++) T[i] = root[T0[i]];
    const P = new Float64Array(nv * 3); for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = V[i * np + k];
    const N = new Float64Array(nt * 3), area = new Float64Array(nt), lab = new Int32Array(nt).fill(-1), labels = [], li = new Map();
    const pos = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], nrm = t => [N[t * 3], N[t * 3 + 1], N[t * 3 + 2]];
    const id = s => { let i = li.get(s); if (i === undefined) { i = labels.length; labels.push(s); li.set(s, i); } return i; };
    const he = new Map(), K = nv + 1;
    for (let r = 0; r < me.runOriginalID.length; r++) {
      const fn = reg.get(me.runOriginalID[r]), a = me.runIndex[r] / 3, b = me.runIndex[r + 1] / 3;
      const X = me.runTransform && me.runTransform.length ? me.runTransform.slice(r * 12, r * 12 + 12) : null;
      const same = !X || (X[0] === 1 && X[4] === 1 && X[8] === 1 && !X[9] && !X[10] && !X[11]);
      const sg = same ? '' : [X[0], X[4], X[8]].map(x => x < 0 ? '-' : '+').join('');
      const tail = sg.includes('-') ? '~' + sg : '';
      const inv = v => [0, 1, 2].map(k => X[k * 3] * v[0] + X[k * 3 + 1] * v[1] + X[k * 3 + 2] * v[2]);
      for (let t = a; t < b; t++) {
        const p = pos(T[t * 3]), q = pos(T[t * 3 + 1]), s = pos(T[t * 3 + 2]), c = cross(sub(q, p), sub(s, p)), l = len(c);
        area[t] = l / 2; const lg = Math.max(len(sub(q, p)), len(sub(s, q)), len(sub(p, s))); if (l < 1e-10 || l / lg < 2e-3) continue;   // 細すぎる三角形の法線は信用しない
        const n = mul(c, 1 / l); N[t * 3] = n[0]; N[t * 3 + 1] = n[1]; N[t * 3 + 2] = n[2];
        const g = mul(add(add(p, q), s), 1 / 3);
        lab[t] = id(fn ? (same ? fn(g, n) : fn(inv(sub(g, [X[9], X[10], X[11]])), inv(n)) + tail) : 'cap/section');
      }
    }
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) he.set(T[t * 3 + k] * K + T[t * 3 + (k + 1) % 3], t);
    for (let pass = 0, left = true; left && pass < 12; pass++) { // 細すぎる三角形は、長い辺で接する隣の面に合わせる
      left = false; for (let t = 0; t < nt; t++) if (lab[t] < 0) {
        const e = [0, 1, 2].map(k => [T[t * 3 + k], T[t * 3 + (k + 1) % 3]]).map(([a, b]) => [he.get(b * K + a), len(sub(pos(a), pos(b)))]).sort((x, y) => y[1] - x[1]);
        const o = (pass < 8 ? e.slice(0, 2) : e).find(x => x[0] !== undefined && lab[x[0]] >= 0); if (!o) { left = true; continue; }
        lab[t] = lab[o[0]]; for (let j = 0; j < 3; j++) N[t * 3 + j] = N[o[0] * 3 + j];
      }
    }
    for (let t = 0; t < nt; t++) if (lab[t] < 0) lab[t] = id('?');
    const lm = { nt, T, P, N, area, lab, labels, pos, nrm, he, K, segs };
    /* 稜線の抽出と、接線方向につながるチェーン化 */
    const thr = Math.cos(Math.max(8, 1.3 * 360 / segs) * DEG), thr2 = Math.cos(35 * DEG), hard = [], at = new Map();
    for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
      const a = T[t * 3 + k], b = T[t * 3 + (k + 1) % 3]; if (a > b) continue;
      const o = he.get(b * K + a); if (o === undefined) continue;
      const c = dot(nrm(t), nrm(o)); if (lab[t] === lab[o] ? c > thr2 : c > thr) continue;
      const i = hard.length; hard.push([a, b]); for (const v of [a, b]) at.has(v) ? at.get(v).push(i) : at.set(v, [i]);
    }
    lm.hard = hard;
    const used = new Uint8Array(hard.length), chains = [], bend = Math.cos(Math.max(14, 1.3 * 360 / segs) * DEG);
    const dir = (a, b) => norm(sub(pos(b), pos(a)));
    for (let s = 0; s < hard.length; s++) {
      if (used[s]) continue; used[s] = 1; const vs = [...hard[s]]; let closed = false;
      const grow = () => { for (;;) { const e = vs[vs.length - 1], p = vs[vs.length - 2], c = at.get(e); if (c.length !== 2) return; const i = c.find(x => !used[x]); if (i === undefined) { if (vs.length > 3 && e === vs[0]) closed = true; return; } const o = hard[i][0] === e ? hard[i][1] : hard[i][0]; if (dot(dir(p, e), dir(e, o)) < bend) return; used[i] = 1; vs.push(o); if (o === vs[0]) { closed = at.get(o).length === 2 && dot(dir(e, o), dir(o, vs[1])) >= bend; return; } } };
      grow(); if (!closed && vs[0] !== vs[vs.length - 1]) { vs.reverse(); grow(); }
      chains.push(finish(lm, vs, closed));
    }
    lm.chains = chains; return lm;
  }
  function finish(lm, vs, closed) {
    const pairs = new Set(); let L = 0; const d = [0];
    for (let i = 1; i < vs.length; i++) {
      const a = vs[i - 1], b = vs[i], t = lm.he.get(a * lm.K + b), o = lm.he.get(b * lm.K + a);
      pairs.add([lm.labels[lm.lab[t]], lm.labels[lm.lab[o]]].sort().join('|')); L += len(sub(lm.pos(b), lm.pos(a))); d.push(L);
    }
    let k = 1; while (k < d.length - 1 && d[k] < L / 2) k++;
    const a = lm.pos(vs[k - 1]), b = lm.pos(vs[k]), t = (L / 2 - d[k - 1]) / (d[k] - d[k - 1] || 1);
    const ch = { vs, closed, pairs: [...pairs], len: L, mid: add(a, mul(sub(b, a), t)) };
    if (vs.length > 4) {                       // 円・円弧の判定
      const p = lm.pos(vs[0]), q = lm.pos(vs[Math.floor(vs.length / 3)]), r = lm.pos(vs[Math.floor(vs.length * 2 / 3)]), u = sub(q, p), w = sub(r, p), n = cross(u, w), n2 = dot(n, n);
      if (n2 > 1e-12) { const c = add(p, mul(add(mul(cross(n, u), dot(w, w)), mul(cross(w, n), dot(u, u))), .5 / n2)), R = len(sub(p, c)); if (vs.every(v => Math.abs(len(sub(lm.pos(v), c)) - R) < R * 1e-3 + 1e-4)) ch.circ = { c, r: R, full: closed }; }
    }
    return ch;
  }
  function matchEdge(ref, chains) {
    let best = null, bs = -1e18;
    for (const c of chains) { let k = 0; for (const p of c.pairs) if (ref.pairs.includes(p)) k++; const d = len(sub(c.mid, ref.mid)); if (!k && d > .5) continue; const s = k * 1e6 - d; if (s > bs) { bs = s; best = c; } }
    return best;
  }
  const RAY = norm([.5377, .2118, .8162]);
  function rayHits(lm, o, d, fn) {
    const { T, P } = lm;
    for (let t = 0; t < lm.nt; t++) {
      const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-14) continue; const f = 1 / det, tx = o[0] - P[a], ty = o[1] - P[a + 1], tz = o[2] - P[a + 2], u = (tx * px + ty * py + tz * pz) * f; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * f; if (v < 0 || u + v > 1) continue;
      fn((e2x * qx + e2y * qy + e2z * qz) * f, t, det);
    }
  }
  const inside = (lm, p) => { let n = 0; rayHits(lm, p, RAY, s => { if (s > 0) n++; }); return n % 2 === 1; };

  /* ---------- 丸み・面取り: エッジに沿って断面を掃引した工具を作る ---------- */
  function blendTool(lm, ch, r, round, segs, tag) {
    const { vs, closed } = ch, n = vs.length - 1, dirs = [], N1 = [], N2 = []; let convex = null;
    for (let i = 0; i < n; i++) {
      const a = vs[i], b = vs[i + 1], t = lm.he.get(a * lm.K + b), o = lm.he.get(b * lm.K + a), d = norm(sub(lm.pos(b), lm.pos(a)));
      dirs.push(d); N1.push(lm.nrm(t)); N2.push(lm.nrm(o));
      const cv = dot(cross(d, lm.nrm(o)), lm.nrm(t)) < 0; if (convex === null) convex = cv; else if (cv !== convex) throw Error('凹凸が入れ替わるエッジには適用できません');
    }
    const s = convex ? 1 : -1, eps = Math.min(.01, r * .05), st = [], cnt = closed ? n : n + 1; let steps = 0;
    for (let i = 0; i < cnt; i++) {
      const h = closed ? (i - 1 + n) % n : Math.max(0, i - 1), j = Math.min(i, n - 1), P = lm.pos(vs[i]), t = norm(add(dirs[h], dirs[j]));
      const flat = v => norm(sub(v, mul(t, dot(v, t)))), n1 = flat(add(N1[h], N1[j])), n2 = flat(add(N2[h], N2[j]));
      const d1 = norm(cross(n1, t)), d2 = norm(cross(t, n2)), th = Math.acos(Math.max(-1, Math.min(1, dot(d1, d2)))), bis = norm(add(d1, d2));
      if (th < .05 || th > Math.PI - .05) throw Error('このエッジには適用できません');
      const L = round ? r / Math.tan(th / 2) : r, t1 = mul(d1, L), t2 = mul(d2, L), poly = [mul(bis, -eps / Math.sin(th / 2)), add(t1, mul(n1, eps * s)), t1];
      if (round) {
        if (!steps) steps = Math.max(6, Math.ceil((Math.PI - th) / (2 * Math.PI) * segs * 1.0));
        const C = mul(bis, r / Math.sin(th / 2)), a = sub(t1, C), b = sub(t2, C), w = Math.PI - th;
        for (let k = 1; k < steps; k++) { const f = k / steps; poly.push(add(C, add(mul(a, Math.sin((1 - f) * w) / Math.sin(w)), mul(b, Math.sin(f * w) / Math.sin(w))))); }
      }
      poly.push(t2, add(t2, mul(n2, eps * s)));
      const kv = sub(dirs[j], dirs[h]), kl = len(kv);
      if (kl > 1e-6) { const k = mul(kv, 1 / kl), m = 1 / Math.sqrt(1 - kl * kl / 4) - 1; for (let q = 0; q < poly.length; q++) poly[q] = add(poly[q], mul(k, dot(poly[q], k) * m)); }
      st.push({ P, t, bis, L, n1, n2, d1, d2, poly });
    }
    const m = st[0].poly.length;
    for (let i = 0; i < n; i++) { const a = st[i], b = st[(i + 1) % cnt], d = sub(b.P, a.P); for (const q of [2, m - 2]) if (dot(sub(add(b.P, b.poly[q]), add(a.P, a.poly[q])), d) <= 0) throw Error(round ? '半径が大きすぎます' : '面取りが大きすぎます'); }
    const c = st[Math.floor(cnt / 2)];
    { // 接点が面の上に残っているか
      const P = cnt > 2 ? c.P : mul(add(st[0].P, st[1].P), .5), g = Math.min(.02, r * .05);
      for (const [d, nn] of [[c.d1, c.n1], [c.d2, c.n2]]) if (!inside(lm, mad(P, d, c.L * .985, nn, -g))) throw Error(round ? '半径が大きすぎます' : '面取りが大きすぎます');
    }
    if (!closed) for (const [k, sg] of [[0, -1], [cnt - 1, 1]]) {
      const q = st[k], out = mul(q.t, sg), g = Math.min(.05, r * .1), wall = inside(lm, mad(q.P, out, g, q.bis, g)); let ext = 0;
      if (convex && !wall) {
        ext = eps; for (let t = 0; t < lm.nt; t++) for (let j = 0; j < 3; j++) if (lm.T[t * 3 + j] === vs[k === 0 ? 0 : n]) { const c = Math.abs(dot(lm.nrm(t), q.t)); if (c > .15 && c < .9999) ext = Math.max(ext, q.L * Math.min(3, Math.sqrt(1 - c * c) / c) + eps); }
      } else if (!convex && wall) ext = eps;
      q.P = add(q.P, mul(out, ext));
    }
    const vp = [], tv = []; for (const q of st) for (const p of q.poly) vp.push(...add(q.P, p));
    const id = (i, j) => (i % cnt) * m + j % m;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) tv.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1));
    if (!closed) for (let j = 1; j < m - 1; j++) tv.push(0, j, j + 1, id(cnt - 1, 0), id(cnt - 1, j + 1), id(cnt - 1, j));
    let vol = 0; const g = i => [vp[i * 3], vp[i * 3 + 1], vp[i * 3 + 2]];
    for (let i = 0; i < tv.length; i += 3) vol += dot(sub(g(tv[i]), st[0].P), cross(sub(g(tv[i + 1]), st[0].P), sub(g(tv[i + 2]), st[0].P)));
    if (vol < 0) for (let i = 0; i < tv.length; i += 3) { const x = tv[i + 1]; tv[i + 1] = tv[i + 2]; tv[i + 2] = x; }
    const man = track(new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(vp), triVerts: new Uint32Array(tv) })));
    const fn = () => tag; return { man: own(man, fn), convex };
  }

  /* ---------- パターン・ミラー ---------- */
  const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  function rotMat(ax, a, c) {
    const [x, y, z] = AX[ax], k = Math.cos(a), s = Math.sin(a), o = 1 - k;
    const X = [k + x * x * o, z * s + y * x * o, -y * s + z * x * o], Y = [x * y * o - z * s, k + y * y * o, x * s + z * y * o], Z = [x * z * o + y * s, y * z * o - x * s, k + z * z * o];
    return { X, Y, Z, O: sub(c, mad([0, 0, 0], X, c[0], Y, c[1], Z, c[2])) };
  }
  const shift = v => ({ X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], O: v });
  const reflect = f => { const i = { YZ: 0, XZ: 1, XY: 2 }[f.plane], e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], o = [0, 0, 0]; e[i][i] = -1; o[i] = 2 * (+f.off || 0); return { X: e[0], Y: e[1], Z: e[2], O: o }; };
  function copies(f) {
    const out = [];
    if (f.type === 'mirror') return [reflect(f)];
    if (f.kind === 'lin') {
      const n1 = Math.round(f.n1), n2 = f.two ? Math.round(f.n2) : 1;
      for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) if (i || j) out.push(shift(mad([0, 0, 0], AX[f.ax1], f.d1 * i, AX[f.ax2], f.two ? f.d2 * j : 0)));
    } else {
      const c = f.ax === 'z' ? [f.cx, f.cy, 0] : f.ax === 'x' ? [0, f.cx, f.cy] : [f.cx, 0, f.cy], n = Math.round(f.n), full = Math.abs(f.ang) >= 360;
      for (let i = 1; i < n; i++) out.push(rotMat(f.ax, (full ? 360 / n : f.ang / Math.max(1, n - 1)) * i * DEG, c));
    }
    if (out.length > 400) throw Error('個数が多すぎます');
    return out;
  }
  function copyTool(f, tool) {
    const out = [];
    copies(f).forEach((T, k) => { for (const s of tool.solids) {
      const back = v => [dot(v, T.X), dot(v, T.Y), dot(v, T.Z)], fn = (c, n) => `${f.id}/${k}/${s.fn(back(sub(c, T.O)), back(n))}`;
      out.push({ man: own(s.man.transform(mat(T.X, T.Y, T.Z, T.O)), fn), fn });
    } });
    return out;
  }

  /* ---------- 再計算 ---------- */
  const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const sizeOf = man => { if (!man) return 200; const b = man.boundingBox(); return Math.max(10, len(sub(b.max, b.min)) + Math.max(...b.max.map(Math.abs), ...b.min.map(Math.abs))); };
  const stepLM = st => st.solid ? st.lm || (st.lm = labelMesh(st.solid, st.segs)) : null;
  function build(f, prev, steps, segs) {
    const body = prev ? prev.solid : null, res = { solid: body, warn: null }, warn = m => { res.warn = m; };
    const ref = p => planeOf(p, p.t === 'face' && prev ? stepLM(prev) : null, warn), size = sizeOf(body);
    const apply = (solids, op) => {
      const all = solids.length === 1 ? solids[0].man : track(M.Manifold.union(solids.map(s => s.man)));
      if (op === 'cut') { if (!body) throw Error('削る対象の形状がありません'); const r = track(body.subtract(all)); if (Math.abs(r.volume() - body.volume()) < 1e-6) warn('形状に当たっていません。向きや位置を確認してください'); if (r.isEmpty()) throw Error('形状がすべて削れてしまいます'); return r; }
      return body ? track(body.add(all)) : all;
    };
    if (f.type === 'extrude' || f.type === 'revolve' || f.type === 'hole') {
      const pl = ref(f.plane), op = f.type === 'hole' ? 'cut' : f.op;
      const solids = f.type === 'extrude' ? extrudeTool(f, pl, segs, size) : f.type === 'revolve' ? revolveTool(f, pl, segs) : holeTool(f, pl, segs, size);
      res.solid = apply(solids, op); res.tool = { op, solids };
    } else if (f.type === 'round' || f.type === 'chamfer') {
      if (!body) throw Error('先に形状を作ってください'); if (!f.edges.length) throw Error('エッジをタップして選んでください');
      const lm = stepLM(prev), seen = new Set(), cut = [], fill = [], bad = []; let lost = 0;
      f.edges.forEach((e, i) => { const c = matchEdge(e, lm.chains); if (!c) return lost++; if (seen.has(c)) return; seen.add(c); try { const b = blendTool(lm, c, +f.r, f.type === 'round', segs, `${f.id}/e${i}`); (b.convex ? cut : fill).push(b.man); } catch (e) { bad.push(e.message); } });
      if (!seen.size) throw Error('選んだエッジが見つかりません。選び直してください'); if (!cut.length && !fill.length) throw Error(bad[0]); if (bad.length) warn(`${bad.length} 本のエッジには適用できません（${bad[0]}）`); else if (lost) warn(`${lost} 本のエッジが見つかりません`);
      let r = body; if (fill.length) r = track(r.add(track(M.Manifold.union(fill)))); if (cut.length) r = track(r.subtract(track(M.Manifold.union(cut)))); res.solid = r;
    } else if (f.type === 'mirror' && f.target === 'all') {
      if (!body) throw Error('先に形状を作ってください'); const T = reflect(f); res.solid = track(body.add(track(body.transform(mat(T.X, T.Y, T.Z, T.O)))));
    } else {
      const src = steps.find(s => s.id === f.target); if (!src || !src.tool) throw Error('対象のフィーチャーが見つかりません');
      const solids = copyTool(f, src.tool); if (!solids.length) { warn('個数が 1 です'); return res; }
      res.solid = apply(solids, src.tool.op); res.tool = { op: src.tool.op, solids: [...src.tool.solids, ...solids] };
    }
    res.solid.numTri(); return res;
  }
  /** features を先頭から計算し、各段階の {solid, err, warn} を返す */
  function regen(features, segs = 72) {
    const old = cache[segs] || [], steps = []; let prev = null, key = '';
    for (let i = 0; i < features.length; i++) {
      const f = features[i], { name, ...rest } = f; key = hash(key + JSON.stringify(rest));
      let st = old[i] && old[i].key === key ? old[i] : null;
      if (!st) {
        st = { key, id: f.id, segs, solid: prev ? prev.solid : null, err: null, warn: null, tool: null };
        if (!f.off_) try { Object.assign(st, build(f, prev, steps, segs)); } catch (e) { st.err = typeof e === 'object' && e && e.message ? e.message : '計算できませんでした'; if (!/[ぁ-ん一-龠]/.test(st.err)) { console.warn(st.err); st.err = 'この条件では形状を作れません'; } }
        if (prev && st.solid === prev.solid) st.lm = prev.lm;
      }
      steps.push(st); prev = st;
    }
    cache[segs] = steps; return steps;
  }
  /** 使い終わった WASM メモリを解放する */
  function sweep(keepSegs) {
    for (const k in cache) if (keepSegs && +k !== keepSegs) delete cache[k];
    const keep = new Set(); for (const k in cache) for (const s of cache[k]) { keep.add(s.solid); if (s.tool) for (const t of s.tool.solids) keep.add(t.man); }
    for (const o of pool) if (!keep.has(o)) { pool.delete(o); try { o.delete(); } catch (e) { /* 解放済み */ } }
  }
  function props(man) { const b = man.boundingBox(); return { vol: man.volume(), area: man.surfaceArea(), min: b.min, max: b.max, tris: man.numTri() }; }
  function trim(man, n, d) { return track(man.trimByPlane(n, d)); }

  /** 面の境界を輪として取り出す（ローカル座標） */
  function faceLoops(lm, tris, pl) {
    const set = new Set(tris), next = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) { const a = lm.T[t * 3 + k], b = lm.T[t * 3 + (k + 1) % 3], o = lm.he.get(b * lm.K + a); if (!set.has(o)) next.set(a, b); }
    const out = [];
    while (next.size) {
      const s = next.keys().next().value, l = []; let c = s;
      while (next.has(c)) { const q = toLocal(pl, lm.pos(c)); l.push([q[0], q[1]]); const d = next.get(c); next.delete(c); c = d; }
      if (l.length > 2) out.push(l);
    }
    return out;
  }
  function stl(man, name) {
    const me = man.getMesh(), T = me.triVerts, V = me.vertProperties, np = me.numProp, nt = T.length / 3, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
    const head = 'STL mm ' + name.replace(/[^\x20-\x7e]/g, '_'); for (let i = 0; i < 80; i++) dv.setUint8(i, i < head.length ? head.charCodeAt(i) : 32);
    let n = 0, o = 84; const g = i => [V[i * np], V[i * np + 1], V[i * np + 2]];
    for (let t = 0; t < nt; t++) {
      const a = g(T[t * 3]), b = g(T[t * 3 + 1]), c = g(T[t * 3 + 2]), q = norm(cross(sub(b, a), sub(c, a)));
      for (const p of [q, a, b, c]) for (const x of p) { dv.setFloat32(o, x, true); o += 4; } dv.setUint16(o, 0, true); o += 2; n++;
    }
    dv.setUint32(80, n, true); return { buf, tris: n };
  }

  return {
    init: async () => { M = await ManifoldLib.default(); }, regen, sweep, stepLM, labelMesh, planeOf, basis, toWorld, toLocal, tess, gearDims, gearDist, entVerts, profile, props, trim, faceLoops, stl, rayHits, matchEdge, arcPts, rot2,
    v: { add, sub, mul, dot, cross, len, norm, mad }, poolSize: () => pool.size
  };
})();
if (typeof module !== 'undefined') module.exports = Kernel;
