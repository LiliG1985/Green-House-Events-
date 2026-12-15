/* Greenhouse slide editor: rebuilds a slide in the house template (background,
   three photos, title band, logo, bio) so photos and text can be changed later. */
(function () {
  "use strict";
  var W = 1920, H = 1080, LW = 700, G = 10, TOP = 595, RX = LW + G, HALF = Math.floor((W - RX - G) / 2);
  var KIT = "/admin/slide-kit/";
  var kit = null, texts = null;

  function loadImg(src, cors) {
    return new Promise(function (ok, bad) {
      var im = new Image(); if (cors) im.crossOrigin = "anonymous";
      im.onload = function () { ok(im); }; im.onerror = function () { bad(new Error("Could not load an image")); };
      im.src = src;
    });
  }
  function loadKit() {
    if (kit) return kit;
    var fonts = [new FontFace("GHPlayfair", "url(" + KIT + "playfair.ttf)"), new FontFace("GHPlex", "url(" + KIT + "plex.ttf)")];
    kit = Promise.all([
      loadImg(KIT + "bg.jpg"), loadImg(KIT + "logo.png"),
      Promise.all(fonts.map(function (f) { return f.load().then(function (x) { document.fonts.add(x); }); })),
      fetch(KIT + "slide-text.json").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
    ]).then(function (r) { texts = r[3]; return { bg: r[0], logo: r[1] }; });
    kit.catch(function () { kit = null; });
    return kit;
  }

  // Draw an image to fill a box, cropping around a focus point (fx, fy: 0..1).
  // z zooms in (1 = fill the box, 2 = twice as close...).
  function fit(g, img, x0, y0, x1, y1, fx, fy, z) {
    var w = x1 - x0, h = y1 - y0, iw = img.width, ih = img.height;
    var s = Math.max(w / iw, h / ih) * (z || 1), cw = w / s, ch = h / s;
    g.drawImage(img, (iw - cw) * fx, (ih - ch) * fy, cw, ch, x0, y0, w, h);
  }
  function wrapWords(g, text, maxW) {
    var words = String(text || "").split(/\s+/).filter(Boolean), lines = [], line = "";
    words.forEach(function (w) {
      var t = line ? line + " " + w : w;
      if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    return lines;
  }
  function wrapChars(text, n) {
    var words = String(text || "").toUpperCase().split(/\s+/).filter(Boolean), lines = [], line = "";
    words.forEach(function (w) { var t = line ? line + " " + w : w; if (t.length > n && line) { lines.push(line); line = w; } else line = t; });
    if (line) lines.push(line);
    return lines;
  }

  // The plain left panel: cream, a fine gold frame, a small heading and the details, one per line.
  function spaced(g, t, cx, y, sp) {
    var w = 0, i; for (i = 0; i < t.length; i++) w += g.measureText(t[i]).width + (i ? sp : 0);
    var x = cx - w / 2; for (i = 0; i < t.length; i++) { g.fillText(t[i], x, y); x += g.measureText(t[i]).width + sp; }
  }
  function plainPanel(g, pn) {
    g.fillStyle = "rgba(251,249,245,0.73)"; g.fillRect(0, 0, LW, H);
    g.strokeStyle = "rgb(201,168,76)"; g.lineWidth = 2; g.strokeRect(41, 41, LW - 82, H - 82);
    g.strokeStyle = "rgb(222,203,150)"; g.lineWidth = 1; g.strokeRect(52.5, 52.5, LW - 105, H - 105);
    var cx = LW / 2, label = String(pn.label || "").trim().toUpperCase(), sub = String(pn.sub || "").trim().toUpperCase();
    var items = String(pn.text || "").split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
    g.textBaseline = "top"; g.textAlign = "left";
    var size, lh, blocks, total;
    for (size = 40; size >= 26; size -= 2) {
      g.font = size + "px GHPlayfair"; lh = Math.round(size * 1.3);
      blocks = items.map(function (t) { return wrapWords(g, t, LW - 210); });
      total = (label ? 100 : 0) + (sub ? 48 : 0) + blocks.reduce(function (a, b) { return a + b.length * lh; }, 0) + Math.max(0, blocks.length - 1) * 44;
      if (total <= H - 220) break;
    }
    var y = Math.round((H - total) / 2);
    if (label) {
      g.font = "23px GHPlex"; g.fillStyle = "rgb(154,120,48)"; spaced(g, label, cx, y, 6); y += 40;
      g.strokeStyle = "rgb(201,168,76)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(cx - 90, y + 20); g.lineTo(cx - 14, y + 20); g.moveTo(cx + 14, y + 20); g.lineTo(cx + 90, y + 20); g.stroke();
      g.beginPath(); g.moveTo(cx, y + 12); g.lineTo(cx + 8, y + 20); g.lineTo(cx, y + 28); g.lineTo(cx - 8, y + 20); g.closePath(); g.stroke(); y += 60;
    }
    if (sub) { g.font = "21px GHPlex"; g.fillStyle = "rgb(120,100,60)"; spaced(g, sub, cx, y, 5); y += 48; }
    g.font = size + "px GHPlayfair"; g.textAlign = "center";
    blocks.forEach(function (ls, i) {
      g.fillStyle = "rgb(30,30,30)"; ls.forEach(function (l) { g.fillText(l, cx, y); y += lh; });
      if (i < blocks.length - 1) { g.fillStyle = "rgb(201,168,76)"; g.beginPath(); g.arc(cx, y + 16, 3, 0, 7); g.fill(); y += 44; }
    });
    g.textAlign = "left";
  }

  function render(canvas, st, k) {
    var g = canvas.getContext("2d");
    if (st.type === "page") {
      // A finished page (e.g. from a pre-built proposal): shown exactly as uploaded.
      canvas._boxes = [];
      g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
      if (st.page) g.drawImage(st.page.img, 0, 0, canvas.width, canvas.height);
      return;
    }
    g.clearRect(0, 0, W, H);
    fit(g, k.bg, 0, 0, W, H, 0.5, 0.5);
    if (st.type === "divider") {
      var lw = Math.min(520, k.logo.width), lh = lw * k.logo.height / k.logo.width;
      if (lh > 420) { lh = 420; lw = lh * k.logo.width / k.logo.height; }
      g.drawImage(k.logo, (W - lw) / 2, 150, lw, lh);
      g.font = "84px GHPlayfair"; g.fillStyle = "rgb(30,30,30)"; g.textAlign = "center"; g.textBaseline = "top";
      var t = String(st.title || "").toUpperCase(), y = 150 + lh + 70;
      g.fillText(t, W / 2, y);
      var tw = g.measureText(t).width; g.strokeStyle = "rgb(184,150,80)"; g.lineWidth = 3;
      g.beginPath(); g.moveTo((W - tw) / 2, y + 121); g.lineTo((W + tw) / 2, y + 121); g.stroke();
      return;
    }
    var ok = function (p) { return p && p.img; }, boxes = [];
    var put = function (p, x0, y0, x1, y1) { fit(g, p.img, x0, y0, x1, y1, p.fx, p.fy, p.z); boxes.push({ p: p, x0: x0, y0: y0, x1: x1, y1: y1 }); };
    var tops;
    if (st.plain) { plainPanel(g, st.panel || {}); tops = st.photos.slice(1).filter(ok); }
    else { var ph = st.photos.filter(ok); if (ph[0]) put(ph[0], 0, 0, LW, H); tops = ph.slice(1); }
    g.fillStyle = "rgb(250,248,244)"; g.fillRect(RX - 4, 0, W - RX + 4, TOP + 5);
    if (tops.length >= 2) {
      put(tops[0], RX, 0, RX + HALF, TOP);
      put(tops[1], RX + HALF + G, 0, W, TOP);
    } else if (tops[0]) put(tops[0], RX, 0, W, TOP);
    canvas._boxes = boxes;
    // title band, white fading to clear
    var band = g.createLinearGradient(RX, 0, RX + 800, 0);
    band.addColorStop(0, "rgba(255,255,255,0.92)"); band.addColorStop(380 / 800, "rgba(255,255,255,0.92)"); band.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = band; g.fillRect(RX, TOP + 28, W - RX, 150);
    // title runs across the band up to the logo; a smaller size only if it would need 3+ lines
    g.fillStyle = "rgb(20,20,20)"; g.textAlign = "left"; g.textBaseline = "top";
    var tmax = W - 185 - 45 - 50 - (RX + 90), tl = [], ts = 54;
    [54, 46, 40].some(function (sz) { ts = sz; g.font = sz + "px GHPlayfair"; tl = wrapWords(g, String(st.title || "").toUpperCase(), tmax); return tl.length <= 2; });
    var step = Math.round(ts * 1.15), ty = TOP + 28 + 75 - tl.length * step / 2 + 4;
    tl.forEach(function (l) { g.fillText(l, RX + 90, ty); ty += step; });
    var lw2 = 185, lh2 = lw2 * k.logo.height / k.logo.width; if (lh2 > 140) { lh2 = 140; lw2 = lh2 * k.logo.width / k.logo.height; }
    g.drawImage(k.logo, W - lw2 - 45, TOP + 30, lw2, lh2);
    // bio: biggest size that fits
    var bx0 = RX + 40, bx1 = W - 40, lines = [], size, lhgt;
    for (size = 29; size >= 20; size--) {
      g.font = size + "px GHPlex"; lhgt = Math.round(size * 1.32);
      lines = wrapWords(g, st.bio, bx1 - bx0);
      if (TOP + 205 + lines.length * lhgt <= H - 25) break;
    }
    var y2 = TOP + 205 + Math.max(0, Math.floor((H - 25 - (TOP + 205) - lines.length * lhgt) / 2)) + 3;
    g.fillStyle = "rgb(25,25,25)"; g.textAlign = "center";
    lines.forEach(function (l) { g.fillText(l, (bx0 + bx1) / 2, y2); y2 += lhgt; });
    return { fits: TOP + 205 + lines.length * lhgt <= H - 25 };
  }

  // Crop a region of the current slide image so existing slides open with their photos in place.
  function cropOf(img, x0, y0, x1, y1) {
    var c = document.createElement("canvas"); c.width = x1 - x0; c.height = y1 - y0;
    c.getContext("2d").drawImage(img, x0 * img.width / W, y0 * img.height / H, (x1 - x0) * img.width / W, (y1 - y0) * img.height / H, 0, 0, c.width, c.height);
    return c;
  }
  function fileToCanvas(file, max) {
    return loadImg(URL.createObjectURL(file)).then(function (im) {
      var s = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas");
      c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); return c;
    });
  }
  function toBlob(canvas, q) { return new Promise(function (ok) { canvas.toBlob(ok, "image/jpeg", q || 0.9); }); }

  window.GHSlideEditor = {
    open: function (o) {
      var sb = o.sb, app = o.app, esc = o.esc, slide = o.slide, bucket = o.bucket, cr = o.create || null, heading = cr ? (cr.proposalId ? "Create one-off slide" : "Create slide") : "Edit slide";
      app.innerHTML = '<div class="pagehead"><div><a href="' + esc(o.back) + '" class="small">&larr; Back</a><h1>' + heading + '</h1></div></div><p class="muted">Loading&hellip;</p>';
      var st = null, canvas, timer, picks = [];
      if (cr) {
        loadKit().then(function (k) {
          st = { type: "artist", title: cr.title || "", bio: cr.bio || "", category: cr.category || "", photos: [null, null, null], plain: false, panel: { label: cr.category || "", sub: "", text: "" }, videos: (cr.videos || []).slice(0, 3) };
          picks = (cr.photos || []).slice(0, 12);
          draw(k);
        }).catch(function (e) { o.fail(e); location.hash = o.back; });
      } else
      Promise.all([loadKit(), loadImg(slide.url + (slide.url.indexOf("?") < 0 ? "?" : "&") + "e=" + Date.now(), true)]).then(function (r) {
        var k = r[0], cur = r[1], d = slide.design || null, txt = (texts && texts[(d && d.origin) || slide.path]) || null;
        var asPage = (d && d.type === "page") || (!d && (/^tpl\//.test(slide.path || "") || /\/media\/(equipment|photobooths)\//.test(slide.url || "")));
        st = { type: asPage ? "page" : (d && d.type) || (txt && txt.type) || "artist", page: { img: cur }, title: (d && d.title) || (txt && txt.title) || slide.title || "", bio: (d && d.bio != null ? d.bio : (txt && txt.bio) || ""), photos: [], plain: !!(d && d.plain), panel: (d && d.panel) || { label: slide.category || "", sub: "", text: "" }, videos: String(slide.video_url || "").split(/\s+/).filter(Boolean).slice(0, 3) };
        var photoLoads = d && d.photos ? d.photos.map(function (p) { return p ? loadImg(p.url, true).then(function (im) { return { img: im, url: p.url, fx: p.fx, fy: p.fy, z: p.z || 1, cut: !!p.cut }; }) : null; })
          : [{ img: cropOf(cur, 0, 0, LW, H), fx: 0.5, fy: 0.5, fresh: true, cut: true }, { img: cropOf(cur, RX, 0, RX + HALF, TOP), fx: 0.5, fy: 0.5, fresh: true, cut: true }, { img: cropOf(cur, RX + HALF + G, 0, W, TOP), fx: 0.5, fy: 0.5, fresh: true, cut: true }];
        return Promise.all(photoLoads).then(function (ps) { st.photos = ps.concat([null, null, null]).slice(0, 3); draw(k); });
      }).catch(function (e) { o.fail(e); location.hash = o.back; });

      function vidBlock() {
        var v = st.videos || [], h = '<div class="se-slot"><h3>Video links <span class="hint">Up to 3 YouTube or Vimeo links, shown as small Video buttons on proposals and PDFs</span></h3>';
        for (var i = 0; i < 3; i++) h += '<input type="url" class="se-vid" data-vid="' + i + '" placeholder="' + (i ? "Video " + (i + 1) + " (optional)" : "Paste a YouTube or Vimeo link") + '" value="' + esc(v[i] || "") + '">';
        return h + (cr && cr.videoHint ? '<p class="note">' + cr.videoHint + "</p>" : "") + "</div>";
      }
      // Reads and tidies the three video boxes; returns null (after a message) if one isn't a video link.
      function readVideos() {
        var out = [], bad = false;
        app.querySelectorAll("[data-vid]").forEach(function (inp) {
          var raw = inp.value.trim(); if (!raw) return;
          var c = o.cleanVideo ? o.cleanVideo(raw) : raw;
          if (!c) { bad = true; inp.classList.add("need"); } else { inp.classList.remove("need"); inp.value = c; out.push(c); }
        });
        if (bad) { o.toast("Please paste YouTube or Vimeo video links only (on Vimeo, use Share → Copy link).", true); return null; }
        st.videos = out.slice(); return out;
      }

      function slot(i) {
        var p = st.photos[i], label = ["Main photo (left)", "Top photo 1", "Top photo 2"][i], pn = st.panel || {};
        var pick = i === 0 ? '<div class="se-left-mode"><span class="hint">Left side</span><button type="button" data-left="photo" class="' + (st.plain ? "" : "on") + '">Photo</button><button type="button" data-left="plain" class="' + (st.plain ? "on" : "") + '">Plain panel</button></div>' : "";
        if (i === 0 && st.plain) return '<div class="se-slot" data-slot="0"><div class="se-slot-head"><strong>Left side: plain panel</strong></div>' + pick +
          '<label class="field">Small heading <span class="hint">e.g. Photo Booths</span><input type="text" id="sePnLabel" value="' + esc(pn.label || "") + '"></label>' +
          '<label class="field">Sub-heading <span class="hint">Optional, e.g. What&rsquo;s included</span><input type="text" id="sePnSub" value="' + esc(pn.sub || "") + '"></label>' +
          '<label class="field">Details <span class="hint">One per line, 3 to 5 works best</span><textarea id="sePnText" rows="5">' + esc(pn.text || "") + "</textarea></label></div>";
        return '<div class="se-slot" data-slot="' + i + '"><div class="se-slot-head"><strong>' + label + "</strong>" +
          '<label class="btn small">' + (p ? "Replace" : "Add photo") + '<input type="file" accept="image/*" hidden data-file="' + i + '"></label>' +
          (p ? '<button type="button" class="linkbtn del" data-remove="' + i + '">Remove</button>' : "") + "</div>" +
          (p ? '<label class="se-range">Zoom<input type="range" min="100" max="400" value="' + Math.round((p.z || 1) * 100) + '" data-z="' + i + '"></label>' +
            '<label class="se-range">Left &harr; Right<input type="range" min="0" max="100" value="' + Math.round(p.fx * 100) + '" data-fx="' + i + '"></label>' +
            '<label class="se-range">Up &harr; Down<input type="range" min="0" max="100" value="' + Math.round(p.fy * 100) + '" data-fy="' + i + '"></label>' +
            '<button type="button" class="btn small" data-reset="' + i + '">Reset framing</button>' : "") + pick + "</div>";
      }
      function draw(k) {
        var isDiv = st.type === "divider", isPage = st.type === "page";
        var cw = isPage && st.page ? st.page.img.width : W, ch = isPage && st.page ? st.page.img.height : H;
        var oneOff = !!(cr && cr.proposalId) || !!(slide && slide.proposal_id);
        var catSel = cr && !cr.proposalId ? '<label class="field">Slide category<select id="seCat"><option value="">No category</option>' + (cr.cats || []).map(function (c) { return "<option" + (c === st.category ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select></label>" : "";
        var pickRow = cr && picks.length && !isDiv ? '<div class="se-picks"><span class="hint">Tap one of this act&rsquo;s photos to put it in the next empty spot</span><div>' +
          picks.map(function (u, i) { return '<button type="button" data-pick-photo="' + i + '"><img src="' + esc(u) + '" alt=""></button>'; }).join("") + "</div></div>" : "";
        app.innerHTML = '<div class="pagehead"><div><a href="' + esc(o.back) + '" class="small">&larr; Back</a><h1>' + heading + '</h1>' + (cr && cr.artistName ? '<p class="muted">For ' + esc(cr.artistName) + "</p>" : "") + (cr && cr.proposalId ? '<p class="muted">Saved in this proposal only, for tailored decor and similar. It won&rsquo;t appear in your slide library.</p>' : "") + "</div>" +
          '<div class="toolbar"><a class="btn" href="' + esc(o.back) + '">Cancel</a><button class="btn primary" type="button" id="seSave">' + (cr ? "Create slide" : "Save slide") + "</button></div></div>" +
          '<div class="se-wrap"><div class="se-preview"><canvas id="seCanvas" width="' + cw + '" height="' + ch + '"></canvas>' + (isDiv || isPage ? "" : '<p class="hint se-howto">Drag a photo on the preview to move it. Scroll over it (or use the Zoom slider) to crop in closer.</p>') + '<p class="note" id="seFit"></p></div>' +
          '<div class="se-form panel">' +
          '<label class="field">Slide type<select id="seType"><option value="artist"' + (isDiv ? "" : " selected") + '>Act slide (photos, name and bio)</option><option value="divider"' + (isDiv ? " selected" : "") + ">Section title (logo and heading)</option>" + (slide ? '<option value="page"' + (isPage ? " selected" : "") + ">Whole page, as uploaded</option>" : "") + "</select></label>" +
          catSel +
          (isPage ? '<p class="note">This page is shown exactly as it was uploaded. To change the words or layout, edit it in Canva, download it as a JPG or PNG and use <strong>Replace page</strong> below. Choose &ldquo;Act slide&rdquo; above only if you want to rebuild it in the Greenhouse layout.</p>' +
            '<label class="field">Page name <span class="hint">Only for you, to find it</span><input type="text" id="seTitle" value="' + esc(st.title) + '"></label>' +
            '<div class="se-slot"><div class="se-slot-head"><strong>Page image</strong><label class="btn small">Replace page<input type="file" accept="image/*" hidden id="sePageFile"></label></div></div>' + vidBlock() + "</div></div>" :
          '<label class="field">' + (isDiv ? "Heading" : oneOff ? "Title" : "Name") + '<input type="text" id="seTitle" value="' + esc(st.title) + '"></label>' +
          (isDiv ? "" : '<label class="field">' + (oneOff ? "Description" : "Bio") + ' <span class="hint">About 60 to 90 words fits best</span><textarea id="seBio" rows="8">' + esc(st.bio) + "</textarea></label>" +
            pickRow + slot(0) + slot(1) + slot(2) + vidBlock()) + "</div></div>");
        canvas = document.getElementById("seCanvas");
        var paint = function () { var res = render(canvas, st, k); var f = document.getElementById("seFit"); if (f) f.textContent = res && !res.fits ? "The bio is a little long, so some text may sit close to the bottom. Try shortening it." : ""; };
        paint();
        var later = function () { clearTimeout(timer); timer = setTimeout(paint, 60); };
        document.getElementById("seType").addEventListener("change", function (e) { st.type = e.target.value; draw(k); });
        document.getElementById("seTitle").addEventListener("input", function (e) { st.title = e.target.value; later(); });
        var pf = document.getElementById("sePageFile");
        if (pf) pf.addEventListener("change", function () {
          var f = pf.files && pf.files[0]; if (!f) return;
          fileToCanvas(f, 2400).then(function (c) { st.page = { img: c, fresh: true }; draw(k); }).catch(o.fail);
        });
        var bio = document.getElementById("seBio"); if (bio) bio.addEventListener("input", function (e) { st.bio = e.target.value; later(); });
        var syncSliders = function () {
          st.photos.forEach(function (p, i) {
            if (!p) return;
            var a = app.querySelector('[data-fx="' + i + '"]'), b = app.querySelector('[data-fy="' + i + '"]'), c = app.querySelector('[data-z="' + i + '"]');
            if (a) a.value = Math.round(p.fx * 100); if (b) b.value = Math.round(p.fy * 100); if (c) c.value = Math.round((p.z || 1) * 100);
          });
        };
        app.querySelectorAll("[data-fx],[data-fy],[data-z]").forEach(function (r) {
          r.addEventListener("input", function () {
            var i = +(r.getAttribute("data-fx") || r.getAttribute("data-fy") || r.getAttribute("data-z")), p = st.photos[i];
            if (r.hasAttribute("data-fx")) p.fx = r.value / 100; else if (r.hasAttribute("data-fy")) p.fy = r.value / 100; else p.z = r.value / 100;
            p.moved = true; later();
          });
        });
        app.querySelectorAll("[data-reset]").forEach(function (b) {
          b.addEventListener("click", function () { var p = st.photos[+b.getAttribute("data-reset")]; p.fx = 0.5; p.fy = 0.5; p.z = 1; p.moved = true; syncSliders(); later(); });
        });
        // Drag a photo on the preview to move it; scroll (or pinch) over it to zoom.
        var boxAt = function (ev) {
          var r = canvas.getBoundingClientRect(), x = (ev.clientX - r.left) * W / r.width, y = (ev.clientY - r.top) * H / r.height;
          var hit = null; (canvas._boxes || []).forEach(function (b) { if (x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1) hit = b; });
          return hit;
        };
        var drag = null;
        canvas.addEventListener("pointerdown", function (ev) {
          var b = boxAt(ev); if (!b) return;
          drag = { b: b, x: ev.clientX, y: ev.clientY }; canvas.setPointerCapture(ev.pointerId); canvas.classList.add("dragging"); ev.preventDefault();
        });
        canvas.addEventListener("pointermove", function (ev) {
          if (!drag) { canvas.style.cursor = boxAt(ev) ? "grab" : ""; return; }
          var r = canvas.getBoundingClientRect(), k2 = W / r.width, p = drag.b.p, b = drag.b;
          var w = b.x1 - b.x0, h = b.y1 - b.y0, iw = p.img.width, ih = p.img.height, s = Math.max(w / iw, h / ih) * (p.z || 1), cw = w / s, ch = h / s;
          var dx = (ev.clientX - drag.x) * k2, dy = (ev.clientY - drag.y) * k2;
          if (iw - cw > 0.5) p.fx = Math.min(1, Math.max(0, p.fx - (dx / s) / (iw - cw)));
          if (ih - ch > 0.5) p.fy = Math.min(1, Math.max(0, p.fy - (dy / s) / (ih - ch)));
          drag.x = ev.clientX; drag.y = ev.clientY; p.moved = true; syncSliders(); later();
        });
        var endDrag = function () { drag = null; canvas.classList.remove("dragging"); };
        canvas.addEventListener("pointerup", endDrag); canvas.addEventListener("pointercancel", endDrag);
        canvas.addEventListener("wheel", function (ev) {
          var b = boxAt(ev); if (!b) return; ev.preventDefault();
          var p = b.p; p.z = Math.min(4, Math.max(1, (p.z || 1) * (ev.deltaY < 0 ? 1.06 : 1 / 1.06))); p.moved = true; syncSliders(); later();
        }, { passive: false });
        app.querySelectorAll("[data-file]").forEach(function (inp) {
          inp.addEventListener("change", function () {
            var f = inp.files && inp.files[0], i = +inp.getAttribute("data-file"); if (!f) return;
            fileToCanvas(f, 2000).then(function (c) { st.photos[i] = { img: c, fx: 0.5, fy: 0.35, fresh: true }; draw(k); }).catch(o.fail);
          });
        });
        app.querySelectorAll("[data-remove]").forEach(function (b) {
          b.addEventListener("click", function () { var i = +b.getAttribute("data-remove"); st.photos[i] = null;
            st.photos = st.plain ? [st.photos[0]].concat(st.photos.slice(1).filter(Boolean), [null, null]).slice(0, 3) : st.photos.filter(Boolean).concat([null, null, null]).slice(0, 3); draw(k); });
        });
        app.querySelectorAll("[data-vid]").forEach(function (inp) {
          inp.addEventListener("input", function () { st.videos = st.videos || []; st.videos[+inp.getAttribute("data-vid")] = inp.value; });
        });
        app.querySelectorAll("[data-left]").forEach(function (b) {
          b.addEventListener("click", function () { st.plain = b.getAttribute("data-left") === "plain"; draw(k); });
        });
        [["sePnLabel", "label"], ["sePnSub", "sub"], ["sePnText", "text"]].forEach(function (x) {
          var el = document.getElementById(x[0]); if (el) el.addEventListener("input", function () { st.panel = st.panel || {}; st.panel[x[1]] = el.value; later(); });
        });
        var cs = document.getElementById("seCat"); if (cs) cs.addEventListener("change", function (ev) { st.category = ev.target.value; });
        app.querySelectorAll("[data-pick-photo]").forEach(function (b) {
          b.addEventListener("click", function () {
            var empty = st.photos.indexOf(null, st.plain ? 1 : 0); if (empty < 0) { o.toast("All three photo spots are full. Remove or replace one first.", true); return; }
            b.disabled = true;
            loadImg(picks[+b.getAttribute("data-pick-photo")], true).then(function (im) {
              var c = document.createElement("canvas"), s = Math.min(1, 2000 / Math.max(im.width, im.height));
              c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
              st.photos[empty] = { img: c, fx: 0.5, fy: 0.35, fresh: true }; draw(k);
            }).catch(function (err) { b.disabled = false; o.fail(err); });
          });
        });
        document.getElementById("seSave").addEventListener("click", function () { if (cr) create(this); else save(this); });
      }

      function uploadPhotos(key, stamp) {
        return Promise.all(st.photos.map(function (p, i) {
          if (!p) return null;
          return toBlob(p.img, 0.9).then(function (blob) {
            var path = "src/" + key + "-" + stamp + "-" + i + ".jpg";
            return sb.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(o.must).then(function () {
              return { url: sb.storage.from(bucket).getPublicUrl(path).data.publicUrl, fx: p.fx, fy: p.fy, z: p.z || 1, cut: false };
            });
          });
        }));
      }
      function create(btn) {
        var isDiv = st.type === "divider", vids = isDiv ? [] : readVideos();
        if (vids === null) return;
        if (!st.title.trim()) { o.toast(isDiv ? "Add a heading first." : cr.proposalId ? "Add a title first." : "Add the act's name first.", true); return; }
        if (!isDiv && !st.photos.some(Boolean) && !st.plain) { o.toast("Add at least one photo first.", true); return; }
        btn.disabled = true; btn.textContent = "Creating...";
        var stamp = Date.now().toString(36), key = "new-" + stamp + Math.random().toString(36).slice(2, 7), path = key + ".jpg";
        (isDiv ? Promise.resolve([]) : uploadPhotos(key, stamp)).then(function (photos) {
          return toBlob(canvas, 0.92).then(function (blob) {
            return sb.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(o.must);
          }).then(function () {
            var q = sb.from("slides").select("sort_order").order("sort_order", { ascending: false }).limit(1);
            if (st.category) q = q.eq("category", st.category);
            return q.then(function (r) { return ((r.data && r.data[0] && r.data[0].sort_order) || 0) + 1; });
          }).then(function (order) {
            var row = { title: st.title.trim(), category: cr.proposalId ? null : (st.category || null), artist_id: cr.artist_id || null, sort_order: cr.proposalId ? 0 : order, path: path,
              url: sb.storage.from(bucket).getPublicUrl(path).data.publicUrl,
              design: { v: 1, type: st.type, title: st.title, bio: st.bio, photos: photos.filter(function () { return true; }), origin: path, plain: !!st.plain, panel: st.panel || null } };
            if (cr.proposalId) row.proposal_id = cr.proposalId;
            if (vids.length) row.video_url = vids.join("\n");
            return sb.from("slides").insert(row).select("id").single().then(function (r) {
              if (r.error && /design/.test(r.error.message || "")) throw new Error("Run the slide-editor SQL in Supabase first, then try again.");
              if (r.error && /proposal_id/.test(r.error.message || "")) throw new Error("Run the add-one-off-slides SQL in Supabase first, then try again.");
              return o.must(r);
            }).then(function (created) {
              if (!cr.proposalId) return null;
              // Put the one-off slide at the end of its proposal.
              return sb.from("proposal_slides").select("position").eq("proposal_id", cr.proposalId).order("position", { ascending: false }).limit(1).then(function (r) {
                var pos = r.data && r.data[0] ? r.data[0].position + 1 : 0;
                return sb.from("proposal_slides").insert({ proposal_id: cr.proposalId, slide_id: created.id, position: pos }).then(o.must);
              });
            });
          });
        }).then(function () { o.toast(cr.proposalId ? "One-off slide added to this proposal" : "Slide created"); location.hash = o.back; })
          .catch(function (err) { o.fail(err); btn.disabled = false; btn.textContent = "Create slide"; });
      }

      function savePage(btn) {
        var vids = readVideos(); if (vids === null) return;
        btn.disabled = true; btn.textContent = "Saving...";
        var stamp = Date.now().toString(36), origin = (slide.design && slide.design.origin) || slide.path || null, fresh = st.page && st.page.fresh;
        var newPath = fresh ? (origin ? origin.replace(/\.jpg$/i, "") : slide.id) + "-e" + stamp + ".jpg" : slide.path;
        (fresh ? toBlob(canvas, 0.9).then(function (blob) {
          return sb.storage.from(bucket).upload(newPath, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(o.must);
        }) : Promise.resolve()).then(function () {
          var row = { design: { v: 1, type: "page", title: st.title, bio: "", photos: [], origin: origin }, video_url: vids.length ? vids.join("\n") : null };
          if (st.title.trim()) row.title = st.title.trim();
          if (fresh) { row.path = newPath; row.url = sb.storage.from(bucket).getPublicUrl(newPath).data.publicUrl; }
          return sb.from("slides").update(row).eq("id", slide.id).then(o.must);
        }).then(function () { return fresh && slide.path && slide.path !== newPath ? sb.storage.from(bucket).remove([slide.path]) : null; })
          .then(function () { o.toast("Slide saved"); location.hash = o.back; })
          .catch(function (e) { o.fail(e); btn.disabled = false; btn.textContent = "Save slide"; });
      }
      function save(btn) {
        if (st.type === "page") return savePage(btn);
        var vids = st.type === "divider" ? (st.videos || []) : readVideos();
        if (vids === null) return;
        btn.disabled = true; btn.textContent = "Saving...";
        var stamp = Date.now().toString(36), origin = (slide.design && slide.design.origin) || slide.path || null;
        var uploads = st.type === "divider" ? [] : st.photos.map(function (p, i) {
          if (!p) return Promise.resolve(null);
          if (!p.fresh && p.url) return Promise.resolve({ url: p.url, fx: p.fx, fy: p.fy, z: p.z || 1, cut: !!p.cut });
          var c = p.img;
          return toBlob(c, 0.9).then(function (blob) {
            var path = "src/" + slide.id + "-" + stamp + "-" + i + ".jpg";
            return sb.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(o.must).then(function () {
              return { url: sb.storage.from(bucket).getPublicUrl(path).data.publicUrl, fx: p.fx, fy: p.fy, z: p.z || 1, cut: !!p.cut };
            });
          });
        });
        var newPath = (origin ? origin.replace(/\.jpg$/i, "") : slide.id) + "-e" + stamp + ".jpg";
        Promise.all(uploads).then(function (photos) {
          return toBlob(canvas, 0.92).then(function (blob) {
            return sb.storage.from(bucket).upload(newPath, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(o.must);
          }).then(function () {
            var design = { v: 1, type: st.type, title: st.title, bio: st.bio, photos: st.type === "divider" ? [] : photos, origin: origin, plain: !!st.plain, panel: st.panel || null };
            var row = { url: sb.storage.from(bucket).getPublicUrl(newPath).data.publicUrl, path: newPath, design: design };
            if (st.title.trim()) row.title = st.title.trim();
            if (st.type !== "divider") row.video_url = vids.length ? vids.join("\n") : null;
            return sb.from("slides").update(row).eq("id", slide.id).then(function (r) {
              if (r.error && /design/.test(r.error.message || "")) throw new Error("Run the slide-editor SQL in Supabase first, then save again.");
              return o.must(r);
            });
          }).then(function () {
            var old = [];
            if (slide.path && slide.path !== newPath) old.push(slide.path);
            (slide.design && slide.design.photos || []).forEach(function (p) {
              if (!p) return; var keep = photos.some(function (q) { return q && q.url === p.url; });
              var m = !keep && String(p.url).match(/\/slides\/(src\/[^?]+)/); if (m) old.push(m[1]);
            });
            return old.length ? sb.storage.from(bucket).remove(old) : null;
          });
        }).then(function () { o.toast("Slide saved"); location.hash = o.back; })
          .catch(function (e) { o.fail(e); btn.disabled = false; btn.textContent = "Save slide"; });
      }
    },
    render: render
  };
})();
