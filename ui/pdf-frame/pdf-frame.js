/*
 * #36: the PDF viewer's frame. Pacioli, AGPL-3.0-only.
 *
 * Runs in <iframe sandbox="allow-scripts"> (an opaque origin: no cookies,
 * no storage, no access to the app) under its own CSP (server/routes/ui.ts):
 * default-src 'none', so no request but its own scripts. It never gets a URL
 * or the token: the app sends the bytes it fetched and hash-checked as a
 * transferred ArrayBuffer (postMessage), with the words and the theme.
 *
 * pdf.js (pdfjs-dist, Apache-2.0; its legacy build, which carries core-js
 * polyfills, so Firefox ESR and Safari read PDFs too: pdfjs/pdf.min.mjs and
 * pdfjs/pdf.worker.min.mjs only) draws each page to a <canvas>:
 *   - no annotation, form or text layer: links, form fields and JavaScript
 *     actions are drawn as pictures at most, never wired;
 *   - no scripting: pdf.sandbox is not shipped and enableScripting is never
 *     set; XFA off;
 *   - no font, CMap or wasm URL: pdf.js fetches nothing (a PDF needing one
 *     is drawn with fallbacks).
 * The worker: a classic worker from a blob that import()s pdf.worker. An
 * opaque origin cannot start a worker from a URL, and Chrome will not start
 * a *module* worker from its blob (Firefox and Safari do); a classic one
 * with a dynamic import() runs in all three. Where it does not start,
 * pdf.js runs on this frame's thread instead (pdf.worker sets
 * globalThis.pdfjsWorker). 'shown' says which, and why.
 *
 * Messages to the app (parent.postMessage, '*': an opaque origin has no
 * origin to name; the app checks the source window):
 *   ready  → the app may send { type: 'pdf', data, labels, theme, lang, mode }
 *   shown  { pages, worker: 'worker' | 'main-thread', why }
 *   images { images: [{ png, width, height }] }  mode 'print' only (#21, the
 *          till receipt): each page drawn once at print resolution, as PNG
 *          bytes (a transferred ArrayBuffer) with its size in points; the
 *          app prints them. Pictures only, as on screen: nothing else of
 *          the PDF reaches the app.
 *   page   { page, pages }
 *   error  { message }       the PDF could not be read
 *   violation { directive }  a CSP violation inside the frame (counted)
 */
(function () {
  'use strict';
  var app = window.parent;
  function send(msg, transfer) {
    msg.pacioliPdf = 1;
    app.postMessage(msg, '*', transfer || []);
  }
  document.addEventListener('securitypolicyviolation', function (e) {
    send({
      type: 'violation',
      directive: String(e.effectiveDirective || e.violatedDirective || ''),
    });
  });

  var started = false;
  window.addEventListener('message', function (e) {
    if (e.source !== app || started) return;
    var d = e.data;
    if (!d || d.type !== 'pdf' || !(d.data instanceof ArrayBuffer)) return;
    started = true;
    show(d).catch(function (err) {
      fail(err);
    });
  });

  var el = {
    bar: document.querySelector('.bar'),
    prev: document.getElementById('prev'),
    next: document.getElementById('next'),
    zoomIn: document.getElementById('in'),
    zoomOut: document.getElementById('out'),
    fit: document.getElementById('fit'),
    page: document.getElementById('page'),
    zoom: document.getElementById('zoom'),
    pages: document.getElementById('pages'),
    status: document.getElementById('status'),
  };
  var labels = {};
  function word(key, params) {
    var text = String(labels[key] || key);
    for (var k in params || {})
      text = text.split('{' + k + '}').join(params[k]);
    return text;
  }
  function fail(err) {
    el.bar.hidden = true;
    el.pages.textContent = '';
    el.status.textContent = word('failed');
    send({ type: 'error', message: String((err && err.message) || err) });
  }

  var here = new URL('pdfjs/', document.baseURI);
  var PDFJS_URL = new URL('pdf.min.mjs', here).href;
  var WORKER_URL = new URL('pdf.worker.min.mjs', here).href;

  /**
   * A worker from a blob that import()s pdf.worker; null if it does not
   * start (`why` then says why, for the 'shown' message).
   */
  var why = '';
  function moduleWorker() {
    var src =
      'import(' +
      JSON.stringify(WORKER_URL) +
      ').then(function () { postMessage({ pacioliWorker: "ready" }); },' +
      ' function (e) { postMessage({ pacioliWorker: "failed", why: String(e) }); });\n';
    var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    var w;
    try {
      w = new Worker(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      var timer = setTimeout(function () {
        why = 'timeout';
        done(false);
      }, 8000);
      function onMessage(e) {
        if (!e.data) return;
        if (e.data.pacioliWorker === 'ready') done(true);
        else if (e.data.pacioliWorker === 'failed') {
          why = String(e.data.why || 'failed');
          done(false);
        }
      }
      function done(ok) {
        clearTimeout(timer);
        w.removeEventListener('message', onMessage);
        w.removeEventListener('error', onError);
        URL.revokeObjectURL(url);
        if (!ok) w.terminate();
        resolve(ok ? w : null);
      }
      function onError(e) {
        if (e && e.preventDefault) e.preventDefault();
        why = String((e && e.message) || 'error');
        done(false);
      }
      w.addEventListener('message', onMessage);
      w.addEventListener('error', onError);
    });
  }

  var pdfjs = null;
  var doc = null;
  var current = 1;
  var scale = 0; // 0: fit the width
  var task = null;
  var canvas = null;

  async function show(d) {
    labels = d.labels || {};
    if (d.theme === 'dark' || d.theme === 'light')
      document.documentElement.setAttribute('data-theme', d.theme);
    if (typeof d.lang === 'string') document.documentElement.lang = d.lang;
    el.prev.setAttribute('aria-label', word('prev'));
    el.next.setAttribute('aria-label', word('next'));
    el.zoomIn.setAttribute('aria-label', word('zoomIn'));
    el.zoomOut.setAttribute('aria-label', word('zoomOut'));
    el.prev.title = word('prev');
    el.next.title = word('next');
    el.zoomIn.title = word('zoomIn');
    el.zoomOut.title = word('zoomOut');
    el.fit.textContent = word('fit');
    el.status.textContent = word('loading');

    pdfjs = await import(PDFJS_URL);
    var mode = 'worker';
    var port = await moduleWorker();
    var worker = null;
    if (port) {
      worker = new pdfjs.PDFWorker({ port: port });
    } else {
      // pdf.worker sets globalThis.pdfjsWorker: pdf.js then runs it here.
      await import(WORKER_URL);
      mode = 'main-thread';
    }
    pdfjs.GlobalWorkerOptions.workerSrc = WORKER_URL;
    var loading = pdfjs.getDocument({
      data: new Uint8Array(d.data),
      worker: worker || undefined,
      isOffscreenCanvasSupported: false,
      enableXfa: false,
      disableFontFace: false,
      stopAtErrors: false,
      verbosity: 0,
    });
    doc = await loading.promise;
    if (d.mode === 'print') {
      await images();
      send({ type: 'shown', pages: doc.numPages, worker: mode, why: why });
      return;
    }
    el.status.textContent = '';
    el.bar.hidden = false;
    el.prev.addEventListener('click', function () {
      go(current - 1);
    });
    el.next.addEventListener('click', function () {
      go(current + 1);
    });
    el.zoomIn.addEventListener('click', function () {
      zoom(1.25);
    });
    el.zoomOut.addEventListener('click', function () {
      zoom(0.8);
    });
    el.fit.addEventListener('click', function () {
      scale = 0;
      draw();
    });
    window.addEventListener('resize', function () {
      if (scale === 0) draw();
    });
    await draw();
    send({ type: 'shown', pages: doc.numPages, worker: mode, why: why });
  }

  /** Mode 'print': every page as a PNG at 300 dpi (scale 300/72). */
  var PRINT_SCALE = 300 / 72;
  async function images() {
    var out = [];
    var transfer = [];
    for (var n = 1; n <= doc.numPages; n++) {
      var page = await doc.getPage(n);
      var base = page.getViewport({ scale: 1 });
      var viewport = page.getViewport({ scale: PRINT_SCALE });
      var c = document.createElement('canvas');
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      var ctx = c.getContext('2d');
      // Paper is white whatever the theme.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      // intent 'print': no requestAnimationFrame, which a browser holds
      // back in a frame out of sight (this one is), and what prints.
      await page.render({
        canvasContext: ctx,
        viewport: viewport,
        intent: 'print',
        annotationMode: pdfjs.AnnotationMode.ENABLE,
      }).promise;
      var blob = await new Promise(function (resolve, reject) {
        c.toBlob(function (b) {
          if (b) resolve(b);
          else reject(new Error('the page could not be drawn'));
        }, 'image/png');
      });
      var png = await blob.arrayBuffer();
      out.push({ png: png, width: base.width, height: base.height });
      transfer.push(png);
    }
    el.status.textContent = '';
    send({ type: 'images', images: out }, transfer);
  }

  function go(n) {
    if (!doc || n < 1 || n > doc.numPages) return;
    current = n;
    draw().then(function () {
      send({ type: 'page', page: current, pages: doc.numPages });
    });
  }

  function zoom(factor) {
    var s = (scale || shownScale) * factor;
    scale = Math.min(4, Math.max(0.25, s));
    draw();
  }

  var shownScale = 1;
  async function draw() {
    if (!doc) return;
    if (task) {
      task.cancel();
      task = null;
    }
    var page = await doc.getPage(current);
    var base = page.getViewport({ scale: 1 });
    var room = Math.max(120, el.pages.clientWidth - 24);
    var s = scale || room / base.width;
    shownScale = s;
    var viewport = page.getViewport({ scale: s });
    var ratio = window.devicePixelRatio || 1;
    var next = document.createElement('canvas');
    next.width = Math.floor(viewport.width * ratio);
    next.height = Math.floor(viewport.height * ratio);
    next.style.width = Math.floor(viewport.width) + 'px';
    next.style.height = Math.floor(viewport.height) + 'px';
    next.setAttribute('data-test', 'pdf-canvas');
    next.setAttribute('role', 'img');
    next.setAttribute(
      'aria-label',
      word('page', { n: current, count: doc.numPages })
    );
    task = page.render({
      canvasContext: next.getContext('2d'),
      viewport: viewport,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null,
      annotationMode: pdfjs.AnnotationMode.ENABLE,
    });
    try {
      await task.promise;
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      throw err;
    }
    task = null;
    if (canvas) canvas.remove();
    canvas = next;
    el.pages.appendChild(canvas);
    el.page.textContent = word('page', { n: current, count: doc.numPages });
    el.zoom.textContent = Math.round(s * 100) + '%';
    el.prev.disabled = current <= 1;
    el.next.disabled = current >= doc.numPages;
  }

  send({ type: 'ready' });
})();
