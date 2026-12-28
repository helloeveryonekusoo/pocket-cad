/* 古い Safari に無い機能の代わり（iOS 12 以降が目標） */
(function () {
  if (!window.globalThis) window.globalThis = window;
  var E = Element.prototype;
  if (!E.replaceChildren) E.replaceChildren = function () { while (this.firstChild) this.removeChild(this.firstChild); this.append.apply(this, arguments); };
  if (!E.setPointerCapture) E.setPointerCapture = function () {};
  // iOS 13 以前。MediaQueryList が window から見えない版もあるので matchMedia 側で補う
  if (!window.matchMedia('all').addEventListener) { var mm = window.matchMedia; window.matchMedia = function (q) { var m = mm.call(window, q); if (!m.addEventListener) m.addEventListener = function (t, f) { m.addListener(f); }; return m; }; }
  if (!window.ResizeObserver) window.ResizeObserver = function (cb) { this.observe = function (n) { var w = -1, h = -1; setInterval(function () { var b = n.getBoundingClientRect(); if (b.width !== w || b.height !== h) { w = b.width; h = b.height; cb(); } }, 150); }; };
  if (!window.PointerEvent) document.addEventListener('DOMContentLoaded', function () { // タッチ → ポインターイベント
    var ov = document.getElementById('ov');
    function send(type, p, e, id, kind) { var v = new Event(type, { cancelable: true }); v.clientX = p.clientX; v.clientY = p.clientY; v.pointerId = id; v.pointerType = kind; v.button = kind === 'mouse' ? e.button : 0; v.buttons = kind === 'mouse' ? e.buttons || (type === 'pointerup' ? 0 : 1) : 1; v.shiftKey = e.shiftKey; ov.dispatchEvent(v); }
    [['touchstart', 'pointerdown'], ['touchmove', 'pointermove'], ['touchend', 'pointerup'], ['touchcancel', 'pointercancel']].forEach(function (m) { ov.addEventListener(m[0], function (e) { e.preventDefault(); for (var i = 0; i < e.changedTouches.length; i++) send(m[1], e.changedTouches[i], e, e.changedTouches[i].identifier + 2, 'touch'); }, { passive: false }); });
    var on = false; ov.addEventListener('mousedown', function (e) { on = true; send('pointerdown', e, e, 1, 'mouse'); });
    window.addEventListener('mousemove', function (e) { if (on) send('pointermove', e, e, 1, 'mouse'); }); window.addEventListener('mouseup', function (e) { if (on) { on = false; send('pointerup', e, e, 1, 'mouse'); } });
  });
  // flex の gap が効くか（iOS 14.5 未満は効かない）
  document.addEventListener('DOMContentLoaded', function () { var d = document.createElement('div'); d.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden'; d.appendChild(document.createElement('i')); d.appendChild(document.createElement('i')); document.body.appendChild(d); if (d.scrollHeight !== 1) document.documentElement.classList.add('nogap'); document.body.removeChild(d); });
  // ファイル共有が使える iOS だけ、ホーム画面から全画面で開けるようにする（使えない版では書き出せなくなるため）
  var share = false; try { share = navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.stl', { type: 'application/octet-stream' })] }); } catch (e) { /* 共有なし */ }
  if (share) ['apple-mobile-web-app-capable', 'mobile-web-app-capable'].forEach(function (n) { var m = document.createElement('meta'); m.name = n; m.content = 'yes'; document.head.appendChild(m); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
})();
