/* Builds a proposal PDF in the browser: one 1920x1080 page per slide, with
   small clickable video links and prices along the foot of the main photo. Works the same in Safari, Chrome and Edge. */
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
  function toJpeg(url, fade) {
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
          if (fade) {
            var gr = g.createLinearGradient(0, H - fade, 0, H);
            gr.addColorStop(0, "rgba(6,22,16,0)"); gr.addColorStop(0.35, "rgba(6,22,16,0.35)"); gr.addColorStop(1, "rgba(6,22,16,0.86)");
            g.fillStyle = gr; g.fillRect(0, H - fade, 700, fade);
          }
          URL.revokeObjectURL(u); ok(c.toDataURL("image/jpeg", 0.9));
        };
        img.onerror = function () { URL.revokeObjectURL(u); bad(new Error("Could not read a slide image")); };
        img.src = u;
      });
    });
  }

  // Stored as JSON {p: [[label, amount], ...up to 6], n: "note"}; older forms: a bare array, or plain text as one amount.
  function parsePrice(v) {
    var out = { rows: [], note: "" }, o = v;
    if (!v) return out;
    if (typeof v === "string") { try { o = JSON.parse(v); } catch (err) { o = [["", v]]; } }
    var rows = Array.isArray(o) ? o : (o && o.p) || [];
    out.rows = rows.filter(function (r) { return r && r[1]; }).slice(0, 6).map(function (r) { return [String(r[0] || "").slice(0, 30), String(r[1]).slice(0, 40)]; });
    out.note = (!Array.isArray(o) && o && o.n) ? String(o.n).slice(0, 200) : "";
    if (typeof o !== "object") out.rows = [["", String(v).slice(0, 40)]];
    return out;
  }

  // A quiet caption at the foot of the main photo: small video links, then the
  // prices (what each is for on the left, amount on the right) and a note.
  var L = 46, R = 654, GOLD = [201, 168, 76], IVORY = [246, 239, 222];
  function alpha(doc, a) { doc.setGState(new doc.GState({ opacity: a })); }
  function layout(doc, pr, videos) {
    var rows = pr.rows, lines = [];
    if (pr.note) { doc.setFont("times", "italic"); doc.setFontSize(21); lines = doc.splitTextToSize(pr.note, R - L); }
    // A row whose label and amount won't fit side by side gets two lines: label, then the amount (wrapped if long).
    var rowLines = rows.map(function (r) {
      doc.setFont("times", "normal"); doc.setFontSize(25);
      var aw = doc.getTextWidth(r[1]), lw = 0;
      if (r[0]) { doc.setFont("helvetica", "bold"); doc.setFontSize(14); lw = doc.getTextWidth(r[0].toUpperCase()) + r[0].length * 3; }
      if (lw + aw + 24 <= R - L) return null;
      doc.setFont("times", "normal"); doc.setFontSize(25);
      return doc.splitTextToSize(r[1], R - L);
    });
    var rowHs = rowLines.map(function (ls) { return ls ? 42 + ls.length * 30 : 44; });
    var priceH = rows.length ? rowHs.reduce(function (a, b) { return a + b; }, 0) + 14 : 0, noteH = lines.length ? lines.length * 26 + (rows.length ? 8 : 0) : 0,
        vidH = videos.length ? 32 + (priceH || noteH ? 22 : 0) : 0;
    return { lines: lines, rowLines: rowLines, rowHs: rowHs, priceH: priceH, vidH: vidH, blockH: vidH + priceH + noteH };
  }
  function caption(doc, pr, videos, lay) {
    var rows = pr.rows, rowH = 44, pillH = 32, lines = lay.lines, priceH = lay.priceH, vidH = lay.vidH, blockH = lay.blockH, bottom = H - 40, y;
    y = bottom - blockH;
    // video links
    if (videos.length) {
      var px = L;
      videos.forEach(function (url, i) {
        var label = videos.length > 1 ? "VIDEO " + (i + 1) : "WATCH VIDEO";
        doc.setFont("helvetica", "bold"); doc.setFontSize(13);
        var tw = doc.getTextWidth(label) + label.length * 2.2, bw = tw + 52;
        alpha(doc, 0.5); doc.setFillColor(4, 16, 11); doc.rect(px, y, bw, pillH, "F"); alpha(doc, 1);
        doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(1.4); doc.rect(px, y, bw, pillH, "S");
        doc.setFillColor(GOLD[0], GOLD[1], GOLD[2]); doc.triangle(px + 17, y + 10, px + 17, y + pillH - 10, px + 28, y + pillH / 2, "F");
        doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]); doc.text(label, px + 38, y + pillH / 2 + 4.6, { charSpace: 2.2 });
        doc.link(px, y, bw, pillH, { url: url });
        px += bw + 10;
      });
      y += vidH;
    }
    // prices
    if (rows.length) {
      doc.setDrawColor(GOLD[0], GOLD[1], GOLD[2]); doc.setLineWidth(2); doc.line(L, y, L + 56, y);
      y += 14;
      var ry = y;
      rows.forEach(function (r, i) {
        var two = lay.rowLines && lay.rowLines[i], base = ry + 29;
        if (i) { alpha(doc, 0.3); doc.setLineWidth(1); doc.line(L, ry, R, ry); alpha(doc, 1); }
        if (r[0]) { doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]); doc.text(r[0].toUpperCase(), L, base - 1, { charSpace: 3 }); }
        doc.setFont("times", "normal"); doc.setFontSize(25); doc.setTextColor(IVORY[0], IVORY[1], IVORY[2]);
        if (two) two.forEach(function (l, k) { var by = ry + (r[0] ? 56 : 26) + k * 30; if (r[0]) doc.text(l, R - doc.getTextWidth(l), by); else doc.text(l, L, by); });
        else if (r[0]) doc.text(r[1], R - doc.getTextWidth(r[1]), base); else doc.text(r[1], L, base);
        ry += lay.rowHs ? lay.rowHs[i] : rowH;
      });
      y += priceH - 14 + 8;
    }
    if (lines.length) {
      doc.setFont("times", "italic"); doc.setFontSize(21); doc.setTextColor(226, 216, 190);
      lines.forEach(function (l, k) { doc.text(l, L, y + 20 + k * 26); });
    }
  }

  // Pages from pre-built proposals (Canva decks) have their own titles in that corner,
  // so their prices and videos go in a slim strip under the page instead.
  // A slim strip under the slide (never on top of it): video buttons on the left,
  // then each price (what it's for above, amount below), and the note underneath.
  var PAD = 60, ROW = 112, VROW = 70;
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
  function sLayout(doc, pr, videos) {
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
  // A page from a pre-built proposal (uploaded deck), stored under slides/tpl/.
  function isPage(url) { return /\/slides\/tpl\//.test(String(url || "")); }
  window.GHPDF = {
    parsePrice: parsePrice, isPage: isPage,
    make: function (title, slides, onProgress) {
      return loadScript("/js/jspdf.umd.min.js").then(function () {
        var doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "px", format: [W, H], hotfixes: ["px_scaling"], compress: true });
        doc.setProperties({ title: title, author: "Greenhouse Events Dubai" });
        var i = 0;
        function next() {
          if (i >= slides.length) return Promise.resolve();
          var s = slides[i];
          var pr = parsePrice(s.price), vids = (s.videos || []).slice(0, 3), page = isPage(s.url),
              lay = page ? sLayout(doc, pr, vids) : layout(doc, pr, vids),
              has = pr.rows.length || pr.note || vids.length;
          return toJpeg(s.url, has && !page ? lay.blockH + 190 : 0).then(function (data) {
            var ph = has && page ? H + lay.h : H;
            if (i > 0) doc.addPage([W, ph], "landscape"); else if (ph !== H) { doc.deletePage(1); doc.addPage([W, ph], "landscape"); }
            doc.addImage(data, "JPEG", 0, 0, W, H, undefined, "FAST");
            if (has) { if (page) strip(doc, lay); else caption(doc, pr, vids, lay); }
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
