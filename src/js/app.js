/* 画面と操作の流れ。mode: idle | plane | sketch | feat | measure */
(() => { // 古い Safari は、ただの { } の中の async 関数から外の変数が見えないので、関数で囲む
  const $ = id => document.getElementById(id), K = Kernel, V = K.v, fmt = Sketch.fmt, uid = Sketch.uid, clone = o => JSON.parse(JSON.stringify(o));
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const k in attrs) { const v = attrs[k]; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v === true) n.setAttribute(k, ''); else if (v !== false && v != null) n.setAttribute(k, v); } n.append(...kids.flat(Infinity).filter(x => x != null && x !== false)); return n; };
  const PATH = {
    extrude: 'M4 16.500 12 20l8-3.500-8-3.500zM12 13V3.500M8.500 7 12 3.500 15.500 7', revolve: 'M12 2.500v19M15.500 7.500h4v8h-4zM8.500 6.500C5 7 3 9 3 11.500s2.500 5 6 5.300M6.500 14.300l2.700 2.500-2.700 2.400', hole: 'M3 8.500 12 5l9 3.500-9 3.500zM3 8.500V16l9 3.500 9-3.500V8.500M9.500 8.500a2.500 1 0 1 0 5 0 2.500 1 0 1 0-5 0',
    round: 'M4 20V13A9 9 0 0 1 13 4h7M4 20h16V4', chamfer: 'M4 20v-8l8-8h8v16z', pattern: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', mirror: 'M12 3v18M9 7v10H3zM15 7v10h6z', measure: 'M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2',
    select: 'M6 3v15l4-4 3 6 2.500-1.200-3-5.800H18z', line: 'M5 19 19 5M3 21h4v-4H3zM17 7h4V3h-4z', rect: 'M4 6h16v12H4z', circ: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0', slot: 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z', gear: 'M18.22 10.48 21.51 10.66 21.51 13.34 18.22 13.52 17.47 15.32 19.67 17.77 17.77 19.67 15.32 17.47 13.52 18.22 13.34 21.51 10.66 21.51 10.48 18.22 8.68 17.47 6.23 19.67 4.33 17.77 6.53 15.32 5.78 13.52 2.49 13.34 2.49 10.66 5.78 10.48 6.53 8.68 4.33 6.23 6.23 4.33 8.68 6.53 10.48 5.78 10.66 2.49 13.34 2.49 13.52 5.78 15.32 6.53 17.77 4.33 19.67 6.23 17.47 8.68zM9.4 12a2.6 2.6 0 1 0 5.2 0 2.6 2.6 0 1 0-5.2 0', ngon: 'M12 3.500 19.500 8v8L12 20.500 4.500 16V8z', outline: 'M4 4h16v16H4zM8 8h8v8H8z', x: 'M6 6l12 12M18 6 6 18', plane: 'M3 15 9 6h12l-6 9z'
  };
  const icon = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); p.setAttribute('d', PATH[k]); s.append(p); return s; };
  const NAMES = { extrude: '押し出し', revolve: '回転', hole: '穴', round: '丸み', chamfer: '面取り', pattern: 'パターン', mirror: 'ミラー' }, PL = { XY: '上面 (XY)', XZ: '正面 (XZ)', YZ: '側面 (YZ)' };
  const COLORS = ['#f25c1f', '#e8b71a', '#c9ccd1', '#4a4d55', '#2f7de1', '#d6336c', '#f4f1e8', '#2aa198'], MATS = [['PLA', 1.24], ['ABS', 1.04], ['PETG', 1.27], ['ナイロン', 1.14], ['アルミ A5052', 2.68], ['鉄 SS400', 7.85], ['ステンレス SUS304', 7.93], ['真鍮', 8.5]];

  let doc, hist = [], redo = [], mode = 'idle', steps = [], base = null, draft = null, idx = 0, isNew = false, sel = null, openRow = null, meas = [], dirty = false, onPick = null, planeOff = 0, planeCuts = false;
  const view = { style: 'shade', grid: true, sec: false, ax: 'x', off: 0, flip: false };

  /* ---------- 通知・入力部品 ---------- */
  let tt; const toast = (m, ms = 2600) => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true; }, ms); };
  const hint = m => { $('hint').hidden = !m; $('hint').textContent = m || ''; };
  let P = null;
  function calc(s) {            // 四則演算つき数値入力
    let i = 0; s = s.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-'); const num = () => { if (s[i] === '-') { i++; return -num(); } const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return +m[0]; };
    const term = () => { let a = num(); while (s[i] === '*' || s[i] === '/') { const o = s[i++], b = num(); a = o === '*' ? a * b : a / b; } return a; }; let a = term(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], b = term(); a = o === '+' ? a + b : a - b; } if (i < s.length || !isFinite(a)) throw 0; return Math.round(a * 1e4) / 1e4;
  }
  function pad(f) {
    P = { f, s: fmt(f.v).replace('-', '−'), fresh: true }; const out = el('b'), draw = () => { out.textContent = P.s || '0'; out.className = P.fresh ? 'old' : ''; };
    const press = k => { if (!P) return; if (k === 'OK') { let v; try { v = calc(P.s || '0'); } catch (e) { toast('数値を確認してください'); return; } closePad(); f.set(v); return; } if (k === '⌫') P.s = P.fresh ? '' : P.s.slice(0, -1); else if (k === 'C') P.s = ''; else if (k === '±') P.s = P.s[0] === '−' ? P.s.slice(1) : '−' + P.s; else if ('+−×÷'.includes(k)) { if (P.s || k === '−') P.s += k; } else P.s = (P.fresh ? '' : P.s) + k; P.fresh = false; draw(); };
    P.press = press; $('pad').replaceChildren(el('output', {}, el('span', {}, f.name + (f.u === undefined ? '（mm）' : f.u ? `（${f.u}）` : '')), out), el('div', { class: 'k' }, ['7', '8', '9', '⌫', '4', '5', '6', '×', '1', '2', '3', '÷', '±', '0', '.', '−', 'C', '+', '閉じる', 'OK'].map(k => el('button', { class: k === 'OK' ? 'ok' : /\d|\./.test(k) ? '' : 'op', style: k === '閉じる' ? 'font-size:16px' : null, onclick: () => k === '閉じる' ? closePad() : press(k) }, k)))); draw(); $('pad').hidden = false;
  }
  const closePad = () => { P = null; $('pad').hidden = true; };
  const num = (name, v, set, o = {}) => { const st = o.st || 1, go = d => { let n = Math.round((v + d) * 1e4) / 1e4; if (o.min !== undefined && n < o.min) n = o.min; set(n); }; return el('div', { class: 'f' }, el('span', {}, name), el('div', { class: 'num' }, el('button', { 'aria-label': name + 'を減らす', onclick: () => go(-st) }, '−'), el('button', { class: 'v', onclick: () => pad({ name, v, u: o.u, set: n => { if (o.min !== undefined && n < o.min) { toast(`${name}は ${o.min} 以上にしてください`); return; } set(o.int ? Math.round(n) : n); } }) }, fmt(v), el('small', {}, o.u === undefined ? 'mm' : o.u)), el('button', { 'aria-label': name + 'を増やす', onclick: () => go(st) }, '+'))); };
  const seg = (opts, v, set, name) => el('div', { class: 'f' }, name && el('span', {}, name), el('div', { class: 'seg', role: 'group' }, opts.map(([k, t]) => el('button', { 'aria-pressed': String(k === v), onclick: () => set(k) }, t))));
  const sw = (name, v, set) => el('div', { class: 'f' }, el('span', {}, name), el('button', { class: 'sw', role: 'switch', 'aria-checked': String(!!v), 'aria-label': name, onclick: () => set(!v) }));
  const btn = (t, fn, c = '') => el('button', { class: 'b ' + c, onclick: fn }, t);

  function sheet(title, ...kids) { closePad(); $('sheet').replaceChildren(el('header', {}, el('h2', {}, title), el('button', { class: 'ib', 'aria-label': '閉じる', onclick: closeSheet }, icon('x'))), el('div', { class: 'col' }, kids)); $('sheet').hidden = $('shade').hidden = false; $('sheet').scrollTop = 0; $('sheet').className = $('shade').className = ''; }
  function closeSheet() { const low = $('sheet').className === 'low'; $('sheet').hidden = $('shade').hidden = true; if (low) { insets(); View.fit(); } }
  $('shade').onclick = closeSheet;

  /* ---------- モデルと履歴 ---------- */
  const fresh = () => ({ v: 1, id: 'm' + Date.now().toString(36) + uid(), name: '新しい部品', color: COLORS[0], mat: 0, features: [] });
  const last = () => steps[steps.length - 1];
  function commit(features) { hist.push(JSON.stringify(doc.features)); if (hist.length > 100) hist.shift(); redo = []; doc.features = features; save(); rebuild(); }
  function rebuild() { steps = K.regen(doc.features); K.sweep(); sel = null; show(last()); ui(); }
  function time(back) { if (mode === 'sketch') { Sketch.undo(back); return; } if (mode !== 'idle') return; const a = back ? hist : redo, b = back ? redo : hist; if (!a.length) return; b.push(JSON.stringify(doc.features)); doc.features = JSON.parse(a.pop()); save(); rebuild(); }
  let st1; function save(now) {
    dirty = true; const go = () => { let thumb = ''; if (mode === 'idle') try { thumb = View.snapshot(112) || ''; } catch (e) { /* 縮小画像なし */ } else { const o = Store.get(doc.id); thumb = o ? o.thumb : ''; } const ok = Store.put({ id: doc.id, name: doc.name, updated: Date.now(), body: JSON.stringify(doc), thumb }); Store.LS.set('pcad.cur', doc.id); dirty = false; status(); if (!ok) toast('端末の保存領域が使えません。書き出しでファイルに残してください', 5000); return ok; };
    clearTimeout(st1); if (now) return go(); st1 = setTimeout(go, 700); status();
  }
  function status() { $('name').textContent = doc.name; $('saved').textContent = dirty ? '保存しています…' : Store.get(doc.id) ? Store.text() : '未保存（編集すると自動保存）'; }
  function load(d, sample) {
    if (!d || !Array.isArray(d.features)) throw Error('モデルを読み込めません'); doc = d; doc.color = /^#[\da-f]{6}$/i.test(doc.color) ? doc.color : COLORS[0]; hist = []; redo = []; mode = 'idle'; draft = null; base = null; openRow = null; view.sec = false; dirty = false; View.setColor(doc.color); rebuild(); View.fit(View.isoQ(), null, 1); if (!sample) Store.LS.set('pcad.cur', doc.id);
  }

  /* ---------- 表示 ---------- */
  let shown = null;
  function show(st) {
    shown = st; const s = st && st.solid; let lm = s ? K.stepLM(st) : null;
    if (s && view.sec && mode === 'idle') { const n = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[view.ax], sg = (view.ax === 'z') !== view.flip ? -1 : 1; const t = K.trim(s, V.mul(n, sg), view.off * sg); lm = t.isEmpty() ? null : K.labelMesh(t); }
    View.setBody(lm); View.setGrid(view.grid && mode !== 'sketch', s ? Math.max(100, ...K.props(s).max.map(Math.abs), ...K.props(s).min.map(Math.abs)) * 1.15 : 100); View.look(mode === 'sketch' ? 'ghost' : view.style); hilite();
  }
  function flood(lm, tri, planar) {
    const out = [tri], seen = new Set(out), n = lm.nrm(tri); for (let i = 0; i < out.length; i++) for (let k = 0; k < 3; k++) { const t = out[i], o = lm.he.get(lm.T[t * 3 + (k + 1) % 3] * lm.K + lm.T[t * 3 + k]); if (o === undefined || seen.has(o) || lm.lab[o] !== lm.lab[tri] || (planar && V.dot(lm.nrm(o), n) < .9999)) continue; seen.add(o); out.push(o); } return out;
  }
  function faceInfo(lm, h) { const tris = flood(lm, h.tri), n = lm.nrm(h.tri), planar = tris.every(t => lm.area[t] < 1e-7 || V.dot(lm.nrm(t), n) > .9999), area = tris.reduce((a, t) => a + lm.area[t], 0); return { kind: 'face', tris, n, planar, area, label: lm.labels[h.label], d: V.dot(n, lm.pos(lm.T[h.tri * 3])), p: h.p, lm }; }
  const faceRef = f => ({ t: 'face', label: f.label, n: f.n.map(x => +x.toFixed(6)), d: +f.d.toFixed(4) });
  function hilite() { View.setHi(sel && sel.kind === 'face' && sel.lm === View.lm ? sel.tris : null); }
  function insets() { const t = $('tree').getBoundingClientRect(), wide = innerWidth >= 1000, p = $('panel'), W = View.size[0]; View.inset.l = wide ? t.width : 0; const b = p.hidden ? 0 : p.offsetHeight, side = innerWidth >= 760; View.inset.r = !p.hidden && side ? 352 : 0; View.inset.b = !p.hidden && !side ? b : 0; View.inset.t = 0; if ($('sheet').className === 'low' && !$('sheet').hidden) { if (side) View.inset.r = 352; else View.inset.b = W ? View.size[1] * .4 : 0; } if (W - View.inset.l - View.inset.r < 160) View.inset.l = View.inset.r = 0; View.inv(); }

  View.setPainter((g, C) => {
    const line = (pts, c, w) => { g.beginPath(); pts.forEach((p, i) => { const q = View.scr(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.stroke(); };
    const chain = (lm, ch, c, w) => line(ch.vs.map(lm.pos), c, w), text = (t, x, y) => { g.font = '700 15px "BIZ UDPGothic",sans-serif'; const w = g.measureText(t).width + 16; g.fillStyle = C.ink; g.fillRect(x - w / 2, y - 14, w, 28); g.fillStyle = C.ground; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 1); };
    if (mode === 'sketch') return Sketch.paint(g, C);
    if (sel && sel.kind === 'edge') chain(sel.lm, sel.ch, C.acc, 5);
    if (mode === 'plane') for (const { q, name, c } of planeQuads()) { g.beginPath(); q.forEach((p, i) => { const s = View.scr(p); i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]); }); g.closePath(); g.fillStyle = C.acc; g.globalAlpha = .13; g.fill(); g.globalAlpha = 1; g.strokeStyle = C.acc; g.lineWidth = 2; g.stroke(); const s = View.scr(c); text(name, s[0], s[1]); }
    if (mode === 'feat' && draft) {
      if ((draft.type === 'round' || draft.type === 'chamfer') && base && base.solid) { const lm = K.stepLM(base); for (const e of draft.edges) { const c = K.matchEdge(e, lm.chains); if (c) chain(lm, c, C.acc, 5); } }
      const h = handle(); if (h) { const a = View.scr(h.p0), b = View.scr(h.p1); g.strokeStyle = C.acc; g.lineWidth = 4; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.beginPath(); g.arc(b[0], b[1], 14, 0, 7); g.fillStyle = C.acc; g.fill(); g.strokeStyle = C.ground; g.lineWidth = 3; g.stroke(); text(fmt(draft.depth), b[0] + 48, b[1]); }
      if (draft.type === 'hole' && draft.plane) { const pl = holePlane(); draft.pos.forEach((q, i) => { const s = View.scr(K.toWorld(pl, q.x, q.y)); g.beginPath(); g.arc(s[0], s[1], 9, 0, 7); g.fillStyle = i === selPos ? C.acc : C.ground; g.fill(); g.strokeStyle = C.acc; g.lineWidth = 3; g.stroke(); }); }
      if (draft.type === 'pattern' && draft.kind === 'circ') { const c = draft.ax === 'z' ? [draft.cx, draft.cy, 0] : draft.ax === 'x' ? [0, draft.cx, draft.cy] : [draft.cx, 0, draft.cy], n = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[draft.ax]; g.setLineDash([14, 5, 3, 5]); line([V.mad(c, n, -500), V.mad(c, n, 500)], C.warn, 2); g.setLineDash([]); }
    }
    if (mode === 'measure') { if (meas.length === 2) line([meas[0].p, meas[1].p], C.acc, 3); for (const m of meas) { const s = View.scr(m.p); g.beginPath(); g.arc(s[0], s[1], 7, 0, 7); g.fillStyle = C.acc; g.fill(); g.strokeStyle = C.ground; g.lineWidth = 2.5; g.stroke(); } }
  });

  /* ---------- 画面の組み立て ---------- */
  function ui() {
    status(); $('bUndo').disabled = mode === 'sketch' ? !(Sketch.s && (Sketch.s.undo.length || Sketch.s.draft)) : mode !== 'idle' || !hist.length; $('bRedo').disabled = mode === 'sketch' ? !(Sketch.s && Sketch.s.redo.length) : mode !== 'idle' || !redo.length;
    for (const b of ['bName', 'bView', 'bExport', 'bTree']) $(b).disabled = mode !== 'idle'; if (mode !== 'idle') $('tree').classList.remove('on');
    tools(); tree(); chip(); strip(); panel(); insets(); hilite();
  }
  const tb = (k, t, fn, o = {}) => el('button', { onclick: fn, 'aria-pressed': o.on === undefined ? null : String(o.on), disabled: !!o.dis }, icon(k), t), tx = (t, fn, c = 'txt', o = {}) => el('button', { class: c, onclick: fn, disabled: !!o.dis }, t);
  let toolKey = ''; function tools() {
    const T = $('tools'), has = last() && last().solid; T.hidden = mode === 'feat' && innerWidth < 760; const x = T.scrollLeft; let k = [];
    if (mode === 'idle') k = [...['extrude', 'revolve', 'hole', 'round', 'chamfer', 'pattern', 'mirror'].map((t, i) => tb(t, NAMES[t], () => begin(t), { dis: i > 1 && !has })), tb('measure', '計測', () => { mode = 'measure'; meas = []; sel = null; hint('測りたい点・円・面を 2 つタップ'); ui(); }, { dis: !has })];
    if (mode === 'plane') k = [tx('やめる', cancelPlane), ...Object.keys(PL).map(p => tb('plane', PL[p].split(' ')[0], () => pickPlane({ t: 'datum', p, off: planeOff }))), tx(`ずらし ${fmt(planeOff)} mm`, () => pad({ name: '基準面からのずらし', v: planeOff, set: v => { planeOff = v; ui(); } }))];
    if (mode === 'sketch') { const s = Sketch.s; k = [tx('やめる', cancelSketch), ...Sketch.TOOLS.map(([t, n]) => tb(t, n, () => Sketch.setTool(t), { on: s.tool === t })), s.faceTris && tb('outline', '面の輪郭', Sketch.outline), tx('完了', doneSketch, 'go')].filter(Boolean); }
    if (mode === 'measure') k = [tx('クリア', () => { meas = []; ui(); }), tx('計測を終える', () => { mode = 'idle'; meas = []; hint(); ui(); }, 'go')];
    T.replaceChildren(...k); if (toolKey === mode) T.scrollLeft = x; else T.scrollLeft = 0; toolKey = mode; if (mode === 'feat' && innerWidth >= 760) T.append(tx('設定パネルで寸法を決めてください', () => {}, 'txt', { dis: true }));
  }
  function tree() {
    const T = $('tree'), y = T.scrollTop; const rows = doc.features.map((f, i) => {
      const s = steps[i] || {}, open = openRow === f.id && mode === 'idle', out = [el('button', { class: 'row' + (open ? ' sel' : '') + (f.off_ ? ' off' : ''), onclick: () => { if (mode !== 'idle') return; openRow = open ? null : f.id; ui(); } }, icon(f.type), el('span', {}, f.name), el('em', {}, brief(f)))];
      if (s.err || s.warn) out.push(el('p', { class: 'err' + (s.err ? '' : ' w') }, s.err || s.warn));
      if (open) out.push(el('div', { class: 'ops' }, btn('寸法を編集', () => editFeat(i), 'pri'), f.sk && btn('スケッチ', () => { editFeat(i); enterSketch(false); }), btn(f.off_ ? '有効にする' : '無効にする', () => mut(i, x => { x.off_ = !x.off_; })), btn('名前', () => rename(f.name, n => mut(i, x => { x.name = n; }))), btn('上へ', () => swap(i, -1)), btn('下へ', () => swap(i, 1)), btn('削除', () => { const a = clone(doc.features); a.splice(i, 1); openRow = null; commit(a); toast(`「${f.name}」を削除しました（元に戻せます）`); }, 'bad')));
      return out;
    }).flat();
    T.replaceChildren(el('header', {}, el('h2', {}, 'モデルツリー'), el('button', { class: 'ib x', 'aria-label': '閉じる', onclick: () => T.classList.remove('on') }, icon('x'))), ...(rows.length ? rows : [el('p', { class: 'none' }, 'まだ形状がありません。下の「押し出し」から始めてください。')])); T.scrollTop = y;
  }
  const mut = (i, fn) => { const a = clone(doc.features); fn(a[i]); commit(a); }, swap = (i, d) => { const j = i + d, a = clone(doc.features); if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; commit(a); };
  const brief = f => f.type === 'extrude' ? (f.ext === 'thru' || f.ext === 'thru2' ? '貫通' : fmt(f.depth)) : f.type === 'revolve' ? fmt(f.angle) + '°' : f.type === 'hole' ? 'Ø' + fmt(f.d) : f.type === 'round' ? 'R' + fmt(f.r) : f.type === 'chamfer' ? 'C' + fmt(f.r) : f.type === 'pattern' ? '×' + (f.kind === 'lin' ? f.n1 * (f.two ? f.n2 : 1) : f.n) : '';
  function rename(v, fn) { const i = el('input', { type: 'text', id: 'fName', value: v, maxlength: 60 }), go = () => { const n = i.value.trim(); if (!n) return; closeSheet(); fn(n); }; i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); }); sheet('名前を変更', i, btn('変更する', go, 'pri big')); i.focus(); i.select(); }
  function chip() {
    const c = $('chip'); c.hidden = true; if (mode === 'measure') { const t = measText(); if (!t) return; c.hidden = false; c.replaceChildren(el('p', { style: 'margin:0 4px' }, ...t)); return; }
    if (mode !== 'idle' || !sel) return; c.hidden = false; const own = sel.kind === 'face' ? sel.label.split('/')[0] : null, i = doc.features.findIndex(f => f.id === own), k = [];
    if (sel.kind === 'face') { c.replaceChildren(el('p', {}, (sel.planar ? '平面  ' : '曲面  '), el('b', {}, fmt(sel.area)), ' mm²')); if (sel.planar) k.push(btn('押し出し', () => begin('extrude'), 'pri'), btn('穴', () => begin('hole')), btn('正面から見る', () => { const b = K.basis(sel.n, 0); View.fit(View.frameQ(b.u, b.v, b.n)); })); if (i >= 0) k.push(btn(`「${doc.features[i].name}」を編集`, () => editFeat(i))); }
    else { const q = sel.ch.circ; c.replaceChildren(el('p', {}, ...(q ? [q.full ? '円  ' : '円弧  ', el('b', {}, (q.full ? 'Ø' + fmt(2 * q.r) : 'R' + fmt(q.r))), ` 長さ ${fmt(sel.ch.len)} mm`] : ['エッジ  ', el('b', {}, fmt(sel.ch.len)), ' mm']))); k.push(btn('丸み', () => begin('round'), 'pri'), btn('面取り', () => begin('chamfer'))); }
    c.append(el('div', {}, k));
  }
  function strip() {
    const s = $('strip'); s.hidden = true; if (mode !== 'sketch') return; const S = Sketch.s; let k = [];
    if (S.draft) k = [btn('輪郭を閉じる', () => Sketch.endLine(true), 'pri'), btn('ここで終える', () => Sketch.endLine(false)), btn('1 点戻る', () => Sketch.undo())];
    else { const e = Sketch.ent(); k = Sketch.fields().map(f => el('label', { class: 'mini' }, f.name, el('button', { onclick: () => pad({ ...f, set: v => { if (!f.any && v < (f.min || 0)) { toast('0 以上の値にしてください'); return; } Sketch.edit(() => f.set(v)); } }) }, fmt(f.v) + (f.u || '')))); if (e && e.t === 'gear') { const G = K.gearDims(e); k.push(el('span', { class: 'note', style: 'align-self:center;flex:none;padding:0 6px' }, `基準円 Ø${fmt(2 * G.r)}　歯先円 Ø${fmt(2 * G.ra)}`)); } k.push(...Sketch.acts().map(([t, fn, c]) => btn(t, fn, c || ''))); if (e && e.t === 'line' && !S.part) k.unshift(el('span', { class: 'note', style: 'align-self:center;flex:none;padding:0 6px' }, '辺や頂点をタップで編集')); }
    if (k.length) { s.hidden = false; s.replaceChildren(...k); }
  }

  /* ---------- フィーチャーの設定パネル ---------- */
  let selPos = 0;
  const set = (k, v) => { draft[k] = v; preview(); };
  function panel() {
    const p = $('panel'); if (mode !== 'feat') { p.hidden = true; return; } const y = p.querySelector('.in') ? p.querySelector('.in').scrollTop : 0, d = draft, N = (n, k, o) => num(n, d[k], v => set(k, v), o), st = steps[idx] || {}, cut = d.op === 'cut', q = [];
    const face = d.plane && (d.plane.t === 'face' ? '選択した面' : PL[d.plane.p]);
    if (d.type === 'extrude') {
      q.push(seg([['add', '追加'], ['cut', '除去']], d.op, v => { d.op = v; if (v === 'add' && d.ext.startsWith('thru')) d.ext = 'one'; if (isNew && d.plane.t === 'face') d.rev = v === 'cut'; preview(); }), seg([['one', '片側'], ['sym', '両側均等'], ...(cut ? [['thru', '貫通'], ['thru2', '両側貫通']] : [])], d.ext, v => set('ext', v)));
      if (!d.ext.startsWith('thru')) q.push(N('深さ', 'depth', { min: .01 })); if (d.ext === 'one' || d.ext === 'thru') q.push(sw('向きを反転', d.rev, v => set('rev', v)));
      if (!d.thin) q.push(N('勾配', 'taper', { u: '°', min: -60 })); q.push(sw('薄肉（中空）にする', d.thin, v => set('thin', v))); if (d.thin) q.push(N('肉厚', 'thick', { min: .1, st: .5 }), !cut && N('底の厚み', 'floor', { min: 0, st: .5 }));
    }
    if (d.type === 'revolve') q.push(seg([['add', '追加'], ['cut', '除去']], d.op, v => set('op', v)), seg([['v', '縦軸'], ['h', '横軸']], d.axis, v => set('axis', v), '回転軸'), N('軸の位置', 'off'), N('角度', 'angle', { u: '°', min: 1, st: 15 }), ...(d.angle < 360 ? [sw('両側に均等', d.sym, v => set('sym', v)), sw('向きを反転', d.rev, v => set('rev', v))] : []));
    if (d.sk) q.push(el('div', { class: 'wrap' }, btn('スケッチを編集', () => enterSketch(false)), btn(`面: ${face}`, () => choosePlane(r => { d.plane = r; mode = 'feat'; hint(); preview(); }))), num('面からのずらし', d.plane.off || 0, v => { d.plane.off = v; preview(); }));
    if (d.type === 'hole') {
      const c = { M3: [3.4, 6.5, 3.3, 6.6], M4: [4.5, 8, 4.4, 8.8], M5: [5.5, 9.5, 5.4, 10.8], M6: [6.6, 11, 6.5, 13], M8: [9, 14, 8.6, 17.2], M10: [11, 17.5, 10.8, 21.6] };
      q.push(el('div', { class: 'wrap' }, Object.keys(c).map(m => btn(m, () => { const x = c[m]; d.d = x[0]; d.cd = d.kind === 'cs' ? x[3] : x[1]; d.ch = x[2]; preview(); }))), el('p', { class: 'note' }, 'M3〜M10 はねじを通す穴の寸法です。'), seg([['simple', '単純'], ['cb', 'ザグリ'], ['cs', '皿']], d.kind, v => { d.kind = v; if (v !== 'simple' && d.cd <= d.d) d.cd = d.d * (v === 'cs' ? 2 : 1.7); preview(); }), N('穴径', 'd', { min: .1, st: .5 }));
      if (d.kind !== 'simple') q.push(N(d.kind === 'cb' ? 'ザグリ径' : '皿径（90°）', 'cd', { min: .1, st: .5 })); if (d.kind === 'cb') q.push(N('ザグリ深さ', 'ch', { min: .1, st: .5 })); q.push(sw('貫通', d.thru, v => set('thru', v))); if (!d.thru) q.push(N('深さ', 'depth', { min: .1 }), sw('先端を円すいに（118°）', d.tip, v => set('tip', v)));
      if (d.pos.length) { const o = d.pos[selPos = Math.min(selPos, d.pos.length - 1)]; q.push(el('div', { class: 'wrap' }, d.pos.map((_, i) => btn('穴 ' + (i + 1), () => { selPos = i; ui(); }, i === selPos ? 'pri' : ''))), num('位置 X', o.x, v => { o.x = v; preview(); }), num('位置 Y', o.y, v => { o.y = v; preview(); }), btn('この穴を消す', () => { d.pos.splice(selPos, 1); selPos = 0; preview(); }, 'bad')); }
    }
    if (d.type === 'round' || d.type === 'chamfer') q.push(N(d.type === 'round' ? '半径' : '面取り幅', 'r', { min: .05, st: .5 }), el('p', { class: 'note' }, d.edges.length ? `${d.edges.length} 本のエッジを選択中。タップで追加・解除、面のタップで周囲をまとめて選べます。` : 'エッジをタップして選びます。面をタップすると周囲をまとめて選べます。'), d.edges.length ? btn('選択をすべて解除', () => set('edges', [])) : null);
    if (d.type === 'pattern' || d.type === 'mirror') {
      const s = el('select', { id: 'fTarget', 'aria-label': '対象' }, d.type === 'mirror' && el('option', { value: 'all' }, '形状全体'), doc.features.slice(0, idx).filter(f => !['round', 'chamfer'].includes(f.type) && !(f.type === 'mirror' && f.target === 'all')).map(f => el('option', { value: f.id }, f.name))); s.value = d.target; s.addEventListener('change', () => set('target', s.value)); q.push(el('div', { class: 'f' }, el('span', {}, '対象'), s));
      const xyz = [['x', 'X'], ['y', 'Y'], ['z', 'Z']];
      if (d.type === 'mirror') q.push(seg([['YZ', '左右'], ['XZ', '前後'], ['XY', '上下']], d.plane, v => set('plane', v), '反転'), N('反転面の位置', 'off'));
      else { q.push(seg([['lin', '直線'], ['circ', '円形']], d.kind, v => set('kind', v))); if (d.kind === 'lin') { q.push(seg(xyz, d.ax1, v => set('ax1', v), '方向 1'), N('個数', 'n1', { min: 1, u: '個', int: 1 }), N('間隔', 'd1'), sw('2 方向に並べる', d.two, v => set('two', v))); if (d.two) q.push(seg(xyz, d.ax2, v => set('ax2', v), '方向 2'), N('個数', 'n2', { min: 1, u: '個', int: 1 }), N('間隔', 'd2')); } else { const c = { z: ['X', 'Y'], x: ['Y', 'Z'], y: ['X', 'Z'] }[d.ax]; q.push(seg(xyz, d.ax, v => set('ax', v), '回転軸'), N('個数', 'n', { min: 2, u: '個', int: 1 }), N('全体の角度', 'ang', { u: '°', st: 15 }), N('中心 ' + c[0], 'cx'), N('中心 ' + c[1], 'cy')); } }
    }
    p.hidden = false; p.replaceChildren(el('header', {}, el('h2', {}, draft.name), btn('取消', cancelFeat), btn('完了', okFeat, 'pri')), ...(st.err || st.warn ? [el('p', { class: 'msg' }, st.err || st.warn)] : []), el('div', { class: 'in' }, q.filter(Boolean))); p.querySelector('.in').scrollTop = y;
  }

  /* ---------- フィーチャー操作の流れ ---------- */
  const autoName = t => { const n = doc.features.filter(f => f.type === t).map(f => +(/\d+$/.exec(f.name) || [0])[0]); return NAMES[t] + ' ' + (Math.max(0, ...n) + 1); };
  const edgeRef = c => ({ pairs: c.pairs, mid: c.mid.map(x => +x.toFixed(3)) });
  function begin(type) {
    closePad(); const s = sel, f = { id: uid(), type, name: autoName(type) }; isNew = true; idx = doc.features.length; openRow = null; draft = f; base = last() || null;
    if (type === 'extrude') Object.assign(f, { op: 'add', ext: 'one', rev: false, depth: 10, taper: 0, thin: false, thick: 2, floor: 2, sk: { ents: [] } }); if (type === 'revolve') Object.assign(f, { op: 'add', axis: 'v', off: 0, angle: 360, sym: false, rev: false, sk: { ents: [] } });
    if (f.sk) { const go = r => { f.plane = r; enterSketch(true); }; if (s && s.kind === 'face' && s.planar) go(faceRef(s)); else choosePlane(go); return; }
    if (type === 'hole') { Object.assign(f, { pos: [], d: 6.6, kind: 'simple', cd: 11, ch: 6.5, thru: true, depth: 10, tip: true }); selPos = 0; if (s && s.kind === 'face' && s.planar) { f.plane = faceRef(s); f.pos.push({ id: uid(), ...holeSnap(s.p, K.planeOf(f.plane, null)) }); } hint('面をタップして穴を追加。丸をドラッグで移動'); }
    if (type === 'round' || type === 'chamfer') { Object.assign(f, { r: 2, edges: s && s.kind === 'edge' ? [edgeRef(s.ch)] : [] }); hint('丸めたいエッジをタップ'); if (type === 'chamfer') hint('面取りするエッジをタップ'); }
    if (type === 'pattern' || type === 'mirror') { const own = s && s.kind === 'face' && s.label.split('/')[0], c = doc.features.filter(x => ['extrude', 'revolve', 'hole', 'pattern'].includes(x.type)), t = (c.find(x => x.id === own) || c[c.length - 1] || {}).id; Object.assign(f, type === 'pattern' ? { target: t, kind: 'lin', ax1: 'x', n1: 3, d1: 20, two: false, ax2: 'y', n2: 2, d2: 20, ax: 'z', cx: 0, cy: 0, n: 6, ang: 360 } : { target: 'all', plane: 'YZ', off: 0 }); }
    sel = null; mode = 'feat'; preview();
  }
  function editFeat(i) { closePad(); isNew = false; idx = i; draft = clone(doc.features[i]); draft.off_ = false; base = steps[i - 1] || null; sel = null; mode = 'feat'; selPos = 0; $('tree').classList.remove('on'); if (draft.type === 'hole') hint('面をタップして穴を追加。丸をドラッグで移動'); preview(); }
  function preview() { steps = K.regen([...doc.features.slice(0, idx), draft]); K.sweep(); base = steps[idx - 1] || null; show(steps[idx]); ui(); }
  function okFeat() { const st = steps[idx]; if (st.err) { toast(st.err); return; } const a = clone(doc.features); if (isNew) a.splice(idx, 0, draft); else a[idx] = draft; draft = null; mode = 'idle'; hint(); closePad(); commit(a); const n = steps.filter(s => s.err).length; if (n) toast(`後ろの ${n} 個のフィーチャーを再計算できません。モデルツリーを確認してください`, 4500); }
  function cancelFeat() { draft = null; mode = 'idle'; hint(); closePad(); rebuild(); }

  const planeQuads = () => { const r = last() && last().solid ? Math.min(120, Math.max(20, V.len(V.sub(K.props(last().solid).max, K.props(last().solid).min)) * .42)) : 32; return Object.keys(PL).map(p => { const b = K.basis({ XY: [0, 0, 1], XZ: [0, -1, 0], YZ: [1, 0, 0] }[p], planeOff), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => V.mad(b.o, b.u, i * r, b.v, j * r)); return { p, q, name: PL[p].split(' ')[0], c: V.mad(b.o, b.u, r * .72, b.v, r * .8) }; }); };
  let planeBack = null; function choosePlane(fn) { planeBack = mode === 'feat' ? 'feat' : null; onPick = fn; planeOff = 0; mode = 'plane'; sel = null; show(planeBack ? base : last()); hint('スケッチする面をタップ'); ui(); if (!(last() && last().solid)) View.fit(null, planeQuads().flatMap(q => q.q)); }
  function pickPlane(r) { const f = onPick; onPick = null; hint(); f(r); }
  function cancelPlane() { hint(); onPick = null; closePad(); if (planeBack) { mode = 'feat'; preview(); } else cancelFeat(); }

  let skNew = false; function enterSketch(first) {
    skNew = first; closePad(); steps = K.regen(doc.features.slice(0, idx)); base = steps[idx - 1] || null; const lm = base && base.solid ? K.stepLM(base) : null, pl = K.planeOf(draft.plane, draft.plane.t === 'face' ? lm : null); let tris = null;
    if (lm && draft.plane.t === 'face') { const i = lm.labels.indexOf(draft.plane.label); let b = -1; for (let t = 0; t < lm.nt; t++) if (lm.lab[t] === i && V.dot(lm.nrm(t), pl.n) > .999 && (b < 0 || lm.area[t] > lm.area[b])) b = t; if (b >= 0) tris = flood(lm, b, true); }
    mode = 'sketch'; sel = null; show(base);
    Sketch.open(draft.sk.ents, pl, lm, tris, { change: () => { if (Sketch.s && Sketch.s.ents.length) hint(); else if (Sketch.s && Sketch.s.tool === 'line') hint('点を順にタップ。始点に戻ると閉じます'); ui(); View.inv(); }, live: () => { strip(); View.inv(); }, axis: () => draft.type === 'revolve' ? { h: draft.axis === 'h', off: +draft.off || 0 } : null, edit: l => pad({ name: l.name, v: l.v, set: v => { if (!(v > 0)) { toast('0 より大きい値にしてください'); return; } Sketch.edit(() => l.set(v)); } }) });
    hint(!draft.sk.ents.length ? draft.type === 'revolve' ? '回転軸（一点鎖線）の片側に断面を描く' : 'ドラッグして図形を描く。寸法はタップで変更' : null); const pts = []; if (tris) for (const t of tris) for (let k = 0; k < 3; k++) pts.push(lm.pos(lm.T[t * 3 + k])); for (const e of draft.sk.ents) for (const q of K.tess(e, 24).parts) for (const p of q.pts) pts.push(K.toWorld(pl, p[0], p[1])); pts.push(pl.o);
    if (pts.length < 3) pts.push(K.toWorld(pl, -45, -45), K.toWorld(pl, 45, 45)); View.fit(View.frameQ(pl.u, pl.v, pl.n), pts);
  }
  function doneSketch() {
    if (Sketch.s.draft) Sketch.endLine(Sketch.s.draft.p.length > 2); const e = Sketch.s.ents, p = K.profile({ ents: e }, 48); if (!p.loops.length) { toast(e.length ? '輪郭が閉じていません。始点までつないでください' : '図形を描いてください'); return; } if (p.open) toast('閉じていない線は形状に使われません');
    draft.sk = { ents: clone(e) }; Sketch.close(); closePad(); mode = 'feat'; hint(); preview(); View.fit(View.isoQ());
  }
  function cancelSketch() { Sketch.close(); closePad(); hint(); if (skNew) cancelFeat(); else { mode = 'feat'; preview(); View.fit(View.isoQ()); } }

  /* ---------- 押し出しの深さハンドル ---------- */
  function handle() {
    if (!draft || draft.type !== 'extrude' || draft.ext.startsWith('thru') || !draft.plane) return null; const pl = K.planeOf(draft.plane, draft.plane.t === 'face' && base && base.solid ? K.stepLM(base) : null); let a = [1e9, 1e9], b = [-1e9, -1e9]; for (const l of K.profile(draft.sk, 24).loops) for (const q of l) for (const i of [0, 1]) { a[i] = Math.min(a[i], q[i]); b[i] = Math.max(b[i], q[i]); }
    if (a[0] > b[0]) return null; const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, k = draft.ext === 'sym' ? .5 : 1, s = draft.rev ? -1 : 1; return { pl, k, p0: K.toWorld(pl, x, y), p1: K.toWorld(pl, x, y, s * draft.depth * k) };
  }
  const holePlane = () => K.planeOf(draft.plane, draft.plane.t === 'face' && base && base.solid ? K.stepLM(base) : null);
  function holeSnap(p, pl) {
    const q = K.toLocal(pl, p), s = [.1, .5, 1, 5, 10, 50].find(k => k * View.cam.s >= 5) || 50, tol = 12 / View.cam.s; let r = [0, 1].map(i => Math.abs(q[i]) < tol * .6 ? 0 : Math.round(q[i] / s) * s); const lm = base && base.solid ? K.stepLM(base) : View.lm;
    if (lm) for (const c of lm.chains) if (c.circ) { const o = K.toLocal(pl, c.circ.c); if (Math.abs(o[2]) < .01 && Math.hypot(o[0] - q[0], o[1] - q[1]) < tol) r = [o[0], o[1]]; } return { x: +r[0].toFixed(3), y: +r[1].toFixed(3) };
  }

  /* ---------- 計測 ---------- */
  function measPick(x, y) { const e = View.pickEdge(x, y), lm = View.lm; if (e) { if (e.ch.circ) return { p: e.ch.circ.c, t: (e.ch.circ.full ? '円の中心 Ø' : '円弧の中心 R') + fmt(e.ch.circ.r * (e.ch.circ.full ? 2 : 1)) }; for (const v of [e.ch.vs[0], e.ch.vs[e.ch.vs.length - 1]]) { const s = View.scr(lm.pos(v)); if (Math.hypot(s[0] - x, s[1] - y) < 24) return { p: lm.pos(v), t: '頂点' }; } return { p: e.w, t: `エッジ ${fmt(e.ch.len)} mm` }; } const f = View.pickFace(x, y); if (!f) return null; const i = faceInfo(lm, f); return { p: f.p, n: i.planar ? i.n : null, t: i.planar ? '平面' : '曲面' }; }
  function measText() { if (!meas.length) return null; if (meas.length === 1) return [meas[0].t]; const [a, b] = meas, d = V.sub(b.p, a.p); if (a.n && b.n && Math.abs(V.dot(a.n, b.n)) > .9999) return ['面と面の距離  ', el('b', {}, fmt(Math.abs(V.dot(d, a.n)))), ' mm']; const o = ['距離  ', el('b', {}, fmt(V.len(d))), ` mm（X ${fmt(Math.abs(d[0]))} / Y ${fmt(Math.abs(d[1]))} / Z ${fmt(Math.abs(d[2]))}）`]; if (a.n && b.n) o.push(` 面の角度 ${fmt(180 - Math.acos(Math.max(-1, Math.min(1, V.dot(a.n, b.n)))) * 180 / Math.PI)}°`); return o; }

  /* ---------- 指・ペン・マウス ---------- */
  function tap(x, y, touch) {
    const n = View.cubeAt(x, y); if (n) { if (mode === 'sketch') return; const b = K.basis(n, 0); View.fit(View.frameQ(b.u, b.v, b.n)); return; }
    if (mode === 'sketch') return Sketch.tap(x, y); const tol = touch ? 16 : 9;
    if (mode === 'plane') { const f = View.pickFace(x, y); if (f) { const i = faceInfo(View.lm, f); if (i.planar) return pickPlane({ ...faceRef(i), off: planeOff }); toast('平らな面を選んでください'); return; } for (const { p, q } of planeQuads()) { const s = q.map(View.scr); let c = 0, ok = true; for (let i = 0; i < 4; i++) { const a = s[i], b = s[(i + 1) % 4], z = Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])); if (c && z !== c) ok = false; c = c || z; } if (ok) return pickPlane({ t: 'datum', p, off: planeOff }); } return; }
    if (mode === 'measure') { const m = measPick(x, y); if (m) { if (meas.length > 1) meas = []; meas.push(m); } ui(); return; }
    if (mode === 'feat' && base && base.solid) {
      const lm = K.stepLM(base);
      if (draft.type === 'round' || draft.type === 'chamfer') {
        const e = View.pickEdge(x, y, tol + 4, lm); let cs = []; if (e) cs = [e.ch]; else { const f = View.pickFace(x, y, lm); if (!f) return; const t = new Set(faceInfo(lm, f).tris); cs = lm.chains.filter(c => c.vs.some((v, i) => i && (t.has(lm.he.get(c.vs[i - 1] * lm.K + v)) || t.has(lm.he.get(v * lm.K + c.vs[i - 1]))))); }
        const cur = draft.edges.map(r => K.matchEdge(r, lm.chains)), all = cs.every(c => cur.includes(c)); draft.edges = draft.edges.filter((_, i) => !(all && cs.includes(cur[i]))); if (!all) for (const c of cs) if (!cur.includes(c)) draft.edges.push(edgeRef(c)); preview(); return;
      }
      if (draft.type === 'hole') { if (draft.plane) { const pl = holePlane(), i = draft.pos.findIndex(q => { const s = View.scr(K.toWorld(pl, q.x, q.y)); return Math.hypot(s[0] - x, s[1] - y) < 22; }); if (i >= 0) { selPos = i; ui(); return; } } const f = View.pickFace(x, y, lm); if (!f) return; const i = faceInfo(lm, f); if (!i.planar) { toast('平らな面を選んでください'); return; } if (!draft.plane || !draft.pos.length) { draft.plane = faceRef(i); draft.pos = []; } else if (Math.abs(V.dot(holePlane().n, i.n)) < .999 || Math.abs(K.toLocal(holePlane(), i.p)[2]) > .01) { toast('同じ面の上に置いてください。別の面は新しい「穴」で作れます'); return; } draft.pos.push({ id: uid(), ...holeSnap(f.p, holePlane()) }); selPos = draft.pos.length - 1; preview(); }
      return;
    }
    if (mode !== 'idle') return; const e = View.pickEdge(x, y, tol); if (e) sel = sel && sel.ch === e.ch ? null : { kind: 'edge', ch: e.ch, lm: View.lm }; else { const f = View.pickFace(x, y); sel = f && View.lm.labels[f.label] !== 'cap/section' ? faceInfo(View.lm, f) : null; } chip(); hilite(); View.inv();
  }
  function grab(x, y) { // 1 本指ドラッグを視点操作以外に使うか
    if (mode === 'sketch') return Sketch.down(x, y) ? { move: Sketch.move, up: Sketch.up, cancel: Sketch.cancel, always: true } : null;
    if (mode !== 'feat') return null; const h = handle();
    if (h) { const b = View.scr(h.p1); if (Math.hypot(b[0] - x, b[1] - y) < 30) { const s0 = (draft.rev ? -1 : 1) * draft.depth, a = View.scr(h.pl.o), c = View.scr(V.add(h.pl.o, h.pl.n)); let ax = [c[0] - a[0], c[1] - a[1]]; const l = Math.hypot(...ax); if (l < View.cam.s * .2) ax = [0, -View.cam.s]; const L2 = ax[0] ** 2 + ax[1] ** 2, st = [.1, .5, 1, 5, 10].find(k => k * View.cam.s >= 3) || 10; let lastV = null; return { move: (X, Y) => { let v = s0 + ((X - x) * ax[0] + (Y - y) * ax[1]) / L2 / h.k; v = Math.round(v / st) * st; if (Math.abs(v) < st) v = st * (Math.sign(v) || 1); v = +v.toFixed(3); if (v === lastV) return; lastV = v; draft.depth = Math.abs(v); if (draft.ext === 'one') draft.rev = v < 0; later(preview); }, up() {}, cancel() {} }; } }
    if (draft.type === 'hole' && draft.plane) { const pl = holePlane(), i = draft.pos.findIndex(q => { const s = View.scr(K.toWorld(pl, q.x, q.y)); return Math.hypot(s[0] - x, s[1] - y) < 26; }); if (i >= 0) return { move: (X, Y) => { const q = View.onPlane(X, Y, pl); if (!q) return; Object.assign(draft.pos[i], holeSnap(K.toWorld(pl, q[0], q[1]), pl)); selPos = i; later(preview); }, up() {}, cancel() {} }; }
    return null;
  }
  let raf = 0; const later = f => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (mode === 'feat') f(); }); };
  const pts = new Map(), ov = View.ov; let act = null, moved = false, start = null, multi = false;
  const at = e => { const b = ov.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  ov.addEventListener('pointerdown', e => { closePad(); $('tree').classList.remove('on'); try { ov.setPointerCapture(e.pointerId); } catch (x) { /* 合成イベント */ } const p = at(e); pts.set(e.pointerId, p); if (pts.size === 1) { start = p; moved = multi = false; act = e.button === 0 && !View.cubeAt(...p) && !(mode === 'sketch' && Sketch.s.tool === 'select' && Sketch.s.labels.some(l => Math.abs(p[0] - l.x) < l.w / 2 + 4 && Math.abs(p[1] - l.y) < 16)) ? grab(...p) : null; } else { multi = true; if (act) { act.cancel(); act = null; } } });
  ov.addEventListener('pointermove', e => {
    const o = pts.get(e.pointerId); if (!o) return; const p = at(e); if (pts.size === 1) { if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) > (e.pointerType === 'mouse' ? 3 : 8)) moved = true; pts.set(e.pointerId, p); if (act) { if (moved || act.always) act.move(...p); return; } if (!moved || multi) return; if (mode === 'sketch' || e.buttons & 6 || e.shiftKey) View.pan(p[0] - o[0], p[1] - o[1]); else View.orbit(p[0] - o[0], p[1] - o[1]); return; }
    const k = [...pts.keys()], i = k.indexOf(e.pointerId); if (i > 1) return; const q = pts.get(k[1 - i]), d0 = Math.hypot(o[0] - q[0], o[1] - q[1]), d1 = Math.hypot(p[0] - q[0], p[1] - q[1]); pts.set(e.pointerId, p); View.pan((p[0] - o[0]) / 2, (p[1] - o[1]) / 2); if (d0 > 10 && d1 > 10) View.zoom(d1 / d0, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  });
  const lift = e => { if (!pts.delete(e.pointerId)) return; if (pts.size) return; const p = at(e); if (e.type === 'pointercancel') { if (act) act.cancel(); act = null; return; } if (act) { const a = act; act = null; if (moved || a.always) { a.up(...p); return; } } if (!moved && !multi) tap(...p, e.pointerType !== 'mouse'); };
  ov.addEventListener('pointerup', lift); ov.addEventListener('pointercancel', lift); ov.addEventListener('contextmenu', e => e.preventDefault());
  ov.addEventListener('wheel', e => { e.preventDefault(); View.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), ...at(e)); }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(t, e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.target.matches('input,select')) return; if (P) { const k = { Enter: 'OK', Backspace: '⌫', '-': '−', '*': '×', '/': '÷' }[e.key] || e.key; if (/^(\d|\.|\+|OK|⌫|−|×|÷)$/.test(k)) { e.preventDefault(); P.press(k); return; } }
    if (e.key === 'Escape') { if (P) closePad(); else if (!$('sheet').hidden) closeSheet(); else if (mode === 'sketch') { if (Sketch.s.draft) Sketch.endLine(false); else Sketch.setTool('select'); } else if (mode === 'plane') cancelPlane(); else if (mode === 'feat') cancelFeat(); else if (mode === 'measure') { mode = 'idle'; hint(); ui(); } else { sel = null; ui(); View.inv(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); time(!e.shiftKey); } if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'sketch') Sketch.del(); if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (mode === 'idle') { save(true); toast('保存しました'); } }
  });

  /* ---------- ファイル・書き出し・表示 ---------- */
  let dl = null, dlReady = !(window.claude && claude.use); if (!dlReady) claude.use('downloads').then(d => { dl = d; dlReady = true; }, () => { dlReady = true; });
  async function out(name, data) {
    if (!dlReady) { toast('書き出しの準備中です。数秒後にもう一度押してください'); return; }
    if (dl) { try { await dl.save({ filename: name, data }); toast(`${name} を書き出しました`); } catch (e) { const c = e && e.code; if (c !== 'declined') toast({ rate_limited: '確認画面が開いています。少し待ってからもう一度お試しください', host_unavailable: 'このアプリでは保存できません。Safari や Chrome で開いてください', too_large: 'ファイルが大きすぎます。粗さを下げてください' }[c] || '書き出せませんでした。ブラウザーで開いてお試しください', 5000); } return; }
    if (window.claude) { toast('この画面ではファイルを保存できません。ログインした状態で開いてください', 5000); return; }
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), blob = new Blob([data], { type: 'application/octet-stream' });
    if (ios && navigator.canShare) try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    if (!('download' in HTMLAnchorElement.prototype)) { const r = new FileReader(); r.onload = () => { location.href = r.result; }; r.readAsDataURL(blob); return; } // iOS 12 以前
    const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast(`${name} を書き出しました`);
  }
  const safe = n => n.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'model'; let quality = 96;
  function exportSheet() {
    const s = last() && last().solid; if (!s) { toast('書き出す形状がありません'); return; } const bad = steps.some(x => x.err), r = K.regen(doc.features, quality), t = r[r.length - 1].solid, p = K.props(t), size = p.max.map((v, i) => fmt(v - p.min[i])).join(' × ');
    const big = kb => kb > 1024 ? fmt(kb / 1024) + ' MB' : Math.ceil(kb) + ' KB';
    sheet('書き出し', seg([[48, '粗い'], [96, '標準'], [192, '細かい']], quality, v => { quality = v; exportSheet(); }, '曲面'), el('dl', {}, el('dt', {}, '大きさ'), el('dd', {}, size + ' mm'), el('dt', {}, '三角形'), el('dd', {}, p.tris.toLocaleString() + ' 枚'), el('dt', {}, 'ファイル'), el('dd', {}, '約 ' + big((84 + p.tris * 50) / 1024))), bad && el('p', { class: 'note' }, '計算できないフィーチャーがあります。その部分は含まれません。'),
      btn('STL ファイルを書き出す', () => { const o = K.stl(t, doc.name); out(safe(doc.name) + '.stl', new Blob([o.buf], { type: 'model/stl' })); }, 'pri big'), el('p', { class: 'note' }, '単位は mm、Z 軸が上です。スライサーでそのまま開けます。'),
      btn('編集できるデータ（JSON）を書き出す', () => out(safe(doc.name) + '.json', JSON.stringify({ app: 'pocket-cad', ...doc })), 'big'), el('p', { class: 'note' }, 'JSON は「ファイル」から読み込むと、履歴ごと編集を続けられます。'));
  }
  const ago = t => { const d = new Date(t), n = new Date(), p = x => String(x).padStart(2, '0'); return (d.toDateString() === n.toDateString() ? '今日' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`) + ` ${d.getHours()}:${p(d.getMinutes())}`; };
  const opening = f => { if (dirty) save(true); closeSheet(); try { f(); } catch (e) { console.warn(e); toast('このモデルは開けませんでした'); } };
  let ask = null; function files() {
    const l = Store.list(); sheet('ファイル',
      el('div', { class: 'wrap' }, btn('保存', () => { save(true); toast('保存しました'); files(); }, 'pri'), btn('新規', () => opening(() => load(fresh()))), btn('名前を変更', () => rename(doc.name, n => { doc.name = n; save(); ui(); })), btn('JSON を読み込む', () => $('file').click()), btn('部品の情報', info)),
      el('h3', {}, '保存したモデル'), l.length ? el('ul', { id: 'models' }, l.map(m => el('li', {}, el('button', { class: 'open', onclick: () => opening(() => load(JSON.parse(m.body))) }, m.thumb ? el('img', { src: m.thumb, alt: '' }) : el('i'), el('span', {}, el('b', {}, m.name), el('small', {}, (m.id === doc.id ? '編集中・' : '') + ago(m.updated)))), ask === m.id ? [btn('本当に削除', () => { ask = null; Store.remove(m.id); if (m.id === doc.id) { dirty = false; clearTimeout(st1); load(fresh()); } files(); }, 'bad'), btn('やめる', () => { ask = null; files(); })] : [btn('複製', () => { const d = JSON.parse(m.body); d.id = fresh().id; d.name += ' のコピー'; Store.put({ id: d.id, name: d.name, updated: Date.now(), body: JSON.stringify(d), thumb: m.thumb }); files(); }), btn('削除', () => { ask = m.id; files(); }, 'bad')]))) : el('p', { class: 'note' }, 'まだありません。編集すると自動で保存されます。'),
      el('h3', {}, 'サンプルから始める'), el('div', { class: 'wrap' }, SAMPLES.map(f => btn(f().name, () => opening(() => load(f(), true))))), window.claude ? el('div', { class: 'wrap', style: 'margin-top:8px' }, document.createElement('claude-share'), document.createElement('claude-comment')) : el('p', { class: 'note' }, 'モデルはこの端末のブラウザーの中に保存されます。履歴の消去などで消えることがあるので、大事なものは「STL」から JSON でも書き出しておいてください。別の端末へ移すときも JSON を使います。'));
  }
  $('file').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const d = JSON.parse(await new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ng; r.readAsText(f); })); if (d.app !== 'pocket-cad' || !Array.isArray(d.features)) throw 0; delete d.app; d.id = fresh().id; d.name = String(d.name || f.name).slice(0, 60); opening(() => { load(d); save(true); }); toast('読み込みました'); } catch (x) { toast('ポケットCAD の JSON ファイルではありません'); } });
  function info() {
    const s = last() && last().solid, p = s && K.props(s), i = doc.mat || 0, sl = el('select', { id: 'fMat', 'aria-label': '材料' }, MATS.map((m, k) => el('option', { value: k, selected: k === i }, `${m[0]}（${m[1]} g/cm³）`))); sl.addEventListener('change', () => { doc.mat = +sl.value; save(); info(); });
    sheet('部品の情報', el('div', { class: 'sws' }, COLORS.map(c => el('button', { style: `background:${c}`, 'aria-label': '色 ' + c, 'aria-pressed': String(doc.color === c), onclick: () => { doc.color = c; View.setColor(c); save(); info(); } }))), el('div', { class: 'f' }, el('span', {}, '材料'), sl), p ? el('dl', {}, ...[['質量', fmt(p.vol / 1000 * MATS[i][1]) + ' g'], ['体積', fmt(p.vol / 1000) + ' cm³'], ['表面積', fmt(p.area / 100) + ' cm²'], ['大きさ X', fmt(p.max[0] - p.min[0]) + ' mm'], ['大きさ Y', fmt(p.max[1] - p.min[1]) + ' mm'], ['大きさ Z', fmt(p.max[2] - p.min[2]) + ' mm']].flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])) : el('p', { class: 'note' }, '形状がありません。'));
  }
  function viewSheet(first) {
    const s = last() && last().solid, p = s && K.props(s), i = 'xyz'.indexOf(view.ax), re = () => { K.sweep(); show(last()); View.inv(); };
    const rg = p && el('input', { type: 'range', id: 'fSec', 'aria-label': '断面の位置', min: p.min[i], max: p.max[i], step: (p.max[i] - p.min[i]) / 200, value: view.off }), lab = el('span', {}, `断面の位置 ${fmt(view.off)} mm`); if (rg) rg.addEventListener('input', () => { view.off = +rg.value; lab.textContent = `断面の位置 ${fmt(view.off)} mm`; later2(re); });
    const sec = p && [sw('断面で切って表示', view.sec, v => { view.sec = v; view.off = +((p.min[i] + p.max[i]) / 2).toFixed(2); sel = null; re(); ui(); viewSheet(); }), view.sec && [el('div', {}, lab, rg), seg([['x', 'X'], ['y', 'Y'], ['z', 'Z']], view.ax, v => { view.ax = v; const j = 'xyz'.indexOf(v); view.off = +((p.min[j] + p.max[j]) / 2).toFixed(2); re(); viewSheet(); }, '切る向き'), sw('反対側を残す', view.flip, v => { view.flip = v; re(); viewSheet(); })]];
    sheet('表示', sec, seg([['shade', '塗り'], ['ghost', '半透明'], ['wire', '線だけ']], view.style, v => { view.style = v; re(); viewSheet(); }, '形状'), sw('床のグリッド', view.grid, v => { view.grid = v; re(); viewSheet(); }), el('div', { class: 'wrap' }, btn('全体を表示', closeSheet), btn('斜めから見る', () => { closeSheet(); View.fit(View.isoQ()); })));
    // 断面を動かしながら形状が見えるように、端に寄せて出す
    const S = $('sheet'); S.className = $('shade').className = 'low'; if (first === true) { insets(); View.fit(); }
  }
  let r2 = 0; const later2 = f => { if (!r2) r2 = requestAnimationFrame(() => { r2 = 0; f(); }); };
  $('bTree').onclick = () => $('tree').classList.toggle('on'); $('bName').onclick = files; $('bUndo').onclick = () => time(true); $('bRedo').onclick = () => time(false); $('bView').onclick = () => viewSheet(true); $('bExport').onclick = exportSheet;

  /* ---------- サンプル ---------- */
  const D = (p, off = 0) => ({ t: 'datum', p, off }), Fc = (label, n, d) => ({ t: 'face', label, n, d }), ex = o => ({ type: 'extrude', op: 'add', ext: 'one', rev: false, depth: 10, taper: 0, thin: false, thick: 2, floor: 2, ...o }), hole = o => ({ type: 'hole', d: 6.6, kind: 'simple', cd: 11, ch: 6.5, thru: true, depth: 10, tip: true, ...o }), top = 'base/top';
  const spur = (id, z, bore, x = 0, a = 0, o = {}) => ({ id, t: 'gear', x, y: 0, m: 2, z, pa: 20, bore, bl: .1, xs: 0, a, ...o });
  const SAMPLES = [
    () => ({ ...fresh(), name: '軸受ブラケット', features: [
      ex({ id: 'base', name: 'ベース', plane: D('XY'), sk: { ents: [{ id: 'a', t: 'rect', x: 0, y: 0, w: 96, h: 56, r: 10, a: 0 }] } }),
      ex({ id: 'boss', name: 'ボス', plane: Fc(top, [0, 0, 1], 10), depth: 28, sk: { ents: [{ id: 'a', t: 'circ', x: 0, y: 0, d: 38 }] } }),
      { id: 'fil', type: 'round', name: 'ボス根元の丸み', r: 4, edges: [{ pairs: ['base/top|boss/side/a.s0'], mid: [19, 0, 10] }] },
      ex({ id: 'rib', name: 'リブ', ext: 'sym', depth: 7, plane: D('XZ'), sk: { ents: [{ id: 'a', t: 'line', closed: true, p: [[15, 8], [41, 8], [41, 11], [15, 32]], b: [0, 0, 0, 0], r: [0, 0, 0, 0] }] } }),
      { id: 'mir', type: 'mirror', name: 'リブのミラー', target: 'rib', plane: 'YZ', off: 0 },
      hole({ id: 'bore', name: '軸穴', plane: Fc('boss/top', [0, 0, 1], 38), pos: [{ id: 'a', x: 0, y: 0 }], d: 20, kind: 'cb', cd: 28, ch: 8 }),
      hole({ id: 'bolt', name: 'M6 取付穴', plane: Fc(top, [0, 0, 1], 10), pos: [{ id: 'a', x: 36, y: 17 }] }),
      { id: 'pat', type: 'pattern', name: '取付穴 2×2', target: 'bolt', kind: 'lin', ax1: 'x', n1: 2, d1: -72, two: true, ax2: 'y', n2: 2, d2: -34, ax: 'z', cx: 0, cy: 0, n: 6, ang: 360 },
      { id: 'cha', type: 'chamfer', name: 'ベース上の面取り', r: 1.5, edges: [{ pairs: ['s0', 's1', 's2', 's3', 'c0', 'c1', 'c2', 'c3'].map(s => [top, 'base/side/a.' + s].sort().join('|')), mid: [48, 0, 10] }] }] }),
    () => ({ ...fresh(), name: '電子工作ケース', color: '#2f7de1', features: [
      ex({ id: 'case', name: 'ケース', plane: D('XY'), depth: 24, thin: true, thick: 2, floor: 2, sk: { ents: [{ id: 'a', t: 'rect', x: 0, y: 0, w: 80, h: 50, r: 6, a: 0 }] } }),
      ex({ id: 'post', name: '基板の柱', plane: D('XY', 2), depth: 6, sk: { ents: [{ id: 'a', t: 'circ', x: 32, y: 17, d: 6 }, { id: 'b', t: 'circ', x: 32, y: 17, d: 2.5 }] } }),
      { id: 'pat', type: 'pattern', name: '柱 2×2', target: 'post', kind: 'lin', ax1: 'x', n1: 2, d1: -64, two: true, ax2: 'y', n2: 2, d2: -34, ax: 'z', cx: 0, cy: 0, n: 6, ang: 360 },
      ex({ id: 'usb', name: 'コネクター穴', op: 'cut', plane: Fc('case/side/a.s1', [1, 0, 0], 40), rev: true, depth: 4, sk: { ents: [{ id: 'a', t: 'slot', x: 0, y: 12, l: 6, w: 4, a: 0 }] } }),
      ex({ id: 'vent', name: '通気スリット', op: 'cut', plane: Fc('case/side/a.s0', [0, -1, 0], 25), rev: true, depth: 4, sk: { ents: [{ id: 'a', t: 'slot', x: -20, y: 14, l: 8, w: 2.4, a: 90 }] } }),
      { id: 'vp', type: 'pattern', name: 'スリット ×6', target: 'vent', kind: 'lin', ax1: 'x', n1: 6, d1: 8, two: false, ax2: 'y', n2: 2, d2: 20, ax: 'z', cx: 0, cy: 0, n: 6, ang: 360 }] }),
    () => ({ ...fresh(), name: '段付きフランジ軸', color: '#c9ccd1', mat: 5, features: [
      { id: 'rev', type: 'revolve', name: '軸', op: 'add', plane: D('XZ'), axis: 'v', off: 0, angle: 360, sym: false, rev: false, sk: { ents: [{ id: 'a', t: 'line', closed: true, p: [[0, 0], [30, 0], [30, 8], [14, 8], [14, 40], [10, 40], [10, 62], [0, 62]], b: [0, 0, 0, 0, 0, 0, 0, 0], r: [0, 0, 0, 3, 0, 0, 0, 0] }] } },
      hole({ id: 'bolt', name: '取付穴', plane: Fc('rev/rev/a.s2', [0, 0, 1], 8), pos: [{ id: 'a', x: 23, y: 0 }], d: 5.5 }),
      { id: 'pat', type: 'pattern', name: '円形 ×6', target: 'bolt', kind: 'circ', ax1: 'x', n1: 3, d1: 20, two: false, ax2: 'y', n2: 2, d2: 20, ax: 'z', cx: 0, cy: 0, n: 6, ang: 360 },
      { id: 'cha', type: 'chamfer', name: '軸端の面取り', r: 1.5, edges: [{ pairs: [['rev/rev/a.s5', 'rev/rev/a.s6'].sort().join('|')], mid: [10, 0, 62] }] }] }),
    () => ({ ...fresh(), name: '平歯車のペア', color: '#e8b71a', features: [
      ex({ id: 'gear', name: '歯車 24枚と12枚', plane: D('XY'), depth: 8, sk: { ents: [spur('a', 24, 8), spur('b', 12, 6, 36, 165, { mt: 'a', md: 0 })] } }),
      ex({ id: 'hub', name: 'ハブ', plane: Fc('gear/top', [0, 0, 1], 8), depth: 6, sk: { ents: [{ id: 'a', t: 'circ', x: 0, y: 0, d: 18 }, { id: 'b', t: 'circ', x: 0, y: 0, d: 8 }] } })] })
  ];

  /* ---------- 起動 ---------- */
  async function boot(h = {}) {
    doc = fresh(); await K.init(); $('boot').remove(); View.start();
    let d = null, sample = false; try { const m = Store.get(Store.LS.get('pcad.cur')); if (h.doc) d = h.doc; else if (m && !m.deleted) d = JSON.parse(m.body); } catch (e) { /* 最初から */ } if (!d) { d = SAMPLES[0](); sample = true; }
    insets(); try { load(d, sample); } catch (e) { console.warn(e); load(SAMPLES[0](), true); }
    if (h.dirty) save(); if (h.draft) { isNew = h.isNew; idx = h.idx; draft = h.draft; mode = 'feat'; preview(); if (h.sk) { draft.sk = { ents: h.sk }; enterSketch(h.skNew); } }
    Store.listen((k, ids) => { if (k === 'models') { const m = Store.get(doc.id); if (m && ids.includes(doc.id) && !dirty && mode === 'idle' && !m.deleted) { try { load(JSON.parse(m.body)); toast('別の端末での変更を読み込みました'); } catch (e) { console.warn(e); } } if (!$('sheet').hidden && $('models')) files(); } status(); }); Store.connect();
    if (window.claude && claude.hot && claude.hot.snapshot) claude.hot.snapshot(() => ({ doc, dirty, draft: draft && (draft.plane || !draft.sk) && ['feat', 'sketch'].includes(mode) ? draft : null, isNew, idx, sk: mode === 'sketch' ? Sketch.s.ents : null, skNew }));
  }
  addEventListener('resize', () => { if (steps.length || doc) ui(); }); new MutationObserver(View.theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', View.theme);
  addEventListener('pagehide', () => { if (dirty) save(true); });
  const run = h => boot(h || {}).catch(e => { console.error(e); const b = $('boot') || $('toast'); b.hidden = false; b.style.pointerEvents = 'auto'; b.style.userSelect = b.style.webkitUserSelect = 'text'; b.textContent = '起動できませんでした（' + String(e && e.message || e).slice(0, 160) + '）。ページを再読み込みしても直らないときは、この画面を見せてください。'; });
  if (window.claude && claude.hot && claude.hot.ready) claude.hot.ready(run); else run();
})();
