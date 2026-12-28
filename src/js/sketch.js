/* 2D スケッチの作図・編集。座標はスケッチ面のローカル座標 (u, v)。 */
const Sketch = (() => {
  let S = null, host = null;                       // 編集中の状態 / 呼び出し側へのコールバック
  const uid = () => Math.random().toString(36).slice(2, 7);
  const r4 = x => Math.round(x * 1e4) / 1e4, D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const fmt = x => { const v = Math.round(x * 100) / 100; return String(Object.is(v, -0) ? 0 : v); };
  const px = p => View.scr(Kernel.toWorld(S.pl, p[0], p[1]));
  const TOOLS = [['select', '選択'], ['line', '線'], ['rect', '四角'], ['circ', '円'], ['gear', '歯車'], ['slot', '長穴'], ['ngon', '多角形']];

  function open(ents, pl, lm, faceTris, h) {
    host = h; S = { ents: JSON.parse(JSON.stringify(ents)), pl, lm, faceTris, tool: ents.length ? 'select' : 'rect', sel: null, part: null, draft: null, cur: null, undo: [], redo: [], labels: [], refs: refs(lm, pl), snap: null };
    host.change();
  }
  function refs(lm, pl) {
    const pts = [], lines = []; if (!lm) return { pts, lines };
    for (const c of lm.chains) { const l = c.vs.map(v => Kernel.toLocal(pl, lm.pos(v))); if (!l.every(q => Math.abs(q[2]) < 2e-3)) continue; lines.push(l); if (c.circ) { const o = Kernel.toLocal(pl, c.circ.c); pts.push([r4(o[0]), r4(o[1])]); } if (!c.closed) pts.push([r4(l[0][0]), r4(l[0][1])], [r4(l[l.length - 1][0]), r4(l[l.length - 1][1])]); }
    return { pts, lines };
  }
  const ent = () => S.ents.find(e => e.id === S.sel);
  const push = () => { S.undo.push(JSON.stringify(S.ents)); if (S.undo.length > 80) S.undo.shift(); S.redo = []; };
  function undo(back = true) {
    if (back && S.draft && S.draft.t === 'line') { S.draft.p.pop(); if (!S.draft.p.length) S.draft = null; host.change(); return; }
    const a = back ? S.undo : S.redo, b = back ? S.redo : S.undo; if (!a.length) return; b.push(JSON.stringify(S.ents)); S.ents = JSON.parse(a.pop()); if (!ent()) S.sel = null; S.part = null; host.change();
  }

  /* ---------- スナップ ---------- */
  function step() { for (const s of [.1, .5, 1, 5, 10, 50, 100]) if (s * View.cam.s >= 6) return s; return 100; }
  function snap(x, y, from, skip) {
    const p = View.onPlane(x, y, S.pl); if (!p) return null; const tol = 13 / View.cam.s, c = [[0, 0], ...S.refs.pts]; S.snap = null;
    for (const e of S.ents) if (e.id !== skip) { if (e.t !== 'line') c.push([e.x, e.y]); c.push(...Kernel.entVerts(e)); if (e.t === 'circ') for (const [i, j] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) c.push([e.x + i * e.d / 2, e.y + j * e.d / 2]); }
    let b = null; for (const q of c) { const d = D(q, p); if (d < tol && (!b || d < D(b, p))) b = q; }
    if (b) { S.snap = 'point'; return [r4(b[0]), r4(b[1])]; }
    const st = step(), o = [0, 1].map(i => { let v = Math.round(p[i] / st) * st, bd = tol * .7; for (const q of from ? [from, [0, 0]] : [[0, 0]]) if (Math.abs(q[i] - p[i]) < bd) { bd = Math.abs(q[i] - p[i]); v = q[i]; } return r4(v); });
    return o;
  }

  /* ---------- 歯車 ---------- */
  const MOD = [.5, .8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10], ZMIN = 6, ZMAX = 200, teeth = z => Math.max(ZMIN, Math.min(ZMAX, Math.round(z)));
  let lastG = null;                                // 組み合わせやすいよう、次の歯車は前と同じモジュールにする
  function newGear(id, c, R) {
    const g = S.ents.filter(e => e.t === 'gear').pop() || lastG, m = g ? g.m : MOD.reduce((a, b) => Math.abs(b - R / 10) < Math.abs(a - R / 10) ? b : a), z = teeth(2 * R / m);
    return { id, t: 'gear', x: c[0], y: c[1], m, z, pa: g ? g.pa : 20, bore: Math.max(1, Math.round(m * z / 5)), bl: g ? g.bl : .1, xs: 0, a: 0 };
  }
  // かみ合う相手は mt（元の歯車の id）と md（元から見た向き）を持ち、元の変更に付いてくる
  function mate(e) { const c = { ...e, id: uid(), xs: 0, mt: e.id, md: 0 }; S.ents.push(c); S.sel = c.id; S.part = null; }
  const mother = e => e.mt && S.ents.find(q => q.id === e.mt);
  function follow() {
    for (const c of S.ents) if (c.mt) {
      const e = mother(c); if (!e) { delete c.mt; delete c.md; continue; }
      c.m = e.m; c.pa = e.pa; const q = Kernel.rot2(Kernel.gearDist(e, c), 0, c.md); c.x = r4(e.x + q[0]); c.y = r4(e.y + q[1]);
      c.a = r4((c.md + 180 - ((e.a || 0) - c.md) * e.z / c.z - 180 / c.z) % 360);
    }
  }
  const aim = e => { const o = mother(e); if (o && D([e.x, e.y], [o.x, o.y]) > 1e-6) e.md = r4(Math.atan2(e.y - o.y, e.x - o.x) * 180 / Math.PI); };
  const top = e => { for (let q; (q = mother(e));) e = q; return e; };

  /* ---------- 作図 ---------- */
  function make(t, a, b) {
    const id = uid(), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]), d = D(a, b);
    if (t === 'rect') return w > 1e-6 && h > 1e-6 ? { id, t, x: r4((a[0] + b[0]) / 2), y: r4((a[1] + b[1]) / 2), w: r4(w), h: r4(h), r: 0, a: 0 } : null;
    if (d < 1e-6) return null; const st = step(), rr = Math.max(st, Math.round(d / st) * st);
    if (t === 'circ') return { id, t, x: a[0], y: a[1], d: r4(2 * rr) };
    if (t === 'ngon') return { id, t, x: a[0], y: a[1], d: r4(2 * rr), n: 6, r: 0, a: 0 };
    if (t === 'gear') return newGear(id, a, rr);
    if (t === 'slot') return { id, t, x: r4((a[0] + b[0]) / 2), y: r4((a[1] + b[1]) / 2), l: r4(d), w: r4(Math.max(st, Math.round(d / 2 / st) * st)), a: r4(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) };
  }
  function addEnt(e) { push(); S.ents.push(e); S.sel = e.id; S.part = null; S.tool = 'select'; host.change(); }
  function endLine(close) {
    const d = S.draft; S.draft = null; if (d && d.p.length > (close ? 2 : 1)) addEnt({ id: uid(), t: 'line', p: d.p, b: d.p.map(() => 0), r: d.p.map(() => 0), closed: !!close }); else host.change();
  }

  /* ---------- 当たり判定 ---------- */
  function handles(e) {
    if (e.t === 'line') return e.p.map((p, i) => ({ p, k: 'v', i }));
    const v = Kernel.entVerts(e), o = [{ p: [e.x, e.y], k: 'o' }];
    if (e.t === 'rect') v.forEach((p, i) => o.push({ p, k: 'c', i })); if (e.t === 'circ') o.push({ p: [e.x + e.d / 2, e.y], k: 'd' }); if (e.t === 'ngon') o.push({ p: v[0], k: 'd' }); if (e.t === 'gear') { const q = Kernel.rot2(e.m * e.z / 2, 0, e.a); o.push({ p: [q[0] + e.x, q[1] + e.y], k: 'd' }); }
    if (e.t === 'slot') for (const s of [-1, 1]) { const q = Kernel.rot2(s * e.l / 2, 0, e.a); o.push({ p: [q[0] + e.x, q[1] + e.y], k: 'e', i: s }); } return o;
  }
  function hit(x, y) {
    const s = ent(); if (s) for (const h of handles(s).reverse()) { const q = px(h.p); if (Math.hypot(q[0] - x, q[1] - y) < 20) return { e: s, h }; }
    let b = null; for (const e of S.ents) for (const p of Kernel.tess(e, 48).parts) for (let i = 1; i < p.pts.length; i++) { const a = px(p.pts[i - 1]), c = px(p.pts[i]), ex = c[0] - a[0], ey = c[1] - a[1], l = ex * ex + ey * ey, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l)) : 0, d = Math.hypot(a[0] + ex * t - x, a[1] + ey * t - y); if (d < 18 && (!b || d < b.d)) b = { d, e, part: p.id }; }
    return b;
  }
  function moveHandle(e, h, p, o) {
    if (e.t === 'line') { e.p[h.i] = p; return; }
    if (h.k === 'o') { e.x = p[0]; e.y = p[1]; return; }
    if (e.t === 'rect') { const f = Kernel.entVerts(o)[(h.i + 2) % 4], l = Kernel.rot2(p[0] - f[0], p[1] - f[1], -e.a); if (Math.abs(l[0]) < 1e-3 || Math.abs(l[1]) < 1e-3) return; e.w = r4(Math.abs(l[0])); e.h = r4(Math.abs(l[1])); e.x = r4((p[0] + f[0]) / 2); e.y = r4((p[1] + f[1]) / 2); }
    if (e.t === 'gear') { e.z = teeth(2 * D(p, [e.x, e.y]) / e.m); return; }
    if (h.k === 'd') { const st = step(), k = e.t === 'ngon' ? Math.cos(Math.PI / e.n) : 1; e.d = r4(Math.max(st, 2 * Math.round(D(p, [e.x, e.y]) * k / st) * st)); }
    if (h.k === 'e') { const q = Kernel.rot2(-h.i * o.l / 2, 0, o.a), f = [q[0] + o.x, q[1] + o.y]; if (D(p, f) < 1e-3) return; e.l = r4(D(p, f)); e.a = r4(Math.atan2((p[1] - f[1]) * h.i, (p[0] - f[0]) * h.i) * 180 / Math.PI); e.x = r4((p[0] + f[0]) / 2); e.y = r4((p[1] + f[1]) / 2); }
  }

  /* ---------- 指の操作。true を返すと視点操作より優先される ---------- */
  let dr = null;
  function down(x, y) {
    if (S.tool === 'line') { const l = S.draft && S.draft.p[S.draft.p.length - 1]; S.cur = snap(x, y, l); dr = { k: 'line' }; View.inv(); return true; }
    if (S.tool !== 'select') { const p = snap(x, y); if (!p) return false; dr = { k: 'new', a: p, sx: x, sy: y }; S.cur = p; View.inv(); return true; }
    const h = hit(x, y); if (!h || h.e.id !== S.sel) return false;
    dr = { k: 'edit', e: h.e, h: h.h, part: h.part, o: JSON.parse(JSON.stringify(h.e)), a: View.onPlane(x, y, S.pl), sx: x, sy: y, moved: false }; return true;
  }
  function move(x, y) {
    if (!dr) return;
    if (dr.k === 'line') { const l = S.draft && S.draft.p[S.draft.p.length - 1]; S.cur = snap(x, y, l); }
    if (dr.k === 'new') { S.cur = snap(x, y, dr.a); S.ghost = make(S.tool, dr.a, S.cur); }
    if (dr.k === 'edit') {
      if (!dr.moved) { if (Math.hypot(x - dr.sx, y - dr.sy) < 7) return; dr.moved = true; push(); }
      const e = dr.e, o = dr.o;
      if (dr.h) { const n = dr.h.i, from = e.t === 'line' ? o.p[n ? n - 1 : o.p.length - 1] : null; S.cur = snap(x, y, from, e.id); if (S.cur) moveHandle(e, dr.h, S.cur, o); }
      else { const p = View.onPlane(x, y, S.pl), st = step(), dx = Math.round((p[0] - dr.a[0]) / st) * st, dy = Math.round((p[1] - dr.a[1]) / st) * st; if (e.t === 'line') e.p = o.p.map(q => [r4(q[0] + dx), r4(q[1] + dy)]); else { e.x = r4(o.x + dx); e.y = r4(o.y + dy); } }
      if (e.t === 'gear') { if (!dr.h || dr.h.k === 'o') aim(e); follow(); } host.live();
    } View.inv();
  }
  function up(x, y) {
    const d = dr; dr = null; if (!d) return;
    if (d.k === 'line' && S.cur) {
      const c = S.cur; S.cur = null; if (!S.draft) S.draft = { t: 'line', p: [c] }; else { const p = S.draft.p; if (p.length > 2 && D(px(p[0]), px(c)) < 14) return endLine(true); if (D(p[p.length - 1], c) > 1e-6) p.push(c); } host.change();
    }
    if (d.k === 'new') { const gh = S.ghost; S.ghost = null; S.cur = null; if (gh) addEnt(gh); else { const st = step() * 2, k = { rect: [st * 10, st * 6], circ: [st * 5, 0], ngon: [st * 5, 0], gear: [st * 5, 0], slot: [st * 8, 0] }[S.tool], a = d.a, q = S.tool === 'rect' || S.tool === 'slot' ? [[a[0] - k[0] / 2, a[1] - k[1] / 2], [a[0] + k[0] / 2, a[1] + k[1] / 2]] : [a, [a[0] + k[0], a[1]]]; addEnt(make(S.tool, q[0], q[1])); } }
    if (d.k === 'edit') { S.cur = null; if (!d.moved) { S.part = d.h ? (d.h.k === 'v' ? { k: 'v', i: d.h.i } : null) : segPart(d.e, d.part); } host.change(); }
  }
  const segPart = (e, id) => e.t === 'line' && id ? id[0] === 's' ? { k: 's', i: +id.slice(1) } : { k: 'v', i: +id.slice(1) } : null;
  function cancel() { if (dr && dr.k === 'edit' && dr.moved) { Object.assign(dr.e, dr.o); follow(); S.undo.pop(); } dr = null; S.cur = S.ghost = null; View.inv(); }
  function tap(x, y) { const l = labelAt(x, y); if (l) { host.edit(l); return; } const h = hit(x, y); if (h) { S.sel = h.e.id; S.part = segPart(h.e, h.part); } else { S.sel = null; S.part = null; } host.change(); }
  function labelAt(x, y) { for (const l of S.labels) if (Math.abs(x - l.x) < l.w / 2 + 6 && Math.abs(y - l.y) < 20) return l; return null; }

  /* ---------- 寸法 ---------- */
  function setLen(e, i, L) {
    const n = e.p.length, j = (i + 1) % n, a = e.p[i], b = e.p[j], d = D(a, b); if (!(L > 0) || d < 1e-9) return;
    for (const k of [0, 1]) if (Math.abs(a[1 - k] - b[1 - k]) < 1e-6) { const nv = r4(a[k] + Math.sign(b[k] - a[k]) * L), was = b[k]; e.p = e.p.map(q => Math.abs(q[k] - was) < 1e-6 ? (k ? [q[0], nv] : [nv, q[1]]) : q); return; }
    e.p[j] = [r4(a[0] + (b[0] - a[0]) / d * L), r4(a[1] + (b[1] - a[1]) / d * L)];
  }
  function setAng(e, i, deg) { const j = (i + 1) % e.p.length, a = e.p[i], L = D(a, e.p[j]), t = deg * Math.PI / 180; e.p[j] = [r4(a[0] + L * Math.cos(t)), r4(a[1] + L * Math.sin(t))]; }
  function dims(e) {
    const R = (x, y) => { const q = Kernel.rot2(x, y, e.a || 0); return [q[0] + e.x, q[1] + e.y]; }, P = (v, min = .001) => v >= min;
    if (e.t === 'rect') return [{ name: '幅', v: e.w, a: R(-e.w / 2, -e.h / 2), b: R(e.w / 2, -e.h / 2), set: v => { if (P(v)) e.w = v; } }, { name: '高さ', v: e.h, a: R(e.w / 2, -e.h / 2), b: R(e.w / 2, e.h / 2), set: v => { if (P(v)) e.h = v; } }, ...(e.r ? [{ name: '角の丸み', v: e.r, pre: 'R', at: R(-e.w / 2 + e.r * .3, e.h / 2 - e.r * .3), set: v => { if (v >= 0) e.r = v; } }] : [])];
    if (e.t === 'circ') return [{ name: '直径', v: e.d, pre: 'Ø', at: [e.x, e.y + e.d / 2], set: v => { if (P(v)) e.d = v; } }];
    if (e.t === 'ngon') return [{ name: '対辺（内接円径）', v: e.d, pre: '対辺 ', at: R(0, e.d / 2), set: v => { if (P(v)) e.d = v; } }];
    if (e.t === 'slot') return [{ name: '中心間の長さ', v: e.l, a: R(-e.l / 2, -e.w / 2), b: R(e.l / 2, -e.w / 2), set: v => { if (P(v)) e.l = v; } }, { name: '幅', v: e.w, at: R(e.l / 2 + e.w / 2, 0), set: v => { if (P(v)) e.w = v; } }];
    if (e.t === 'gear') return [{ name: '歯数', v: e.z, pre: '歯数 ', at: [e.x, e.y + Kernel.gearDims(e).ra], set: v => { e.z = teeth(v); } }, ...(e.bore ? [{ name: '軸穴の直径', v: e.bore, pre: 'Ø', at: [e.x, e.y + e.bore / 2], set: v => { if (P(v)) e.bore = v; } }] : [])];
    if (e.p.length > 24) return []; const o = []; e.p.forEach((a, i) => { if (!e.closed && i === e.p.length - 1) return; const b = e.p[(i + 1) % e.p.length]; o.push({ name: '長さ', v: D(a, b), a, b, set: v => setLen(e, i, v) }); }); return o;
  }
  /** 選択中の図形の入力欄 */
  function fields() {
    const e = ent(); if (!e) return []; const n = (k, name, o = {}) => ({ name, v: e[k], set: v => { if (o.min === undefined || v >= o.min) { if (o.max !== undefined) v = Math.min(o.max, v); e[k] = o.int ? Math.round(v) : v; } }, ...o });
    const at = [n('x', '中心 X', { any: 1 }), n('y', '中心 Y', { any: 1 })], rot = n('a', '回転', { u: '°', any: 1, st: 15 });
    if (e.t === 'rect') return [n('w', '幅', { min: .001 }), n('h', '高さ', { min: .001 }), n('r', '角の丸み', { min: 0 }), ...at, rot];
    if (e.t === 'circ') return [n('d', '直径', { min: .001 }), ...at];
    if (e.t === 'ngon') return [n('d', '対辺', { min: .001 }), n('n', '角の数', { min: 3, int: 1, u: '' }), n('r', '角の丸み', { min: 0 }), ...at, rot];
    if (e.t === 'slot') return [n('l', '中心間', { min: .001 }), n('w', '幅', { min: .001 }), ...at, rot];
    if (e.t === 'gear') { lastG = e; return [{ ...n('m', 'モジュール', { min: .2 }), set: v => { if (v >= .2) top(e).m = Math.min(50, v); } }, n('z', '歯数', { min: ZMIN, max: ZMAX, int: 1, u: '枚' }), n('bore', '軸穴', { min: 0 }), n('bl', 'すき間', { min: 0, max: e.m / 2 }), { ...n('pa', '圧力角', { min: 14, u: '°' }), set: v => { top(e).pa = Math.max(14, Math.min(30, v)); } }, { name: '転位係数', v: e.xs, u: '', any: 1, set: v => { e.xs = Math.max(-.5, Math.min(1, v)); } }, ...(mother(e) ? [n('md', '相手から見た向き', { u: '°', any: 1 })] : [...at, rot])]; }
    const q = S.part, i = q && q.i; if (q && q.k === 'v' && e.p[i]) return [{ name: '頂点 X', v: e.p[i][0], any: 1, set: v => { e.p[i] = [v, e.p[i][1]]; } }, { name: '頂点 Y', v: e.p[i][1], any: 1, set: v => { e.p[i] = [e.p[i][0], v]; } }, ...(e.b[i] || e.b[(i - 1 + e.p.length) % e.p.length] ? [] : [{ name: '角の丸み', v: e.r[i] || 0, set: v => { if (v >= 0) e.r[i] = v; } }])];
    if (q && q.k === 's' && e.p[i]) { const a = e.p[i], b = e.p[(i + 1) % e.p.length]; return [{ name: '長さ', v: D(a, b), set: v => setLen(e, i, v) }, { name: '角度', v: Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, u: '°', any: 1, st: 15, set: v => setAng(e, i, v) }, { name: '円弧のふくらみ', v: (e.b[i] || 0) * D(a, b) / 2, any: 1, set: v => { e.b[i] = v / (D(a, b) / 2); } }]; }
    return [];
  }
  function edit(fn) { push(); fn(); follow(); host.change(); }
  function acts() {
    const e = ent(); if (!e) return []; const o = [], q = S.part;
    if (e.t === 'line') {
      if (q && q.k === 's') o.push(['水平に', () => edit(() => { const j = (q.i + 1) % e.p.length; e.p[j] = [e.p[j][0], e.p[q.i][1]]; })], ['垂直に', () => edit(() => { const j = (q.i + 1) % e.p.length; e.p[j] = [e.p[q.i][0], e.p[j][1]]; })], ['点を追加', () => edit(() => { const a = e.p[q.i], b = e.p[(q.i + 1) % e.p.length]; e.p.splice(q.i + 1, 0, [r4((a[0] + b[0]) / 2), r4((a[1] + b[1]) / 2)]); e.b[q.i] = 0; e.b.splice(q.i + 1, 0, 0); e.r.splice(q.i + 1, 0, 0); S.part = { k: 'v', i: q.i + 1 }; })]);
      if (q && q.k === 'v' && e.p.length > (e.closed ? 3 : 2)) o.push(['頂点を削除', () => edit(() => { e.p.splice(q.i, 1); e.b.splice(q.i, 1); e.r.splice(q.i, 1); S.part = null; })]);
      if (!e.closed && e.p.length > 2) o.push(['輪郭を閉じる', () => edit(() => { e.closed = true; })]);
    }
    if (e.t === 'gear') o.push(['かみ合う歯車を追加', () => edit(() => mate(e))], ...(mother(e) ? [['かみ合いを解除', () => edit(() => { delete e.mt; delete e.md; })]] : []));
    const copy = f => edit(() => { const c = JSON.parse(JSON.stringify(e)); c.id = uid(); delete c.mt; delete c.md; f(c); S.ents.push(c); S.sel = c.id; S.part = null; });
    const flip = k => c => { if (c.t === 'line') { c.p = c.p.map(p => k ? [p[0], r4(-p[1])] : [r4(-p[0]), p[1]]); c.b = c.b.map(b => -b); } else { if (k) c.y = r4(-c.y); else c.x = r4(-c.x); if (c.t === 'gear' && !k) c.a = r4(180 - (c.a || 0)); else if (c.a) c.a = -c.a; } };
    o.push(['複製', () => copy(c => { const s = step() * 2; if (c.t === 'line') c.p = c.p.map(p => [r4(p[0] + s), r4(p[1] - s)]); else { c.x = r4(c.x + s); c.y = r4(c.y - s); } })], ['左右に反転コピー', () => copy(flip(0))], ['上下に反転コピー', () => copy(flip(1))], ['削除', del, 'bad']); return o;
  }
  function del() { if (!ent()) return; edit(() => { S.ents = S.ents.filter(e => e.id !== S.sel); S.sel = null; S.part = null; }); }
  function outline() {     // 面の輪郭を取り込む
    if (!S.faceTris || !S.lm) return; push(); for (const l0 of Kernel.faceLoops(S.lm, S.faceTris, S.pl)) {
      const n = l0.length, c = l0.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]), R = D(l0[0], c);
      if (n > 15 && l0.every(p => Math.abs(D(p, c) - R) < R * 2e-3 + 1e-3)) { S.ents.push({ id: uid(), t: 'circ', x: r4(c[0]), y: r4(c[1]), d: r4(2 * R) }); continue; }
      const p = l0.filter((q, i) => { const a = l0[(i - 1 + n) % n], b = l0[(i + 1) % n]; return Math.abs((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0])) > 1e-5 * (D(a, q) * D(q, b) + 1e-9); }).map(q => [r4(q[0]), r4(q[1])]);
      S.ents.push({ id: uid(), t: 'line', p, b: p.map(() => 0), r: p.map(() => 0), closed: true });
    } S.tool = 'select'; host.change();
  }

  /* ---------- 描画 ---------- */
  function paint(g, C) {
    if (!S) return; const [W, H] = View.size, o = px([0, 0]), s = View.cam.s; S.labels = [];
    const nx = [1, 5, 10, 50, 100, 500].find(k => k * s >= 9) || 1000, a = View.onPlane(0, 0, S.pl), b = View.onPlane(W, H, S.pl);
    const path = pts => { g.beginPath(); pts.forEach((p, i) => { const q = px(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); };
    if (a && b) { const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); for (const [st, c] of [[nx, C.grid], [nx * 10, C.grid2]]) { g.beginPath(); for (let x = Math.ceil(x0 / st) * st; x <= x1; x += st) { const q = px([x, 0]); g.moveTo(q[0], 0); g.lineTo(q[0], H); } for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) { const q = px([0, y]); g.moveTo(0, q[1]); g.lineTo(W, q[1]); } g.strokeStyle = c; g.lineWidth = .8; g.globalAlpha = .7; g.stroke(); g.globalAlpha = 1; } }
    g.strokeStyle = C.mute; g.lineWidth = 1.2; g.beginPath(); g.moveTo(o[0], 0); g.lineTo(o[0], H); g.moveTo(0, o[1]); g.lineTo(W, o[1]); g.stroke();
    if (host.axis) { const ax = host.axis(); if (ax) { g.strokeStyle = C.warn; g.lineWidth = 2; g.setLineDash([14, 5, 3, 5]); g.beginPath(); const q = px(ax.h ? [0, ax.off] : [ax.off, 0]); if (ax.h) { g.moveTo(0, q[1]); g.lineTo(W, q[1]); } else { g.moveTo(q[0], 0); g.lineTo(q[0], H); } g.stroke(); g.setLineDash([]); } }
    g.setLineDash([5, 4]); g.strokeStyle = C.ink; g.globalAlpha = .55; g.lineWidth = 1.4; for (const l of S.refs.lines) { path(l); g.stroke(); } g.globalAlpha = 1; g.setLineDash([]);
    const pr = Kernel.profile({ ents: S.ents }, 48); if (pr.loops.length) { g.beginPath(); for (const l of pr.loops) { l.forEach((p, i) => { const q = px(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); } g.fillStyle = C.acc; g.globalAlpha = .13; g.fill('evenodd'); g.globalAlpha = 1; }
    const draw = (e, on) => { const t = Kernel.tess(e, 72); for (const p of t.parts) { path(p.pts); const hot = on && S.part && S.part.k === 's' && p.id === 's' + S.part.i; g.strokeStyle = hot ? C.warn : on ? C.acc : C.ink; g.lineWidth = hot ? 5 : on ? 3.2 : 2.4; g.lineCap = 'round'; g.stroke(); } };
    for (const e of S.ents) draw(e, e.id === S.sel); if (S.ghost) draw(S.ghost, true);
    for (const e of S.ghost ? S.ents.concat(S.ghost) : S.ents) if (e.t === 'gear') { const q = px([e.x, e.y]); g.beginPath(); g.arc(q[0], q[1], e.m * e.z / 2 * s, 0, 7); g.setLineDash([12, 4, 3, 4]); g.strokeStyle = C.mute; g.lineWidth = 1.2; g.stroke(); g.setLineDash([]); }   // 基準円
    const dot = (p, r, c, f) => { const q = px(p); g.beginPath(); g.arc(q[0], q[1], r, 0, 7); g.fillStyle = f || C.ground; g.fill(); g.strokeStyle = c; g.lineWidth = 2.2; g.stroke(); };
    const e = ent(); if (e) for (const h of handles(e)) if (e.t !== 'line' || e.p.length <= 60) dot(h.p, S.part && S.part.k === 'v' && S.part.i === h.i ? 8 : 6, C.acc, S.part && S.part.k === 'v' && S.part.i === h.i ? C.acc : null);
    if (S.draft) { const p = S.draft.p.concat(S.cur ? [S.cur] : []); path(p); g.strokeStyle = C.acc; g.lineWidth = 3; g.stroke(); S.draft.p.forEach((q, i) => dot(q, i ? 5 : 8, C.acc)); }
    const lab = (d, on) => {
      let x, y; if (d.at) { const q = px(d.at); x = q[0]; y = q[1] - 18; } else { const p = px(d.a), q = px(d.b), ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey) || 1; if (l < 26 && !on) return; x = (p[0] + q[0]) / 2 - ey / l * 20; y = (p[1] + q[1]) / 2 + ex / l * 20; }
      const t = (d.pre || '') + fmt(d.v); g.font = '700 14px "BIZ UDPGothic",sans-serif'; const w = g.measureText(t).width + 14; if (S.labels.some(k => Math.abs(k.x - x) < (k.w + w) / 2 && Math.abs(k.y - y) < 24)) return;
      g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - 12, w, 24, 5) : g.rect(x - w / 2, y - 12, w, 24); g.fillStyle = on ? C.acc : C.ground; g.fill(); g.strokeStyle = on ? C.acc : C.mute; g.lineWidth = 1; g.stroke(); g.fillStyle = on ? C.ground : C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 1); S.labels.push({ ...d, x, y, w, id: on && on.id });
    };
    if (e) for (const d of dims(e)) lab(d, e); for (const q of S.ents) if (q !== e) for (const d of dims(q)) lab(d, null);
    if (S.ghost) for (const d of dims(S.ghost)) lab(d, S.ghost);
    if (S.cur) {
      const q = px(S.cur); g.strokeStyle = C.acc; g.lineWidth = 1; g.beginPath(); g.moveTo(q[0], 0); g.lineTo(q[0], H); g.moveTo(0, q[1]); g.lineTo(W, q[1]); g.stroke(); dot(S.cur, S.snap ? 9 : 5, S.snap ? C.warn : C.acc);
      const l = S.draft && S.draft.p[S.draft.p.length - 1]; let t = `${fmt(S.cur[0])}, ${fmt(S.cur[1])}`; if (l && D(l, S.cur) > 1e-6) t = `${fmt(D(l, S.cur))} mm  ${fmt(Math.atan2(S.cur[1] - l[1], S.cur[0] - l[0]) * 180 / Math.PI)}°`;
      g.font = '700 16px "BIZ UDPGothic",sans-serif'; const w = g.measureText(t).width + 20, x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, q[0])), y = q[1] < 130 ? q[1] + 70 : q[1] - 64; g.fillStyle = C.ink; g.beginPath(); g.rect(x - w / 2, y - 16, w, 32); g.fill(); g.fillStyle = C.ground; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 1);
    }
  }
  return { TOOLS, open, close: () => { const e = S && S.ents; S = null; return e; }, get s() { return S; }, ent, fields, acts, edit, undo, outline, endLine, del, down, move, up, cancel, tap, paint, setTool: t => { if (S.draft) endLine(false); S.tool = t; if (t !== 'select') S.sel = S.part = null; host.change(); }, fmt, uid };
})();
