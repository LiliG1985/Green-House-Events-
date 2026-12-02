/* Builds a proposal PDF in the browser: one 1920x1080 page per slide, with
   a slim strip underneath for clickable video links and prices. Works the same in Safari, Chrome and Edge. */
(function () {
  var W = 1920, H = 1080;

  function loadScript(src) {
    return new Promise(function (ok, bad) {
      if (window.jspdf) return ok();
      var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad;
      document.head.appendChild(s);
    });
  }

  // Fetch an image and return it as a JPEG data URL at slide size.
  function toJpeg(url) {
    return fetch(url, { mode: "cors" }).then(function (r) {
      if (!r.ok) throw new Error("Could not load a slide image");
      return r.blob();
    }).then(function (blob) {
      return new Promise(function (ok, bad) {
        var img = new Image(), u = URL.createObjectURL(blob);
        img.onload = function () {
          var c = document.createElement("canvas"); c.width = W; c.height = H;
          var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
          var s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s;
          g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
          URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", 0.9));
        };
        img.onerror = function () { URL.revokeObjectURL(u); bad(new Error("Could not read a slide image")); };
        img.src = u;
      });
    });
  }

  // Stored as JSON {p: [[label, amount], ...up to 3], n: "note"}; older forms: a bare array, or plain text as one amount.
  function parsePrice(v) {
    var out = { rows: [], note: "" }, o = v;
    if (!v) return out;
    if (typeof v === "string") { try { o = JSON.parse(v); } catch (err) { o = [["", v]]; } }
    var rows = Array.isArray(o) ? o : (o && o.p) || [];
    out.rows = rows.filter(function (r) { return r && r[1]; }).slice(0, 3).map(function (r) { return [String(r[0] || "").slice(0, 30), String(r[1]).slice(0, 40)]; });
    out.note = (!Array.isArray(o) && o && o.n) ? String(o.n).slice(0, 200) : "";
    if (typeof o !== "object") out.rows = [["", String(v).slice(0, 40)]];
    return out;
  }

  // A slim strip under the slide (never on top of it): video buttons on the left,
  // then each price (what it's for above, amount below), and the note underneath.
  var PAD = 60, GOLD = [201, 168, 76], IVORY = [246, 239, 222], ROW = 112, VROW = 70;
  function cells(doc, pr) {
    return pr.rows.map(function (r) {
      doc.setFont("helvetica", "bold"); doc.setFontSize(14); var lw = r[0] ? doc.getTextWidth(r[0].toUpperCase()) + r[0].length * 3 : 0;
      doc.setFont("times", "normal"); doc.setFontSize(32); var aw = doc.getTextWidth(r[1]);
      return { r: r, w: Math.max(lw, aw) };
    });
  }
  function pills(doc, videos) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    return videos.map(function (url, i) { var label = videos.length > 1 ? "VIDEO " + (i + 1) : "WATCH VIDEO"; return { url: url, label: label, w: doc.getTextWidth(label) + label.length * 2.2 + 52 }; });
  }
  function layout(doc, pr, videos) {
    var cs = cells(doc, pr), ps = pills(doc, videos), lines = [];
    var vw = ps.reduce(function (t, p) { return t + p.w + 12; }, 0), cw = cs.reduce(function (t, c) { return t + c.w + 90; }, 0);
    var split = ps.length && cs.length && PAD + vw + 40 + cw > W - PAD;
    if (pr.note) { doc.setFont("times", "italic"); doc.setFontSize(22); lines = doc.splitTextToSize(pr.note, W - PAD * 2); }
    var h = 24 + (split ? VROW : 0) + (cs.length ? ROW : ps.length ? VROW : 0) + (lines.length ? lines.length * 30 + 14 : 0) + 22;
    return { cs: cs, ps: ps, lines: lines, split: split, h: h };
  }
  function strip(doc, lay) {
    var y = H, x = PAD;
    doc.setFillColor(6, 22, 16); doc.rect(0, y, W, lay.h, "F");
    doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(2); doc.line(0, y, W, y);
    y += 24;
    var drawPills = function (cy) {
      lay.ps.forEach(function (p) {
        var py = cy - 16;
        doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(1.4); doc.rect(x, py, p.w, 32, "S");
        doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]); doc.triangle(x + 17, py + 10, x + 17, py + 22, x + 28, py + 16, "F");
        doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]); doc.text(p.label, x + 38, py + 20.6, { charSpace: 2.2 });
        doc.link(x, py, p.w, 32, { url: p.url });
        x += p.w + 12;
      });
    };
    if (lay.split) { drawPills(y + VROW / 2 - 8); x = PAD; y += VROW; }
    else if (lay.ps.length) { drawPills(y + (lay.cs.length ? ROW : VROW) / 2 - 4); if (lay.cs.length) { x += 28; doc.setLineWidth(1); doc.line(x, y + 22, x, y + ROW - 30); x += 50; } }
    if (lay.cs.length) {
      lay.cs.forEach(function (c, i) {
        if (i) { doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(1); doc.line(x - 45, y + 22, x - 45, y + ROW - 30); }
        if (c.r[0]) { doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]); doc.text(c.r[0].toUpperCase(), x, y + 38, { charSpace: 3 }); }
        doc.setFont("times", "normal"); doc.setFontSize(32); doc.setTextColor(IVORY[0], IVORY[1], IVORY[2]); doc.text(c.r[1], x, c.r[0] ? y + 80 : y + 64);
        x += c.w + 90;
      });
      y += ROW;
    } else if (lay.ps.length && !lay.split) y += VROW;
    if (lay.lines.length) {
      doc.setFont("times", "italic"); doc.setFontSize(22); doc.setTextColor(226, 216, 190);
      lay.lines.forEach(function (l, k) { doc.text(l, PAD, y + 10 + k * 30); });
    }
  }

  // slides: [{ url, videos: [..], price }]
  window.GHPDF = {
    parsePrice: parsePrice,
    make: function (title, slides, onProgress) {
      return loadScript("/js/jspdf.umd.min.js").then(function () {
        var doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "px", format: [W, H], hotfixes: ["px_scaling"], compress: true });
        doc.setProperties({ title: title, author: "Greenhouse Events Dubai" });
        var i = 0;
        function next() {
          if (i >= slides.length) return Promise.resolve();
          var s = slides[i];
          var pr = parsePrice(s.price), vids = (s.videos || []).slice(0, 3), lay = layout(doc, pr, vids),
              has = pr.rows.length || pr.note || vids.length;
          return toJpeg(s.url).then(function (data) {
            var ph = has ? H + lay.h : H;
            if (i > 0) doc.addPage([W, ph], "landscape"); else if (has) { doc.deletePage(1); doc.addPage([W, ph], "landscape"); }
            doc.addImage(data, "JPEG", 0, 0, W, H, undefined, "FAST");
            if (has) strip(doc, lay);
            i++; if (onProgress) onProgress(i, slides.length);
            return next();
          });
        }
        return next().then(function () {
          var name = (title || "Proposal").replace(/[\\\/:*?"<>|]+/g, "").trim() || "Proposal";
          doc.save(name + " - Greenhouse Events.pdf");
        });
      });
    }
  };
})();
