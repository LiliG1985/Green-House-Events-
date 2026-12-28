/* Greenhouse Events: fills the talent page from the dashboard.
   If the database isn't connected (or can't be reached) the page simply keeps
   the roster that's written into talent.html, so it never shows up empty. */
(function () {
  "use strict";
  if (!window.GHDB) return;

  var GROUP_IDS = {
    "singers|Choirs": "choirs", "instrumental|Violinists": "violinists", "mcs|Quiz Hosts": "quiz-hosts", "instrumental|Guitarists": "guitarists", "instrumental|Cellists & Harpists": "cello-harp", "instrumental|Cellists": "cello-harp", "instrumental|Harpists": "harpists", "instrumental|Handpan": "handpan", "specialist|Themed Roaming Characters": "spec-characters", "specialist|LED Performers": "spec-led", "specialist|Parades & Stilt Walkers": "spec-parades", "specialist|Jugglers & Circus Skills": "spec-jugglers", "specialist|Drummers": "spec-drummers",
    "specialist|Acrobats & Circus": "spec-aerial", "specialist|Roaming & Specialty Musicians": "spec-roaming",
    "specialist|Laser Shows": "spec-laser", "specialist|Fire": "spec-fire",
    "ramadan|Arabic Bands & Duos": "ram-bands", "ramadan|Oud": "ram-oud", "ramadan|Qanun": "ram-qanun",
    "ramadan|Percussion": "ram-percussion", "ramadan|Harp": "ram-harp",
    "ramadan|Flute": "ram-flute", "ramadan|Live Artists": "ram-artists",
    "ramadan|Cultural Activations": "ram-activations", "ramadan|Cultural Dance": "ram-dance"
  };
  var PAGE_SIZE = 12;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function slug(t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function src(u) { return /^https?:\/\//.test(u) || u.charAt(0) === "/" ? u : u; }
  function safeUrl(u) {
    u = String(u || "").trim();
    if (!u) return null;
    if (/^@/.test(u)) return "https://instagram.com/" + u.slice(1);
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    return /^https?:\/\/[^\s"<>]+$/i.test(u) ? u : null;
  }
  function youTubeId(u) {
    var m = String(u).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
    return m ? m[1] : null;
  }

  // SoundCloud, Mixcloud and Spotify links play on the page; anything else opens in a new tab.
  function audioEmbed(u) {
    var m;
    if ((m = String(u).match(/^https?:\/\/(?:www\.|m\.)?soundcloud\.com(\/[^?#\s]+)/i)))
      return "https://w.soundcloud.com/player/?url=" + encodeURIComponent("https://soundcloud.com" + m[1]) + "&auto_play=true&visual=true&color=%23c9a24a";
    if ((m = String(u).match(/^https?:\/\/(?:www\.)?mixcloud\.com(\/[^?#\s]+)/i)))
      return "https://player-widget.mixcloud.com/widget/iframe/?autoplay=1&feed=" + encodeURIComponent(m[1].replace(/\/?$/, "/"));
    if ((m = String(u).match(/^https?:\/\/open\.spotify\.com\/(?:intl-[\w-]+\/)?(track|album|playlist|episode|show|artist)\/([\w]+)/i)))
      return "https://open.spotify.com/embed/" + m[1] + "/" + m[2];
    return null;
  }

  var PHOTOS = {}; // artist id -> photo urls in dashboard order (first = cover)
  function photoBlock(a) {
    var alt = esc(a.name + (a.role ? " - " + a.role : ""));
    var list = (PHOTOS[a.id] || []).filter(function (u, i, all) { return all.indexOf(u) === i; }).slice(0, 8);
    if (a.cover_url && list.indexOf(a.cover_url) < 0) list.unshift(a.cover_url);
    if (list.length < 2) return a.cover_url ? '<img src="' + esc(src(a.cover_url)) + '" alt="' + alt + '" loading="lazy">' : "";
    return '<div class="ram-slides" tabindex="0" aria-label="Photos of ' + esc(a.name) + '">' +
      list.map(function (u, i) { return '<img src="' + esc(src(u)) + '" alt="' + alt + (i ? " (photo " + (i + 1) + ")" : "") + '" loading="lazy">'; }).join("") + "</div>" +
      '<button type="button" class="ram-slide-btn prev" aria-label="Previous photo" hidden>&lsaquo;</button><button type="button" class="ram-slide-btn next" aria-label="Next photo">&rsaquo;</button>' +
      '<div class="ram-dots">' + list.map(function (u, i) { return "<i" + (i ? "" : ' class="on"') + "></i>"; }).join("") + "</div>";
  }
  function wireSlides(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".ram-slides:not([data-wired])"), function (el) {
      el.setAttribute("data-wired", "1");
      var box = el.parentNode, dots = box.querySelectorAll(".ram-dots i"), prev = box.querySelector(".prev"), next = box.querySelector(".next");
      var at = function () { return Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)); };
      var sync = function () {
        var i = at(); Array.prototype.forEach.call(dots, function (d, n) { d.classList.toggle("on", n === i); });
        prev.hidden = i <= 0; next.hidden = i >= dots.length - 1;
      };
      var t; el.addEventListener("scroll", function () { clearTimeout(t); t = setTimeout(sync, 60); }, { passive: true });
      var go = function (d) { el.scrollTo({ left: (at() + d) * el.clientWidth, behavior: "smooth" }); };
      prev.addEventListener("click", function (e) { e.preventDefault(); go(-1); });
      next.addEventListener("click", function (e) { e.preventDefault(); go(1); });
      el.addEventListener("keydown", function (e) { if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); });
    });
  }

  function card(a) {
    if (a.role && a.role.length > 45 && !a.bio) { a = Object.assign({}, a, { bio: a.role, role: "" }); }
    var links = [];
    var vids = a.pub_videos ? a.pub_videos.split(/[\s,]+/).map(safeUrl).filter(Boolean).slice(0, 8) : [];
    var auds = a.pub_audio ? a.pub_audio.split(/[\s,]+/).map(safeUrl).filter(Boolean).slice(0, 8) : [];
    var insta = safeUrl(a.pub_instagram), web = safeUrl(a.pub_website);
    if (auds.length) {
      var playable = auds.filter(audioEmbed);
      links.push(playable.length
        ? '<a href="' + esc(playable[0]) + '" class="ram-listen" data-audio="' + esc(playable.join(" ")) + '" target="_blank" rel="noopener">Listen' + (playable.length > 1 ? " &middot; " + playable.length + " mixes" : "") + "</a>"
        : '<a href="' + esc(auds[0]) + '" target="_blank" rel="noopener">Listen</a>');
    }
    if (insta) links.push('<a href="' + esc(insta) + '" target="_blank" rel="noopener">Instagram</a>');
    if (web) links.push('<a href="' + esc(web) + '" target="_blank" rel="noopener">Website</a>');
    var videoBtn = "";
    if (vids.length) {
      videoBtn = '<button type="button" class="ram-watch" data-video="' + esc(vids.join(" ")) + '" aria-label="Watch ' + esc(a.name) + '">&#9658; Watch' +
        (vids.length > 1 ? ' <span class="ram-watch-n">' + vids.length + " videos</span>" : "") + "</button>";
    }
    return '<div class="ram-card" data-artist-id="' + esc(a.id) + '" data-artist-name="' + esc(a.name) + '">' +
      '<div class="act-photo">' + photoBlock(a) +
      (a.bio ? '<div class="act-bio-overlay"><p>' + esc(a.bio) + "</p></div>" : "") + videoBtn + "</div>" +
      "<h3>" + esc(a.name) + "</h3>" + (a.role ? '<span class="ram-role">' + esc(a.role) + "</span>" : "") +
      (links.length ? '<div class="ram-links">' + links.join("") + "</div>" : "") +
      '<a href="contact.html?service=Entertainment&amp;act=' + encodeURIComponent(a.name) + '" class="ram-enquire">Enquire About This Act &rarr;</a></div>';
  }

  function grid(items, key) {
    var html = '<div class="band-grid ram-grid" data-grid="' + esc(key) + '">' +
      items.map(function (a, i) { return i < PAGE_SIZE ? card(a) : card(a).replace('<div class="ram-card"', '<div class="ram-card ram-card--more" hidden'); }).join("") + "</div>";
    if (items.length > PAGE_SIZE) {
      html += '<div class="band-load-more-wrap"><button class="band-load-more-btn" type="button" data-more="' + esc(key) + '">Show all ' + items.length + "</button></div>";
    }
    return html;
  }

  function renderSection(section, items) {
    var cat = section.id;
    // Keep the heading, intro and any jump links; replace the roster below them.
    var keep = [];
    Array.prototype.forEach.call(section.children, function (el) {
      if (el.tagName === "H2" || el.tagName === "P" || el.classList.contains("ram-chips") || el.classList.contains("ram-anchor")) keep.push(el);
    });
    section.innerHTML = "";
    keep.forEach(function (el) { section.appendChild(el); });
    var order = [], groups = {};
    items.forEach(function (a) {
      var g = a.subgroup || "";
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(a);
    });
    // Artists without a group first, then groups in the order they first appear.
    order.sort(function (x, y) { return (x === "" ? -1 : 0) - (y === "" ? -1 : 0); });
    var html = "";
    order.forEach(function (g) {
      if (g) {
        var id = GROUP_IDS[cat + "|" + g] || (cat + "-" + slug(g));
        html += '<div class="instrumental-subhead ram-subhead" id="' + esc(id) + '">' + esc(g) + "</div>";
      }
      html += grid(groups[g], cat + "|" + g);
    });
    section.insertAdjacentHTML("beforeend", html);
  }

  function openVideo(list, audio) {
    var urls = String(list).split(/\s+/).filter(Boolean), word = audio ? "Mix " : "Video ";
    if (!urls.length) return;
    if (!audio && urls.length === 1 && !youTubeId(urls[0])) { window.open(urls[0], "_blank", "noopener"); return; }
    var m = document.createElement("div"), i = 0;
    m.className = "ram-video-modal" + (audio ? " ram-audio-modal" : "");
    m.innerHTML = '<div class="ram-video-wrap"><div class="ram-video-box"><button type="button" class="ram-video-close" aria-label="Close">&times;</button><div class="ram-video-frame"></div></div>' +
      (urls.length > 1 ? '<div class="ram-video-nav"><button type="button" data-step="-1" aria-label="Previous video">&lsaquo;</button>' +
        urls.map(function (u, n) { return '<button type="button" data-go="' + n + '">' + word + (n + 1) + "</button>"; }).join("") +
        '<button type="button" data-step="1" aria-label="Next video">&rsaquo;</button></div>' : "") + "</div>";
    function show(n) {
      i = (n + urls.length) % urls.length;
      var id = audio ? null : youTubeId(urls[i]), emb = audio ? audioEmbed(urls[i]) : null, f = m.querySelector(".ram-video-frame");
      f.innerHTML = emb ? '<iframe src="' + esc(emb) + '" title="' + word + (i + 1) + '" allow="autoplay; encrypted-media; clipboard-write"></iframe>'
        : id ? '<iframe src="https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0" title="Video ' + (i + 1) + '" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>'
        : '<a class="ram-video-ext" href="' + esc(urls[i]) + '" target="_blank" rel="noopener">Open video &rarr;</a>';
      Array.prototype.forEach.call(m.querySelectorAll("[data-go]"), function (b) { b.classList.toggle("on", +b.getAttribute("data-go") === i); });
    }
    function close() { m.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); else if (urls.length > 1 && e.key === "ArrowRight") show(i + 1); else if (urls.length > 1 && e.key === "ArrowLeft") show(i - 1); }
    m.addEventListener("click", function (e) {
      var b = e.target.closest("[data-go],[data-step]");
      if (b) { show(b.hasAttribute("data-go") ? +b.getAttribute("data-go") : i + +b.getAttribute("data-step")); return; }
      if (e.target === m || e.target.classList.contains("ram-video-close")) close();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(m);
    show(0);
  }

  var css = '.ram-slides{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}' +
    '.ram-slides::-webkit-scrollbar{display:none}.ram-slides img{flex:0 0 100%;scroll-snap-align:start;scroll-snap-stop:always;min-width:0}' +
    '.ram-dots{position:absolute;top:.7rem;left:0;right:0;display:flex;justify-content:center;gap:5px;z-index:3;pointer-events:none}' +
    '.ram-dots i{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.45);box-shadow:0 0 3px rgba(0,0,0,.5);transition:background .2s}.ram-dots i.on{background:#fff}' +
    '.ram-slide-btn{position:absolute;top:50%;transform:translateY(-50%);z-index:4;width:34px;height:34px;border-radius:50%;border:0;background:rgba(4,16,12,.6);color:#fff;font-size:1.4rem;line-height:32px;padding:0;cursor:pointer;opacity:0;transition:opacity .2s}' +
    '.ram-slide-btn.prev{left:.5rem}.ram-slide-btn.next{right:.5rem}.act-photo:hover .ram-slide-btn{opacity:1}.ram-slide-btn[hidden]{display:none}' +
    '@media (hover:none){.ram-slide-btn{display:none}}' +
    '.ram-links{display:flex;gap:.9rem;flex-wrap:wrap;margin:-.2rem 0 .6rem;font-size:.72rem;letter-spacing:.5px}' +
    '.ram-links a{color:var(--white-off);opacity:.7;border-bottom:.5px solid rgba(255,255,255,.3)}.ram-links a:hover{opacity:1;color:var(--gold-solid)}' +
    '.act-photo{position:relative}.ram-watch{position:absolute;left:.7rem;bottom:.7rem;z-index:3;background:rgba(4,16,12,.82);color:var(--gold-solid);border:.5px solid var(--gold-solid);' +
    'font:600 .68rem/1 var(--sans);letter-spacing:1.5px;text-transform:uppercase;padding:.55rem .8rem;cursor:pointer}.ram-watch:hover{background:var(--gold-solid);color:#04100c}' +
    '.ram-video-modal{position:fixed;inset:0;z-index:3000;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:4vw}' +
    '.ram-video-box{position:relative;width:min(960px,100%);aspect-ratio:16/9;background:#000}.ram-video-box iframe{width:100%;height:100%;border:0}' +
    '.ram-video-wrap{width:min(960px,100%)}.ram-video-frame,.ram-video-frame iframe{width:100%;height:100%;border:0}.ram-video-ext{display:flex;height:100%;align-items:center;justify-content:center;color:var(--gold-solid)}' +
    '.ram-watch-n{opacity:.75;font-weight:500;margin-left:.3rem}.ram-video-nav{display:flex;flex-wrap:wrap;gap:.5rem;justify-content:center;margin-top:1rem}' +
    '.ram-video-nav button{background:rgba(4,16,12,.85);color:var(--gold-solid);border:.5px solid var(--gold-solid);font:600 .7rem/1 var(--sans);letter-spacing:1.5px;text-transform:uppercase;padding:.6rem .9rem;cursor:pointer}' +
    '.ram-video-nav button[data-step]{font-size:1.1rem;padding:.4rem .8rem}.ram-video-nav button.on,.ram-video-nav button:hover{background:var(--gold-solid);color:#04100c}' +
    '.ram-audio-modal .ram-video-wrap{width:min(720px,100%)}.ram-audio-modal .ram-video-box{aspect-ratio:auto;height:min(420px,70vh)}' +
    '.ram-video-close{position:absolute;top:-2.6rem;right:0;background:none;border:0;color:#fff;font-size:2.2rem;cursor:pointer;line-height:1}';

  // Every harp act appears in its own Harpists group under Instrumentalists AND
  // in the Harp group under Ramadan & Arabic, wherever it is filed in the dashboard.
  function isHarp(a) {
    return /^harp(ists?)?$/i.test(a.subgroup || "") || /harp/i.test(a.name || "") || /harp/i.test(a.role || "") || /harpist|harp-led/i.test(a.bio || "");
  }
  // Live artists (sand, speed painting, caricature, sketch, calligraphy...) likewise appear under
  // Specialist Acts AND under Ramadan & Arabic.
  var LIVE_ART = /sand art|speed paint|caricatur|live paint|sketch|illustrat|calligraph|silhouette|portrait artist|live artist|live art\b/i;
  function isLiveArt(a) { return /^live art(ists?)?$/i.test(a.subgroup || "") || LIVE_ART.test(a.role || "") || LIVE_ART.test(a.name || ""); }

  function placeShared(byCat, test, specs) {
    var shared = []; Object.keys(byCat).forEach(function (c) { byCat[c].forEach(function (a) { if (test(a)) shared.push(a); }); });
    if (!shared.length) return;
    specs.forEach(function (spec) {
      var cat = spec[0], group = spec[1], list = byCat[cat] = byCat[cat] || [];
      // Anything already filed in this section under the group stays; the rest join it.
      var anchorItems = list.filter(function (a) { return a.subgroup === group || (spec[2] && spec[2].test(a.subgroup || "")); });
      var anchor = anchorItems.length ? Math.max.apply(null, anchorItems.map(function (a) { return a.sort_order || 0; })) : null;
      var have = {}; list.forEach(function (a) { if (a.subgroup === group) have[a.id] = true; });
      list.forEach(function (a, i) {
        if (!have[a.id] && test(a) && (!spec[3] || !a.subgroup || (spec[2] && spec[2].test(a.subgroup)))) { list[i] = Object.assign({}, a, { subgroup: group, sort_order: anchor == null ? a.sort_order : anchor + 0.5 }); have[a.id] = true; }
      });
      shared.forEach(function (a) {
        if (have[a.id] || (spec[3] && a.category === cat)) return;
        list.push(Object.assign({}, a, { category: cat, subgroup: group, sort_order: anchor == null ? 1e6 : anchor + 0.5 }));
        have[a.id] = true;
      });
      list.sort(function (x, y) { return (x.sort_order || 0) - (y.sort_order || 0) || String(x.name).localeCompare(String(y.name)); });
    });
  }
  function placeHarps(byCat) { placeShared(byCat, isHarp, [["instrumental", "Harpists", /^cellist/i], ["ramadan", "Harp", null]]); }
  function placeLiveArt(byCat) { placeShared(byCat, isLiveArt, [["specialist", "Live Artists", /^live art/i, true], ["ramadan", "Live Artists", /^live art/i, true]]); }

  GHDB.client().then(function (sb) {
    if (!sb) return;
    var photos = sb.from("artist_photos").select("artist_id,url,position").order("position").range(0, 9999)
      .then(function (r) { (r.data || []).forEach(function (p) { (PHOTOS[p.artist_id] = PHOTOS[p.artist_id] || []).push(p.url); }); }, function () {});
    return Promise.all([sb.from("artists")
      .select("id,name,category,subgroup,role,bio,cover_url,sort_order,pub_videos,pub_audio,pub_instagram,pub_website")
      .eq("published", true).order("sort_order").order("name").range(0, 4999), photos])
      .then(function (res) {
        var r = res[0];
        if (r.error || !r.data || !r.data.length) return;
        var byCat = {};
        r.data.forEach(function (a) { (byCat[a.category] = byCat[a.category] || []).push(a); });
        placeHarps(byCat);
        placeLiveArt(byCat);
        var style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
        Array.prototype.forEach.call(document.querySelectorAll(".roster-list > .cat-section[id]"), function (section) {
          var items = byCat[section.id] || [];
          renderSection(section, items);
          section.hidden = !items.length;
          // No acts in a category yet: hide its menu links too.
          Array.prototype.forEach.call(document.querySelectorAll('#catNav a[href="#' + section.id + '"], #catMoreMenu a[href="#' + section.id + '"]'), function (l) { l.hidden = section.hidden; });
        });
        wireSlides(document);
        document.addEventListener("click", function (e) {
          var more = e.target.closest("[data-more]");
          if (more) {
            var g = document.querySelector('[data-grid="' + more.getAttribute("data-more").replace(/"/g, '\\"') + '"]');
            if (g) Array.prototype.forEach.call(g.querySelectorAll(".ram-card--more"), function (c) { c.hidden = false; });
            more.parentNode.remove();
            return;
          }
          var w = e.target.closest(".ram-watch");
          if (w) { e.preventDefault(); openVideo(w.getAttribute("data-video")); return; }
          var l = e.target.closest(".ram-listen");
          if (l) { e.preventDefault(); openVideo(l.getAttribute("data-audio"), true); }
        });
        document.dispatchEvent(new CustomEvent("gh:roster-ready"));
        // Re-run a hash jump now that the roster is in place.
        if (location.hash) { var t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
      });
  });
})();
