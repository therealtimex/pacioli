/*
 * #36: the PDF viewer's frame. Pacioli, AGPL-3.0-only.
 *
 * Runs in <iframe sandbox="allow-scripts"> (an opaque origin: no cookies,
 * no storage, no access to the app) under its own CSP (server/pdfFrame.ts):
 * default-src 'none', so it makes no request at all. The server writes this
 * script and its style into the frame's page, allowed by their hashes; the
 * frame's own requests would go out as another site's, which a web address
 * with a password in front of Pacioli refuses. It never gets a URL or the
 * token: the app sends the bytes it fetched and hash-checked as a
 * transferred ArrayBuffer (postMessage), with the words and the theme, and
 * in the same first message pdf.js itself, which the app fetched. This frame
 * checks both of pdf.js's files against the sha256 the server wrote in
 * below before it runs them (from blob: URLs it makes itself); others are
 * refused, and the app offers Save.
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
 * The worker: a classic worker from a blob that import()s pdf.worker's blob. An
 * opaque origin cannot start a worker from a URL, and Chrome will not start
 * a *module* worker from its blob (Firefox and Safari do); a classic one
 * with a dynamic import() runs in all three. Where it does not start,
 * pdf.js runs on this frame's thread instead (pdf.worker sets
 * globalThis.pdfjsWorker). 'shown' says which, and why.
 *
 * Messages to the app (parent.postMessage, '*': an opaque origin has no
 * origin to name; the app checks the source window):
 *   ready  → the app may send { type: 'pdf', data, code: { lib, worker },
 *            labels, theme, lang, mode } (code: pdf.js's two files' bytes)
 *   shown  { pages, worker: 'worker' | 'main-thread', why }
 *   images { images: [{ png, width, height }] }  mode 'print' only (#21, the
 *          till receipt): each page drawn once at print resolution, as PNG
 *          bytes (a transferred ArrayBuffer) with its size in points; the
 *          app prints them. Pictures only, as on screen: nothing else of
 *          the PDF reaches the app.
 *   page   { page, pages }
 *   error  { message, code } the PDF could not be read; code: true when
 *          pdf.js wasn't the one this page was built with (or couldn't be
 *          checked), so nothing was run
 *   violation { directive }  a CSP violation inside the frame (counted)
 */
(function () {
  'use strict';
  /** sha256 (hex) of pdf.min.mjs and pdf.worker.min.mjs, written in by the
   * server (server/pdfFrame.ts); null as the file is kept: nothing runs. */
  var EXPECTED = /*PDFJS_SHA256*/ null;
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
    var code = d.code;
    if (
      !code ||
      !(code.lib instanceof ArrayBuffer) ||
      !(code.worker instanceof ArrayBuffer)
    )
      return;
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
    send({
      type: 'error',
      message: String((err && err.message) || err),
      code: !!(err && err.pacioliCode),
    });
  }

  function hex(buffer) {
    var bytes = new Uint8Array(buffer);
    var out = '';
    for (var i = 0; i < bytes.length; i++)
      out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }
  /**
   * SHA-256 (FIPS 180-4) of an ArrayBuffer, for where the browser has no
   * crypto.subtle: it has one only at https and at localhost, and Pacioli is
   * also opened at a plain http address in a company's own network. The same
   * check, never skipped; a spec compares it with node's.
   */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  function sha256(buffer) {
    var bytes = new Uint8Array(buffer);
    var n = bytes.length;
    var blocks = ((n + 9 + 63) >> 6) << 4; // 32-bit words, padded
    var w = new Uint32Array(blocks);
    for (var i = 0; i < n; i++) w[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
    w[n >> 2] |= 0x80 << (24 - (n & 3) * 8);
    w[blocks - 2] = Math.floor(n / 0x20000000); // length in bits, high
    w[blocks - 1] = (n << 3) >>> 0; // and low
    var h = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
      0x1f83d9ab, 0x5be0cd19,
    ];
    var m = new Uint32Array(64);
    function rotr(x, r) {
      return (x >>> r) | (x << (32 - r));
    }
    for (var b = 0; b < blocks; b += 16) {
      for (var t = 0; t < 64; t++) {
        if (t < 16) m[t] = w[b + t];
        else {
          var x = m[t - 15];
          var y = m[t - 2];
          var s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
          var s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
          m[t] = (m[t - 16] + s0 + m[t - 7] + s1) >>> 0;
        }
      }
      var A = h[0],
        B = h[1],
        C = h[2],
        D = h[3];
      var E = h[4],
        F = h[5],
        G = h[6],
        H = h[7];
      for (var j = 0; j < 64; j++) {
        var S1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        var ch = (E & F) ^ (~E & G);
        var t1 = (H + S1 + ch + K[j] + m[j]) >>> 0;
        var S0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        var maj = (A & B) ^ (A & C) ^ (B & C);
        var t2 = (S0 + maj) >>> 0;
        H = G;
        G = F;
        F = E;
        E = (D + t1) >>> 0;
        D = C;
        C = B;
        B = A;
        A = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + A) >>> 0;
      h[1] = (h[1] + B) >>> 0;
      h[2] = (h[2] + C) >>> 0;
      h[3] = (h[3] + D) >>> 0;
      h[4] = (h[4] + E) >>> 0;
      h[5] = (h[5] + F) >>> 0;
      h[6] = (h[6] + G) >>> 0;
      h[7] = (h[7] + H) >>> 0;
    }
    var out = new Uint8Array(32);
    for (var k = 0; k < 8; k++)
      for (var q = 0; q < 4; q++)
        out[k * 4 + q] = (h[k] >>> (24 - q * 8)) & 255;
    return out.buffer;
  }
  function digest(buffer) {
    var subtle = window.crypto && window.crypto.subtle;
    return subtle
      ? subtle.digest('SHA-256', buffer)
      : Promise.resolve(sha256(buffer));
  }
  /** pdf.js's two files as a blob: URL each, only if they are the expected. */
  async function checked(code) {
    var refused = new Error('pdf.js is not the one this page was built with');
    refused.pacioliCode = true;
    if (!EXPECTED) throw refused;
    var got = await Promise.all([digest(code.lib), digest(code.worker)]);
    if (hex(got[0]) !== EXPECTED.lib || hex(got[1]) !== EXPECTED.worker)
      throw refused;
    function url(bytes) {
      return URL.createObjectURL(
        new Blob([bytes], { type: 'text/javascript' })
      );
    }
    return { lib: url(code.lib), worker: url(code.worker) };
  }
  var WORKER_URL = '';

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

    var urls = await checked(d.code);
    WORKER_URL = urls.worker;
    pdfjs = await import(urls.lib);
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
      isEvalSupported: false,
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
