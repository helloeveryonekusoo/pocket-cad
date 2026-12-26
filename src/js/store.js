/* 保存: まず端末内（localStorage）、使えるときは本人だけが読めるクラウド領域にも同期する。 */
const Store = (() => {
  const P = 'pcad.m.', mem = new Map(); let col = null, status = 'local', onChange = () => {}, timers = {}, busy = {}, resolveDb;
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }, del: k => { try { localStorage.removeItem(k); } catch (e) { /* 保存領域なし */ } } };
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(P)) try { const m = JSON.parse(localStorage.getItem(k)); if (m && m.id) mem.set(m.id, m); } catch (e) { /* 壊れた項目は無視 */ } } } catch (e) { /* 保存領域なし */ }
  const list = () => [...mem.values()].filter(m => !m.deleted).sort((a, b) => b.updated - a.updated);
  function put(m) { mem.set(m.id, m); const ok = LS.set(P + m.id, JSON.stringify(m)); queue(m.id); return ok; }
  const remove = id => put({ id, name: '', updated: Date.now(), deleted: true, body: '' });
  function queue(id) { if (!col) return; clearTimeout(timers[id]); setStatus('saving'); timers[id] = setTimeout(() => push(id), 1200); }
  async function push(id) {
    if (busy[id]) { busy[id] = 2; return; } busy[id] = 1; const m = mem.get(id);
    try { await col.doc(id).set({ id: m.id, name: m.name, updated: m.updated, deleted: !!m.deleted, body: m.body, thumb: m.thumb || '' }); setStatus('cloud'); }
    catch (e) { console.warn('クラウド保存に失敗', e && e.code); setStatus(e && e.code === 'invalid_argument' && m.body.length > 2e5 ? 'toobig' : 'failed'); }
    const again = busy[id] === 2; busy[id] = 0; if (again) push(id);
  }
  function setStatus(s) { status = s; onChange('status'); }
  async function connect() {
    if (!window.claude || !claude.use) return; const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); if (!db || !user) return; const uid = await user.id(); if (!uid) return;
    col = db.collection('data/users/' + uid); let first = true;
    col.onSnapshot(s => {
      let ch = []; for (const d of s.docs) { const r = d.data(); if (!r || typeof r.id !== 'string' || typeof r.body !== 'string') continue; const l = mem.get(r.id); if (!l || r.updated > l.updated) { const m = { id: r.id, name: String(r.name || ''), updated: +r.updated || 0, deleted: !!r.deleted, body: r.body, thumb: /^data:image\/jpeg;base64,[\w+/=]+$/.test(r.thumb) ? r.thumb : '' }; mem.set(m.id, m); LS.set(P + m.id, JSON.stringify(m)); ch.push(m.id); } }
      if (first && !s.metadata.fromCache) { first = false; const seen = new Map(s.docs.map(d => [d.id, d.data()])); setStatus('cloud'); for (const m of mem.values()) { const r = seen.get(m.id); if (!r ? !m.deleted : r.updated < m.updated) queue(m.id); } }
      if (ch.length) onChange('models', ch);
    }, () => { col = null; setStatus('local'); });
  }
  const text = () => ({ local: 'この端末に保存', saving: '保存しています…', cloud: '保存済み・端末間で同期', failed: 'この端末に保存（同期できません）', toobig: 'この端末に保存（大きすぎて同期不可）' })[status];
  return { list, get: id => mem.get(id), put, remove, connect: () => connect().catch(e => console.warn('同期なし', e)), text, LS, listen: f => { onChange = f; } };
})();
