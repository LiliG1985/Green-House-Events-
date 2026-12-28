/* Greenhouse Events dashboard: artists, photos, links and applications.
   Talks to Supabase directly; the database's security rules make sure only
   people listed in public.admins can read private details or change anything. */
(function () {
  "use strict";

  var CATEGORIES = [
    ["djs", "DJs"], ["singers", "Singers"], ["bands", "Live Bands"], ["instrumental", "Instrumentalists"],
    ["specialist", "Specialist Acts"], ["dancers", "Dancers"], ["mcs", "Emcees"], ["hostesses", "Hostesses & Promo Staff"],
    ["magicians", "Magicians & Mentalists"], ["kids", "Children's Entertainment"], ["ramadan", "Ramadan & Arabic"]
  ];
  // Ready-made groups offered for each category (artists already in the database add their own groups too).
  var GROUP_PRESETS = {
    djs: ["Open Format", "House & Techno", "Arabic & Middle Eastern", "Afro & Latin", "DJ & Live Instrument"],
    singers: ["Pop & Soul", "Jazz & Swing", "Opera & Classical", "Arabic Singers", "Latin Singers", "Acoustic", "Choirs"],
    bands: ["Party Bands", "Jazz Bands", "Acoustic Duos & Trios", "Swing & Vintage", "Latin Bands", "Tribute Bands"],
    instrumental: ["Saxophonists", "Violinists", "Pianists", "Guitarists", "Harpists", "Cellists", "Percussionists", "Handpan", "Flutists", "Trumpet & Brass", "Classical Ensembles"],
    specialist: ["Acrobats & Circus", "LED Performers", "Themed Roaming Characters", "Parades & Stilt Walkers", "Jugglers & Circus Skills", "Drummers", "Fire", "Laser Shows",
      "Roaming & Specialty Musicians", "Sand Artists", "Speed Painters", "Live Painters", "Caricaturists", "Live Illustrators", "Calligraphers", "Silhouette Artists",
      "Body & Face Painters", "Henna Artists", "Bubble Shows", "Comedians", "Hypnotists"],
    dancers: ["Ballet & Contemporary", "Belly Dancers", "Latin & Salsa", "Bollywood", "Hip Hop & Street", "Cabaret & Showgirls", "Carnival & Samba", "Flamenco & Tango", "Cultural & Folk"],
    mcs: ["Corporate Emcees", "Arabic & Bilingual", "Quiz Hosts", "Game Show & Bingo Hosts", "Comedians"],
    hostesses: ["Event Hostesses", "Promo Staff", "Themed Hostesses", "Brand Ambassadors"],
    magicians: ["Close-up Magic", "Stage Illusion", "Mentalists", "Hypnotists"],
    kids: ["Magic Shows", "Face Painting", "Balloon Twisting", "Science Shows", "Characters", "Mascots", "Puppet & Bubble Shows", "Workshops & Crafts"],
    ramadan: ["Arabic Bands & Duos", "Arabic Singers", "Oud", "Qanun", "Percussion", "Harp", "Violin", "Flute", "Live Artists", "Sand Artists", "Calligraphers", "Cultural Activations", "Cultural Dance"]
  };
  var CAT_LABEL = {}; CATEGORIES.forEach(function (c) { CAT_LABEL[c[0]] = c[1]; });
  // Join Our Roster form category -> talent page section
  var APP_CAT = {
    "DJ": "djs", "Singer / Vocalist": "singers", "Live Band / Duo": "bands", "Instrumentalist": "instrumental",
    "Arabic Musician": "ramadan", "Specialist / Circus Act": "specialist", "Roaming Performer": "specialist",
    "Dancer / Dance Crew": "dancers", "MC / Emcee": "mcs", "Hostess / Promotional Staff": "hostesses", "Magician / Mentalist": "magicians",
    "Children's Entertainer": "kids", "Live Artist": "specialist"
  };
  var STATUSES = ["new", "shortlisted", "approved", "declined"];
  var PHOTO_BUCKET = "artists", APP_BUCKET = "applications";

  var sb = null, session = null;
  var app = document.getElementById("app");

  // ---------- helpers ----------
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function val(id) { var el = document.getElementById(id); if (!el) return null; var v = el.value.trim(); return v === "" ? null : v; }
  function checked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  var toastTimer;
  function toast(msg, isErr) {
    var t = document.getElementById("toast");
    t.textContent = msg; t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = "toast"; }, isErr ? 6000 : 2600);
  }
  function showDuplicateNotice(added, names) {
    var old = document.getElementById("dupNotice"); if (old) old.remove();
    var box = document.createElement("div"); box.id = "dupNotice"; box.className = "dup-notice";
    box.innerHTML = '<button class="dup-close" aria-label="Close">&times;</button>' +
      '<strong>' + names.length + ' slide' + (names.length === 1 ? ' was' : 's were') + ' already uploaded</strong>' +
      '<p>These were skipped, so nothing has been doubled up. ' + added + ' new slide' + (added === 1 ? ' was' : 's were') + ' added.</p>' +
      '<ul>' + names.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join("") + '</ul>';
    box.querySelector(".dup-close").onclick = function () { box.remove(); };
    document.body.appendChild(box);
  }
  function fail(err) { console.error(err); toast((err && err.message) || "Something went wrong", true); }
  function must(res) { if (res.error) throw res.error; return res.data; }
  function slugify(t) { return String(t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "artist"; }
  function fmtDate(d) { try { return new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return d; } }
  function sw(id, on, label) {
    return '<label class="switch"><input type="checkbox" id="' + id + '"' + (on ? " checked" : "") + '><span class="track"></span>' + esc(label) + "</label>";
  }
  function catOptions(sel) {
    return CATEGORIES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === sel ? " selected" : "") + ">" + esc(c[1]) + "</option>"; }).join("");
  }
  function linkify(text) {
    return esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }

  // ---------- auth ----------
  function showChrome(on) {
    document.getElementById("topbar").hidden = !on;
    if (on && session) document.getElementById("userEmail").textContent = session.user.email;
  }
  function renderSetup() {
    showChrome(false);
    app.innerHTML = '<div class="setup panel"><h2>Dashboard not connected yet</h2>' +
      '<p class="muted">The website can\'t reach the database. Connect Supabase to this Vercel project ' +
      '(Vercel &rsaquo; Storage &rsaquo; Supabase), run <code>supabase/schema.sql</code>, then redeploy.</p></div>';
  }
  function renderLogin(message, isErr) {
    showChrome(false);
    app.innerHTML =
      '<div class="auth"><span class="brand">GREENHOUSE EVENTS</span><h1>Dashboard</h1>' +
      (message ? '<p class="msg' + (isErr ? " err" : "") + '">' + esc(message) + "</p><br>" : "") +
      '<form id="loginForm"><label class="field">Email<input type="email" id="lgEmail" required autocomplete="username"></label>' +
      '<label class="field">Password<input type="password" id="lgPass" required autocomplete="current-password"></label>' +
      '<button class="btn primary" type="submit">Sign in</button>' +
      '<button class="linkbtn small" type="button" id="forgotBtn">Forgot password?</button></form></div>';
    $("#loginForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "Signing in...";
      sb.auth.signInWithPassword({ email: val("lgEmail"), password: document.getElementById("lgPass").value })
        .then(function (r) {
          if (r.error) { renderLogin("That email and password don't match.", true); return; }
          session = r.data.session; afterLogin();
        });
    });
    $("#forgotBtn").addEventListener("click", function () {
      var email = val("lgEmail");
      if (!email) { toast("Type your email above first", true); return; }
      sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/admin/#/password" })
        .then(function () { renderLogin("If that email has dashboard access, a reset link is on its way."); });
    });
  }
  function afterLogin() {
    // Access is granted either by the original admins list or by a row in app_users
    // (owner, accounts or account manager). Either way the database rules still
    // decide what this person can actually see.
    var email = (session && session.user && session.user.email || "").toLowerCase();
    Promise.all([
      sb.from("admins").select("email").limit(1),
      sb.from("app_users").select("email,role").eq("email", email).maybeSingle()
    ]).then(function (r) {
      var isAdmin = !r[0].error && r[0].data && r[0].data.length;
      var appUser = !r[1].error && r[1].data;
      if (!isAdmin && !appUser) {
        sb.auth.signOut().then(function () { session = null; renderLogin("This account doesn't have dashboard access.", true); });
        return;
      }
      showChrome(true); refreshBadge(); setupFinance();
      if (!location.hash || location.hash === "#/" || location.hash === "#/login") location.hash = "#/artists"; else route();
    });
  }

  // Hands the Accounts module the bits it needs, then shows its nav.
  function setupFinance() {
    if (!window.GHFinance) return;
    GHFinance.init({ sb: sb, app: app, esc: esc, toast: toast, fail: fail, must: must, fmtDate: fmtDate })
      .then(function () {
        var nav = document.getElementById("finNav");
        if (nav && GHFinance.role()) nav.hidden = false;
        var r = GHFinance.role();
        var teamLink = document.querySelector('.topnav a[data-nav="team"]');
        if (teamLink) teamLink.hidden = !(r === "owner" || r === "accounts");
      })
      .catch(function () { });
  }
  document.getElementById("signOutBtn").addEventListener("click", function () {
    sb.auth.signOut().then(function () { session = null; location.hash = "#/login"; renderLogin("You're signed out."); });
  });

  function refreshBadge() {
    sb.from("applications").select("id", { count: "exact", head: true }).eq("status", "new").then(function (r) {
      var b = document.getElementById("newBadge");
      if (!r.error && r.count) { b.textContent = r.count; b.hidden = false; } else b.hidden = true;
    });
    sb.from("enquiries").select("id", { count: "exact", head: true }).eq("status", "new").then(function (r) {
      var b = document.getElementById("enqBadge"); if (!b) return;
      if (!r.error && r.count) { b.textContent = r.count; b.hidden = false; } else b.hidden = true;
    });
  }

  // ---------- router ----------
  function route() {
    if (!session) { renderLogin(); return; }
    var h = location.hash.replace(/^#\/?/, "").split("?")[0].split("/");
    $all(".topnav a[data-nav]").forEach(function (a) { a.classList.toggle("active", a.dataset.nav === h[0]); });
    window.scrollTo(0, 0);
    if (h[0] === "enquiries" && h[1]) return viewEnquiry(h[1]);
    if (h[0] === "enquiries") return viewEnquiries();
    if (h[0] === "applications" && h[1]) return viewApplication(h[1]);
    if (h[0] === "applications") return viewApplications();
    if (h[0] === "artists" && h[1] === "new") return viewArtist(null);
    if (h[0] === "artists" && h[1]) return viewArtist(h[1]);
    if (h[0] === "slides" && h[1] === "edit" && h[2]) return viewSlideEdit(h[2]);
    if (h[0] === "slides" && h[1] === "new") return viewSlideCreate(h[2] || null);
    if (h[0] === "slides") return viewSlides();
    if (h[0] === "proposals" && h[1]) return viewProposal(h[1]);
    if (h[0] === "proposals") return viewProposals();
    if (h[0] === "suppliers" && h[1]) return viewSupplier(h[1] === "new" ? null : h[1]);
    if (h[0] === "suppliers") return viewSuppliers();
    if (h[0] === "crew" && h[1]) return viewCrewPerson(h[1] === "new" ? null : h[1]);
    if (h[0] === "crew") return viewCrew();
    if (h[0] === "password") return viewPassword();
    if (window.GHFinance && GHFinance.handles(h[0])) return GHFinance.route(h);
    return viewArtists();
  }
  window.addEventListener("hashchange", route);

  // ---------- artists list ----------
  var listState = { q: "", cat: "", live: "" };
  function viewArtists() {
    app.innerHTML = '<div class="pagehead"><div><h1>Artists</h1><p class="muted">Everything on your talent page. Switch an artist off to hide them from the website.</p></div>' +
      '<a class="btn primary" href="#/artists/new">+ Add artist</a></div>' +
      '<div class="toolbar"><input type="text" id="fQ" placeholder="Search name, role or group" value="' + esc(listState.q) + '">' +
      '<select id="fCat"><option value="">All categories</option>' + catOptions(listState.cat) + "</select>" +
      '<select id="fLive"><option value="">Live and hidden</option><option value="live"' + (listState.live === "live" ? " selected" : "") + '>Live on website</option><option value="hidden"' + (listState.live === "hidden" ? " selected" : "") + ">Hidden</option></select>" +
      '<span class="count" id="fCount"></span></div><div id="listWrap"><p class="muted">Loading&hellip;</p></div>';
    sb.from("artists").select("id,name,category,subgroup,role,cover_url,published,sort_order")
      .order("category").order("sort_order").order("name").range(0, 4999)
      .then(function (r) {
        if (r.error) return fail(r.error);
        var all = r.data;
        function draw() {
          var q = listState.q.toLowerCase();
          var rows = all.filter(function (a) {
            if (listState.cat && a.category !== listState.cat) return false;
            if (listState.live === "live" && !a.published) return false;
            if (listState.live === "hidden" && a.published) return false;
            if (q && (a.name + " " + (a.role || "") + " " + (a.subgroup || "")).toLowerCase().indexOf(q) < 0) return false;
            return true;
          });
          document.getElementById("fCount").textContent = rows.length + " of " + all.length + " artists";
          if (!rows.length) { document.getElementById("listWrap").innerHTML = '<p class="muted center">No artists match.</p>'; return; }
          var html = '<table class="list"><thead><tr><th></th><th>Name</th><th class="hide-m">Group</th><th class="hide-m">Order</th><th>On website</th><th></th></tr></thead><tbody>';
          var lastCat = null;
          CATEGORIES.forEach(function (c) {
            rows.filter(function (a) { return a.category === c[0]; }).forEach(function (a) {
              if (lastCat !== a.category) { html += '<tr class="group"><td colspan="6">' + esc(c[1].toUpperCase()) + "</td></tr>"; lastCat = a.category; }
              html += "<tr><td>" + (a.cover_url ? '<img class="thumb" loading="lazy" src="' + esc(photoSrc(a.cover_url)) + '" alt="">' : '<div class="thumb empty">No photo</div>') + "</td>" +
                '<td class="name"><a href="#/artists/' + a.id + '">' + esc(a.name) + '</a><div class="sub">' + esc(a.role || "") + "</div></td>" +
                '<td class="hide-m sub">' + esc(a.subgroup || "") + "</td>" +
                '<td class="hide-m sub">' + esc(a.sort_order) + "</td>" +
                '<td><label class="switch"><input type="checkbox" data-live="' + a.id + '"' + (a.published ? " checked" : "") + '><span class="track"></span></label></td>' +
                '<td><a class="btn sm" href="#/artists/' + a.id + '">Edit</a></td></tr>';
            });
          });
          document.getElementById("listWrap").innerHTML = html + "</tbody></table>";
        }
        draw();
        $("#fQ").addEventListener("input", function (e) { listState.q = e.target.value; draw(); });
        $("#fCat").addEventListener("change", function (e) { listState.cat = e.target.value; draw(); });
        $("#fLive").addEventListener("change", function (e) { listState.live = e.target.value; draw(); });
        document.getElementById("listWrap").addEventListener("change", function (e) {
          var id = e.target.getAttribute("data-live"); if (!id) return;
          var on = e.target.checked;
          sb.from("artists").update({ published: on }).eq("id", id).then(function (r) {
            if (r.error) { e.target.checked = !on; return fail(r.error); }
            all.forEach(function (a) { if (a.id === id) a.published = on; });
            toast(on ? "Now live on the website" : "Hidden from the website");
          });
        });
      });
  }
  // Seeded photos use paths relative to the website, uploaded ones are full URLs.
  function photoSrc(u) { return /^https?:\/\//.test(u) || u.charAt(0) === "/" ? u : "/" + u; }

  // ---------- artist editor ----------
  function viewArtist(id) {
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    var load = id ? Promise.all([
      sb.from("artists").select("*").eq("id", id).maybeSingle(),
      sb.from("artist_private").select("*").eq("artist_id", id).maybeSingle(),
      sb.from("artist_photos").select("*").eq("artist_id", id).order("position"),
      sb.from("artists").select("category,subgroup").not("subgroup", "is", null).range(0, 4999)
    ]) : Promise.all([Promise.resolve({ data: null }), Promise.resolve({ data: null }), Promise.resolve({ data: [] }),
      sb.from("artists").select("category,subgroup").not("subgroup", "is", null).range(0, 4999)]);
    load.then(function (res) {
      for (var i = 0; i < res.length; i++) if (res[i].error) return fail(res[i].error);
      if (id && !res[0].data) { app.innerHTML = '<p class="center muted">Artist not found. <a href="#/artists">Back to artists</a></p>'; return; }
      var a = res[0].data || { name: "", category: listState.cat || "singers", published: false, sort_order: 0, show_videos: true };
      var p = res[1].data || {};
      var photos = res[2].data || [];
      var groups = {};
      (res[3].data || []).forEach(function (g) { (groups[g.category] = groups[g.category] || {})[g.subgroup] = 1; });
      drawArtist(id, a, p, photos, groups);
    }).catch(fail);
  }

  function drawArtist(id, a, p, photos, groups) {
    // Opened from a slide? Offer a way straight back to it when the profile is done.
    var backTo = new URLSearchParams(location.hash.split("?")[1] || "").get("back") || "#/artists";
    if (backTo.charAt(0) !== "#") backTo = "#/artists";
    var backLabel = backTo === "#/artists" ? "All artists" : (backTo.indexOf("#/slides") === 0 ? "Back to slides" : "Back");
    var sgNames = function (cat) {
      var all = {}; (GROUP_PRESETS[cat] || []).forEach(function (g) { all[g] = 1; }); Object.keys(groups[cat] || {}).forEach(function (g) { all[g] = 1; });
      return Object.keys(all).sort(function (x, y) { return x.localeCompare(y); });
    };
    var sgOptions = function (cat, cur) {
      var names = sgNames(cat); if (cur && names.indexOf(cur) < 0) names.push(cur);
      return '<option value="">No group</option>' + names.map(function (g) { return '<option value="' + esc(g) + '"' + (g === cur ? " selected" : "") + ">" + esc(g) + "</option>"; }).join("") +
        '<option value="__new">+ New group&hellip;</option>';
    };
    app.innerHTML =
      '<div class="pagehead"><div><a href="' + esc(backTo) + '" class="small">&larr; ' + esc(backLabel) + '</a><h1>' + (id ? esc(a.name) : "Add artist") + "</h1>" +
      (id ? '<span class="pill ' + (a.published ? "live" : "hidden") + '">' + (a.published ? "Live on website" : "Hidden") + "</span>" : "") + "</div></div>" +

      '<form id="artistForm" autocomplete="off">' +
      '<section class="panel"><h2>On the website ' + sw("aPublished", a.published, "Show on website") + "</h2>" +
      '<div class="grid2">' +
      '<label class="field">Name / act name<input type="text" id="aName" required value="' + esc(a.name) + '"></label>' +
      '<label class="field">Category<select id="aCategory">' + catOptions(a.category) + "</select></label>" +
      '<label class="field">Group within category <span class="hint">Shows as a heading on the website, e.g. Sand Artists</span><select id="aSubgroupSel">' + sgOptions(a.category, a.subgroup || "") + '</select>' +
      '<input type="text" id="aSubgroup" placeholder="Type the new group name" value="' + esc(a.subgroup || "") + '" hidden></label>' +
      '<label class="field">Order <span class="hint">Lower numbers show first</span><input type="number" id="aOrder" value="' + esc(a.sort_order || 0) + '"></label>' +
      '<label class="field span2">Short description <span class="hint">A few words shown under the name, e.g. "Saxophonist" or "Oud &amp; Vocals". The longer description goes in Bio.</span><input type="text" id="aRole" maxlength="60" value="' + esc(a.role || "") + '"></label>' +
      '<label class="field span2">Bio <span class="hint">One or two lines, shown when guests hover over the photo</span><textarea id="aBio">' + esc(a.bio || "") + "</textarea></label>" +
      "</div></section>" +

      '<section class="panel"><h2>Photos</h2><p class="note">The first photo is the one on the website. Use the arrows to reorder.</p>' +
      (id ? '<div class="photos" id="photoGrid"></div><label class="dropzone" id="dropzone">Click or drop photos here to upload<input type="file" id="photoInput" accept="image/*" multiple hidden></label>'
          : '<p class="muted">Save the artist first, then add photos.</p>') + "</section>" +

      (id ? '<section class="panel"><h2>Proposal slides <span class="muted small" id="asCount"></span></h2>' +
        '<p class="note">This act&rsquo;s slides from your proposal deck. Tick slides, then add them to a proposal. ' +
        '<a class="btn small" href="#/slides/new/' + id + '">+ Create slide</a></p>' +
        '<div id="asGrid" class="slide-grid compact"><p class="muted">Loading&hellip;</p></div>' +
        '<label class="dropzone" id="asDrop">Click or drop slide images here to add them to this act<input type="file" id="asInput" accept="image/*" multiple hidden></label></section>'
        : '<section class="panel"><h2>Proposal slide</h2><p class="note">Make their slide in the Greenhouse style straight away. The artist is saved first, then the slide maker opens with their name and bio filled in, ready for you to add photos.</p>' +
          '<button class="btn" type="button" id="saveSlideBtn">Create artist &amp; make their slide</button></section>') +

      '<section class="panel"><h2>Videos &amp; links</h2><p class="note">Every link is saved privately. Switch one on to show it on the website too.</p>' +
      '<div class="linkrow"><label class="field">YouTube / video links <span class="hint">One per line. The first one plays first on the website.</span><textarea id="pVideos">' + esc(p.video_links || "") + "</textarea></label>" + sw("aShowVideos", a.show_videos, "Show on website") + "</div>" +
      '<div class="linkrow"><label class="field">SoundCloud / Mixcloud / Spotify <span class="hint">One per line. They play on the website with Mix 1, 2, 3 buttons.</span><textarea id="pAudio">' + esc(p.audio_link || "") + "</textarea></label>" + sw("aShowAudio", a.show_audio, "Show on website") + "</div>" +
      '<div class="linkrow"><label class="field">Instagram<input type="text" id="pInstagram" placeholder="@handle or link" value="' + esc(p.instagram || "") + '"></label>' + sw("aShowInstagram", a.show_instagram, "Show on website") + "</div>" +
      '<div class="linkrow"><label class="field">Website<input type="url" id="pWebsite" value="' + esc(p.website || "") + '"></label>' + sw("aShowWebsite", a.show_website, "Show on website") + "</div>" +
      '<div class="linkrow"><label class="field">Portfolio / EPK link <span class="hint">Private, for your team only</span><input type="url" id="pPortfolio" value="' + esc(p.portfolio_link || "") + '"></label><span></span></div>' +
      "</section>" +

      '<section class="panel private"><h2>Private details <span class="lock">Never shown on the website</span></h2>' +
      '<div class="grid2">' +
      '<label class="field">Full legal name<input type="text" id="pLegal" value="' + esc(p.legal_name || "") + '"></label>' +
      '<label class="field">Email<input type="email" id="pEmail" value="' + esc(p.email || "") + '"></label>' +
      '<label class="field">Phone<input type="text" id="pPhone" value="' + esc(p.phone || "") + '"></label>' +
      '<label class="field">WhatsApp <span class="hint">Only if different from their phone</span><input type="text" id="pWhatsapp"' + (p.whatsapp ? ' data-had="1"' : "") + ' value="' + esc(p.whatsapp || "") + '"></label>' +
      '<label class="field">Based in<input type="text" id="pBased" value="' + esc(p.based_in || "") + '"></label>' +
      '<label class="field">Languages<input type="text" id="pLang" value="' + esc(p.languages || "") + '"></label>' +
      '<label class="field">Rates<input type="text" id="pRates" value="' + esc(p.rates || "") + '"></label>' +
      '<label class="field span2">Notes<textarea id="pNotes">' + esc(p.notes || "") + "</textarea></label>" +
      "</div>" + (id ? '<div id="artistWelcome"></div>' : "") + "</section>" +
      (id ? '<section class="panel"><h2>Freelance Crew &amp; Staff</h2><p class="note">Not showcasing them on their own? Move them to your private Crew &amp; Staff roster as a freelance multi-skilled performer. ' +
        "Their details, skills, links and photo are copied across, this profile is hidden from the website, and you can send their welcome WhatsApp from the roster.</p><span id=\"toCrewSlot\"></span></section>" : "") +

      '<div class="actions"><button class="btn primary" type="submit" id="saveBtn">' + (id ? "Save changes" : "Create artist") + "</button>" +
      '<a class="btn" href="#/artists">Cancel</a><span class="spacer"></span>' +
      (id ? '<button class="btn danger" type="button" id="deleteBtn">Delete artist</button>' : "") + "</div></form>";

    var syncGroup = function () {
      var s = $("#aSubgroupSel"), t = $("#aSubgroup");
      if (s.value === "__new") { t.hidden = false; t.value = ""; t.focus(); } else { t.hidden = true; t.value = s.value; }
    };
    $("#aSubgroupSel").addEventListener("change", syncGroup);
    $("#aCategory").addEventListener("change", function (e) { $("#aSubgroupSel").innerHTML = sgOptions(e.target.value, ""); syncGroup(); });
    $("#artistForm").addEventListener("submit", function (e) { e.preventDefault(); saveArtist(id, a); });
    if (id) artistWelcome(id, a, p);
    if (id) artistCrewSlot(id, a, p, photos);
    if (!id) $("#saveSlideBtn").addEventListener("click", function () { if ($("#artistForm").reportValidity()) saveArtist(null, a, true); });
    if (id) {
      $("#deleteBtn").addEventListener("click", function () { deleteArtist(id, a.name, photos); });
      drawPhotos(id, photos);
      artistSlides(id, a);
      var input = $("#photoInput"), dz = $("#dropzone");
      input.addEventListener("change", function () { uploadPhotos(id, photos, input.files); input.value = ""; });
      dz.addEventListener("dragover", function (e) { e.preventDefault(); dz.classList.add("over"); });
      dz.addEventListener("dragleave", function () { dz.classList.remove("over"); });
      dz.addEventListener("drop", function (e) { e.preventDefault(); dz.classList.remove("over"); uploadPhotos(id, photos, e.dataTransfer.files); });
    }
  }

  function saveArtist(id, a, thenSlide) {
    var btn = $("#saveBtn"); btn.disabled = true; btn.textContent = "Saving...";
    var pub = {
      name: val("aName"), category: $("#aCategory").value, subgroup: val("aSubgroup"), role: val("aRole"), bio: val("aBio"),
      sort_order: parseInt($("#aOrder").value, 10) || 0, published: checked("aPublished"),
      show_videos: checked("aShowVideos"), show_audio: checked("aShowAudio"),
      show_instagram: checked("aShowInstagram"), show_website: checked("aShowWebsite")
    };
    // A sentence typed into the short description belongs in the hover bio.
    if (pub.role && pub.role.length > 45 && !pub.bio) { pub.bio = pub.role; pub.role = null; $("#aBio").value = pub.bio; $("#aRole").value = ""; toast("Moved the long description into Bio so it shows on hover"); }
    var priv = {
      legal_name: val("pLegal"), email: val("pEmail"), phone: val("pPhone"), based_in: val("pBased"), languages: val("pLang"),
      rates: val("pRates"), notes: val("pNotes"), video_links: val("pVideos"), audio_link: val("pAudio"),
      instagram: val("pInstagram"), website: val("pWebsite"), portfolio_link: val("pPortfolio")
    };
    if (val("pWhatsapp")) priv.whatsapp = val("pWhatsapp"); else if ($("#pWhatsapp") && $("#pWhatsapp").getAttribute("data-had")) priv.whatsapp = null;
    // Saves the private details; if the database doesn't have the WhatsApp column yet, saves without it.
    var savePriv = function () {
      return sb.from("artist_private").upsert(priv).then(function (r) {
        if (r.error && "whatsapp" in priv && /whatsapp/i.test(r.error.message || "")) {
          delete priv.whatsapp; toast("WhatsApp number not saved: run the WhatsApp SQL in Supabase first.", true);
          return sb.from("artist_private").upsert(priv);
        }
        return r;
      }).then(must);
    };
    var done = function () { btn.disabled = false; btn.textContent = id ? "Save changes" : "Create artist"; };
    var step;
    if (id) {
      step = sb.from("artists").update(pub).eq("id", id).then(must).then(function () {
        priv.artist_id = id; return savePriv();
      }).then(function () { toast("Saved"); viewArtist(id); });
    } else {
      pub.slug = slugify(pub.name) + "-" + GHDB.uuid().slice(0, 6);
      step = sb.from("artists").insert(pub).select("id").single().then(must).then(function (row) {
        priv.artist_id = row.id;
        return savePriv().then(function () {
          if (thenSlide) { toast("Artist created. Now build their slide."); location.hash = "#/slides/new/" + row.id + "?back=" + encodeURIComponent("#/artists/" + row.id); return; }
          toast("Artist created. Now add photos, then use Create slide to make their proposal slide."); location.hash = "#/artists/" + row.id;
        });
      });
    }
    step.catch(fail).then(done);
  }

  function deleteArtist(id, name, photos) {
    if (!confirm("Delete " + name + " and all their photos? This can't be undone.")) return;
    var paths = photos.filter(function (ph) { return ph.path; }).map(function (ph) { return ph.path; });
    (paths.length ? sb.storage.from(PHOTO_BUCKET).remove(paths) : Promise.resolve())
      .then(function () { return sb.from("artists").delete().eq("id", id).then(must); })
      .then(function () { toast("Deleted " + name); location.hash = "#/artists"; })
      .catch(fail);
  }

  function drawPhotos(id, photos) {
    var grid = document.getElementById("photoGrid"); if (!grid) return;
    if (!photos.length) { grid.innerHTML = '<p class="muted">No photos yet.</p>'; return; }
    grid.innerHTML = photos.map(function (ph, i) {
      return '<div class="photo">' + (i === 0 ? '<span class="cover-tag">On website</span>' : "") +
        '<img src="' + esc(photoSrc(ph.url)) + '" alt="">' +
        '<div class="tools"><button type="button" data-mv="-1" data-i="' + i + '" title="Move left"' + (i === 0 ? " disabled" : "") + '>&larr;</button>' +
        '<button type="button" data-cover="' + i + '" title="Use on website"' + (i === 0 ? " disabled" : "") + '>&#9733;</button>' +
        '<button type="button" data-mv="1" data-i="' + i + '" title="Move right"' + (i === photos.length - 1 ? " disabled" : "") + '>&rarr;</button>' +
        '<button type="button" data-frame="' + i + '" title="Frame this photo for the website card">&#9974; Frame</button>' +
        '<button type="button" class="del" data-del="' + i + '" title="Delete">&#10005;</button></div></div>';
    }).join("");
    grid.onclick = function (e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.hasAttribute("data-del")) return removePhoto(id, photos, +b.getAttribute("data-del"));
      if (b.hasAttribute("data-frame")) return framePhoto(id, photos, +b.getAttribute("data-frame"));
      var from, to;
      if (b.hasAttribute("data-cover")) { from = +b.getAttribute("data-cover"); to = 0; }
      else { from = +b.getAttribute("data-i"); to = from + +b.getAttribute("data-mv"); }
      var moved = photos.splice(from, 1)[0]; photos.splice(to, 0, moved);
      savePhotoOrder(id, photos);
    };
  }

  // Re-frames a photo for the website card (portrait 3:4). "Show whole photo" fits a wide
  // group shot inside the card over a soft blurred copy of itself, so nobody is cut off.
  function framePhoto(id, photos, i) {
    var ph = photos[i], FW = 1200, FH = 1600, st = { mode: "fill", z: 1, fx: 0.5, fy: 0.5 }, img = new Image();
    var box = document.createElement("div"); box.className = "frame-modal";
    box.innerHTML = '<div class="frame-card"><h2>Frame photo for the website</h2><p class="note">This is exactly how the photo will look on the website card. Drag it to move, scroll or use Zoom to go closer.</p>' +
      '<div class="frame-body"><canvas width="' + FW + '" height="' + FH + '"></canvas><div class="frame-side">' +
      '<div class="frame-modes"><button type="button" class="btn small" data-mode="fill">Fill the card</button><button type="button" class="btn small" data-mode="fit">Show whole photo</button></div>' +
      '<label class="se-range">Zoom<input type="range" min="100" max="300" value="100" data-fz></label>' +
      '<button type="button" class="btn small" data-reset>Reset</button>' +
      '<div class="frame-actions"><button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn primary" data-save>Save framing</button></div></div></div></div>';
    document.body.appendChild(box);
    var cv = box.querySelector("canvas"), g = cv.getContext("2d"), close = function () { box.remove(); };
    var rect = function () {
      var iw = img.naturalWidth, ih = img.naturalHeight, s = (st.mode === "fit" ? Math.min(FW / iw, FH / ih) : Math.max(FW / iw, FH / ih)) * st.z, dw = iw * s, dh = ih * s;
      return { x: (FW - dw) * st.fx, y: (FH - dh) * st.fy, w: dw, h: dh };
    };
    var paint = function () {
      g.fillStyle = "#000"; g.fillRect(0, 0, FW, FH);
      if (st.mode === "fit") {
        var iw = img.naturalWidth, ih = img.naturalHeight, c = Math.max(FW / iw, FH / ih) * 1.1;
        g.save(); g.filter = "blur(36px)"; g.drawImage(img, (FW - iw * c) / 2, (FH - ih * c) / 2, iw * c, ih * c); g.restore();
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(0, 0, FW, FH);
      }
      var r = rect(); g.drawImage(img, r.x, r.y, r.w, r.h);
      box.querySelectorAll("[data-mode]").forEach(function (b) { b.classList.toggle("primary", b.getAttribute("data-mode") === st.mode); });
      box.querySelector("[data-fz]").value = Math.round(st.z * 100);
    };
    img.crossOrigin = "anonymous";
    img.onload = function () { if (img.naturalWidth > img.naturalHeight * 1.05) st.mode = "fit"; paint(); };
    img.onerror = function () { close(); toast("Couldn't open that photo for framing.", true); };
    img.src = photoSrc(ph.url) + (ph.url.indexOf("?") < 0 ? "?" : "&") + "f=" + Date.now();
    var drag = null;
    cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var k = FW / cv.getBoundingClientRect().width, r = rect(), dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k;
      if (Math.abs(FW - r.w) > 0.5) st.fx = Math.min(1, Math.max(0, st.fx + dx / (FW - r.w)));
      if (Math.abs(FH - r.h) > 0.5) st.fy = Math.min(1, Math.max(0, st.fy + dy / (FH - r.h)));
      drag = { x: e.clientX, y: e.clientY }; paint();
    });
    cv.addEventListener("pointerup", function () { drag = null; });
    cv.addEventListener("wheel", function (e) { e.preventDefault(); st.z = Math.min(3, Math.max(1, st.z * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); paint(); }, { passive: false });
    box.querySelector("[data-fz]").addEventListener("input", function (e) { st.z = e.target.value / 100; paint(); });
    box.querySelectorAll("[data-mode]").forEach(function (b) { b.addEventListener("click", function () { st.mode = b.getAttribute("data-mode"); st.z = 1; st.fx = 0.5; st.fy = 0.5; paint(); }); });
    box.querySelector("[data-reset]").addEventListener("click", function () { st.z = 1; st.fx = 0.5; st.fy = 0.5; paint(); });
    box.querySelector("[data-cancel]").addEventListener("click", close);
    box.addEventListener("click", function (e) { if (e.target === box) close(); });
    box.querySelector("[data-save]").addEventListener("click", function () {
      var btn = this; btn.disabled = true; btn.textContent = "Saving...";
      new Promise(function (ok) { cv.toBlob(ok, "image/jpeg", 0.9); }).then(function (blob) {
        var path = id + "/" + GHDB.uuid() + ".jpg";
        return uploadBlob(PHOTO_BUCKET, path, blob).then(function () {
          var url = sb.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
          return sb.from("artist_photos").update({ url: url, path: path }).eq("id", ph.id).then(must).then(function () { ph.url = url; ph.path = path; });
        });
      }).then(function () { close(); savePhotoOrder(id, photos); toast("Framing saved"); })
        .catch(function (err) { btn.disabled = false; btn.textContent = "Save framing"; fail(err); });
    });
  }

  function savePhotoOrder(id, photos) {
    drawPhotos(id, photos);
    Promise.all(photos.map(function (ph, i) { return sb.from("artist_photos").update({ position: i }).eq("id", ph.id).then(must); }))
      .then(function () { return sb.from("artists").update({ cover_url: photos.length ? photos[0].url : null }).eq("id", id).then(must); })
      .then(function () { toast("Photo order saved"); }).catch(fail);
  }

  function removePhoto(id, photos, i) {
    if (!confirm("Delete this photo?")) return;
    var ph = photos[i];
    (ph.path ? sb.storage.from(PHOTO_BUCKET).remove([ph.path]) : Promise.resolve())
      .then(function () { return sb.from("artist_photos").delete().eq("id", ph.id).then(must); })
      .then(function () { photos.splice(i, 1); savePhotoOrder(id, photos); })
      .catch(fail);
  }

  function uploadBlob(bucket, path, blob) {
    return sb.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(must);
  }

  function uploadPhotos(id, photos, fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!files.length) return;
    var dz = $("#dropzone"); dz.firstChild.textContent = "Uploading " + files.length + " photo" + (files.length > 1 ? "s" : "") + "...";
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return GHDB.shrinkImage(f, 2000).then(function (blob) {
          var path = id + "/" + GHDB.uuid() + ".jpg";
          return uploadBlob(PHOTO_BUCKET, path, blob).then(function () {
            var url = sb.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
            return sb.from("artist_photos").insert({ artist_id: id, url: url, path: path, position: photos.length }).select("*").single().then(must);
          }).then(function (row) { photos.push(row); });
        });
      });
    });
    chain.then(function () { savePhotoOrder(id, photos); })
      .catch(fail)
      .then(function () { dz.firstChild.textContent = "Click or drop photos here to upload"; drawPhotos(id, photos); });
  }

  // ---------- applications ----------
  var appFilter = "new", appType = "", appQ = "";
  function viewApplications() {
    var opt = function (v, l) { return '<option value="' + v + '"' + (appType === v ? " selected" : "") + ">" + l + "</option>"; };
    app.innerHTML = '<div class="pagehead"><div><h1>Applications</h1><p class="muted">Performers, freelance event crew and suppliers who applied through the Join Our Roster page. Crew and suppliers stay private and are never added to the website.</p></div>' +
      '<select id="appType" style="max-width:240px">' + opt("", "Everyone") + opt("performer", "Performers only") + opt("crew", "Event crew only") + opt("supplier", "Suppliers only") + "</select></div>" +
      '<div class="tabs" id="appTabs"></div><div class="toolbar"><input type="text" id="appQ" placeholder="Search name, company, service or area, e.g. balloons" value="' + esc(appQ) + '"></div><div id="appList"><p class="muted">Loading&hellip;</p></div>';
    var appCols = "id,created_at,status,full_name,act_name,category,based_in,photos,applicant_type,company,service_type,skills";
    sb.from("applications").select(appCols + ",welcomed_at").order("created_at", { ascending: false }).range(0, 4999)
      .then(function (r) { return r.error && /welcomed_at/.test(r.error.message || "") ? sb.from("applications").select(appCols).order("created_at", { ascending: false }).range(0, 4999) : r; })
      .then(function (r) {
        if (r.error) return fail(r.error);
        var everything = r.data, all, counts;
        function draw() {
          var aq = appQ.toLowerCase();
          all = everything.filter(function (x) {
            if (appType && (x.applicant_type || "performer") !== appType) return false;
            return !aq || [x.full_name, x.act_name, x.company, x.service_type, x.category, x.skills, x.based_in].join(" ").toLowerCase().indexOf(aq) >= 0;
          });
          counts = { all: all.length };
          STATUSES.forEach(function (s) { counts[s] = all.filter(function (x) { return x.status === s; }).length; });
          $("#appTabs").innerHTML = STATUSES.concat(["all"]).map(function (s) {
            return '<button type="button" data-s="' + s + '" class="' + (appFilter === s ? "on" : "") + '">' + s.charAt(0).toUpperCase() + s.slice(1) + " (" + counts[s] + ")</button>";
          }).join("");
          var rows = all.filter(function (x) { return appFilter === "all" || x.status === appFilter; });
          if (!rows.length) { $("#appList").innerHTML = '<p class="muted center">Nothing here.</p>'; return; }
          $("#appList").innerHTML = '<div class="cards">' + rows.map(function (x) {
            return '<a class="card" href="#/applications/' + x.id + '"><div class="noimg" data-thumb="' + esc((x.photos && x.photos[0]) || "") + '">' + (x.photos && x.photos.length ? "" : "No photo") + "</div>" +
              "<div><h3>" + esc(x.applicant_type === "supplier" ? (x.company || x.full_name) : (x.act_name || x.full_name)) + '</h3><div class="sub">' +
              (x.applicant_type === "supplier" ? "Supplier &middot; " + esc(shortList(x.service_type)) : x.applicant_type === "crew" ? "Event crew &middot; " + esc(x.service_type || "") : esc(x.category || "")) + (x.based_in ? " &middot; " + esc(x.based_in) : "") + "</div>" +
              '<div class="sub">' + fmtDate(x.created_at) + '</div><span class="pill ' + x.status + '">' + x.status + "</span>" +
              (x.welcomed_at ? ' <span class="pill welcomed" title="WhatsApp welcome sent ' + fmtDate(x.welcomed_at) + '">&#10003; Welcomed</span>' : x.status === "approved" ? ' <span class="pill unwelcomed">Welcome not sent</span>' : "") + "</div></a>";
          }).join("") + "</div>";
          loadThumbs();
        }
        $("#appTabs").addEventListener("click", function (e) { var s = e.target.getAttribute("data-s"); if (s) { appFilter = s; draw(); } });
        $("#appType").addEventListener("change", function (e) { appType = e.target.value; draw(); });
        $("#appQ").addEventListener("input", function (e) { appQ = e.target.value; draw(); });
        draw();
      });
  }
  // Application photos are private; show them through short-lived signed links.
  function shortList(s) { var l = String(s || "").split(/;\s*/).filter(Boolean); return l.length > 3 ? l.slice(0, 3).join(" · ") + " +" + (l.length - 3) + " more" : l.join(" · "); }
  function loadThumbs() {
    var els = $all("[data-thumb]").filter(function (el) { return el.getAttribute("data-thumb"); });
    if (!els.length) return;
    var paths = els.map(function (el) { return el.getAttribute("data-thumb"); });
    sb.storage.from(APP_BUCKET).createSignedUrls(paths, 3600).then(function (r) {
      if (r.error || !r.data) return;
      r.data.forEach(function (s, i) {
        if (!s.signedUrl) return;
        var img = document.createElement("img"); img.src = s.signedUrl; img.alt = "";
        els[i].replaceWith(img);
      });
    });
  }

  function viewApplication(id) {
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    sb.from("applications").select("*").eq("id", id).maybeSingle().then(function (r) {
      if (r.error) return fail(r.error);
      var x = r.data;
      if (!x) { app.innerHTML = '<p class="center muted">Application not found. <a href="#/applications">Back</a></p>'; return; }
      var isSup = x.applicant_type === "supplier", isCrew = x.applicant_type === "crew", isPrivate = isSup || isCrew;
      var facts = isCrew ? [["Type", "Freelance event crew"], ["Full name", x.full_name], ["Role", x.service_type], ["Experience", x.experience_years],
          ["Availability", x.availability], ["UAE work status", x.visa_status], ["Email", x.email], ["Phone", x.phone]].concat(waRow("WhatsApp", x.whatsapp), [["Based in", x.based_in],
          ["Key skills", x.skills], ["Languages", x.languages], ["LinkedIn", x.linkedin], ["Instagram / social", x.social], ["Portfolio", x.portfolio_link], ["Applied", fmtDate(x.created_at)]])
        : (isSup ? [["Type", "Supplier / partner"], ["Company", x.company], ["Stocks in-house", x.service_type ? x.service_type.split(/;\s*/).join("\n") : null], ["Also offers (Other)", x.skills], ["Contact name", x.full_name]]
                         : [["Full name", x.full_name], ["Act / stage name", x.act_name], ["Category", x.category]]).concat([["Email", x.email],
        ["Phone", x.phone]], waRow("WhatsApp", x.whatsapp), [["Based in", x.based_in], ["Skills / genres", x.skills], ["Languages", x.languages],
        ["Instagram", x.social], ["Website", x.website], ["Portfolio", x.portfolio_link], ["Applied", fmtDate(x.created_at)]]).filter(function (f) { return !(isSup && /Skills \/ genres|Languages/.test(f[0])); });
      // Uploaded videos: in video_files, or listed as "[uploaded] path" lines from before that column existed.
      var vidFiles = (Array.isArray(x.video_files) ? x.video_files : []).slice();
      var vidLinks = String(x.video_links || "").split("\n").filter(function (l) {
        var m = l.match(/^\[uploaded\]\s*(\S+)/); if (m) { vidFiles.push(m[1]); return false; } return true;
      }).join("\n");
      var linkedin = x.linkedin && !/^https?:/i.test(x.linkedin) ? "https://" + x.linkedin.replace(/^\/+/, "") : x.linkedin;
      facts = facts.map(function (f) { return f[0] === "LinkedIn" ? [f[0], linkedin] : f; });
      app.innerHTML = '<div class="pagehead"><div><a href="#/applications" class="small">&larr; All applications</a><h1>' + esc(isSup ? (x.company || x.full_name) : (x.act_name || x.full_name)) + '</h1><span class="pill ' + x.status + '">' + x.status + "</span>" + (isSup ? ' <span class="pill hidden">Supplier</span>' : isCrew ? ' <span class="pill hidden">Event crew</span>' : "") +
        (x.welcomed_at ? ' <span class="pill welcomed">&#10003; Welcome sent ' + fmtDate(x.welcomed_at) + "</span>" : "") + "</div>" +
        '<div class="toolbar">' + (x.cv_path ? '<button class="btn primary" type="button" id="cvBtn">Open CV</button>' : "") + (isPrivate ? '<span id="crewLinkSlot"></span>' : "") + (isPrivate ? '<span class="muted small">' + (isCrew ? "Crew" : "Suppliers") + ' stay private in the dashboard and are never added to the website.</span>'
          : (x.artist_id ? '<a class="btn primary" href="#/artists/' + x.artist_id + '">Open artist profile</a>' : '<button class="btn primary" id="convertBtn" type="button">Create artist profile</button>') + '<span id="crewLinkSlot"></span>') + "</div></div>" +
        '<section class="panel"><h2>Photos</h2><div class="photos" id="appPhotos">' + (x.photos && x.photos.length ? '<p class="muted">Loading photos&hellip;</p>' : '<p class="muted">No ' + (isCrew ? "photo" : "photos") + " sent.</p>") + "</div></section>" +
        (vidFiles.length ? '<section class="panel"><h2>Uploaded videos</h2><p class="muted small">Download them to put on YouTube, then paste the YouTube links into their artist profile.</p><div class="app-vids" id="appVids"><p class="muted">Loading videos&hellip;</p></div></section>' : "") +
        '<section class="panel private"><h2>Details <span class="lock">Private</span></h2><dl class="facts">' +
        facts.map(function (f) { return "<dt>" + esc(f[0]) + "</dt><dd>" + (f[1] ? (f[0] === "Email" ? '<a href="mailto:' + esc(f[1]) + '">' + esc(f[1]) + "</a>" : linkify(f[1])) : '<span class="muted">-</span>') + "</dd>"; }).join("") +
        "<dt>" + (isCrew ? "Experience &amp; past events" : "About") + "</dt><dd>" + linkify(x.bio || "-") + "</dd>" + (isCrew ? "" : "<dt>" + (isSup ? "Portfolio links" : "Video links") + "</dt><dd>" + linkify(vidLinks || "-") + "</dd>") +
        (isCrew ? "<dt>CV</dt><dd>" + (x.cv_path ? '<a href="#" id="cvLink">Open CV (' + esc(x.cv_path.split(".").pop().toUpperCase()) + ")</a>" : '<span class="muted">No CV sent</span>') + "</dd>" : "") + "</dl></section>" +
        '<section class="panel"><h2>Review</h2><div class="grid2"><label class="field">Status<select id="apStatus">' +
        STATUSES.map(function (s) { return '<option value="' + s + '"' + (s === x.status ? " selected" : "") + ">" + s.charAt(0).toUpperCase() + s.slice(1) + "</option>"; }).join("") +
        '</select></label><span></span><label class="field span2">Internal notes<textarea id="apNotes">' + esc(x.admin_notes || "") + "</textarea></label></div>" +
        '<div class="welcome-box" id="welcomeBox"' + (x.status === "approved" ? "" : " hidden") + '><h3>Welcome message</h3>' +
        (waNumber(waOf(x)) ? '<p class="muted small">Opens WhatsApp with this message ready to send to ' + esc(waOf(x)) + '. You can edit it first.</p>' +
          '<textarea id="welcomeText" rows="4">' + esc(welcomeText(x)) + '</textarea><a class="btn primary" id="welcomeBtn" href="#" target="_blank" rel="noopener">' + (x.welcomed_at ? "Send again on WhatsApp" : "Send welcome on WhatsApp") + "</a>" +
          '<p class="welcome-status" id="welcomeStatus">' + (x.welcomed_at ? "&#10003; Introduction made: welcome sent on " + fmtDate(x.welcomed_at) + ' &middot; <a href="#" id="welcomeUndo">Mark as not sent</a>' : 'Not sent yet. <a href="#" id="welcomeMark">Mark as sent</a> (if you messaged them another way)') + "</p>"
          : '<p class="muted small">There&rsquo;s no valid phone number on this application, so WhatsApp can&rsquo;t be opened.</p>') + "</div></section>" +
        '<div class="actions"><button class="btn primary" type="button" id="apSave">Save review</button><span class="spacer"></span><button class="btn danger" type="button" id="apDelete">Delete application</button></div>';

      if (x.photos && x.photos.length) {
        sb.storage.from(APP_BUCKET).createSignedUrls(x.photos, 3600).then(function (s) {
          if (s.error) return fail(s.error);
          $("#appPhotos").innerHTML = s.data.map(function (u) {
            return u.signedUrl ? '<div class="photo"><a href="' + esc(u.signedUrl) + '" target="_blank" rel="noopener"><img src="' + esc(u.signedUrl) + '" alt=""></a></div>' : "";
          }).join("");
        });
      }
      if (vidFiles.length) {
        var nm = String(x.act_name || x.full_name || "video").trim().split(/\s+/)[0].replace(/[^\w-]/g, "") || "video";
        Promise.all([sb.storage.from(APP_BUCKET).createSignedUrls(vidFiles, 3600)].concat(vidFiles.map(function (v, i) {
          return sb.storage.from(APP_BUCKET).createSignedUrls([v], 3600, { download: nm + "-video-" + (i + 1) + "." + (v.split(".").pop() || "mp4") });
        }))).then(function (r) {
          var play = (r[0].data || []), list = vidFiles.map(function (v, i) {
            var d = r[i + 1].data && r[i + 1].data[0];
            return { play: play[i] && play[i].signedUrl, dl: d && d.signedUrl, name: nm + "-video-" + (i + 1) + "." + (v.split(".").pop() || "mp4") };
          });
          $("#appVids").innerHTML = list.map(function (v, i) {
            return v.play ? '<div class="app-vid"><video controls preload="metadata" playsinline src="' + esc(v.play) + '"></video><div class="app-vid-bar"><span>Video ' + (i + 1) + '</span><a class="btn small" href="' + esc(v.dl) + '" download="' + esc(v.name) + '">Download</a></div></div>'
              : '<div class="app-vid"><p class="muted small">Video ' + (i + 1) + " could not be found.</p></div>";
          }).join("");
        }).catch(fail);
      }
      var openCv = function (e) {
        if (e) e.preventDefault();
        var w = window.open("", "_blank");
        sb.storage.from(APP_BUCKET).createSignedUrls([x.cv_path], 600).then(function (s) {
          var u = s.data && s.data[0] && s.data[0].signedUrl;
          if (s.error || !u) { if (w) w.close(); return fail(s.error || new Error("CV not found")); }
          if (w) w.location = u; else location.href = u;
        });
      };
      if ($("#cvBtn")) $("#cvBtn").addEventListener("click", openCv);
      if ($("#cvLink")) $("#cvLink").addEventListener("click", openCv);
      var wb = $("#welcomeBtn");
      var markWelcome = function (on) {
        return sb.from("applications").update({ welcomed_at: on ? new Date().toISOString() : null }).eq("id", id).then(function (r) {
          if (r.error && /welcomed_at/.test(r.error.message || "")) { toast("Run the add-welcome-sent SQL in Supabase to record this.", true); return false; }
          must(r); return true;
        });
      };
      if (wb) {
        var setWa = function () { wb.href = waLink(waOf(x), $("#welcomeText").value); };
        setWa(); $("#welcomeText").addEventListener("input", setWa);
        // The link opens WhatsApp in a new tab; record the introduction at the same moment.
        wb.addEventListener("click", function () { markWelcome(true).then(function (ok) { if (ok) { toast("Welcome marked as sent"); setTimeout(function () { viewApplication(id); }, 800); } }).catch(fail); });
      }
      if ($("#welcomeMark")) $("#welcomeMark").addEventListener("click", function (e) { e.preventDefault(); markWelcome(true).then(function (ok) { if (ok) { toast("Marked as sent"); viewApplication(id); } }).catch(fail); });
      if ($("#welcomeUndo")) $("#welcomeUndo").addEventListener("click", function (e) { e.preventDefault(); markWelcome(false).then(function (ok) { if (ok) { toast("Marked as not sent"); viewApplication(id); } }).catch(fail); });
      $("#apStatus").addEventListener("change", function (e) { if (e.target.value === "approved") $("#welcomeBox").hidden = false; });
      $("#apSave").addEventListener("click", function () {
        var nowApproved = $("#apStatus").value === "approved" && x.status !== "approved";
        sb.from("applications").update({ status: $("#apStatus").value, admin_notes: val("apNotes") }).eq("id", id).then(must)
          .then(function () {
            toast(nowApproved ? "Approved. Send them the welcome message on WhatsApp below." : "Review saved"); refreshBadge();
            viewApplication(id);
            if (nowApproved) setTimeout(function () { var b = $("#welcomeBox"); if (b) b.scrollIntoView({ behavior: "smooth", block: "center" }); }, 400);
          }).catch(fail);
      });
      $("#apDelete").addEventListener("click", function () {
        if (!confirm("Delete this application and its files? This can't be undone.")) return;
        var files = (x.photos || []).concat(x.cv_path ? [x.cv_path] : [], vidFiles);
        (files.length ? sb.storage.from(APP_BUCKET).remove(files) : Promise.resolve())
          .then(function () { return sb.from("applications").delete().eq("id", id).then(must); })
          .then(function () { toast("Application deleted"); refreshBadge(); location.hash = "#/applications"; }).catch(fail);
      });
      var cb = $("#convertBtn"); if (cb) cb.addEventListener("click", function () { convert(x, cb); });
      if (isSup) sb.from("suppliers").select("id").eq("application_id", x.id).limit(1).then(function (c) {
        var slot = $("#crewLinkSlot"); if (!slot) return;
        if (!c.error && c.data && c.data[0]) { slot.innerHTML = '<a class="btn primary" href="#/suppliers/' + c.data[0].id + '">Open on supplier list</a>'; return; }
        slot.innerHTML = '<button class="btn primary" type="button" id="toSupBtn">Add to supplier list</button>';
        $("#toSupBtn").addEventListener("click", function () { addSupplierFromApplication(x, this); });
        // Applied under the wrong type? Offer Crew & Staff as well.
        sb.from("crew").select("id").eq("application_id", x.id).limit(1).then(function (c2) {
          if (!c2.error && c2.data && c2.data[0]) { slot.insertAdjacentHTML("beforeend", ' <a class="btn" href="#/crew/' + c2.data[0].id + '">Open on Crew &amp; Staff</a>'); return; }
          slot.insertAdjacentHTML("beforeend", ' <button class="btn" type="button" id="toCrewAlt">Add to Crew &amp; Staff instead</button>');
          $("#toCrewAlt").addEventListener("click", function () { addCrewFromApplication(x, this); });
        });
      });
      if (!isSup) sb.from("crew").select("id").eq("application_id", x.id).limit(1).then(function (c) {
        var slot = $("#crewLinkSlot"); if (!slot) return;
        if (!c.error && c.data && c.data[0]) { slot.innerHTML = '<a class="btn' + (isCrew ? " primary" : "") + '" href="#/crew/' + c.data[0].id + '">Open on Crew &amp; Staff</a>'; return; }
        slot.innerHTML = '<button class="btn' + (isCrew ? " primary" : "") + '" type="button" id="toCrewBtn" title="Adds them to your private Crew &amp; Staff roster (freelance performers, dancers, circus artists and event crew). Never shown on the website.">' + (isCrew ? "Add to crew roster" : "Add to freelance Crew &amp; Staff") + "</button>";
        $("#toCrewBtn").addEventListener("click", function () { addCrewFromApplication(x, this); });
        if (isCrew) sb.from("suppliers").select("id").eq("application_id", x.id).limit(1).then(function (c2) {
          if (!c2.error && c2.data && c2.data[0]) { slot.insertAdjacentHTML("beforeend", ' <a class="btn" href="#/suppliers/' + c2.data[0].id + '">Open on supplier list</a>'); return; }
          slot.insertAdjacentHTML("beforeend", ' <button class="btn" type="button" id="toSupAlt">Add to supplier list instead</button>');
          $("#toSupAlt").addEventListener("click", function () { addSupplierFromApplication(x, this); });
        });
      });
    });
  }

  // Turns an application into a hidden artist profile, copying its photos across.
  function convert(x, btn) {
    btn.disabled = true; btn.textContent = "Creating profile...";
    var name = x.act_name || x.full_name;
    var social = x.social || "", insta = null, site = x.website || null;
    social.split(/[\s,]+/).forEach(function (s) {
      if (!s) return;
      if (/instagram\.com|^@/i.test(s)) insta = insta || s; else if (/\./.test(s)) site = site || s;
    });
    var artistId;
    sb.from("artists").insert({ name: name, slug: slugify(name) + "-" + GHDB.uuid().slice(0, 6), category: APP_CAT[x.category] || "specialist",
      role: x.skills || null, bio: null, published: false, sort_order: 999 }).select("id").single().then(must)
      .then(function (row) {
        artistId = row.id;
        return sb.from("artist_private").upsert({ artist_id: artistId, legal_name: x.full_name, email: x.email, phone: x.phone, whatsapp: x.whatsapp || undefined,
          based_in: x.based_in, languages: x.languages, video_links: x.video_links, instagram: insta, website: site,
          portfolio_link: x.portfolio_link || null,
          notes: (x.bio ? "From application:\n" + x.bio : null) }).then(must);
      })
      .then(function () {
        var chain = Promise.resolve(), n = 0, first = null;
        (x.photos || []).forEach(function (path) {
          chain = chain.then(function () {
            return sb.storage.from(APP_BUCKET).download(path).then(must).then(function (blob) {
              var dest = artistId + "/" + GHDB.uuid() + ".jpg";
              return uploadBlob(PHOTO_BUCKET, dest, blob).then(function () {
                var url = sb.storage.from(PHOTO_BUCKET).getPublicUrl(dest).data.publicUrl;
                if (!first) first = url;
                return sb.from("artist_photos").insert({ artist_id: artistId, url: url, path: dest, position: n++ }).then(must);
              });
            });
          });
        });
        return chain.then(function () { return first ? sb.from("artists").update({ cover_url: first }).eq("id", artistId).then(must) : null; });
      })
      .then(function () { return sb.from("applications").update({ status: "approved", artist_id: artistId }).eq("id", x.id).then(must); })
      .then(function () { refreshBadge(); toast("Profile created. It stays hidden until you switch it on."); location.hash = "#/artists/" + artistId; })
      .catch(function (e) { fail(e); btn.disabled = false; btn.textContent = "Create artist profile"; });
  }

  // ---------- crew & staffing roster (private) ----------
  var CREW_STATUS = [["potential", "Potential"], ["active", "Active"], ["inactive", "Inactive"], ["do_not_use", "Do not use"]];
  var CREW_ROLES = ["Stage Manager", "Project Manager", "Account Manager", "Production Manager", "Event Manager / Coordinator", "Show Caller", "Artist Liaison",
    "Technical Manager", "Runner", "Freelance Performer", "Dancer", "Circus Artist", "Acrobat", "Aerialist", "Fire Performer", "LED Performer", "Stilt Walker",
    "Juggler", "Contortionist", "Walkabout / Costume Character", "Model", "Hostess / Host", "Promotional Staff", "Waiter / Waitress", "Bartender", "Usher", "Security", "Driver", "Technician", "Other"];
  // Everything someone on the roster can do: ticked boxes are saved into their skills.
  var CREW_SKILLS = [
    ["Event crew & management", ["Stage Manager", "Project Manager", "Account Manager", "Production Manager", "Event Manager / Coordinator", "Show Caller", "Artist Liaison", "Performer Coordinator", "Technical Manager", "Technician (sound / light / AV)", "Runner", "Backstage / Dresser", "Set Up & Logistics"]],
    ["Hosting & staffing", ["Hostess / Host", "MC / Presenter", "Promotional Staff", "Brand Ambassador", "Welcome / Greeter", "Usher", "Registration Desk", "Waiter / Waitress", "Bartender", "Model", "Security", "Driver"]],
    ["Dance", ["Dancer", "Choreographer", "Commercial / Show Dance", "Belly Dance", "Ballet / Contemporary", "Hip Hop / Street", "Latin / Ballroom", "Cabaret / Showgirl", "Bollywood", "Tanoura", "Cheerleading"]],
    ["Circus & acrobatics", ["Acrobat", "Aerial Silks", "Aerial Hoop / Lyra", "Trapeze", "Pole", "Contortionist", "Hand Balancer", "Cyr Wheel", "German Wheel", "Juggler", "Hula Hoop", "Mirror Ball / Ball Walker", "Unicycle", "Clown"]],
    ["Walkabout & characters", ["Stilt Walker", "Walkabout / Costume Character", "Living Statue", "Champagne / Human Table", "Giant Skirt", "Mascot", "Santa / Elf / Seasonal", "Mime"]],
    ["Fire & light", ["Fire Performer", "Fire Breathing", "LED Performer", "Flow Arts / Poi / Staff", "Pyro / Sparkler Show", "Laser Performer"]],
    ["Music & variety", ["Singer", "Musician", "DJ", "Percussion / Drummer", "Magician", "Face Painter", "Balloon Twister", "Caricature Artist", "Kids Entertainer", "Mentalist"]]
  ];
  var ALL_SKILLS = [].concat.apply([], CREW_SKILLS.map(function (g) { return g[1]; }));
  function splitSkills(txt) { return String(txt || "").split(/\s*[;\n]\s*/).map(function (t) { return t.trim(); }).filter(Boolean); }
  function skillPicker(txt) {
    var have = splitSkills(txt), low = have.map(function (t) { return t.toLowerCase(); });
    var ticked = ALL_SKILLS.filter(function (k) { return low.indexOf(k.toLowerCase()) >= 0; });
    var other = have.filter(function (t) { return !ALL_SKILLS.some(function (k) { return k.toLowerCase() === t.toLowerCase(); }); }).join("; ");
    return '<div class="span2 skill-pick"><div class="sp-head"><strong>Roles &amp; skills</strong> <span class="hint">Tick everything they can do</span> <span class="sp-count" id="spCount">' + ticked.length + " ticked</span></div>" +
      CREW_SKILLS.map(function (g) {
        var n = g[1].filter(function (k) { return ticked.indexOf(k) >= 0; }).length;
        return '<details class="sp-group"' + (n ? " open" : "") + "><summary>" + esc(g[0]) + ' <span class="sp-n">' + (n ? n + " ticked" : "") + "</span></summary><div class=\"sp-grid\">" +
          g[1].map(function (k) { return '<label><input type="checkbox" data-skill="' + esc(k) + '"' + (ticked.indexOf(k) >= 0 ? " checked" : "") + "> " + esc(k) + "</label>"; }).join("") + "</div></details>";
      }).join("") +
      '<label class="field">Other skills <span class="hint">Anything not in the list, separated by ;</span><input type="text" id="c_skills" value="' + esc(other) + '"></label></div>';
  }
  function readSkills() {
    var t = $all("[data-skill]").filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute("data-skill"); });
    return t.concat(splitSkills(val("c_skills"))).join("; ");
  }
  var crewState = { q: "", status: "active", role: "", kind: "", skill: "" };
  function crewLabel(s) { var f = CREW_STATUS.filter(function (c) { return c[0] === s; })[0]; return f ? f[1] : s; }
  function noCrewTable(e) { return e && /crew/.test(e.message || "") && /exist|schema cache|relation/i.test(e.message || ""); }
  function crewSetup() { app.innerHTML = '<div class="pagehead"><div><h1>Crew &amp; Staff</h1></div></div><section class="panel"><p>Run the <strong>add-crew-roster</strong> SQL in Supabase first, then reload this page.</p></section>'; }
  function signAll(paths) {
    paths = paths.filter(Boolean);
    if (!paths.length) return Promise.resolve({});
    return sb.storage.from(APP_BUCKET).createSignedUrls(paths, 3600).then(function (r) {
      var out = {}; (r.data || []).forEach(function (s, i) { if (s.signedUrl) out[paths[i]] = s.signedUrl; }); return out;
    });
  }
  // WhatsApp wants the full international number: 050 123 4567 -> 971501234567.
  function waNumber(p) {
    var d = String(p || "").replace(/[^\d]/g, "").replace(/^00/, "");
    if (/^0\d{9}$/.test(d)) d = "971" + d.slice(1);
    else if (/^5\d{8}$/.test(d)) d = "971" + d;
    return d.length > 6 ? d : null;
  }
  // Their WhatsApp number when it's different from their phone (e.g. a home-country WhatsApp).
  function waOf(o) {
    if (!o) return "";
    if (o.whatsapp) return o.whatsapp;
    var m = String(o.phone || "").match(/\(WhatsApp:\s*([^)]+)\)/i); // sent before the WhatsApp column existed
    return m ? m[1] : o.phone || "";
  }
  function addWa(row, v, rec) { if (v || (rec && "whatsapp" in rec)) row.whatsapp = v || null; return row; }
  function waRow(label, v) { return v ? [[label, v]] : []; }
  function waLink(p, text) { var d = waNumber(p); return d ? "https://wa.me/" + d + (text ? "?text=" + encodeURIComponent(text) : "") : null; }
  // Welcome WhatsApp on an artist's profile. The "introduction made" date is kept on their
  // application when they came from one, otherwise on their private details.
  function artistWelcome(id, a, p) {
    var box = $("#artistWelcome"); if (!box) return;
    sb.from("applications").select("id,full_name,welcomed_at").eq("artist_id", id).order("created_at", { ascending: false }).limit(1).then(function (r) {
      var appRow = !r.error && r.data && r.data[0] ? r.data[0] : null;
      var sentAt = appRow ? appRow.welcomed_at : p.welcomed_at;
      var who = { full_name: (appRow && appRow.full_name) || p.legal_name || a.name, applicant_type: "performer" };
      var phone = function () { return val("pWhatsapp") || waOf({ phone: val("pPhone") }) || waOf(p); };
      var draw = function () {
        box.innerHTML = '<div class="welcome-box"><h3>Welcome message</h3>' +
          (waNumber(phone()) ? '<p class="muted small">Opens WhatsApp with this message ready to send to ' + esc(phone()) + '. You can edit it first.</p>' +
            '<textarea id="aWelcomeText" rows="4">' + esc(welcomeText(who)) + '</textarea><a class="btn primary" id="aWelcomeBtn" href="#" target="_blank" rel="noopener">' + (sentAt ? "Send again on WhatsApp" : "Send welcome on WhatsApp") + "</a>" +
            '<p class="welcome-status">' + (sentAt ? "&#10003; Introduction made: welcome sent on " + fmtDate(sentAt) + ' &middot; <a href="#" id="aWelcomeUndo">Mark as not sent</a>' : 'Not sent yet. <a href="#" id="aWelcomeMark">Mark as sent</a> (if you messaged them another way)') + "</p>"
            : '<p class="muted small">Add their phone or WhatsApp number above to send them a welcome message.</p>') + "</div>";
        var b = $("#aWelcomeBtn");
        if (b) {
          var setWa = function () { b.href = waLink(phone(), $("#aWelcomeText").value); };
          setWa(); $("#aWelcomeText").addEventListener("input", setWa);
          b.addEventListener("click", function () { mark(true); });
        }
        if ($("#aWelcomeMark")) $("#aWelcomeMark").addEventListener("click", function (e) { e.preventDefault(); mark(true); });
        if ($("#aWelcomeUndo")) $("#aWelcomeUndo").addEventListener("click", function (e) { e.preventDefault(); mark(false); });
      };
      var mark = function (on) {
        var when = on ? new Date().toISOString() : null;
        var q = appRow ? sb.from("applications").update({ welcomed_at: when }).eq("id", appRow.id)
          : sb.from("artist_private").update({ welcomed_at: when }).eq("artist_id", id);
        q.then(function (res) {
          if (res.error && /welcomed_at/.test(res.error.message || "")) { toast("Run the add-artist-welcome SQL in Supabase to record this.", true); return; }
          must(res); sentAt = when; if (!appRow) p.welcomed_at = when;
          toast(on ? "Welcome marked as sent" : "Marked as not sent"); setTimeout(draw, on ? 600 : 0);
        }).catch(fail);
      };
      draw();
      $("#pPhone").addEventListener("change", draw);
    });
  }
  function crewWelcomeText(p) {
    var first = String(p.full_name || "").trim().split(/\s+/)[0] || "there";
    // Performers (dancers, circus, walkabout, fire, music...) get a performer message; event crew get the crew one.
    var perfSkills = [].concat.apply([], CREW_SKILLS.slice(2).map(function (g) { return g[1]; })).map(function (k) { return k.toLowerCase(); });
    var mine = splitSkills(p.skills).map(function (k) { return k.toLowerCase(); }).concat(String(p.role || "").toLowerCase());
    var performer = /performer|dancer|circus|acrobat|aerial|stilt|juggl|contortion|walkabout|singer|musician|dj\b/i.test(p.role || "") ||
      mine.some(function (k) { return perfSkills.indexOf(k) >= 0; });
    var body = p.kind === "staff" ? "You've been added to our team and we look forward to working with you on upcoming events."
      : performer ? "You've been added to our roster of freelance performers and we look forward to working with you on upcoming shows and events."
      : "You've been added to our freelance event crew roster and we look forward to working with you on upcoming events.";
    return "Hi " + first + ", welcome to Greenhouse Events! " + body + "\n\nGreenhouse Events Dubai\ngreenhouseeventsuae.com";
  }
  function welcomeText(x) {
    var first = String(x.full_name || "").trim().split(/\s+/)[0] || "there";
    var type = x.applicant_type || "performer";
    var body = type === "supplier" ? "Your application has been granted and we look forward to working with " + (x.company ? x.company : "you") + " as one of our partners on upcoming events."
      : type === "crew" ? "Your application has been granted and we look forward to working with you on upcoming events."
      : "Your application has been granted and we will be happy to represent you on upcoming events.";
    return "Hi " + first + ", welcome to Greenhouse Events! " + body + "\n\nGreenhouse Events Dubai\ngreenhouseeventsuae.com";
  }

  function viewCrew() {
    app.innerHTML = '<div class="pagehead"><div><h1>Crew &amp; Staff</h1><p class="muted">Your private roster of freelancers and staff. Only people signed in to this dashboard can see it.</p></div>' +
      '<a class="btn primary" href="#/crew/new">+ Add person</a></div>' +
      '<div class="tabs" id="crewTabs"></div>' +
      '<div class="toolbar"><input type="text" id="cQ" placeholder="Search name, role, skills, languages or area" value="' + esc(crewState.q) + '">' +
      '<select id="cRole"><option value="">All roles</option></select>' +
      '<select id="cSkill"><option value="">All skills</option>' + CREW_SKILLS.map(function (g) { return '<optgroup label="' + esc(g[0]) + '">' + g[1].map(function (k) { return "<option" + (k === crewState.skill ? " selected" : "") + ">" + esc(k) + "</option>"; }).join("") + "</optgroup>"; }).join("") + "</select>" +
      '<select id="cKind"><option value="">Freelancers and staff</option><option value="freelancer"' + (crewState.kind === "freelancer" ? " selected" : "") + '>Freelancers</option><option value="staff"' + (crewState.kind === "staff" ? " selected" : "") + ">Staff</option></select>" +
      '<span class="count" id="cCount"></span></div><div id="crewWrap"><p class="muted">Loading&hellip;</p></div>';
    sb.from("crew").select("*").order("full_name").range(0, 4999).then(function (r) {
      if (noCrewTable(r.error)) return crewSetup();
      if (r.error) return fail(r.error);
      var all = r.data, urls = {};
      var roles = all.map(function (p) { return p.role; }).filter(Boolean).filter(function (v, i, s) { return s.indexOf(v) === i; }).sort();
      $("#cRole").innerHTML = '<option value="">All roles</option>' + roles.map(function (x) { return "<option" + (x === crewState.role ? " selected" : "") + ">" + esc(x) + "</option>"; }).join("");
      function draw() {
        var q = crewState.q.toLowerCase();
        var base = all.filter(function (p) {
          if (crewState.role && p.role !== crewState.role) return false;
          if (crewState.kind && p.kind !== crewState.kind) return false;
          if (crewState.skill && splitSkills(p.skills).map(function (t) { return t.toLowerCase(); }).indexOf(crewState.skill.toLowerCase()) < 0 && p.role !== crewState.skill) return false;
          if (q && [p.full_name, p.role, p.skills, p.languages, p.based_in].join(" ").toLowerCase().indexOf(q) < 0) return false;
          return true;
        });
        $("#crewTabs").innerHTML = CREW_STATUS.concat([["all", "All"]]).map(function (s) {
          var n = s[0] === "all" ? base.length : base.filter(function (p) { return p.status === s[0]; }).length;
          return '<button type="button" data-cs="' + s[0] + '" class="' + (crewState.status === s[0] ? "on" : "") + '">' + s[1] + " (" + n + ")</button>";
        }).join("");
        var rows = base.filter(function (p) { return crewState.status === "all" || p.status === crewState.status; });
        $("#cCount").textContent = rows.length + " " + (rows.length === 1 ? "person" : "people");
        if (!rows.length) { $("#crewWrap").innerHTML = '<p class="muted center">' + (all.length ? "Nobody matches." : "No one on the roster yet. Add people here, or use Add to crew roster on an event crew application.") + "</p>"; return; }
        $("#crewWrap").innerHTML = '<table class="list"><thead><tr><th></th><th>Name</th><th>Role</th><th class="hide-m">Based in</th><th class="hide-m">Availability</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.map(function (p) {
            var wa = waLink(waOf(p));
            return "<tr><td>" + (p.photo_path ? '<img class="thumb" data-cphoto="' + esc(p.photo_path) + '" alt="">' : '<div class="thumb empty">No photo</div>') + "</td>" +
              '<td class="name"><a href="#/crew/' + p.id + '">' + esc(p.full_name) + '</a><div class="sub">' + (p.kind === "staff" ? "Staff" : "Freelancer") + (p.rating ? " &middot; " + "&#9733;".repeat(p.rating) : "") + "</div></td>" +
              "<td>" + esc(p.role || "") + (function () {
                var k = splitSkills(p.skills).filter(function (x) { return x.toLowerCase() !== String(p.role || "").toLowerCase(); });
                return k.length ? '<div class="sub crew-skills">' + esc(k.slice(0, 8).join(" · ")) + (k.length > 8 ? " +" + (k.length - 8) + " more" : "") + "</div>" : "";
              })() + '</td><td class="hide-m sub">' + esc(p.based_in || "") + '</td><td class="hide-m sub">' + esc(p.availability || "") + "</td>" +
              '<td><span class="pill crew-' + p.status + '">' + crewLabel(p.status) + "</span></td>" +
              '<td class="nowrap">' + (wa ? '<a class="btn sm" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a> ' : "") + '<a class="btn sm" href="#/crew/' + p.id + '">Open</a></td></tr>';
          }).join("") + "</tbody></table>";
        $all("[data-cphoto]").forEach(function (img) { var u = urls[img.getAttribute("data-cphoto")]; if (u) img.src = u; });
      }
      draw();
      signAll(all.map(function (p) { return p.photo_path; })).then(function (u) { urls = u; draw(); });
      $("#crewTabs").addEventListener("click", function (e) { var s = e.target.getAttribute("data-cs"); if (s) { crewState.status = s; draw(); } });
      $("#cQ").addEventListener("input", function (e) { crewState.q = e.target.value; draw(); });
      $("#cRole").addEventListener("change", function (e) { crewState.role = e.target.value; draw(); });
      $("#cSkill").addEventListener("change", function (e) { crewState.skill = e.target.value; draw(); });
      $("#cKind").addEventListener("change", function (e) { crewState.kind = e.target.value; draw(); });
    });
  }

  function viewCrewPerson(id) {
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    (id ? sb.from("crew").select("*").eq("id", id).maybeSingle() : Promise.resolve({ data: { kind: "freelancer", status: "potential" } })).then(function (r) {
      if (noCrewTable(r.error)) return crewSetup();
      if (r.error) return fail(r.error);
      var p = r.data; if (!p) { app.innerHTML = '<p class="center muted">Not found. <a href="#/crew">Back</a></p>'; return; }
      var photoBlob = null, cvFile = null, removeCv = false;
      var f = function (key, label, extra) { return '<label class="field' + (extra && extra.wide ? " span2" : "") + '">' + label + (extra && extra.hint ? ' <span class="hint">' + extra.hint + "</span>" : "") +
        (extra && extra.area ? '<textarea id="c_' + key + '" rows="' + (extra.rows || 4) + '">' + esc(p[key] || "") + "</textarea>" : '<input type="' + ((extra && extra.type) || "text") + '" id="c_' + key + '" value="' + esc(p[key] || "") + '"' + (extra && extra.list ? ' list="' + extra.list + '"' : "") + ">") + "</label>"; };
      var sel = function (key, label, opts) { return '<label class="field">' + label + '<select id="c_' + key + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(p[key] || "") === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>"; };
      var wa = waLink(waOf(p));
      app.innerHTML = '<div class="pagehead"><div><a href="#/crew" class="small">&larr; Crew &amp; Staff</a><h1>' + esc(p.full_name || "Add person") + "</h1>" +
        (id ? '<span class="pill crew-' + p.status + '">' + crewLabel(p.status) + "</span>" : "") + "</div>" +
        '<div class="toolbar">' + (p.email ? '<a class="btn" href="mailto:' + esc(p.email) + '">Email</a>' : "") + (wa ? '<a class="btn" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
        (p.application_id ? '<a class="btn" href="#/applications/' + p.application_id + '">Their application</a>' : "") + "</div></div>" +
        '<datalist id="crewRoles">' + CREW_ROLES.map(function (x) { return "<option>" + esc(x) + "</option>"; }).join("") + "</datalist>" +
        '<div class="crew-top"><section class="panel crew-photo"><h2>Photo</h2><div id="cPhotoBox" class="crew-photo-box">' + (p.photo_path ? '<p class="muted">Loading&hellip;</p>' : '<p class="muted">No photo yet</p>') + "</div>" +
        '<label class="btn small">' + (p.photo_path ? "Replace photo" : "Add photo") + '<input type="file" id="cPhoto" accept="image/*" hidden></label></section>' +
        '<section class="panel private crew-main"><h2>Details <span class="lock">Private</span></h2><div class="grid2">' +
        f("full_name", "Full name") + f("role", "Role", { list: "crewRoles" }) +
        sel("kind", "Type", [["freelancer", "Freelancer"], ["staff", "Staff"]]) + sel("status", "Status", CREW_STATUS) +
        f("phone", "Phone") + f("whatsapp", "WhatsApp", { hint: "Only if different from their phone" }) +
        f("email", "Email", { type: "email" }) + f("based_in", "Based in") + f("languages", "Languages") + "<span></span>" +
        f("experience_years", "Experience") + f("availability", "Availability") +
        f("visa_status", "UAE work status") + f("day_rate", "Rate", { hint: "Private, e.g. AED 900 per day" }) +
        skillPicker(p.skills) +
        f("linkedin", "LinkedIn") + f("social", "Instagram / social") + f("portfolio_link", "Portfolio / other link", { wide: true }) +
        sel("rating", "Your rating", [["", "Not rated"], ["5", "★★★★★ Excellent"], ["4", "★★★★ Very good"], ["3", "★★★ Good"], ["2", "★★ Fair"], ["1", "★ Poor"]]) + "<span></span>" +
        f("notes", "Notes", { area: true, wide: true, rows: 6, hint: "Events worked, feedback, who referred them..." }) +
        "</div></section></div>" +
        '<section class="panel"><h2>CV</h2><div id="cCvBox">' + (p.cv_path ? '<button class="btn" type="button" id="cCvOpen">Open CV (' + esc(p.cv_path.split(".").pop().toUpperCase()) + ")</button> " : '<span class="muted">No CV yet.</span> ') +
        '<label class="btn small">' + (p.cv_path ? "Replace CV" : "Add CV") + '<input type="file" id="cCv" accept=".pdf,.doc,.docx" hidden></label>' + (p.cv_path ? ' <button class="btn small danger" type="button" id="cCvRm">Remove CV</button>' : "") + '<span class="muted small" id="cCvNote"></span></div></section>' +
        (id ? '<section class="panel"><div class="welcome-box"><h3>Welcome message</h3>' +
          (waNumber(waOf(p)) ? '<p class="muted small">Opens WhatsApp with this message ready to send to ' + esc(waOf(p)) + '. You can edit it first.</p>' +
            '<textarea id="cWelcomeText" rows="4">' + esc(crewWelcomeText(p)) + '</textarea><a class="btn primary" id="cWelcomeBtn" href="#" target="_blank" rel="noopener">' + (p.welcomed_at ? "Send again on WhatsApp" : "Send welcome on WhatsApp") + "</a>" +
            '<p class="welcome-status">' + (p.welcomed_at ? "&#10003; Introduction made: welcome sent on " + fmtDate(p.welcomed_at) + ' &middot; <a href="#" id="cWelcomeUndo">Mark as not sent</a>' : 'Not sent yet. <a href="#" id="cWelcomeMark">Mark as sent</a> (if you messaged them another way)') + "</p>"
            : '<p class="muted small">Add a phone number above and save to send them a welcome on WhatsApp.</p>') + "</div></section>" : "") +
        '<div class="actions"><button class="btn primary" type="button" id="cSave">' + (id ? "Save" : "Add to roster") + '</button><span class="spacer"></span>' + (id ? '<button class="btn" type="button" id="cToSup" title="Wrong list? Moves them, with their details and photo, to Suppliers">Move to supplier list</button><button class="btn danger" type="button" id="cDelete">Delete</button>' : "") + "</div>";

      if (p.photo_path) signAll([p.photo_path]).then(function (u) { var s = u[p.photo_path]; $("#cPhotoBox").innerHTML = s ? '<img src="' + esc(s) + '" alt="">' : '<p class="muted">Photo unavailable</p>'; });
      var cMark = function (on) {
        return sb.from("crew").update({ welcomed_at: on ? new Date().toISOString() : null }).eq("id", id).then(function (r) {
          if (r.error && /welcomed_at/.test(r.error.message || "")) { toast("Run the add-crew-welcome SQL in Supabase to record this.", true); return false; }
          must(r); return true;
        });
      };
      if ($("#cWelcomeBtn")) {
        var cSetWa = function () { $("#cWelcomeBtn").href = waLink(waOf(p), $("#cWelcomeText").value); };
        cSetWa(); $("#cWelcomeText").addEventListener("input", cSetWa);
        $("#cWelcomeBtn").addEventListener("click", function () { cMark(true).then(function (ok) { if (ok) { toast("Welcome marked as sent"); setTimeout(function () { viewCrewPerson(id); }, 800); } }).catch(fail); });
      }
      if ($("#cWelcomeMark")) $("#cWelcomeMark").addEventListener("click", function (e) { e.preventDefault(); cMark(true).then(function (ok) { if (ok) { toast("Marked as sent"); viewCrewPerson(id); } }).catch(fail); });
      if ($("#cWelcomeUndo")) $("#cWelcomeUndo").addEventListener("click", function (e) { e.preventDefault(); cMark(false).then(function (ok) { if (ok) { toast("Marked as not sent"); viewCrewPerson(id); } }).catch(fail); });
      $("#cPhoto").addEventListener("change", function (e) {
        var file = e.target.files[0]; if (!file) return;
        GHDB.shrinkImage(file, 1600).then(function (b) { photoBlob = b; $("#cPhotoBox").innerHTML = '<img src="' + URL.createObjectURL(b) + '" alt="">'; toast("Photo ready. Click Save to keep it."); }).catch(fail);
      });
      app.querySelector(".skill-pick").addEventListener("change", function () {
        $("#spCount").textContent = $all("[data-skill]").filter(function (c) { return c.checked; }).length + " ticked";
        $all(".sp-group").forEach(function (d) { var n = d.querySelectorAll("[data-skill]:checked").length; d.querySelector(".sp-n").textContent = n ? n + " ticked" : ""; });
      });
      $("#cCv").addEventListener("change", function (e) {
        var file = e.target.files[0]; if (!file) return;
        if (!/\.(pdf|docx?)$/i.test(file.name)) { toast("Please choose a PDF or Word file", true); return; }
        if (file.size > 10485760) { toast("That CV is over 10 MB", true); return; }
        cvFile = file; removeCv = false; $("#cCvNote").textContent = " " + file.name + " ready. Click Save to keep it.";
      });
      if ($("#cCvRm")) $("#cCvRm").addEventListener("click", function () { removeCv = true; cvFile = null; $("#cCvNote").textContent = " CV will be removed when you save."; });
      if ($("#cCvOpen")) $("#cCvOpen").addEventListener("click", function () {
        var w = window.open("", "_blank");
        signAll([p.cv_path]).then(function (u) { var s = u[p.cv_path]; if (!s) { if (w) w.close(); return toast("CV unavailable", true); } if (w) w.location = s; else location.href = s; });
      });
      $("#cSave").addEventListener("click", function () {
        var btn = this, row = {};
        ["full_name", "role", "kind", "status", "phone", "email", "based_in", "languages", "experience_years", "availability", "visa_status", "day_rate", "linkedin", "social", "portfolio_link", "notes"].forEach(function (k) { row[k] = val("c_" + k); });
        addWa(row, val("c_whatsapp"), p);
        row.skills = readSkills() || null;
        row.rating = val("c_rating") ? parseInt(val("c_rating"), 10) : null;
        if (!row.full_name) { toast("Add their name first", true); return; }
        row.kind = row.kind || "freelancer"; row.status = row.status || "potential"; row.updated_at = new Date().toISOString();
        btn.disabled = true; btn.textContent = "Saving...";
        var save = id ? sb.from("crew").update(row).eq("id", id).select("id").single() : sb.from("crew").insert(row).select("id").single();
        var cid, old = [];
        save.then(must).then(function (res) {
          cid = res.id; var stamp = Date.now().toString(36), upd = {}, chain = Promise.resolve();
          if (photoBlob) chain = chain.then(function () { var path = "crew/" + cid + "/photo-" + stamp + ".jpg"; return uploadBlob(APP_BUCKET, path, photoBlob).then(function () { upd.photo_path = path; if (p.photo_path) old.push(p.photo_path); }); });
          if (cvFile) chain = chain.then(function () {
            var ext = cvFile.name.split(".").pop().toLowerCase(), path = "crew/" + cid + "/cv-" + stamp + "." + ext;
            var type = ext === "pdf" ? "application/pdf" : ext === "doc" ? "application/msword" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            return sb.storage.from(APP_BUCKET).upload(path, cvFile, { contentType: type, upsert: false }).then(must).then(function () { upd.cv_path = path; if (p.cv_path) old.push(p.cv_path); });
          });
          else if (removeCv && p.cv_path) { upd.cv_path = null; old.push(p.cv_path); }
          return chain.then(function () { return Object.keys(upd).length ? sb.from("crew").update(upd).eq("id", cid).then(must) : null; });
        }).then(function () {
          old = old.filter(function (x) { return /^crew\//.test(x); });
          if (old.length) sb.storage.from(APP_BUCKET).remove(old);
          toast(id ? "Saved" : "Added to the roster");
          if (id) viewCrewPerson(id); else location.hash = "#/crew/" + cid;
        }).catch(function (e) { fail(e); btn.disabled = false; btn.textContent = id ? "Save" : "Add to roster"; });
      });
      if ($("#cToSup")) $("#cToSup").addEventListener("click", function () { moveCrewToSupplier(p, this); });
      if ($("#cDelete")) $("#cDelete").addEventListener("click", function () {
        if (!confirm("Delete " + (p.full_name || "this person") + " from the roster, with their photo and CV? This can't be undone.")) return;
        var files = [p.photo_path, p.cv_path].filter(function (x) { return x && /^crew\//.test(x); });
        (files.length ? sb.storage.from(APP_BUCKET).remove(files) : Promise.resolve())
          .then(function () { return sb.from("crew").delete().eq("id", id).then(must); })
          .then(function () { toast("Deleted"); location.hash = "#/crew"; }).catch(fail);
      });
    });
  }

  // Artist profile -> private freelance roster (for multi-skilled performers we don't showcase individually).
  var SKILL_HINTS = [[/acrobat|gymnast|tumbl/i, "Acrobat"], [/aerial|silk/i, "Aerial Silks"], [/hoop|lyra/i, "Aerial Hoop / Lyra"], [/trapeze/i, "Trapeze"], [/\bpole\b/i, "Pole"],
    [/contortion/i, "Contortionist"], [/hand ?stand|hand ?balanc/i, "Hand Balancer"], [/cyr/i, "Cyr Wheel"], [/german wheel/i, "German Wheel"], [/juggl/i, "Juggler"], [/hula/i, "Hula Hoop"],
    [/mirror ?ball|ball walk|balancing ball/i, "Mirror Ball / Ball Walker"], [/unicycl/i, "Unicycle"], [/clown/i, "Clown"], [/stilt/i, "Stilt Walker"], [/statue/i, "Living Statue"],
    [/champagne|roaming table|human table|martini/i, "Champagne / Human Table"], [/giant (violin )?skirt/i, "Giant Skirt"], [/mime/i, "Mime"], [/fire/i, "Fire Performer"], [/\bled\b/i, "LED Performer"],
    [/\bpoi\b|flow art/i, "Flow Arts / Poi / Staff"], [/laser/i, "Laser Performer"], [/danc/i, "Dancer"], [/showgirl|cabaret/i, "Cabaret / Showgirl"], [/belly/i, "Belly Dance"], [/tanoura/i, "Tanoura"],
    [/hip ?hop|break ?danc/i, "Hip Hop / Street"], [/ballet|contemporary/i, "Ballet / Contemporary"], [/latin|salsa|ballroom/i, "Latin / Ballroom"], [/singer|vocal/i, "Singer"], [/\bdj\b/i, "DJ"],
    [/drum|percussion/i, "Percussion / Drummer"], [/magic/i, "Magician"], [/mentalis|mind/i, "Mentalist"], [/face paint/i, "Face Painter"], [/balloon/i, "Balloon Twister"], [/\bmc\b|presenter|host/i, "MC / Presenter"],
    [/walkabout|character|costume/i, "Walkabout / Costume Character"], [/model/i, "Model"]];
  function guessSkills(txt) {
    var out = []; SKILL_HINTS.forEach(function (h) { if (h[0].test(txt) && out.indexOf(h[1]) < 0) out.push(h[1]); }); return out;
  }
  function artistCrewSlot(id, a, p, photos) {
    var slot = $("#toCrewSlot"); if (!slot) return;
    var email = p.email, phone = p.phone;
    sb.from("applications").select("*").eq("artist_id", id).order("created_at", { ascending: false }).limit(1).then(function (r) {
      var appRow = !r.error && r.data && r.data[0] ? r.data[0] : null;
      var find = function (col, v) { return v ? sb.from("crew").select("id").eq(col, v).limit(1).then(function (c) { return !c.error && c.data && c.data[0] ? c.data[0].id : null; }) : Promise.resolve(null); };
      return find("application_id", appRow && appRow.id)
        .then(function (cid) { return cid || find("email", email); })
        .then(function (cid) { return cid || find("phone", phone); })
        .then(function (cid) {
          if (cid) { slot.innerHTML = '<a class="btn primary" href="#/crew/' + cid + '">Open on Crew &amp; Staff</a> <span class="muted small">Already on your roster.</span>'; return; }
          slot.innerHTML = '<button class="btn primary" type="button" id="artistToCrewBtn">Move to freelance Crew &amp; Staff</button>';
          $("#artistToCrewBtn").addEventListener("click", function () { moveArtistToCrew(id, a, p, photos, appRow, this); });
        });
    });
  }
  function moveArtistToCrew(id, a, p, photos, x, btn) {
    var name = val("pLegal") || p.legal_name || (x && x.full_name) || a.name;
    if (!confirm("Move " + name + " to Crew & Staff as a freelance performer?\n\nTheir artist profile will be hidden from the website. Nothing is deleted.")) return;
    btn.disabled = true; btn.textContent = "Moving...";
    var group = (CATEGORIES.filter(function (c) { return c[0] === a.category; })[0] || [0, a.category])[1];
    var skills = guessSkills([a.name, group, a.subgroup, a.role, a.bio, x && x.category, x && x.skills].filter(Boolean).join(" | "));
    if (x && x.skills) splitSkills(x.skills).forEach(function (k) { if (!guessSkills(k).length && skills.indexOf(k) < 0) skills.push(k); });
    if (!skills.length && a.role) skills.push(a.role);
    var links = [val("pVideos") || p.video_links, val("pAudio") || p.audio_link, val("pWebsite") || p.website, val("pPortfolio") || p.portfolio_link].filter(Boolean).join("\n");
    var notes = ["Moved from artist profile: " + a.name + (a.subgroup ? " (" + a.subgroup + ")" : ""), a.bio ? "Bio: " + a.bio : "", val("pNotes") || p.notes || "", x && x.bio ? "From their application:\n" + x.bio : ""].filter(Boolean).join("\n\n");
    var cid;
    sb.from("crew").insert({ full_name: name, kind: "freelancer", status: "potential", role: "Freelance Performer",
      email: val("pEmail") || p.email || (x && x.email) || null, phone: val("pPhone") || p.phone || (x && x.phone) || null, whatsapp: val("pWhatsapp") || p.whatsapp || (x && x.whatsapp) || undefined,
      based_in: val("pBased") || p.based_in || (x && x.based_in) || null, languages: val("pLang") || p.languages || (x && x.languages) || null,
      day_rate: val("pRates") || p.rates || null, skills: skills.join("; ") || null, social: val("pInstagram") || p.instagram || (x && x.social) || null,
      portfolio_link: links || null, experience_years: (x && x.experience_years) || null, availability: (x && x.availability) || null, visa_status: (x && x.visa_status) || null,
      application_id: x ? x.id : null, notes: notes || null }).select("id").single().then(function (r) {
      if (noCrewTable(r.error)) throw new Error("Run the add-crew-roster SQL in Supabase first, then try again.");
      return must(r);
    }).then(function (row) {
      cid = row.id;
      var ph = photos && photos[0];
      var getPhoto = ph && ph.path ? sb.storage.from(PHOTO_BUCKET).download(ph.path).then(must)
        : x && x.photos && x.photos[0] ? sb.storage.from(APP_BUCKET).download(x.photos[0]).then(must) : Promise.resolve(null);
      return getPhoto.then(function (blob) {
        if (!blob) return null;
        var to = "crew/" + cid + "/photo.jpg";
        return sb.storage.from(APP_BUCKET).upload(to, blob, { contentType: blob.type || "image/jpeg", upsert: true }).then(must)
          .then(function () { return sb.from("crew").update({ photo_path: to }).eq("id", cid).then(must); });
      }).catch(function () { /* photo is a nice-to-have */ });
    }).then(function () { return sb.from("artists").update({ published: false }).eq("id", id).then(must); })
      .then(function () { toast("Moved to Crew & Staff. Their artist profile is now hidden."); location.hash = "#/crew/" + cid; })
      .catch(function (e) { fail(e); btn.disabled = false; btn.textContent = "Move to freelance Crew & Staff"; });
  }

  // Copies an event crew application (with its headshot and CV) onto the private roster.
  function addCrewFromApplication(x, btn) {
    btn.disabled = true; btn.textContent = "Adding...";
    var cid;
    var perf = x.applicant_type !== "crew", label = btn.textContent;
    var links = [x.portfolio_link, x.video_links, x.audio_link, x.website].filter(Boolean).join("\n");
    sb.from("crew").insert({ full_name: x.full_name, kind: "freelancer", status: "potential", role: perf ? "Freelance Performer" : x.service_type, experience_years: x.experience_years || null,
      availability: x.availability || null, visa_status: x.visa_status || null, email: x.email, phone: x.phone, whatsapp: x.whatsapp || undefined, based_in: x.based_in, languages: x.languages,
      skills: perf ? [x.category && x.category !== "Other" ? x.category : "", x.skills].filter(Boolean).join("; ") : x.skills,
      linkedin: x.linkedin || null, social: x.social, portfolio_link: perf ? links || null : x.portfolio_link, application_id: x.id,
      notes: [perf && x.act_name ? "Act name on application: " + x.act_name : "", x.bio ? "From their application:\n" + x.bio : ""].filter(Boolean).join("\n\n") || null }).select("id").single().then(function (r) {
      if (noCrewTable(r.error)) throw new Error("Run the add-crew-roster SQL in Supabase first, then try again.");
      return must(r);
    }).then(function (row) {
      cid = row.id; var upd = {}, chain = Promise.resolve();
      var copy = function (from, to, key) {
        chain = chain.then(function () {
          return sb.storage.from(APP_BUCKET).download(from).then(must).then(function (blob) {
            return sb.storage.from(APP_BUCKET).upload(to, blob, { contentType: blob.type || "application/octet-stream", upsert: false }).then(must).then(function () { upd[key] = to; });
          });
        });
      };
      if (x.photos && x.photos[0]) copy(x.photos[0], "crew/" + cid + "/photo.jpg", "photo_path");
      if (x.cv_path) copy(x.cv_path, "crew/" + cid + "/cv." + x.cv_path.split(".").pop(), "cv_path");
      return chain.then(function () { return Object.keys(upd).length ? sb.from("crew").update(upd).eq("id", cid).then(must) : null; });
    }).then(function () { return x.status === "new" ? sb.from("applications").update({ status: "shortlisted" }).eq("id", x.id).then(must) : null; })
      .then(function () { refreshBadge(); toast("Added to the crew roster as Potential"); location.hash = "#/crew/" + cid; })
      .catch(function (e) { fail(e); btn.disabled = false; btn.textContent = label; });
  }

  // ---------- website enquiries (artist shortlists) ----------
  var ENQ_STATUS = [["new", "New"], ["replied", "Replied"], ["proposal", "Proposal made"], ["booked", "Booked"], ["closed", "Closed"]];
  var enqState = { status: "new" };
  function enqLabel(s) { var f = ENQ_STATUS.filter(function (c) { return c[0] === s; })[0]; return f ? f[1] : s; }
  function noEnqTable(err) { return err && /enquiries/.test(err.message || "") && /exist|schema cache|relation/i.test(err.message || ""); }
  function enqSetup() {
    app.innerHTML = '<div class="pagehead"><h1>Enquiries</h1></div><section class="panel"><p>One quick step: run <strong>supabase/add-enquiries.sql</strong> in the Supabase SQL editor, then reload this page.</p></section>';
  }
  function enqWhen(e) {
    var bits = [e.event_type, e.event_date ? (/^\d{4}-\d{2}-\d{2}$/.test(e.event_date) ? fmtDate(e.event_date) : e.event_date) : ""].filter(Boolean);
    return bits.join(" &middot; ");
  }
  function viewEnquiries() {
    app.innerHTML = '<div class="pagehead"><div><h1>Enquiries</h1><p class="muted">Shortlists and event details sent from the website. Turn one into a proposal with the artists&rsquo; slides in one click.</p></div></div>' +
      '<div class="tabs" id="enqTabs"></div><div id="enqWrap"><p class="muted">Loading&hellip;</p></div>';
    sb.from("enquiries").select("id,created_at,name,phone,email,event_date,event_type,venue,artists,status,proposal_id").order("created_at", { ascending: false }).range(0, 1999).then(function (r) {
      if (noEnqTable(r.error)) return enqSetup();
      if (r.error) return fail(r.error);
      var all = r.data;
      function draw() {
        $("#enqTabs").innerHTML = ENQ_STATUS.concat([["all", "All"]]).map(function (t) {
          var n = t[0] === "all" ? all.length : all.filter(function (e) { return e.status === t[0]; }).length;
          return '<button type="button" data-es="' + t[0] + '" class="' + (enqState.status === t[0] ? "on" : "") + '">' + t[1] + " (" + n + ")</button>";
        }).join("");
        var rows = all.filter(function (e) { return enqState.status === "all" || e.status === enqState.status; });
        if (!rows.length) { $("#enqWrap").innerHTML = '<p class="muted center">' + (all.length ? "Nothing here." : "No enquiries yet. When a client taps &#9825; on artists and sends an enquiry, it lands here.") + "</p>"; return; }
        $("#enqWrap").innerHTML = '<table class="list"><thead><tr><th>Received</th><th>Name</th><th class="hide-m">Event</th><th>Artists</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.map(function (e) {
            var arts = e.artists || [];
            return '<tr><td class="sub nowrap">' + fmtDate(e.created_at) + '</td><td class="name"><a href="#/enquiries/' + e.id + '">' + esc(e.name) + '</a><div class="sub">' + esc(e.phone || e.email || "") + "</div></td>" +
              '<td class="hide-m sub">' + enqWhen(e) + (e.venue ? "<br>" + esc(e.venue) : "") + "</td>" +
              '<td><span class="enq-faces">' + arts.slice(0, 4).map(function (a) { return a.img ? '<img src="' + esc(a.img) + '" alt="" title="' + esc(a.name) + '">' : ""; }).join("") + "</span> " + arts.length + "</td>" +
              '<td><span class="pill enq-' + e.status + '">' + enqLabel(e.status) + "</span></td>" +
              '<td class="nowrap"><a class="btn sm" href="#/enquiries/' + e.id + '">Open</a></td></tr>';
          }).join("") + "</tbody></table>";
      }
      draw();
      $("#enqTabs").addEventListener("click", function (ev) { var t = ev.target.getAttribute("data-es"); if (t) { enqState.status = t; draw(); } });
    });
  }

  function enqReplyText(e) {
    var first = String(e.name || "").trim().split(/\s+/)[0] || "there";
    var names = (e.artists || []).map(function (a) { return a.name; });
    return "Hi " + first + ", thank you for your enquiry with Greenhouse Events!" +
      (names.length ? " We're checking availability for " + (names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0]) + (e.event_date ? " on " + (/^\d{4}-\d{2}-\d{2}$/.test(e.event_date) ? fmtDate(e.event_date) : e.event_date) : "") + "." : "") +
      " We'll send your proposal shortly.\n\nGreenhouse Events Dubai";
  }

  // Finds each shortlisted artist's library slides, in the order the client picked them.
  function enquirySlides(e) {
    var arts = e.artists || [];
    var ids = arts.map(function (a) { return a.id; }).filter(Boolean);
    var names = arts.filter(function (a) { return !a.id; }).map(function (a) { return a.name; });
    var byName = names.length ? sb.from("artists").select("id,name").in("name", names).then(must) : Promise.resolve([]);
    return byName.then(function (found) {
      var nameToId = {}; found.forEach(function (f) { nameToId[f.name.toLowerCase()] = f.id; });
      var order = arts.map(function (a) { return a.id || nameToId[String(a.name).toLowerCase()] || null; });
      var all = order.filter(Boolean);
      if (!all.length) return { order: order, slides: [] };
      return hasPropCol().then(function (hp) {
        return libOnly(sb.from("slides").select("id,artist_id,title,url,created_at").in("artist_id", all), hp).order("created_at").then(must);
      }).then(function (slides) { return { order: order, slides: slides }; });
    });
  }

  function viewEnquiry(id) {
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    sb.from("enquiries").select("*").eq("id", id).maybeSingle().then(function (r) {
      if (noEnqTable(r.error)) return enqSetup();
      if (r.error) return fail(r.error);
      var e = r.data; if (!e) { app.innerHTML = '<p class="center muted">Not found. <a href="#/enquiries">Back</a></p>'; return; }
      var arts = e.artists || [];
      var wa = waLink(e.phone, enqReplyText(e));
      var row = function (k, v) { return v ? "<dt>" + k + "</dt><dd>" + v + "</dd>" : ""; };
      app.innerHTML = '<div class="pagehead"><div><a href="#/enquiries" class="small">&larr; Enquiries</a><h1>' + esc(e.name) + '</h1><span class="pill enq-' + e.status + '">' + enqLabel(e.status) + '</span> <span class="muted small">Received ' + fmtDate(e.created_at) + "</span></div>" +
        '<div class="toolbar">' + (wa ? '<a class="btn primary" id="enqWa" href="' + esc(wa) + '" target="_blank" rel="noopener">Reply on WhatsApp</a>' : "") +
        (e.email ? '<a class="btn" href="mailto:' + esc(e.email) + "?subject=" + encodeURIComponent("Your Greenhouse Events enquiry") + "&body=" + encodeURIComponent(enqReplyText(e)) + '">Reply by email</a>' : "") +
        (e.phone ? '<a class="btn" href="tel:' + esc(e.phone.replace(/[^\d+]/g, "")) + '">Call</a>' : "") + "</div></div>" +
        '<section class="panel enq-make"><h2>Proposal</h2><div id="enqProp"><p class="muted">Checking the artists&rsquo; slides&hellip;</p></div></section>' +
        '<section class="panel"><h2>Artists they picked (' + arts.length + ')</h2>' +
        (arts.length ? '<div class="enq-arts">' + arts.map(function (a) {
          var inner = (a.img ? '<img src="' + esc(a.img) + '" alt="">' : '<span class="enq-noimg"></span>') + "<strong>" + esc(a.name) + '</strong><span class="enq-slidecount" data-aid="' + esc(a.id || "") + '"></span>';
          return a.id ? '<a class="enq-art" href="#/artists/' + esc(a.id) + '">' + inner + "</a>" : '<div class="enq-art">' + inner + "</div>";
        }).join("") + "</div>" : '<p class="muted">No artists picked: they sent their event details only.</p>') + "</section>" +
        '<section class="panel private"><h2>Event details <span class="lock">Private</span></h2><dl class="facts">' +
        row("Phone / WhatsApp", esc(e.phone || "")) + row("Email", e.email ? '<a href="mailto:' + esc(e.email) + '">' + esc(e.email) + "</a>" : "") +
        row("Event date", e.event_date ? esc(/^\d{4}-\d{2}-\d{2}$/.test(e.event_date) ? fmtDate(e.event_date) : e.event_date) : "") + row("Event type", esc(e.event_type || "")) +
        row("Venue / area", esc(e.venue || "")) + row("Guests", esc(e.guests || "")) + row("Message", esc(e.message || "")) +
        row("Sent from", esc((e.page || "") + (e.lang && e.lang !== "en" ? " (" + e.lang + ")" : ""))) + "</dl>" +
        '<div class="grid2"><label class="field">Status<select id="enqStatus">' + ENQ_STATUS.map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === e.status ? " selected" : "") + ">" + s[1] + "</option>"; }).join("") + "</select></label><span></span>" +
        '<label class="field span2">Internal notes<textarea id="enqNotes" rows="4">' + esc(e.notes || "") + "</textarea></label></div></section>" +
        '<div class="actions"><button class="btn primary" type="button" id="enqSave">Save</button><span class="spacer"></span><button class="btn danger" type="button" id="enqDel">Delete enquiry</button></div>';

      var setStatus = function (st, extra) {
        var upd = Object.assign({ status: st, updated_at: new Date().toISOString() }, extra || {});
        return sb.from("enquiries").update(upd).eq("id", id).then(must).then(function () { refreshBadge(); });
      };
      if ($("#enqWa")) $("#enqWa").addEventListener("click", function () { if (e.status === "new") setStatus("replied").then(function () { setTimeout(function () { viewEnquiry(id); }, 700); }).catch(fail); });
      $("#enqSave").addEventListener("click", function () {
        sb.from("enquiries").update({ status: $("#enqStatus").value, notes: val("enqNotes") || null, updated_at: new Date().toISOString() }).eq("id", id).then(must)
          .then(function () { refreshBadge(); toast("Saved"); viewEnquiry(id); }).catch(fail);
      });
      $("#enqDel").addEventListener("click", function () {
        if (!confirm("Delete this enquiry? This can't be undone.")) return;
        sb.from("enquiries").delete().eq("id", id).then(must).then(function () { refreshBadge(); toast("Enquiry deleted"); location.hash = "#/enquiries"; }).catch(fail);
      });

      Promise.all([enquirySlides(e), sb.from("proposals").select("id,title").order("updated_at", { ascending: false }).limit(40)]).then(function (res) {
        var found = res[0], props = (res[1].data || []).filter(function (p) { return !p.is_template; });
        var perArtist = {}; found.slides.forEach(function (s) { (perArtist[s.artist_id] = perArtist[s.artist_id] || []).push(s); });
        $all(".enq-slidecount").forEach(function (el, i) {
          var aid = found.order[i]; var n = aid ? (perArtist[aid] || []).length : 0;
          el.textContent = n ? n + " slide" + (n > 1 ? "s" : "") : "No slide yet"; el.classList.toggle("none", !n);
        });
        // In the order the client picked the artists.
        var ids = []; found.order.forEach(function (aid) { (perArtist[aid] || []).forEach(function (s) { if (ids.indexOf(s.id) < 0) ids.push(s.id); }); });
        var missing = found.order.filter(function (aid) { return !aid || !(perArtist[aid] || []).length; }).length;
        var box = $("#enqProp");
        box.innerHTML = (e.proposal_id ? '<p>A proposal has been made from this enquiry.</p><div class="toolbar"><a class="btn primary" href="#/proposals/' + e.proposal_id + '">Open the proposal</a></div>' : "") +
          (ids.length ? '<p class="muted">' + ids.length + " slide" + (ids.length > 1 ? "s" : "") + " ready from the artists they picked" + (missing ? " (" + missing + " artist" + (missing > 1 ? "s have" : " has") + " no slide yet)" : "") + ".</p>" +
            '<div class="toolbar"><button class="btn ' + (e.proposal_id ? "" : "primary ") + 'big" type="button" id="enqMake">&#9733; Create proposal with these artists&rsquo; slides</button>' +
            '<span class="enq-or">or add them to</span><select id="enqTarget"><option value="">an existing proposal&hellip;</option>' + props.map(function (p) { return '<option value="' + p.id + '">' + esc(p.title) + "</option>"; }).join("") + "</select>" +
            '<button class="btn" type="button" id="enqAdd">Add</button></div>'
            : '<p class="muted">' + (arts.length ? "None of the artists they picked have slides yet. Create their slides from the artist page, then come back." : "No artists picked, so there are no slides to add.") + "</p>");
        var title = e.name + (e.event_type ? " – " + e.event_type : "") + (e.event_date ? " – " + (/^\d{4}-\d{2}-\d{2}$/.test(e.event_date) ? fmtDate(e.event_date) : e.event_date) : "");
        var done = function (pid) { return setStatus("proposal", { proposal_id: pid }).then(function () { toast("Proposal ready: add prices, switch the link on and send"); location.hash = "#/proposals/" + pid; }); };
        if ($("#enqMake")) $("#enqMake").addEventListener("click", function () {
          var b = this; b.disabled = true; b.textContent = "Creating…";
          var row = { title: title, client: e.name };
          if (/^\d{4}-\d{2}-\d{2}$/.test(e.event_date || "")) row.event_date = e.event_date;
          sb.from("proposals").insert(row).select("id").single().then(must).then(function (p) {
            return sb.from("proposal_slides").insert(ids.map(function (sid, i) { return { proposal_id: p.id, slide_id: sid, position: i }; })).then(must).then(function () { return done(p.id); });
          }).catch(function (err) { b.disabled = false; b.textContent = "Create proposal with these artists' slides"; fail(err); });
        });
        if ($("#enqAdd")) $("#enqAdd").addEventListener("click", function () {
          var pid = $("#enqTarget").value; if (!pid) { toast("Choose a proposal first", true); return; }
          addSlidesToProposal(ids, pid).then(done).catch(function (err) { if (err) fail(err); });
        });
      }).catch(function (err) { $("#enqProp").innerHTML = '<p class="muted">Couldn&rsquo;t load the slides.</p>'; fail(err); });
    });
  }

  // ---------- supplier list (private) ----------
  var SUP_GROUPS = [["Sound, Light & Technical", ["AV, Sound & Lighting", "LED Screens & Video Walls", "Projection & Mapping", "Special Effects (CO2, confetti, pyro, fog)", "Lasers", "Power & Generators", "Rigging & Trussing", "Livestreaming & Broadcast"]], ["Staging & Structures", ["Staging & Platforms", "Tents, Marquees & Structures", "Flooring & Dance Floors", "Fencing, Barriers & Crowd Control", "Scaffolding & Grandstands"]], ["Decor & Styling", ["Decor & Event Styling", "Florals & Flower Walls", "Draping & Fabric", "Balloons & Balloon Art", "Backdrops & Photo Walls", "Props & Themed Decor", "Table Settings, Linen & Tableware", "Candles & Ambient Lighting", "Neon Signs", "Greenery & Plant Hire"]], ["Fabrication & Furniture", ["Fabrication & Set Building", "Exhibition Stands & Booths", "Furniture Rental", "Lounge & VIP Furniture", "Carpentry & Joinery"]], ["Food & Drink", ["Catering", "Beverage & Bar Services", "Coffee & Tea Carts", "Food Trucks", "Desserts, Cakes & Chocolatiers", "Ice Sculptures", "Mixologists & Live Stations"]], ["Gifts & Branding", ["Corporate Gifts & Giveaways", "Personalised & Luxury Gifts", "Merchandise", "Printing & Signage", "Branding & Vinyl Wrapping", "Invitations & Stationery", "Badges, Lanyards & Ticketing"]], ["Photo, Video & Activations", ["Photography", "Videography & Drone", "Photo Booths & 360 Booths", "Brand Activations & Experiential", "Games, VR & Interactive Tech", "Inflatables & Fun Fair Rides", "Kids Activities & Play Areas"]], ["People & Services", ["Event Staffing & Hostesses", "Security", "Cleaning & Waste Management", "Medical & First Aid", "Valet Parking", "Translators & Interpreters", "Hair, Makeup & Grooming", "Costumes & Wardrobe"]], ["Venues, Travel & Logistics", ["Venues", "Hotels & Accommodation", "Transport & Chauffeurs", "Logistics, Freight & Storage", "Portable Toilets & Site Facilities", "Desert & Outdoor Camps", "Yachts & Boats"]], ["Other", ["Event Permits & Licensing", "Insurance", "Ticketing & Registration"]]];
  var SUP_STATUS = [["potential", "Potential"], ["approved", "Approved"], ["preferred", "Preferred"], ["inactive", "Inactive"], ["do_not_use", "Do not use"]];
  var supState = { q: "", status: "all", service: "" };
  function supLabel(s) { var f = SUP_STATUS.filter(function (c) { return c[0] === s; })[0]; return f ? f[1] : s; }
  function svcList(s) { return String(s || "").split(/;\s*/).filter(Boolean); }
  function noSupTable(e) { return e && /suppliers/.test(e.message || "") && /exist|schema cache|relation/i.test(e.message || ""); }
  function supSetup() { app.innerHTML = '<div class="pagehead"><div><h1>Suppliers</h1></div></div><section class="panel"><p>Run the <strong>add-supplier-list</strong> SQL in Supabase first, then reload this page.</p></section>'; }

  function viewSuppliers() {
    app.innerHTML = '<div class="pagehead"><div><h1>Suppliers</h1><p class="muted">Your private supplier list. Only people signed in to this dashboard can see it; it never appears on the website.</p></div>' +
      '<a class="btn primary" href="#/suppliers/new">+ Add supplier</a></div>' +
      '<div class="tabs" id="supTabs"></div>' +
      '<div class="toolbar"><input type="text" id="sQ" placeholder="Search company, contact, service or area" value="' + esc(supState.q) + '">' +
      '<select id="sSvc"><option value="">All services</option>' + SUP_GROUPS.map(function (g) { return '<optgroup label="' + esc(g[0]) + '">' + g[1].map(function (s) { return "<option" + (s === supState.service ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") + "</optgroup>"; }).join("") + "</select>" +
      '<span class="count" id="sCount"></span></div><div id="supWrap"><p class="muted">Loading&hellip;</p></div>';
    sb.from("suppliers").select("*").order("company").range(0, 4999).then(function (r) {
      if (noSupTable(r.error)) return supSetup();
      if (r.error) return fail(r.error);
      var all = r.data, urls = {};
      function draw() {
        var q = supState.q.toLowerCase();
        var base = all.filter(function (p) {
          if (supState.service && svcList(p.services).indexOf(supState.service) < 0) return false;
          if (q && [p.company, p.contact_name, p.services, p.other_services, p.based_in].join(" ").toLowerCase().indexOf(q) < 0) return false;
          return true;
        });
        $("#supTabs").innerHTML = [["all", "All"]].concat(SUP_STATUS).map(function (s) {
          var n = s[0] === "all" ? base.length : base.filter(function (p) { return p.status === s[0]; }).length;
          return '<button type="button" data-ss="' + s[0] + '" class="' + (supState.status === s[0] ? "on" : "") + '">' + s[1] + " (" + n + ")</button>";
        }).join("");
        var rows = base.filter(function (p) { return supState.status === "all" || p.status === supState.status; });
        $("#sCount").textContent = rows.length + " supplier" + (rows.length === 1 ? "" : "s");
        if (!rows.length) { $("#supWrap").innerHTML = '<p class="muted center">' + (all.length ? "No suppliers match." : "No suppliers yet. Add them here, or use Add to supplier list on a supplier application.") + "</p>"; return; }
        $("#supWrap").innerHTML = '<table class="list"><thead><tr><th></th><th>Company</th><th>Services</th><th class="hide-m">Based in</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.map(function (p) {
            var wa = waLink(waOf(p));
            return "<tr><td>" + (p.photo_path ? '<img class="thumb" data-sphoto="' + esc(p.photo_path) + '" alt="">' : '<div class="thumb empty">No logo</div>') + "</td>" +
              '<td class="name"><a href="#/suppliers/' + p.id + '">' + esc(p.company) + '</a><div class="sub">' + esc(p.contact_name || "") + (p.rating ? " &middot; " + "&#9733;".repeat(p.rating) : "") + "</div></td>" +
              '<td class="sub">' + esc(shortList(p.services)) + (p.other_services ? (p.services ? " &middot; " : "") + "+ other" : "") + '</td><td class="hide-m sub">' + esc(p.based_in || "") + "</td>" +
              '<td><span class="pill sup-' + p.status + '">' + supLabel(p.status) + "</span></td>" +
              '<td class="nowrap">' + (wa ? '<a class="btn sm" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a> ' : "") + '<a class="btn sm" href="#/suppliers/' + p.id + '">Open</a></td></tr>';
          }).join("") + "</tbody></table>";
        $all("[data-sphoto]").forEach(function (img) { var u = urls[img.getAttribute("data-sphoto")]; if (u) img.src = u; });
      }
      draw();
      signAll(all.map(function (p) { return p.photo_path; })).then(function (u) { urls = u; draw(); });
      $("#supTabs").addEventListener("click", function (e) { var s = e.target.getAttribute("data-ss"); if (s) { supState.status = s; draw(); } });
      $("#sQ").addEventListener("input", function (e) { supState.q = e.target.value; draw(); });
      $("#sSvc").addEventListener("change", function (e) { supState.service = e.target.value; draw(); });
    });
  }

  function viewSupplier(id) {
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    (id ? sb.from("suppliers").select("*").eq("id", id).maybeSingle() : Promise.resolve({ data: { status: "potential" } })).then(function (r) {
      if (noSupTable(r.error)) return supSetup();
      if (r.error) return fail(r.error);
      var p = r.data; if (!p) { app.innerHTML = '<p class="center muted">Not found. <a href="#/suppliers">Back</a></p>'; return; }
      var photoBlob = null, have = svcList(p.services);
      var f = function (key, label, extra) { return '<label class="field' + (extra && extra.wide ? " span2" : "") + '">' + label + (extra && extra.hint ? ' <span class="hint">' + extra.hint + "</span>" : "") +
        (extra && extra.area ? '<textarea id="s_' + key + '" rows="' + (extra.rows || 4) + '">' + esc(p[key] || "") + "</textarea>" : '<input type="' + ((extra && extra.type) || "text") + '" id="s_' + key + '" value="' + esc(p[key] || "") + '">') + "</label>"; };
      var sel = function (key, label, opts) { return '<label class="field">' + label + '<select id="s_' + key + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(p[key] || "") === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>"; };
      var extraKnown = have.filter(function (s) { return !SUP_GROUPS.some(function (g) { return g[1].indexOf(s) >= 0; }); });
      var wa = waLink(waOf(p));
      if (id && p.company) setTimeout(function () {
        // Their equipment decks (Proposals > Supplier decks), matched by company name.
        sb.from("proposals").select("id,title,supplier,proposal_slides(count)").eq("is_template", true).ilike("supplier", p.company.trim()).then(function (d) {
          var box = $("#supDecks"); if (!box || d.error || !d.data || !d.data.length) return;
          box.hidden = false;
          box.innerHTML = '<h2>Their slides <span class="muted small">Supplier decks</span></h2><ul class="sup-decks">' + d.data.map(function (x) {
            var c = (x.proposal_slides && x.proposal_slides[0] && x.proposal_slides[0].count) || 0;
            return '<li><a href="#/proposals/' + x.id + '"><span>' + esc(x.title) + '</span><span class="muted small">' + c + " slides &rarr;</span></a></li>";
          }).join("") + "</ul>";
        });
      }, 0);
      app.innerHTML = '<div class="pagehead"><div><a href="#/suppliers" class="small">&larr; Suppliers</a><h1>' + esc(p.company || "Add supplier") + "</h1>" +
        (id ? '<span class="pill sup-' + p.status + '">' + supLabel(p.status) + "</span>" : "") + "</div>" +
        '<div class="toolbar">' + (p.email ? '<a class="btn" href="mailto:' + esc(p.email) + '">Email</a>' : "") + (wa ? '<a class="btn" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
        (p.application_id ? '<a class="btn" href="#/applications/' + p.application_id + '">Their application</a>' : "") + "</div></div>" +
        (id ? '<section class="panel" id="supDecks" hidden></section>' : "") +
        '<div class="crew-top"><section class="panel crew-photo"><h2>Logo / photo</h2><div id="sPhotoBox" class="crew-photo-box sup-logo">' + (p.photo_path ? '<p class="muted">Loading&hellip;</p>' : '<p class="muted">None yet</p>') + "</div>" +
        '<label class="btn small">' + (p.photo_path ? "Replace" : "Add") + '<input type="file" id="sPhoto" accept="image/*" hidden></label></section>' +
        '<section class="panel private crew-main"><h2>Details <span class="lock">Private</span></h2><div class="grid2">' +
        f("company", "Company") + f("contact_name", "Contact name") +
        sel("status", "Status", SUP_STATUS) + sel("rating", "Your rating", [["", "Not rated"], ["5", "★★★★★ Excellent"], ["4", "★★★★ Very good"], ["3", "★★★ Good"], ["2", "★★ Fair"], ["1", "★ Poor"]]) +
        f("phone", "Phone") + f("whatsapp", "WhatsApp", { hint: "Only if different from their phone" }) +
        f("email", "Email", { type: "email" }) + f("based_in", "Based in / covers") + f("website", "Website") +
        f("social", "Instagram / social") + f("portfolio_link", "Portfolio / company profile", { wide: true }) +
        f("pricing_notes", "Pricing notes", { area: true, wide: true, rows: 3, hint: "Private, e.g. rate card, minimum order, payment terms" }) +
        f("notes", "Notes", { area: true, wide: true, rows: 5, hint: "Jobs done, quality, reliability, who to ask for..." }) +
        "</div></section></div>" +
        '<section class="panel"><h2>Stocks or provides in-house</h2><div class="sup-svcs">' +
        SUP_GROUPS.map(function (g) {
          var n = g[1].filter(function (s) { return have.indexOf(s) >= 0; }).length;
          return '<details class="sup-group"' + (n ? " open" : "") + "><summary>" + esc(g[0]) + ' <span class="muted small">' + (n ? n + " ticked" : "") + "</span></summary><div class=\"sup-grid\">" +
            g[1].map(function (s) { return '<label><input type="checkbox" data-svc value="' + esc(s) + '"' + (have.indexOf(s) >= 0 ? " checked" : "") + "> " + esc(s) + "</label>"; }).join("") + "</div></details>";
        }).join("") + "</div>" +
        '<label class="field" style="margin-top:1rem">Anything else they offer <span class="hint">One per line</span><textarea id="s_other_services" rows="4">' + esc([p.other_services || ""].concat(extraKnown).filter(Boolean).join("\n")) + "</textarea></label></section>" +
        '<div class="actions"><button class="btn primary" type="button" id="sSave">' + (id ? "Save" : "Add to supplier list") + '</button><span class="spacer"></span>' + (id ? '<button class="btn" type="button" id="sToCrew" title="Wrong list? Moves them, with their details and photo, to Crew &amp; Staff">Move to freelance Crew &amp; Staff</button><button class="btn danger" type="button" id="sDelete">Delete</button>' : "") + "</div>";

      if (p.photo_path) signAll([p.photo_path]).then(function (u) { var s = u[p.photo_path]; $("#sPhotoBox").innerHTML = s ? '<img src="' + esc(s) + '" alt="">' : '<p class="muted">Unavailable</p>'; });
      $("#sPhoto").addEventListener("change", function (e) {
        var file = e.target.files[0]; if (!file) return;
        GHDB.shrinkImage(file, 1600).then(function (b) { photoBlob = b; $("#sPhotoBox").innerHTML = '<img src="' + URL.createObjectURL(b) + '" alt="">'; toast("Ready. Click Save to keep it."); }).catch(fail);
      });
      $("#sSave").addEventListener("click", function () {
        var btn = this, row = {};
        ["company", "contact_name", "status", "phone", "email", "based_in", "website", "social", "portfolio_link", "pricing_notes", "notes", "other_services"].forEach(function (k) { row[k] = val("s_" + k); });
        addWa(row, val("s_whatsapp"), p);
        row.rating = val("s_rating") ? parseInt(val("s_rating"), 10) : null;
        row.services = $all("[data-svc]").filter(function (c) { return c.checked; }).map(function (c) { return c.value; }).join("; ") || null;
        if (!row.company) { toast("Add the company name first", true); return; }
        row.status = row.status || "potential"; row.updated_at = new Date().toISOString();
        btn.disabled = true; btn.textContent = "Saving...";
        var sid, old = null;
        (id ? sb.from("suppliers").update(row).eq("id", id).select("id").single() : sb.from("suppliers").insert(row).select("id").single()).then(must).then(function (res) {
          sid = res.id;
          if (!photoBlob) return null;
          var path = "suppliers/" + sid + "/logo-" + Date.now().toString(36) + ".jpg";
          return uploadBlob(APP_BUCKET, path, photoBlob).then(function () { old = p.photo_path; return sb.from("suppliers").update({ photo_path: path }).eq("id", sid).then(must); });
        }).then(function () {
          if (old && /^suppliers\//.test(old)) sb.storage.from(APP_BUCKET).remove([old]);
          toast(id ? "Saved" : "Added to the supplier list");
          if (id) viewSupplier(id); else location.hash = "#/suppliers/" + sid;
        }).catch(function (e) { fail(e); btn.disabled = false; btn.textContent = id ? "Save" : "Add to supplier list"; });
      });
      if ($("#sToCrew")) $("#sToCrew").addEventListener("click", function () { moveSupplierToCrew(p, this); });
      if ($("#sDelete")) $("#sDelete").addEventListener("click", function () {
        if (!confirm("Delete " + (p.company || "this supplier") + " from your list? This can't be undone.")) return;
        (p.photo_path && /^suppliers\//.test(p.photo_path) ? sb.storage.from(APP_BUCKET).remove([p.photo_path]) : Promise.resolve())
          .then(function () { return sb.from("suppliers").delete().eq("id", id).then(must); })
          .then(function () { toast("Deleted"); location.hash = "#/suppliers"; }).catch(fail);
      });
    });
  }

  // Put on the wrong list? These move a record between Suppliers and Crew & Staff,
  // carrying its details and photo, then remove it from the list it was on.
  var SUP_TO_CREW_STATUS = { approved: "active", preferred: "active", inactive: "inactive", do_not_use: "do_not_use" };
  var CREW_TO_SUP_STATUS = { active: "approved", inactive: "inactive", do_not_use: "do_not_use" };
  function joinNotes() { return Array.prototype.filter.call(arguments, function (x) { return x && String(x).trim(); }).join("\n\n") || null; }
  function moveRecord(o) {
    // o: { from, to, row, photo, folder, back, label, btn, btnText }
    var nid;
    o.btn.disabled = true; o.btn.textContent = "Moving...";
    return sb.from(o.to).insert(o.row).select("id").single().then(must).then(function (r) {
      nid = r.id;
      if (!o.photo) return null;
      var dest = o.folder + "/" + nid + "/photo.jpg";
      return sb.storage.from(APP_BUCKET).download(o.photo).then(must).then(function (blob) { return uploadBlob(APP_BUCKET, dest, blob); })
        .then(function () { return sb.from(o.to).update({ photo_path: dest }).eq("id", nid).then(must); })
        .catch(function (e) { console.warn("Photo not copied", e); });
    }).then(function () { return sb.from(o.from).delete().eq("id", o.oldId).then(must); })
      .then(function () {
        if (o.photo && /^(crew|suppliers)\//.test(o.photo)) sb.storage.from(APP_BUCKET).remove([o.photo]);
        toast("Moved to " + o.label); location.hash = o.back + nid;
      })
      .catch(function (e) { fail(e); o.btn.disabled = false; o.btn.textContent = o.btnText; });
  }
  function moveSupplierToCrew(p, btn) {
    var name = p.contact_name || p.company;
    if (!confirm("Move " + name + " to freelance Crew & Staff? They'll come off the supplier list.")) return;
    var row = { full_name: name, kind: "freelancer", status: SUP_TO_CREW_STATUS[p.status] || "potential",
      email: p.email || null, phone: p.phone || null, based_in: p.based_in || null, social: p.social || null,
      portfolio_link: p.portfolio_link || p.website || null, rating: p.rating || null, application_id: p.application_id || null,
      notes: joinNotes(p.company && p.company !== name ? "Company: " + p.company : "", p.services || p.other_services ? "Offers: " + [p.services, p.other_services].filter(Boolean).join("; ") : "",
        p.pricing_notes ? "Pricing: " + p.pricing_notes : "", p.notes) };
    if (p.whatsapp) row.whatsapp = p.whatsapp;
    moveRecord({ from: "suppliers", oldId: p.id, to: "crew", row: row, photo: p.photo_path, folder: "crew", back: "#/crew/", label: "freelance Crew & Staff", btn: btn, btnText: "Move to freelance Crew & Staff" });
  }
  function moveCrewToSupplier(p, btn) {
    if (!confirm("Move " + p.full_name + " to the supplier list? They'll come off Crew & Staff.")) return;
    var row = { company: p.full_name, contact_name: p.full_name, status: CREW_TO_SUP_STATUS[p.status] || "potential",
      email: p.email || null, phone: p.phone || null, based_in: p.based_in || null, social: p.social || null,
      portfolio_link: p.portfolio_link || null, rating: p.rating || null, application_id: p.application_id || null,
      pricing_notes: p.day_rate || null, other_services: p.skills || null,
      notes: joinNotes(p.role ? "Role: " + p.role : "", p.experience_years ? "Experience: " + p.experience_years : "", p.notes) };
    if (p.whatsapp) row.whatsapp = p.whatsapp;
    moveRecord({ from: "crew", oldId: p.id, to: "suppliers", row: row, photo: p.photo_path, folder: "suppliers", back: "#/suppliers/", label: "the supplier list", btn: btn, btnText: "Move to supplier list" });
  }

  function addSupplierFromApplication(x, btn) {
    btn.disabled = true; btn.textContent = "Adding...";
    var sid;
    sb.from("suppliers").insert({ company: x.company || x.full_name, contact_name: x.full_name, status: "potential", services: x.service_type, other_services: x.skills,
      email: x.email, phone: x.phone, whatsapp: x.whatsapp || undefined, based_in: x.based_in, website: x.website, social: x.social, portfolio_link: x.portfolio_link || x.video_links || null, application_id: x.id,
      notes: x.bio ? "From their application:\n" + x.bio : null }).select("id").single().then(function (r) {
      if (noSupTable(r.error)) throw new Error("Run the add-supplier-list SQL in Supabase first, then try again.");
      return must(r);
    }).then(function (row) {
      sid = row.id;
      if (!(x.photos && x.photos[0])) return null;
      var to = "suppliers/" + sid + "/logo.jpg";
      return sb.storage.from(APP_BUCKET).download(x.photos[0]).then(must).then(function (blob) { return uploadBlob(APP_BUCKET, to, blob); })
        .then(function () { return sb.from("suppliers").update({ photo_path: to }).eq("id", sid).then(must); });
    }).then(function () { return x.status === "new" ? sb.from("applications").update({ status: "shortlisted" }).eq("id", x.id).then(must) : null; })
      .then(function () { refreshBadge(); toast("Added to the supplier list as Potential"); location.hash = "#/suppliers/" + sid; })
      .catch(function (e) { fail(e); btn.disabled = false; btn.textContent = "Add to supplier list"; });
  }

  // ---------- shared: add slides to a proposal ----------
  var CAT_TO_SLIDECAT = { djs: "DJs", singers: "Singers", bands: "Live Bands", instrumental: "Instrumentalists", specialist: "Specialist Acts",
    dancers: "Dancers", mcs: "Emcees", hostesses: "Hostesses & Promo Staff", magicians: "Magicians", kids: "Children's", ramadan: "Ramadan & Arabic" };
  function fillProposalSelect(sel, current) {
    return sb.from("proposals").select("id,title,client").order("updated_at", { ascending: false }).range(0, 499).then(function (r) {
      sel.innerHTML = '<option value="__new">+ New proposal&hellip;</option>' + (r.data || []).map(function (p) {
        return '<option value="' + p.id + '">' + esc(p.title + (p.client ? " (" + p.client + ")" : "")) + "</option>";
      }).join("");
      if (current && (r.data || []).some(function (p) { return p.id === current; })) sel.value = current;
    });
  }
  function addSlidesToProposal(ids, target) {
    var getId = target === "__new" ? (function () {
      var title = prompt("Name for the new proposal (e.g. Grand Hyatt NYE 2026):");
      if (!title) return Promise.reject(null);
      return sb.from("proposals").insert({ title: title.trim() }).select("id").single().then(must).then(function (r) { return r.id; });
    })() : Promise.resolve(target);
    return getId.then(function (pid) {
      return sb.from("proposal_slides").select("slide_id,position").eq("proposal_id", pid).then(must).then(function (existing) {
        var have = {}, max = -1;
        existing.forEach(function (e) { have[e.slide_id] = 1; if (e.position > max) max = e.position; });
        var rows = ids.filter(function (id) { return !have[id]; }).map(function (id, i) { return { proposal_id: pid, slide_id: id, position: max + 1 + i }; });
        return (rows.length ? sb.from("proposal_slides").insert(rows).then(must) : Promise.resolve()).then(function () {
          return sb.from("proposals").update({ updated_at: new Date().toISOString() }).eq("id", pid);
        }).then(function () {
          slideState.target = pid;
          toast(rows.length + " slide" + (rows.length === 1 ? "" : "s") + " added" + (ids.length > rows.length ? " (some were already in it)" : ""));
          return pid;
        });
      });
    });
  }

  // ---------- slides on an artist's page ----------
  function artistSlides(artistId, a) {
    var list = [], picked = {};
    var bar = document.createElement("div");
    bar.className = "selbar"; bar.hidden = true;
    bar.innerHTML = '<span class="asSelCount"></span><select class="asTarget"></select>' +
      '<button class="btn primary" type="button" data-act="add">Add to proposal</button><button class="btn" type="button" data-act="clear">Clear</button>';
    app.appendChild(bar);
    fillProposalSelect($(".asTarget", bar), slideState.target);
    function load() {
      return hasPropCol().then(function (hp) {
      var q = function (cols) { return libOnly(sb.from("slides").select(cols).eq("artist_id", artistId), hp).order("sort_order").order("created_at"); };
      return q("id,title,url,path,sort_order,video_url").then(function (r) { return noVideoCol(r.error) ? q("id,title,url,path,sort_order") : r; })
        .then(function (r) { if (r.error) throw r.error; list = r.data; draw(); });
      });
    }
    function draw() {
      var g = $("#asGrid"); if (!g) return;
      $("#asCount").textContent = list.length ? list.length + " slide" + (list.length > 1 ? "s" : "") : "";
      g.innerHTML = list.length ? list.map(function (x) {
        var on = !!picked[x.id];
        return '<div class="slide' + (on ? " on" : "") + '"><button type="button" class="slide-pick" data-pick="' + x.id + '" aria-label="Select slide">' +
          '<img loading="lazy" src="' + esc(x.url) + '" alt=""><span class="tick">' + (on ? "&#10003;" : "") + "</span></button>" +
          '<div class="slide-meta"><a class="small" href="' + esc(x.url) + '" target="_blank" rel="noopener">View full size</a><span class="spacer"></span>' +
          '<a class="linkbtn" href="#/slides/edit/' + x.id + '?back=' + encodeURIComponent(location.hash) + '">Edit</a>' +
          '<button type="button" class="linkbtn" data-unlink="' + x.id + '" title="Keep in library, remove from this act">Unlink</button>' + videoField(x) + '</div></div>';
      }).join("") : '<p class="muted">No slides for this act yet. Upload one below, or import your master deck from the Slides page.</p>';
      var n = Object.keys(picked).length;
      bar.hidden = !n; $(".asSelCount", bar).textContent = n + " selected";
    }
    function upload(files) {
      files = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
      if (!files.length) return;
      var dz = $("#asDrop"), base = list.length ? Math.max.apply(null, list.map(function (x) { return x.sort_order; })) : 0, chain = Promise.resolve();
      files.forEach(function (f, i) {
        chain = chain.then(function () {
          dz.firstChild.textContent = "Uploading " + (i + 1) + " of " + files.length + "...";
          return GHDB.shrinkImage(f, 2400).then(function (blob) {
            var path = GHDB.uuid() + ".jpg";
            return uploadBlob(SLIDE_BUCKET, path, blob).then(function () {
              var url = sb.storage.from(SLIDE_BUCKET).getPublicUrl(path).data.publicUrl;
              return sb.from("slides").insert({ title: a.name, category: CAT_TO_SLIDECAT[a.category] || null, artist_id: artistId, url: url, path: path, sort_order: base + (i + 1) * 10 }).then(must);
            });
          });
        });
      });
      chain.catch(fail).then(function () { dz.firstChild.textContent = "Click or drop slide images here to add them to this act"; return load(); });
    }
    $("#asGrid").addEventListener("change", function (e) { if (e.target.hasAttribute("data-video")) saveVideo(e.target, list); });
    $("#asGrid").addEventListener("click", function (e) {
      var pk = e.target.closest("[data-pick]");
      if (pk) { var id = pk.getAttribute("data-pick"); if (picked[id]) delete picked[id]; else picked[id] = 1; draw(); return; }
      var ul = e.target.closest("[data-unlink]");
      if (ul) {
        var sid = ul.getAttribute("data-unlink");
        sb.from("slides").update({ artist_id: null }).eq("id", sid).then(must).then(function () { delete picked[sid]; toast("Slide unlinked (still in your library)"); return load(); }).catch(fail);
      }
    });
    var input = $("#asInput"), dz = $("#asDrop");
    input.addEventListener("change", function () { upload(input.files); input.value = ""; });
    dz.addEventListener("dragover", function (e) { e.preventDefault(); dz.classList.add("over"); });
    dz.addEventListener("dragleave", function () { dz.classList.remove("over"); });
    dz.addEventListener("drop", function (e) { e.preventDefault(); dz.classList.remove("over"); upload(e.dataTransfer.files); });
    bar.addEventListener("click", function (e) {
      var act = e.target.getAttribute("data-act");
      if (act === "clear") { picked = {}; draw(); }
      if (act === "add") {
        var ids = list.filter(function (x) { return picked[x.id]; }).map(function (x) { return x.id; });
        addSlidesToProposal(ids, $(".asTarget", bar).value).then(function (pid) {
          picked = {}; draw(); fillProposalSelect($(".asTarget", bar), pid);
        }).catch(function (err) { if (err) fail(err); });
      }
    });
    window.addEventListener("hashchange", function rm() { bar.remove(); window.removeEventListener("hashchange", rm); });
    load().catch(fail);
  }

  // ---------- slides library ----------
  var SLIDE_BUCKET = "slides";
  var SLIDE_CATS = ["Cover & Intro", "DJs", "Singers", "Live Bands", "Instrumentalists", "Specialist Acts",
    "Acrobats & Circus", "LED & Light Shows", "Fire Shows", "Roaming Characters", "Parades & Stilt Walkers", "Drummers",
    "Live Artists", "Sand Artists", "Speed Painters", "Caricaturists", "Live Illustrators", "Calligraphers", "Henna Artists",
    "Dancers", "Emcees", "Quiz Hosts", "Comedians", "Hostesses & Promo Staff", "Magicians", "Hypnotists", "Children's",
    "Ramadan & Arabic", "Cultural Activations", "Festive", "Photo Booths", "Decor & Venue", "Packages & Pricing", "Closing", "Other"];
  var slideState = { q: "", cat: "", selected: {}, target: "" };

  function slideCatOptions(sel, withAll) {
    return (withAll ? '<option value="">All categories</option>' : '<option value="">No category</option>') +
      SLIDE_CATS.map(function (c) { return '<option' + (c === sel ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("");
  }
  function titleFromFile(name) {
    return String(name).replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || "Slide";
  }

  function viewSlides() {
    var q = new URLSearchParams(location.hash.split("?")[1] || "");
    if (q.get("add")) slideState.target = q.get("add");
    app.innerHTML = '<div class="pagehead"><div><h1>Slides</h1><p class="muted">Your proposal slide library. Tick slides, then add them to a proposal.</p></div>' +
      '<div class="toolbar"><a class="btn" href="#/slides/new">+ Create slide</a><label class="btn primary" for="slideUpload">+ Upload slides<input type="file" id="slideUpload" accept="image/*" multiple hidden></label></div></div>' +
      '<div class="toolbar"><select id="sSrc" title="Where to pick slides from"><option value="">Slide library</option></select>' +
      '<input type="text" id="sQ" placeholder="Search slides or act names" value="' + esc(slideState.q) + '">' +
      '<select id="sCat">' + slideCatOptions(slideState.cat, true) + "</select>" +
      '<span class="count" id="sCount"></span></div>' +
      '<label class="dropzone" id="slideDrop">Drag slide images here (PNG or JPG exported from Canva)</label><br>' +
      '<div id="slideGrid" class="slide-grid"><p class="muted">Loading&hellip;</p></div>' +
      '<div class="selbar" id="selBar" hidden><span id="selCount"></span><select id="selTarget"></select>' +
      '<button class="btn primary" type="button" id="selAdd">Add to proposal</button><button class="btn" type="button" id="selClear">Clear</button></div>';
    var all = [];
    slideState.src = slideState.src || "";
    function setSrcUi() {
      var pre = !!slideState.src;
      $("#sCat").hidden = pre; $("#slideDrop").hidden = pre;
      $("#slideDrop").nextElementSibling.hidden = pre;
      document.querySelector(".pagehead .toolbar").hidden = pre;
      var dk = pre && srcDecks[slideState.src];
      document.querySelector(".pagehead p.muted").textContent = dk && dk.supplier
        ? "Supplier: " + dk.supplier + " \u2013 " + dk.title + ". Every slide here is booked through " + dk.supplier + ". Tick the ones you need and add them to a proposal: price, cost and supplier come with them."
        : pre ? "Pages from a pre-built proposal. Tick the ones you need, then add them to a proposal. You can mix them with library slides."
        : "Your proposal slide library. Tick slides, then add them to a proposal.";
    }
    var srcDecks = {};
    sb.from("proposals").select("id,title,is_template,supplier").eq("is_template", true).order("title")
      .then(function (r) { return r.error && /supplier/.test(r.error.message || "") ? sb.from("proposals").select("id,title,is_template").eq("is_template", true).order("title") : r; })
      .then(function (r) {
      if (r.error || !r.data || !r.data.length) { if (slideState.src) { slideState.src = ""; } $("#sSrc").hidden = !!(r.error || !(r.data || []).length); return; }
      var opt = function (p, label) { srcDecks[p.id] = p; return '<option value="' + p.id + '"' + (p.id === slideState.src ? " selected" : "") + ">" + esc(label) + "</option>"; };
      var pre = r.data.filter(function (p) { return !p.supplier; }), bySup = {};
      r.data.filter(function (p) { return p.supplier; }).forEach(function (p) { (bySup[p.supplier] = bySup[p.supplier] || []).push(p); });
      $("#sSrc").innerHTML = '<option value="">Slide library</option>' +
        Object.keys(bySup).sort().map(function (k) { return '<optgroup label="Supplier: ' + esc(k) + '">' + bySup[k].map(function (p) { return opt(p, k + " \u2013 " + p.title); }).join("") + "</optgroup>"; }).join("") +
        (pre.length ? '<optgroup label="Pre-built proposals">' + pre.map(function (p) { return opt(p, p.title); }).join("") + "</optgroup>" : "");
      if (slideState.src) setSrcUi();
    });
    function load() {
      setSrcUi();
      if (slideState.src) {
        var sel = "position,price,slides(id,title,category,url,path,sort_order,created_at,artist_id,video_url,proposal_id,artists(name,slug)";
        return sb.from("proposal_slides").select(sel + ",slide_costs(options,supplier))").eq("proposal_id", slideState.src).order("position")
          .then(function (r) { return r.error ? sb.from("proposal_slides").select(sel + ")").eq("proposal_id", slideState.src).order("position") : r; })
          .then(function (r) { if (r.error) throw r.error; all = r.data.filter(function (x) { return x.slides; }).map(function (x) {
            var sc = x.slides.slide_costs; sc = Array.isArray(sc) ? sc[0] : sc;
            x.slides._pre = true; x.slides._price = x.price || ""; x.slides._sc = sc || null; return x.slides; }); draw(); });
      }
      return hasPropCol().then(function (hp) {
      var q = function (cols) { return libOnly(sb.from("slides").select(cols), hp).order("sort_order").order("created_at").range(0, 4999); };
      return q("id,title,category,url,path,sort_order,created_at,artist_id,video_url,artists(name,slug)")
        .then(function (r) { return noVideoCol(r.error) ? q("id,title,category,url,path,sort_order,created_at,artist_id,artists(name,slug)") : r; })
        .then(function (r) { if (r.error) throw r.error; all = r.data; draw(); });
      });
    }
    function draw() {
      var ql = slideState.q.toLowerCase();
      var rows = all.filter(function (x) {
        var hay = ((x.title || "") + " " + (x.artists ? x.artists.name : "")).toLowerCase();
        return (slideState.src || !slideState.cat || x.category === slideState.cat) && (!ql || hay.indexOf(ql) >= 0);
      });
      $("#sCount").textContent = rows.length + " of " + all.length + (slideState.src ? " pages" : " slides");
      $("#slideGrid").innerHTML = rows.length ? rows.map(function (x) {
        var on = !!slideState.selected[x.id];
        return '<div class="slide' + (on ? " on" : "") + '" data-id="' + x.id + '"><button type="button" class="slide-pick" data-pick="' + x.id + '" aria-label="Select slide">' +
          '<img loading="lazy" src="' + esc(x.url) + '" alt=""><span class="tick">' + (on ? "&#10003;" : "") + "</span></button>" +
          '<div class="slide-meta"><input type="text" value="' + esc(x.title) + '" data-title="' + x.id + '" aria-label="Slide title">' +
          (x._pre ? "" : '<select data-cat="' + x.id + '">' + slideCatOptions(x.category, false) + "</select>") + videoField(x) +
          (x._pre ? (x._sc && x._sc.supplier ? '<span class="sup-tag">' + esc(x._sc.supplier) + "</span>" + supPriceLine(x) : x.proposal_id ? '<span class="small muted">Pre-built page</span>' : '<span class="small muted">Library slide</span>') : x.artists ? '<a class="small artist-tag" href="#/artists/' + x.artist_id + '">' + esc(x.artists.name) + "</a>" : '<button type="button" class="linkbtn" data-linkact="' + x.id + '" title="Attach this slide to an act">+ Link act</button>') +
          '<a class="linkbtn" href="#/slides/edit/' + x.id + '">Edit</a>' + (x._pre ? "" : '<button type="button" class="linkbtn del" data-del="' + x.id + '" title="Delete slide">Delete</button>') + "</div></div>";
      }).join("") : '<p class="muted center">No slides yet. Upload your proposal slides to get started.</p>';
      drawSel();
    }
    function drawSel() {
      var ids = Object.keys(slideState.selected);
      $("#selBar").hidden = !ids.length;
      $("#selCount").textContent = ids.length + " selected";
    }
    function loadTargets() {
      sb.from("proposals").select("id,title,client").order("updated_at", { ascending: false }).range(0, 499).then(function (r) {
        var opts = '<option value="__new">+ New proposal&hellip;</option>' + (r.data || []).map(function (p) {
          return '<option value="' + p.id + '"' + (p.id === slideState.target ? " selected" : "") + ">" + esc(p.title + (p.client ? " (" + p.client + ")" : "")) + "</option>";
        }).join("");
        $("#selTarget").innerHTML = opts;
        if (slideState.target && (r.data || []).some(function (p) { return p.id === slideState.target; })) $("#selTarget").value = slideState.target;
      });
    }
    // Files named like "0003--singers--layla.jpg" (the prepared master deck) are matched to their act and category automatically.
    var DECK_RE = /^(\d+)--([a-z0-9-]+)--([a-z0-9-]*)\.(jpe?g|png)$/i;
    function upload(files) {
      files = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
      if (!files.length) return;
      var dz = $("#slideDrop"), n = 0, skipped = 0, skippedNames = [], base = all.length ? Math.max.apply(null, all.map(function (x) { return x.sort_order; })) : 0;
      files.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
      var catBySlug = {}; SLIDE_CATS.forEach(function (c) { catBySlug[slugify(c)] = c; });
      var havePath = {}; all.forEach(function (x) { if (x.path) { havePath[x.path] = 1; havePath[x.path.replace(/-e[a-z0-9]+(\.jpg)$/i, "$1")] = 1; } });
      var needArtists = files.some(function (f) { return DECK_RE.test(f.name); });
      var artistsReady = needArtists ? sb.from("artists").select("id,slug,name").range(0, 4999).then(must) : Promise.resolve([]);
      artistsReady.then(function (arts) {
        var bySlug = {}; arts.forEach(function (x) { bySlug[x.slug] = x; });
        var chain = Promise.resolve();
        files.forEach(function (f, i) {
          chain = chain.then(function () {
            dz.textContent = "Uploading " + (i + 1) + " of " + files.length + "... (keep this page open)";
            var m = DECK_RE.exec(f.name), row = { title: titleFromFile(f.name), category: slideState.cat || null, sort_order: base + (i + 1) * 10 }, path = GHDB.uuid() + ".jpg";
            if (m) {
              var art = bySlug[m[3]];
              path = "deck-" + m[1] + ".jpg";
              if (havePath[path]) { skipped++; skippedNames.push((art ? art.name : (catBySlug[m[2]] || "Section") + " divider") + "  (" + f.name + ")"); return; }
              row.sort_order = parseInt(m[1], 10) * 10;
              row.category = catBySlug[m[2]] || null;
              row.artist_id = art ? art.id : null;
              row.title = art ? art.name : m[3] ? m[3].split("-").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" ") : (row.category || "Section") + " divider";
            }
            return GHDB.shrinkImage(f, 2400).then(function (blob) {
              return uploadBlob(SLIDE_BUCKET, path, blob).then(function () {
                row.url = sb.storage.from(SLIDE_BUCKET).getPublicUrl(path).data.publicUrl; row.path = path;
                return sb.from("slides").insert(row).then(must);
              }).then(function () { n++; havePath[path] = 1; });
            });
          });
        });
        return chain;
      }).catch(fail).then(function () {
        dz.textContent = "Drag slide images here (PNG or JPG exported from Canva)";
        if (n || skipped) toast(n + " slide" + (n === 1 ? "" : "s") + " uploaded" + (skipped ? ", " + skipped + " already in the library" : ""));
        if (skipped) showDuplicateNotice(n, skippedNames);
        return load();
      });
    }

    load().catch(fail); loadTargets();
    $("#sQ").addEventListener("input", function (e) { slideState.q = e.target.value; draw(); });
    $("#sCat").addEventListener("change", function (e) { slideState.cat = e.target.value; draw(); });
    $("#sSrc").addEventListener("change", function (e) { slideState.src = e.target.value; $("#slideGrid").innerHTML = '<p class="muted">Loading&hellip;</p>'; load().catch(fail); });
    $("#slideUpload").addEventListener("change", function (e) { upload(e.target.files); e.target.value = ""; });
    var dz = $("#slideDrop");
    dz.addEventListener("dragover", function (e) { e.preventDefault(); dz.classList.add("over"); });
    dz.addEventListener("dragleave", function () { dz.classList.remove("over"); });
    dz.addEventListener("drop", function (e) { e.preventDefault(); dz.classList.remove("over"); upload(e.dataTransfer.files); });
    dz.addEventListener("click", function () { $("#slideUpload").click(); });

    // Makes a hidden act from a slide: its name, bio, category and photos come off the slide,
    // then the slide is linked to it. Photos are copied, so editing the slide later can't remove them.
    function newActFromSlide(slideId, name) {
      var slide, artistId, first = null;
      return sb.from("slides").select("id,title,category,design").eq("id", slideId).single().then(must)
        .then(function (x) {
          slide = x; var d = x.design || {}, lab = String(x.category || "").toLowerCase();
          var cat = CATEGORIES.filter(function (c) { return c[1].toLowerCase() === lab || c[0] === lab; })[0];
          return sb.from("artists").insert({ name: name, slug: slugify(name) + "-" + GHDB.uuid().slice(0, 6),
            category: cat ? cat[0] : "specialist", bio: (d.bio && String(d.bio).trim()) || null, published: false, sort_order: 999 })
            .select("id").single().then(must);
        })
        .then(function (row) {
          artistId = row.id;
          var seen = {}, urls = ((slide.design && slide.design.photos) || []).map(function (p) { return p && p.url; })
            .filter(function (u) { if (!u || seen[u]) return false; seen[u] = 1; return true; });
          var chain = Promise.resolve(), n = 0;
          urls.forEach(function (u) {
            chain = chain.then(function () {
              return fetch(u, { mode: "cors" }).then(function (r) { if (!r.ok) throw new Error("Couldn't copy a photo from the slide"); return r.blob(); })
                .then(function (blob) {
                  var dest = artistId + "/" + GHDB.uuid() + ".jpg";
                  return uploadBlob(PHOTO_BUCKET, dest, blob).then(function () {
                    var url = sb.storage.from(PHOTO_BUCKET).getPublicUrl(dest).data.publicUrl;
                    if (!first) first = url;
                    return sb.from("artist_photos").insert({ artist_id: artistId, url: url, path: dest, position: n++ }).then(must);
                  });
                })
                .catch(function (e) { console.warn(e); }); // one bad photo shouldn't stop the act being made
            });
          });
          return chain;
        })
        .then(function () { return first ? sb.from("artists").update({ cover_url: first }).eq("id", artistId).then(must) : null; })
        .then(function () { return sb.from("slides").update({ artist_id: artistId }).eq("id", slideId).then(must); })
        .then(function () { return artistId; });
    }
    // Act list for the "+ Link act" picker. Loaded once, then reused.
    var actOpts = null;
    function ensureActs() {
      if (actOpts) return Promise.resolve(actOpts);
      return sb.from("artists").select("id,name").order("name").range(0, 4999).then(function (r) {
        if (r.error) throw r.error;
        actOpts = '<option value="">Choose an act&hellip;</option>' +
          '<option value="__new">+ Create new act&hellip;</option>' +
          (r.data || []).map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + "</option>"; }).join("");
        return actOpts;
      });
    }
    var grid = $("#slideGrid");
    grid.addEventListener("click", function (e) {
      var pick = e.target.closest("[data-pick]");
      if (pick) { var id = pick.getAttribute("data-pick"); if (slideState.selected[id]) delete slideState.selected[id]; else slideState.selected[id] = Date.now() + Math.random(); draw(); return; }
      var la = e.target.closest("[data-linkact]");
      if (la) {
        var lid = la.getAttribute("data-linkact");
        la.disabled = true; la.textContent = "Loading\u2026";
        ensureActs().then(function (opts) {
          la.outerHTML = '<select data-setact="' + lid + '" aria-label="Link this slide to an act">' + opts + "</select>";
        }).catch(function (err) { la.disabled = false; la.textContent = "+ Link act"; fail(err); });
        return;
      }
      var del = e.target.closest("[data-del]");
      if (del) {
        var sid = del.getAttribute("data-del"), x = all.filter(function (y) { return y.id === sid; })[0];
        if (!confirm("Delete this slide? It will also be removed from any proposals.")) return;
        (x.path ? sb.storage.from(SLIDE_BUCKET).remove([x.path]) : Promise.resolve())
          .then(function () { return sb.from("slides").delete().eq("id", sid).then(must); })
          .then(function () { delete slideState.selected[sid]; toast("Slide deleted"); return load(); }).catch(fail);
      }
    });
    grid.addEventListener("change", function (e) {
      if (e.target.hasAttribute("data-video")) { saveVideo(e.target, all); return; }
      if (e.target.hasAttribute("data-setact")) {
        var sel = e.target, aid = sel.value, slideId = sel.getAttribute("data-setact");
        if (!aid) return;
        if (aid === "__new") {
          var sx = all.filter(function (y) { return y.id === slideId; })[0] || {};
          var name = prompt("Name for the new act:", sx.title || "");
          if (!name || !name.trim()) { sel.value = ""; return; }
          sel.disabled = true;
          var backHash = location.hash || "#/slides";
          newActFromSlide(slideId, name.trim())
            .then(function (newId) {
              actOpts = null;
              toast("Act created from the slide and linked. Finish the profile, then head back to your slides.");
              location.hash = "#/artists/" + newId + "?back=" + encodeURIComponent(backHash);
            })
            .catch(function (err) { sel.disabled = false; sel.value = ""; fail(err); });
          return;
        }
        sel.disabled = true;
        sb.from("slides").update({ artist_id: aid }).eq("id", slideId).then(must)
          .then(function () { toast("Slide linked to act"); return load(); })
          .catch(function (err) { sel.disabled = false; fail(err); });
        return;
      }
      var t = e.target, id = t.getAttribute("data-title") || t.getAttribute("data-cat");
      if (!id) return;
      var patch = t.hasAttribute("data-title") ? { title: t.value.trim() || "Slide" } : { category: t.value || null };
      sb.from("slides").update(patch).eq("id", id).then(must).then(function () {
        all.forEach(function (x) { if (x.id === id) { for (var k in patch) x[k] = patch[k]; } }); toast("Saved");
      }).catch(fail);
    });
    $("#selClear").addEventListener("click", function () { slideState.selected = {}; draw(); });
    $("#selAdd").addEventListener("click", function () {
      // In the order you ticked them, across the library and any pre-built proposals.
      var ids = Object.keys(slideState.selected).sort(function (p, q) { return slideState.selected[p] - slideState.selected[q]; });
      addSlidesToProposal(ids, $("#selTarget").value).then(function (pid) {
        slideState.selected = {}; location.hash = "#/proposals/" + pid;
      }).catch(function (e) { if (e) fail(e); });
    });
  }

  function viewSlideEdit(id) {
    var back = new URLSearchParams(location.hash.split("?")[1] || "").get("back") || "#/slides";
    var q = function (cols) { return sb.from("slides").select(cols).eq("id", id).maybeSingle(); };
    hasPropCol().then(function (hp) { return q("id,title,url,path,category,artist_id,design,video_url" + (hp ? ",proposal_id" : "")); })
      .then(function (r) { return r.error && /design/.test(r.error.message || "") ? q("id,title,url,path,category,artist_id") : r; })
      .then(function (r) {
        if (r.error) throw r.error;
        if (!r.data) { toast("Slide not found", true); location.hash = back; return; }
        GHSlideEditor.open({ sb: sb, app: app, esc: esc, slide: r.data, bucket: SLIDE_BUCKET, back: back, toast: toast, fail: fail, must: must, cleanVideo: cleanVideo });
      }).catch(fail);
  }

  // One-off (proposal-only) slides: hidden from the library once the proposal_id column exists.
  var propColCheck = null;
  function hasPropCol() { if (!propColCheck) propColCheck = sb.from("slides").select("proposal_id").limit(1).then(function (r) { return !r.error; }); return propColCheck; }
  function libOnly(q, has) { return has ? q.is("proposal_id", null) : q; }

  var ART_TO_SLIDE_CAT = { djs: "DJs", singers: "Singers", bands: "Live Bands", instrumental: "Instrumentalists", specialist: "Specialist Acts", dancers: "Dancers",
    mcs: "Emcees", hostesses: "Hostesses & Promo Staff", magicians: "Magicians", kids: "Children's", ramadan: "Ramadan & Arabic" };
  function viewSlideCreate(artistId) {
    var back = new URLSearchParams(location.hash.split("?")[1] || "").get("back") || (artistId ? "#/artists/" + artistId : "#/slides");
    var open = function (cr) { cr.cats = SLIDE_CATS; GHSlideEditor.open({ sb: sb, app: app, esc: esc, slide: null, create: cr, bucket: SLIDE_BUCKET, back: back, toast: toast, fail: fail, must: must, cleanVideo: cleanVideo }); };
    var forProp = new URLSearchParams(location.hash.split("?")[1] || "").get("proposal");
    if (forProp) { back = "#/proposals/" + forProp; open({ proposalId: forProp, category: "" }); return; }
    if (!artistId) { open({ category: slideState.cat || "" }); return; }
    Promise.all([sb.from("artists").select("id,name,category,subgroup,bio").eq("id", artistId).maybeSingle(),
      sb.from("artist_photos").select("url").eq("artist_id", artistId).order("position"),
      sb.from("artist_private").select("video_links").eq("artist_id", artistId).maybeSingle()]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var x = r[0].data; if (!x) { toast("Artist not found", true); location.hash = back; return; }
      var sub = (x.subgroup || "").toLowerCase(), cat = SLIDE_CATS.filter(function (c) { return c.toLowerCase() === sub; })[0] || ART_TO_SLIDE_CAT[x.category] || "";
      var vids = String((r[2] && r[2].data && r[2].data.video_links) || "").split(/[\s,]+/).map(function (v) { return /youtu|vimeo/i.test(v) ? cleanVideo(v) : null; }).filter(Boolean).slice(0, 3);
      open({ artist_id: x.id, artistName: x.name, title: x.name, bio: x.bio || "", category: cat, photos: (r[1].data || []).map(function (p) { return p.url; }), videos: vids,
        videoHint: vids.length ? "Filled in from the links they sent with their application. Check them before saving." : "" });
    }).catch(fail);
  }

  // ---------- proposals ----------
  var propTab = "client";
  function viewProposals() {
    var tpl = propTab !== "client", sup = propTab === "supplier";
    app.innerHTML = '<div class="pagehead"><div><h1>Proposals</h1><p class="muted">' + (sup
        ? "Supplier decks hold a supplier's equipment slides with your private costs. Add a slide to a client proposal and its cost, and price at your markup, fill in for you."
        : tpl ? "Pre-built proposals are full proposals you keep on file. Open one and tick just the slides you need for a client."
        : "Build a proposal from your slide library, download it as a PDF or send the client a private link.") + "</p></div>" +
      '<div class="toolbar">' + (tpl ? '<label class="btn" for="tplPdf">Upload from laptop<input type="file" id="tplPdf" accept="application/pdf,image/*" multiple hidden></label>' : "") +
      '<button class="btn primary" type="button" id="newProp">' + (sup ? "+ New supplier deck" : tpl ? "+ New pre-built proposal" : "+ New proposal") + "</button></div></div>" +
      '<div class="tabs" id="propTabs"><button type="button" data-pt="client" class="' + (tpl ? "" : "on") + '">Client proposals</button><button type="button" data-pt="prebuilt" class="' + (tpl && !sup ? "on" : "") + '">Pre-built proposals</button><button type="button" data-pt="supplier" class="' + (sup ? "on" : "") + '">Supplier decks</button></div>' +
      (sup ? '<label class="dropzone big-drop" id="tplDrop">Drop a supplier deck here<br><span class="small">Select all the slide images <strong>and</strong> the supplier-costs CSV file together and drop them in. The costs are saved privately against each slide. Or click to choose from your laptop.</span><input type="file" id="tplDropIn" accept="application/pdf,image/*,.csv,text/csv" multiple hidden></label>'
        : tpl ? '<label class="dropzone big-drop" id="tplDrop">Drop a proposal here to save it as a pre-built proposal<br><span class="small">A PDF (every page becomes a slide) or a set of slide images (JPG / PNG, put in order by file name). Or click to choose from your laptop.</span><input type="file" id="tplDropIn" accept="application/pdf,image/*" multiple hidden></label>' : "") +
      '<div id="tplProgress"></div><div id="propList"><p class="muted">Loading&hellip;</p></div>';
    $("#propTabs").addEventListener("click", function (ev) { var t = ev.target.getAttribute("data-pt"); if (t && t !== propTab) { propTab = t; viewProposals(); } });
    $("#newProp").addEventListener("click", function () {
      var title = prompt(sup ? "Name for the supplier deck (e.g. Double Deckers Equipment):" : tpl ? "Name for the pre-built proposal (e.g. NYE Entertainment Portfolio):" : "Name for the new proposal (e.g. Grand Hyatt NYE 2026):");
      if (!title) return;
      var row = { title: title.trim() }; if (tpl) row.is_template = true;
      if (sup) { var sn = prompt("Supplier's name (private, only on your dashboard):"); if (!sn) return; row.supplier = sn.trim(); }
      sb.from("proposals").insert(row).select("id").single().then(function (r) {
        if (r.error && /is_template/.test(r.error.message || "")) throw new Error("Run the add-prebuilt-proposals SQL in Supabase first, then try again.");
        return must(r);
      }).then(function (r) { location.hash = "#/proposals/" + r.id; }).catch(fail);
    });
    if (tpl) {
      $("#tplPdf").addEventListener("change", function (ev) { var f = Array.prototype.slice.call(ev.target.files); ev.target.value = ""; if (f.length) importToPrebuilt(f, null, null, sup); });
      wireDrop($("#tplDrop"), $("#tplDropIn"), function (f) { importToPrebuilt(f, null, null, sup); });
    }
    var hasSent = true, hasTpl = true, cols = "id,title,client,event_date,shared,updated_at,proposal_slides(count)";
    var base = function (c) { return sb.from("proposals").select(c).order("updated_at", { ascending: false }).range(0, 999); };
    var hasSup = true;
    base(cols + ",sent_at,is_template,supplier,share_token")
      .then(function (r) { if (r.error && /supplier/.test(r.error.message || "")) { hasSup = false; return base(cols + ",sent_at,is_template"); } return r; })
      .then(function (r) {
        if (r.error && /is_template/.test(r.error.message || "")) { hasTpl = false; return base(cols + ",sent_at"); }
        return r;
      })
      .then(function (r) { if (r.error && /sent_at/.test(r.error.message || "")) { hasSent = false; return base(cols); } return r; })
      .then(function (r) {
        if (r.error) return fail(r.error);
        if (tpl && !hasTpl) { $("#propList").innerHTML = '<section class="panel"><p>Run the <strong>add-prebuilt-proposals</strong> SQL in Supabase first, then reload this page.</p></section>'; return; }
        if (sup && !hasSup) { $("#propList").innerHTML = '<section class="panel"><p>Run the <strong>add-supplier-decks</strong> SQL in Supabase first, then reload this page.</p></section>'; return; }
        var rows = r.data.filter(function (p) { return !!p.is_template === tpl && (!tpl || !!p.supplier === sup); });
        if (!rows.length) { $("#propList").innerHTML = '<p class="muted center">' + (sup ? "No supplier decks yet. Drop a supplier's slides and costs file above." : tpl ? "No pre-built proposals yet. Upload a proposal PDF or start one from your slide library." : "No proposals yet.") + "</p>"; return; }
        if (sup) {
          // One card per supplier, with that supplier's decks inside.
          var by = {}, order = [];
          rows.forEach(function (p) { var k = (p.supplier || "").trim(); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(p); });
          order.sort(function (a, b) { return a.localeCompare(b); });
          $("#propList").innerHTML = '<div class="sup-grid">' + order.map(function (k) {
            var decks = by[k], n = decks.reduce(function (t, p) { return t + ((p.proposal_slides && p.proposal_slides[0] && p.proposal_slides[0].count) || 0); }, 0);
            return '<section class="panel sup-card"><div class="sup-head"><div><h2>' + esc(k) + '</h2><p class="muted small">' + decks.length + " deck" + (decks.length > 1 ? "s" : "") + " &middot; " + n + " slide" + (n === 1 ? "" : "s") + "</p></div>" +
              '<button type="button" class="btn small" data-newdeck="' + esc(k) + '">+ Deck</button></div>' +
              '<ul class="sup-decks">' + decks.map(function (p) {
                var c = (p.proposal_slides && p.proposal_slides[0] && p.proposal_slides[0].count) || 0;
                return '<li><a href="#/proposals/' + p.id + '"><span>' + esc(p.title) + '</span><span class="muted small">' + c + " slides &rarr;</span></a>" +
                  '<div class="sup-share"><button type="button" class="btn small" data-share="' + p.id + '" title="A link the client can open to browse every slide and download a PDF. They never see the supplier or costs.">' + (p.shared ? "Copy client link" : "Get client link") + "</button>" +
                  '<a class="btn small" href="#/proposals/' + p.id + '" title="Open it and press Download PDF">PDF</a>' + (p.shared ? '<span class="pill live">Link on</span>' : "") + "</div></li>";
              }).join("") + "</ul></section>";
          }).join("") + "</div>";
          $("#propList").addEventListener("click", function (ev) {
            var sh = ev.target.closest("[data-share]");
            if (sh) {
              var deck = rows.filter(function (x) { return x.id === sh.getAttribute("data-share"); })[0];
              var link = location.origin + "/proposal.html?t=" + deck.share_token;
              var on = deck.shared ? Promise.resolve() : sb.from("proposals").update({ shared: true }).eq("id", deck.id).then(must).then(function () { deck.shared = true; });
              on.then(function () { return navigator.clipboard ? navigator.clipboard.writeText(link).catch(function () { prompt("Copy this link:", link); }) : prompt("Copy this link:", link); })
                .then(function () { toast("Client link copied: " + deck.title + ". Paste it into WhatsApp or email."); sh.textContent = "Copy client link"; }).catch(fail);
              return;
            }
            var b = ev.target.closest("[data-newdeck]"); if (!b) return;
            var t = prompt("Name for the new " + b.getAttribute("data-newdeck") + " deck (e.g. Equipment List):"); if (!t) return;
            sb.from("proposals").insert({ title: t.trim(), is_template: true, supplier: b.getAttribute("data-newdeck") }).select("id").single().then(must)
              .then(function (r2) { location.hash = "#/proposals/" + r2.id; }).catch(fail);
          });
          return;
        }
        $("#propList").innerHTML = '<table class="list"><thead><tr><th>' + (sup ? "Supplier deck" : tpl ? "Pre-built proposal" : "Proposal") + '</th><th class="hide-m">' + (sup ? "Supplier" : tpl ? "" : "Client") + '</th><th class="hide-m">' + (tpl ? "" : "Event date") + "</th><th>Slides</th>" + (tpl ? "" : "<th>Client link</th><th>Sent</th>") + "<th></th></tr></thead><tbody>" +
          rows.map(function (p) {
            var n = (p.proposal_slides && p.proposal_slides[0] && p.proposal_slides[0].count) || 0;
            return '<tr><td class="name"><a href="#/proposals/' + p.id + '">' + esc(p.title) + '</a><div class="sub">Edited ' + fmtDate(p.updated_at) + "</div></td>" +
              '<td class="hide-m sub">' + (sup ? esc(p.supplier || "") : tpl ? "" : esc(p.client || "")) + '</td><td class="hide-m sub">' + (!tpl && p.event_date ? fmtDate(p.event_date) : "") + "</td>" +
              "<td>" + n + "</td>" + (tpl ? "" : '<td><span class="pill ' + (p.shared ? "live" : "hidden") + '">' + (p.shared ? "On" : "Off") + "</span></td>" +
              '<td><label class="sent-tick' + (p.sent_at ? " on" : "") + '"><input type="checkbox" data-sent="' + p.id + '"' + (p.sent_at ? " checked" : "") + '><span>' + (p.sent_at ? "Sent " + fmtDate(p.sent_at) : "Not sent") + "</span></label></td>") +
              '<td><a class="btn sm" href="#/proposals/' + p.id + '">' + (tpl ? "Pick slides" : "Open") + "</a></td></tr>";
          }).join("") + "</tbody></table>";
        $("#propList").addEventListener("change", function (ev) {
          var cb = ev.target.closest("[data-sent]"); if (!cb) return;
          if (!hasSent) { cb.checked = !cb.checked; toast("Run the add-proposal-sent SQL in Supabase first, then try again.", true); return; }
          markSent(cb.getAttribute("data-sent"), cb.checked).then(function (when) {
            var lab = cb.closest(".sent-tick"); lab.classList.toggle("on", !!when); lab.querySelector("span").textContent = when ? "Sent " + fmtDate(when) : "Not sent";
          }).catch(function (err) { cb.checked = !cb.checked; fail(err); });
        });
      });
  }

  // Splits an uploaded proposal PDF into page images and saves them as a pre-built proposal.
  var pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) pdfjsReady = new Promise(function (ok, bad) {
      var s = document.createElement("script"); s.src = "/js/pdfjs.min.js";
      s.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/js/pdfjs.worker.min.js"; ok(window.pdfjsLib); };
      s.onerror = function () { pdfjsReady = null; bad(new Error("Couldn't load the PDF reader")); };
      document.head.appendChild(s);
    });
    return pdfjsReady;
  }
  // Turns PDFs (one page each) and slide images into pages of a pre-built proposal.
  // With pid it adds to the end of that proposal; without, it makes a new pre-built proposal.
  // Supplier costs CSV: file, label 1, cost 1, label 2, cost 2, label 3, cost 3, notes (+ optional supplier column).
  function parseCsv(text) {
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
  }
  function costKey(n) { return String(n || "").replace(/\.(jpe?g|png|webp|gif)$/i, "").trim().toLowerCase(); }
  function readCostCsv(file) {
    return file.text().then(function (t) {
      var rows = parseCsv(t.replace(/^\ufeff/, "")), head = (rows.shift() || []).map(function (h) { return h.trim().toLowerCase(); }), map = {}, supplier = "";
      var col = function (name) { return head.indexOf(name); };
      rows.forEach(function (r) {
        var g = function (name) { var i = col(name); return i < 0 ? "" : String(r[i] || "").trim(); };
        var opts = [];
        for (var k = 1; k <= 3; k++) { var c = toNum(g("cost " + k)); if (c != null) opts.push([g("label " + k), c]); }
        if (g("supplier")) supplier = supplier || g("supplier");
        if (g("file")) map[costKey(g("file"))] = { options: opts, notes: g("notes"), supplier: g("supplier") };
      });
      return { map: map, supplier: supplier };
    });
  }
  function importToPrebuilt(fileList, pid, box, asSupplier) {
    var all = Array.prototype.slice.call(fileList || []);
    var csvFile = all.filter(function (f) { return /\.csv$/i.test(f.name) || /csv/.test(f.type); })[0];
    all = all.filter(function (f) { return f !== csvFile; });
    var files = all.filter(function (f) { return /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name) || /^image\//.test(f.type); })
      .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }); });
    var skipped = all.length - files.length;
    if (!files.length) { toast(skipped ? "Those files can't be read here. Export the deck from Canva or PowerPoint as a PDF (or JPG/PNG pages) and drop that in." : "No files", true); return; }
    var name = null, costs = null, supplierName = "";
    if (!pid) {
      name = prompt(asSupplier || csvFile ? "Name for this supplier deck (e.g. Double Deckers Equipment):" : "Name for this pre-built proposal:",
        files.length > 1 && /^image\//.test(files[0].type) ? "" : files[0].name.replace(/\.(pdf|jpe?g|png|webp|gif)$/i, "").replace(/[_-]+/g, " ").trim());
      if (!name) return;
    }
    box = box || $("#tplProgress");
    var say = function (t) { box.innerHTML = '<section class="panel"><p><strong>' + esc(name || "Adding pages") + "</strong>: " + t + "</p></section>"; };
    var toJpg = function (c) { return new Promise(function (ok) { c.toBlob(ok, "image/jpeg", 0.88); }); };
    var imgCanvas = function (file) {
      return new Promise(function (ok, bad) {
        var u = URL.createObjectURL(file), im = new Image();
        im.onload = function () {
          var sc = Math.min(1, 1920 / im.naturalWidth, 2400 / im.naturalHeight), c = document.createElement("canvas");
          c.width = Math.round(im.naturalWidth * sc); c.height = Math.round(im.naturalHeight * sc);
          var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
          URL.revokeObjectURL(u); ok(c);
        };
        im.onerror = function () { URL.revokeObjectURL(u); bad(new Error("Couldn't read " + file.name)); };
        im.src = u;
      });
    };
    var pos = 0, saved = 0, title = name, stamp = Date.now().toString(36), needPdf = files.some(function (f) { return !/^image\//.test(f.type); });
    say("getting ready&hellip;");
    Promise.all([needPdf ? loadPdfJs() : null, hasPropCol(), csvFile ? readCostCsv(csvFile) : null]).then(function (r) {
      if (!r[1]) throw new Error("Run the add-one-off-slides SQL in Supabase first, then try again.");
      var lib = r[0];
      if (r[2]) { costs = r[2].map; supplierName = r[2].supplier; }
      if (!pid && (asSupplier || costs) && !supplierName) supplierName = (prompt("Supplier's name (private, only on your dashboard):") || "").trim();
      var getPid = pid ? Promise.all([
          sb.from("proposals").select("title").eq("id", pid).single().then(must),
          sb.from("proposal_slides").select("position").eq("proposal_id", pid).order("position", { ascending: false }).limit(1).then(must)
        ]).then(function (x) { title = x[0].title; pos = x[1].length ? x[1][0].position + 1 : 0; return pid; })
        : sb.from("proposals").insert(Object.assign({ title: name, is_template: true }, supplierName ? { supplier: supplierName } : {})).select("id").single().then(function (r) {
            if (r.error && /is_template/.test(r.error.message || "")) throw new Error("Run the add-prebuilt-proposals SQL in Supabase first, then try again.");
            if (r.error && /supplier/.test(r.error.message || "")) throw new Error("Run the add-supplier-decks SQL in Supabase first, then try again.");
            return must(r).id;
          });
      return getPid.then(function (id) {
        pid = id;
        var savePage = function (canvas, fileName) {
          // Image files keep their file name as the slide name (e.g. "012 Rodeo Bull.jpg" -> "Rodeo Bull").
          var nice = fileName ? fileName.replace(/\.(jpe?g|png|webp|gif)$/i, "").replace(/^\d{1,4}(\s+|[._-]\s*)/, "").replace(/[_]+/g, " ").trim() : "";
          return toJpg(canvas).then(function (blob) {
            var n = pos + 1, path = "tpl/" + pid + "/p" + String(n).padStart(3, "0") + "-" + stamp + ".jpg";
            return uploadBlob(SLIDE_BUCKET, path, blob).then(function () {
              return sb.from("slides").insert({ title: nice ? nice.slice(0, 200) : title + " – page " + n, path: path, url: sb.storage.from(SLIDE_BUCKET).getPublicUrl(path).data.publicUrl, proposal_id: pid, sort_order: 0 }).select("id").single().then(must);
            }).then(function (sl) {
              var c = costs && fileName ? costs[costKey(fileName)] : null;
              return sb.from("proposal_slides").insert({ proposal_id: pid, slide_id: sl.id, position: pos }).then(must).then(function () {
                if (!c) return;
                return sb.from("slide_costs").upsert({ slide_id: sl.id, supplier: c.supplier || supplierName || null, options: c.options, notes: c.notes || null }).then(must);
              });
            })
              .then(function () { pos++; saved++; });
          });
        };
        var chain = Promise.resolve();
        files.forEach(function (f, fi) {
          var label = files.length > 1 ? " (file " + (fi + 1) + " of " + files.length + ")" : "";
          if (/^image\//.test(f.type)) {
            chain = chain.then(function () { say("saving " + esc(f.name) + label + "&hellip;"); return imgCanvas(f).then(function (c) { return savePage(c, f.name); }); });
          } else {
            chain = chain.then(function () {
              say("reading " + esc(f.name) + label + "&hellip;");
              return f.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf }).promise; }).then(function (pdf) {
                var c2 = Promise.resolve();
                for (var n = 1; n <= pdf.numPages; n++) (function (n) {
                  c2 = c2.then(function () {
                    say("saving page " + n + " of " + pdf.numPages + label + "&hellip;");
                    return pdf.getPage(n).then(function (page) {
                      var v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(1920 / v.width, 2400 / v.height) });
                      var c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
                      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
                      return page.render({ canvasContext: g, viewport: vp }).promise.then(function () { return savePage(c); });
                    });
                  });
                })(n);
                return c2;
              });
            });
          }
        });
        return chain;
      });
    }).then(function () {
      box.innerHTML = "";
      toast(saved + " page" + (saved === 1 ? "" : "s") + " added" + (skipped ? " (" + skipped + " file" + (skipped > 1 ? "s" : "") + " skipped: export as PDF or JPG first)" : ""));
      if (location.hash === "#/proposals/" + pid) viewProposal(pid, window.scrollY); else location.hash = "#/proposals/" + pid;
    }).catch(function (err) {
      box.innerHTML = ""; fail(err);
      if (pid) { propTab = "prebuilt"; if (location.hash === "#/proposals/" + pid) viewProposal(pid); else location.hash = "#/proposals/" + pid; }
    });
  }
  function wireDrop(dz, input, onFiles) {
    input.addEventListener("change", function () { var f = input.files; if (f && f.length) onFiles(Array.prototype.slice.call(f)); input.value = ""; });
    ["dragenter", "dragover"].forEach(function (t) { dz.addEventListener(t, function (e) { e.preventDefault(); dz.classList.add("over"); }); });
    dz.addEventListener("dragleave", function () { dz.classList.remove("over"); });
    dz.addEventListener("drop", function (e) { e.preventDefault(); dz.classList.remove("over"); onFiles(e.dataTransfer.files); });
  }

  function markSent(id, on) {
    var when = on ? new Date().toISOString() : null;
    return sb.from("proposals").update({ sent_at: when }).eq("id", id).then(must).then(function () { toast(on ? "Marked as sent" : "Marked as not sent"); return when; });
  }

  function priceFields(stored, i, costs) {
    var pr = GHPDF.parsePrice(stored), rows = pr.rows, h = '<div class="price-fields" data-prices="' + i + '" title="Only shown in this proposal"><span class="pf-head">Prices' + (costs ? ' <span class="pf-cost-head">&#128274; Our cost (only you see this)</span>' : "") + "</span>";
    var n = Math.min(MAXP, Math.max(3, rows.length, costs ? costs.reduce(function (a, c, j) { return c != null ? j + 1 : a; }, 0) : 0));
    for (var k = 0; k < n; k++) h += priceRow(rows[k], k, costs);
    return h + '<button type="button" class="linkbtn pf-add" data-addprice' + (n >= MAXP ? " hidden" : "") + '>+ Add price</button>' +
      '<textarea data-pn maxlength="200" rows="2" placeholder="Note, e.g. 3 x 45 min sets, 7pm to 11pm" aria-label="Price note">' + esc(pr.note) + "</textarea></div>";
  }
  var MAXP = 6;
  function priceRow(r0, k, costs) {
      var ex = ["Solo", "Duo", "Trio"][k] || "Extra hour", r = r0 || [k < 3 ? ex : "", ""], miss = r[1] && !r[0], h = "";
      h += '<div class="price-row"><input type="text" maxlength="30" data-pl placeholder="What for? e.g. ' + ex + '" value="' + esc(r[0]) + '" aria-label="What price ' + (k + 1) + ' is for"' + (miss ? ' class="need" title="Add what this price is for"' : "") + ">" +
        '<input type="text" maxlength="40" data-pa placeholder="' + (k ? "AED (optional)" : "e.g. AED 4,500 + VAT") + '" value="' + esc(r[1]) + '" aria-label="Price ' + (k + 1) + '">' +
        (costs ? '<input type="text" inputmode="decimal" class="pc" data-pc="' + k + '" placeholder="Cost" value="' + esc(costs[k] != null ? fmtNum(costs[k]) : "") + '" aria-label="Our cost for price ' + (k + 1) + ' (private)" title="Your supplier cost. Never shown to the client.">' +
          '<label class="pm" title="Markup: type a % and the price is worked out from your cost"><input type="text" inputmode="decimal" data-pm="' + k + '" placeholder="' + esc(defMarkup() != null ? fmtNum(defMarkup()) : "") + '" value="' + esc(markupOf(costs[k], r[1])) + '" aria-label="Markup % for price ' + (k + 1) + '"><span>%</span></label>' : "") + "</div>";
      return h;
  }
  function noPriceCol(e) { return e && /price/.test(e.message || ""); }

  // ---- Private budget sheet: our costs next to the client prices. Kept in proposal_budget,
  // which only signed-in admins can read; the client link and PDF never touch it.
  function toNum(v) {
    if (v == null || v === "") return null;
    var m = String(v).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }
  function defMarkup() { try { var v = localStorage.getItem("gh_default_markup"); return v === null || v === "" ? null : +v; } catch (e) { return null; } }
  function markupOf(cost, priceText) { var c = cost == null ? null : +cost, pr = toNum(priceText); return c && pr != null ? fmtNum(Math.round((pr / c - 1) * 1000) / 10) : ""; }
  function priceWithAmount(old, n) {
    var txt = "AED " + Math.round(n).toLocaleString("en-US");
    if (old && /\d/.test(old)) return old.replace(/(AED\s*)?\d[\d,]*(\.\d+)?/i, txt);
    return txt;
  }
  function fmtNum(n) { return n == null || isNaN(n) ? "" : (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function aed(n) { return n == null || isNaN(n) ? "&ndash;" : "AED " + fmtNum(n); }
  function noBudgetTable(e) { return e && /proposal_budget|relation|schema cache/i.test(e.message || ""); }
  var curSC = {};
  // "AED 15,600 · cost 12,000" under a supplier slide (dashboard only).
  function supPriceLine(x) {
    var pr = GHPDF.parsePrice(x._price).rows, o = (x._sc && x._sc.options) || [];
    var parts = (pr.length ? pr : o.map(function (c) { return [c[0], ""]; })).map(function (r, k) {
      return (r[0] ? esc(r[0]) + ": " : "") + (r[1] ? esc(r[1]) : "no price yet") + (o[k] ? ' <span class="muted">&middot; cost ' + fmtNum(+o[k][1]) + "</span>" : "");
    });
    return parts.length ? '<span class="small sup-price">' + parts.join("<br>") + "</span>" : '<span class="small muted">Price on request</span>';
  }
  function supplierCostFields(sc, i) {
    var o = (sc && sc.options) || [], h = '<div class="price-fields sc-fields" data-sc="' + i + '"><span class="pf-head">&#128274; Supplier cost <span class="pf-cost-head">only you see this</span></span>';
    for (var k = 0; k < 3; k++) {
      var r = o[k] || ["", null];
      h += '<div class="price-row sc-row"><input type="text" maxlength="40" data-scl placeholder="' + (k ? "Option (optional)" : "e.g. Hire, Per day") + '" value="' + esc(r[0] || "") + '"><input type="text" inputmode="decimal" data-scc class="pc" placeholder="Cost AED" value="' + esc(r[1] != null ? fmtNum(+r[1]) : "") + '"></div>';
    }
    return h + '<input type="text" data-scn maxlength="200" placeholder="Notes, e.g. min 2-day rental, 50 servings" value="' + esc((sc && sc.notes) || "") + '"></div>';
  }
  function budgetRows(items, recs) {
    var out = [];
    items.forEach(function (x, si) {
      var pr = GHPDF.parsePrice(x._price), opts = pr.rows.length ? pr.rows : [["", ""]];
      opts.forEach(function (r, k) {
        var rec = recs.filter(function (b) { return b.slide_id === x.id && b.opt === k; })[0] || null;
        var sc = curSC[x.id], so = sc && sc.options && sc.options[k];
        out.push({ rec: rec, slide: x, si: si, opt: k, label: r[0], amount: r[1],
          item: rec && rec.item != null ? rec.item : x.title + (r[0] ? " \u2013 " + r[0] : ""),
          description: rec && rec.description || (sc && sc.notes) || "", times: rec && rec.times != null ? rec.times : (k === 0 ? pr.note : ""),
          supplier: rec && rec.supplier || (sc && sc.supplier) || "", qty: rec && rec.qty != null ? +rec.qty : 1,
          cost: rec && rec.unit_cost != null ? +rec.unit_cost : (so ? +so[1] : null),
          price: rec && rec.unit_price != null ? +rec.unit_price : toNum(r[1]), priceFromSlide: !(rec && rec.unit_price != null),
          included: rec ? rec.included !== false : k === 0 });
      });
    });
    recs.filter(function (b) { return !b.slide_id; }).sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).forEach(function (rec) {
      out.push({ rec: rec, extra: true, item: rec.item || "", description: rec.description || "", times: rec.times || "", supplier: rec.supplier || "",
        qty: rec.qty != null ? +rec.qty : 1, cost: rec.unit_cost != null ? +rec.unit_cost : null, price: rec.unit_price != null ? +rec.unit_price : null, included: rec.included !== false });
    });
    return out;
  }
  function budgetTotals(rows) {
    var t = { cost: 0, price: 0, missingCost: 0 };
    rows.forEach(function (r) {
      if (!r.included) return;
      var q = r.qty == null ? 1 : r.qty;
      if (r.price != null) t.price += r.price * q;
      if (r.cost != null) t.cost += r.cost * q; else if (r.price != null) t.missingCost++;
    });
    t.profit = t.price - t.cost; t.margin = t.price ? t.profit / t.price * 100 : null;
    return t;
  }
  function budgetCsv(p, rows) {
    var q = function (v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [["INTERNAL BUDGET - includes our costs - do not send to the client"], ["Proposal", p.title], ["Client", p.client || ""], ["Event date", p.event_date || ""], [],
      ["Included", "Item", "Description", "Times", "Qty", "Unit cost (AED)", "Unit price (AED)", "Total cost (AED)", "Total price (AED)", "Profit (AED)", "Supplier"]];
    rows.forEach(function (r) {
      var n = r.qty == null ? 1 : r.qty, tc = r.cost != null ? r.cost * n : "", tp = r.price != null ? r.price * n : "";
      lines.push([r.included ? "Yes" : "No", r.item, r.description, r.times, n, r.cost != null ? r.cost : "", r.price != null ? r.price : "", tc, tp, tc !== "" && tp !== "" ? tp - tc : "", r.supplier]);
    });
    var t = budgetTotals(rows);
    lines.push([], ["", "Total (included lines, excl. VAT)", "", "", "", "", "", t.cost, t.price, t.profit],
      ["", "VAT 5% on price", "", "", "", "", "", "", Math.round(t.price * 5) / 100],
      ["", "Total price incl. VAT", "", "", "", "", "", "", Math.round(t.price * 105) / 100],
      ["", "Margin", t.margin == null ? "" : t.margin.toFixed(1) + "%"]);
    return "\ufeff" + lines.map(function (l) { return l.map(q).join(","); }).join("\r\n");
  }
  var propCompact = false;
  function viewProposal(id, keepY) {
    var hasPrice = true;
    app.innerHTML = '<p class="muted center">Loading&hellip;</p>';
    hasPropCol().then(function (hp) { viewProposalInner(id, keepY, hp); });
  }
  function viewProposalInner(id, keepY, hp) {
    var hasPrice = true, sc = hp ? "id,title,url,path,category,video_url,proposal_id" : "id,title,url,category,video_url";
    Promise.all([
      sb.from("proposals").select("*").eq("id", id).maybeSingle(),
      sb.from("proposal_budget").select("*").eq("proposal_id", id).then(function (r) { return r; }, function (e) { return { error: e }; }),
      sb.from("proposal_slides").select("slide_id,slides(slide_costs(*))").eq("proposal_id", id).then(function (r) { return r; }, function (e) { return { error: e }; }),
      sb.from("proposal_slides").select("slide_id,position,price,slides(" + sc + ")").eq("proposal_id", id).order("position")
        .then(function (r) { if (noPriceCol(r.error)) { hasPrice = false; return sb.from("proposal_slides").select("slide_id,position,slides(" + sc + ")").eq("proposal_id", id).order("position"); } return r; })
        .then(function (r) { return noVideoCol(r.error) ? sb.from("proposal_slides").select("slide_id,position,slides(id,title,url,category)").eq("proposal_id", id).order("position") : r; })
    ]).then(function (res) {
      if (res[0].error) return fail(res[0].error);
      var bres = res.splice(1, 1)[0], hasBudget = !bres.error, recs = hasBudget ? bres.data || [] : [];
      var scres = res.splice(1, 1)[0], hasSC = !scres.error, SC = {};
      if (hasSC) (scres.data || []).forEach(function (r) { var c = r.slides && r.slides.slide_costs; c = Array.isArray(c) ? c[0] : c; if (c) SC[r.slide_id] = c; });
      curSC = SC;
      if (res[1].error) return fail(res[1].error);
      var p = res[0].data;
      if (!p) { app.innerHTML = '<p class="center muted">Proposal not found. <a href="#/proposals">Back</a></p>'; return; }
      var items = res[1].data.filter(function (x) { return x.slides; }).map(function (x) { x.slides._price = x.price || ""; return x.slides; });
      // Tidy away budget lines for slides that were taken out of the proposal.
      var inProp = {}; items.forEach(function (x) { inProp[x.id] = true; });
      var stale = recs.filter(function (b) { return b.slide_id && !inProp[b.slide_id]; });
      if (stale.length) { sb.from("proposal_budget").delete().in("id", stale.map(function (b) { return b.id; })).then(function () {}); recs = recs.filter(function (b) { return stale.indexOf(b) < 0; }); }
      var isDeck = !!p.is_template && !!p.supplier && hasSC;
      var deckCosts = function (x) { var c = [], sc = SC[x.id]; if (sc && sc.options) sc.options.forEach(function (o, k) { if (k < MAXP) c[k] = o[1]; }); return c; };
      var costsFor = function (x) {
        if (!hasBudget) return null;
        var c = [];
        var sc = curSC[x.id]; if (sc && sc.options) sc.options.forEach(function (o, k) { if (k < MAXP) c[k] = o[1]; });
        recs.forEach(function (b) { if (b.slide_id === x.id && b.opt != null && b.opt < MAXP && b.unit_cost != null) c[b.opt] = b.unit_cost; });
        return c;
      };
      var link = location.origin + "/proposal.html?t=" + p.share_token;
      var restoreY = function () { if (keepY != null) window.scrollTo(0, keepY); };
      var isTpl = !!p.is_template;
      if (isTpl) propTab = p.supplier ? "supplier" : "prebuilt"; else propTab = "client";
      var pickBar = isTpl && items.length ? '<section class="panel pick-panel" id="pickPanel"><h2>Pick slides for a client</h2>' +
        '<p class="note">Send the whole thing, or tick just the slides you need below and add them to a new proposal or one you&rsquo;ve already started. Slides keep the order they have here.</p>' +
        '<p><button type="button" class="btn primary" id="useWhole">Use the full proposal for a client</button></p>' +
        '<div class="toolbar"><button type="button" class="btn small" id="pickAll">Tick all</button><button type="button" class="btn small" id="pickNone">Untick all</button>' +
        '<span class="count" id="pickCount">0 ticked</span><select id="pickTarget"><option value="__new">Into a new proposal&hellip;</option></select>' +
        '<button type="button" class="btn primary" id="pickGo" disabled>Add ticked slides</button></div></section>' : "";
      app.innerHTML = '<div class="pagehead"><div><a href="#/proposals" class="small">&larr; ' + (isTpl ? (p.supplier ? "Supplier decks" : "Pre-built proposals") : "All proposals") + "</a><h1>" + esc(p.title) + "</h1>" + (isTpl ? '<span class="pill hidden">' + (p.supplier ? "Supplier deck &middot; " + esc(p.supplier) : "Pre-built") + "</span>" : "") + "</div>" +
        '<div class="toolbar"><a class="btn" href="#/slides/new?proposal=' + p.id + '" title="A slide made just for this proposal, e.g. tailored decor. It is not saved to your slide library.">+ One-off slide</a><button class="btn" type="button" id="prStd" title="Adds your Cover & Intro slides at the start and Closing slides at the end">+ Opening &amp; thank you pages</button><a class="btn" href="#/slides?add=' + p.id + '">+ Add slides</a><button class="btn primary" type="button" id="pdfBtn">Download PDF</button></div></div>' +
        '<section class="panel"><div class="grid3">' +
        '<label class="field">Proposal name<input type="text" id="prTitle" value="' + esc(p.title) + '"></label>' +
        '<label class="field">Client<input type="text" id="prClient" value="' + esc(p.client || "") + '"></label>' +
        '<label class="field">Event date<input type="date" id="prDate" value="' + esc(p.event_date || "") + '"></label>' +
        (isTpl && "supplier" in p ? '<label class="field">Supplier <span class="hint">Private. Filled in = this is a supplier deck.</span><input type="text" id="prSupplier" value="' + esc(p.supplier || "") + '"></label>' : "") +
        '<label class="field" style="grid-column:1/-1">Internal notes<textarea id="prNotes">' + esc(p.notes || "") + "</textarea></label></div>" +
        '<br><button class="btn primary" type="button" id="prSave">Save details</button>' +
        ("is_template" in p ? ' <label class="sent-tick' + (isTpl ? " on" : "") + '" style="margin-left:1rem" title="Pre-built proposals sit in their own tab, ready to pick slides from"><input type="checkbox" id="prTpl"' + (isTpl ? " checked" : "") + "><span>Keep as a pre-built proposal</span></label>" : "") + "</section>" +
        pickBar +
        '<section class="panel"><h2>' + (isTpl ? "View-only link" : "Client link") + " " + sw("prShared", p.shared, "Link switched on") + ' <label class="sent-tick' + (p.sent_at ? " on" : "") + '"><input type="checkbox" id="prSent"' + (p.sent_at ? " checked" : "") + '><span>' + (p.sent_at ? "Sent " + fmtDate(p.sent_at) : "Mark as sent") + "</span></label></h2>" +
        '<p class="note">' + (isTpl ? "Send the whole " + (p.supplier ? "list" : "proposal") + " to a client to browse. They see only the slides and the name &ldquo;" + esc(p.title) + "&rdquo;: never the supplier, costs or notes." : "When the link is on, anyone you send it to can view and download this proposal.") + " Switch it off at any time.</p>" +
        '<div class="linkrow"><input type="text" id="prLink" readonly value="' + esc(link) + '"><button class="btn" type="button" id="prCopy">Copy link</button></div></section>' +
        '<section class="panel"><h2>Slides <span class="muted small">' + items.length + " in this proposal</span></h2>" +
        (items.length > 1 ? '<div class="order-help"><p class="note"><strong>To reorder:</strong> drag a slide by its picture and drop it where you want it, or type a new number in its corner.</p>' +
          '<button type="button" class="btn small" id="prCompact">' + (propCompact ? "Show prices" : "Compact view for reordering") + "</button></div>" : "") +
        (isDeck && items.length ? '<div class="deck-mk"><p class="note">Prices here are what clients pay; the <strong>Cost</strong> boxes are the supplier&rsquo;s price (only you see them). When you add these slides to a client proposal, both come with them.</p>' +
          '<label class="def-mk">Default markup <input type="text" inputmode="decimal" id="deckMk" value="' + esc(defMarkup() != null ? fmtNum(defMarkup()) : "") + '" placeholder="e.g. 30"> %</label> <button type="button" class="btn small" id="deckFill">Price everything without a price</button></div>' : "") +
        (items.length && !isTpl ? '<p class="note">Prices appear only on this proposal, its client link and its PDF. Add up to three per slide. The left box says what each price is for (Solo, Duo, Trio, Band of 5&hellip;) and shows next to the price. Add a short note underneath for set times and so on. Leave them empty to show nothing.</p>' : "") +
        (items.length ? '<div class="slide-grid order' + (propCompact ? " compact-order" : "") + '" id="prSlides">' + items.map(function (x, i) {
          return '<div class="slide" data-card="' + i + '">' + (isTpl ? '<label class="pick-box" title="Tick to use this slide"><input type="checkbox" data-pick-slide="' + i + '"></label>' : "") + '<label class="num" title="Type a number to move this slide there"><input type="number" min="1" max="' + items.length + '" value="' + (i + 1) + '" data-pos="' + i + '" aria-label="Position"></label>' +
            '<div class="drag-area" data-drag draggable="true" title="Drag to move"><img loading="lazy" src="' + esc(x.url) + '" alt="" draggable="false"><span class="drag-hint">&#10495; Drag</span></div><div class="slide-meta"><span class="sub">' + (x.video_url ? '<span class="vid-badge" title="Has a video link">&#9654;</span> ' : "") + esc(x.title) + (x.proposal_id && !(SC[x.id] && SC[x.id].supplier) ? ' <span class="oneoff-badge" title="' + (x.proposal_id === id ? "Only in this proposal" : "From a pre-built proposal") + '">' + (x.proposal_id === id ? (isTpl ? "Page" : "One-off") : "Pre-built") + "</span>" : "") +
              (SC[x.id] && SC[x.id].supplier && !isTpl ? ' <span class="sup-tag" title="Booked through this supplier">' + esc(SC[x.id].supplier) + "</span>" : "") + "</span>" +
            '<a class="btn small slide-edit" href="#/slides/edit/' + x.id + "?back=" + encodeURIComponent("#/proposals/" + id) + '" title="' + (x.proposal_id ? "Edit this one-off slide" : "Edit this slide. Changes also update it in your slide library and any other proposal using it.") + '">&#9998; Edit slide</a>' +
            (isTpl ? (p.supplier && hasSC ? priceFields(x._price, i, deckCosts(x)) + '<input type="text" class="sc-note" data-scn="' + i + '" maxlength="200" placeholder="&#128274; Supplier note, e.g. min 2-day rental" value="' + esc((SC[x.id] && SC[x.id].notes) || "") + '">' : "") : priceFields(x._price, i, costsFor(x))) +
            '<span class="tools"><button type="button" data-mv="-1" data-i="' + i + '"' + (i === 0 ? " disabled" : "") + ' title="Move earlier">&larr;</button>' +
            '<button type="button" data-mv="1" data-i="' + i + '"' + (i === items.length - 1 ? " disabled" : "") + ' title="Move later">&rarr;</button>' +
            '<button type="button" class="del" data-rm="' + i + '" title="Remove from proposal">&#10005;</button></span></div></div>';
        }).join("") + "</div>" : '<p class="muted">No slides yet. <a href="#/slides?add=' + p.id + '">Choose slides from your library</a>.</p>') +
        '</section>' + (!isTpl && items.length ? '<section class="panel budget-panel" id="budgetPanel"></section>' : "") +
        (isTpl ? '<section class="panel"><label class="dropzone big-drop" id="tplAddDrop">Drop more pages here to add them to the end of this proposal<br><span class="small">PDF or JPG / PNG slide images from your laptop. Or click to choose files.</span><input type="file" id="tplAddIn" accept="application/pdf,image/*" multiple hidden></label><div id="tplAddProgress"></div></section>' : "") +
        '<div class="actions"><span class="spacer"></span><button class="btn danger" type="button" id="prDelete">Delete proposal</button></div>';
      if (isTpl) wireDrop($("#tplAddDrop"), $("#tplAddIn"), function (f) { importToPrebuilt(f, id, $("#tplAddProgress")); });

      $("#prSave").addEventListener("click", function () {
        var upd = { title: val("prTitle") || "Untitled proposal", client: val("prClient"), event_date: val("prDate"), notes: val("prNotes") };
        if ($("#prSupplier")) upd.supplier = val("prSupplier") || null;
        sb.from("proposals").update(upd).eq("id", id).then(must)
          .then(function () { toast("Saved"); viewProposal(id); }).catch(fail);
      });
      if ($("#prTpl")) $("#prTpl").addEventListener("change", function (e) {
        sb.from("proposals").update({ is_template: e.target.checked }).eq("id", id).then(must)
          .then(function () { toast(e.target.checked ? "Moved to Pre-built proposals" : "Moved back to Client proposals"); viewProposal(id); }).catch(fail);
      });
      if (isTpl && items.length) {
        var picked = function () { return $all("[data-pick-slide]").filter(function (c) { return c.checked; }).map(function (c) { return items[+c.getAttribute("data-pick-slide")]; }); };
        var refreshPick = function () {
          var n = picked().length; $("#pickCount").textContent = n + " ticked"; $("#pickGo").disabled = !n;
          $all("[data-pick-slide]").forEach(function (c) { c.closest(".slide").classList.toggle("picked", c.checked); });
        };
        sb.from("proposals").select("id,title,is_template").order("updated_at", { ascending: false }).range(0, 499).then(function (r) {
          (r.data || []).filter(function (x) { return !x.is_template; }).forEach(function (x) { var o = document.createElement("option"); o.value = x.id; o.textContent = "Add to: " + x.title; $("#pickTarget").appendChild(o); });
        });
        $("#prSlides").addEventListener("change", function (e) { if (e.target.hasAttribute("data-pick-slide")) refreshPick(); });
        $("#useWhole").addEventListener("click", function () {
          $all("[data-pick-slide]").forEach(function (c) { c.checked = true; }); refreshPick();
          $("#pickTarget").value = "__new"; $("#pickGo").click();
        });
        $("#pickAll").addEventListener("click", function () { $all("[data-pick-slide]").forEach(function (c) { c.checked = true; }); refreshPick(); });
        $("#pickNone").addEventListener("click", function () { $all("[data-pick-slide]").forEach(function (c) { c.checked = false; }); refreshPick(); });
        $("#pickGo").addEventListener("click", function () {
          var chosen = picked(), target = $("#pickTarget").value, btn = this;
          var getTarget = target === "__new" ? (function () {
            var t = prompt("Name for the new proposal (e.g. Grand Hyatt NYE 2026):"); if (!t) return null;
            return sb.from("proposals").insert({ title: t.trim() }).select("id").single().then(must).then(function (r) { return r.id; });
          })() : Promise.resolve(target);
          if (!getTarget) return;
          btn.disabled = true;
          var tid;
          getTarget.then(function (t) {
            tid = t;
            return sb.from("proposal_slides").select("slide_id,position").eq("proposal_id", tid);
          }).then(function (r) {
            var have = {}, max = -1; (r.data || []).forEach(function (x) { have[x.slide_id] = 1; if (x.position > max) max = x.position; });
            var rows = chosen.filter(function (s) { return !have[s.id]; }).map(function (s, k) { return { proposal_id: tid, slide_id: s.id, position: max + 1 + k }; });
            if (!rows.length) { toast("Those slides are already in that proposal"); return null; }
            return sb.from("proposal_slides").insert(rows).then(must).then(function () {
              return sb.from("proposals").update({ updated_at: new Date().toISOString() }).eq("id", tid);
            }).then(function () { toast(rows.length + " slide" + (rows.length === 1 ? "" : "s") + " added"); location.hash = "#/proposals/" + tid; });
          }).catch(fail).then(function () { btn.disabled = false; });
        });
      }
      $("#prShared").addEventListener("change", function (e) {
        sb.from("proposals").update({ shared: e.target.checked }).eq("id", id).then(must)
          .then(function () { toast(e.target.checked ? "Client link is on" : "Client link is off"); }).catch(fail);
      });
      $("#prSent").addEventListener("change", function (e) {
        var cb = e.target;
        if (!("sent_at" in p)) { cb.checked = !cb.checked; toast("Run the add-proposal-sent SQL in Supabase first, then try again.", true); return; }
        markSent(id, cb.checked).then(function (when) {
          p.sent_at = when; var lab = cb.closest(".sent-tick"); lab.classList.toggle("on", !!when); lab.querySelector("span").textContent = when ? "Sent " + fmtDate(when) : "Mark as sent";
        }).catch(function (err) { cb.checked = !cb.checked; fail(err); });
      });
      $("#prCopy").addEventListener("click", function () {
        var inp = $("#prLink"); inp.select();
        (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject()).then(function () { toast("Link copied"); }, function () { document.execCommand("copy"); toast("Link copied"); });
        if (!$("#prShared").checked) toast("Copied. Switch the link on before sending it.", true);
      });
      $("#pdfBtn").addEventListener("click", function () { printSlides(p.title, items.map(function (x) { return x.url; }), items.map(function (x) { return x.video_url; }), items.map(function (x) { return x._price; })); });
      $("#prDelete").addEventListener("click", function () {
        var own = items.filter(function (x) { return x.proposal_id === id; });
        if (!confirm(own.length
          ? "Delete this proposal? Its " + own.length + " own page" + (own.length === 1 ? "" : "s") + (isTpl ? " (uploaded or one-off)" : " (one-off slides)") + " will be deleted too" + (isTpl ? ", including from any client proposal you added them to" : "") + ". Library slides stay in the library."
          : "Delete this proposal? Your slides stay in the library.")) return;
        var files = own.map(function (x) { return x.path; }).filter(Boolean);
        sb.from("proposals").delete().eq("id", id).then(must)
          .then(function () { if (files.length) sb.storage.from(SLIDE_BUCKET).remove(files); toast("Proposal deleted"); location.hash = "#/proposals"; }).catch(fail);
      });
      function saveOrder() {
        return sb.from("proposal_slides").delete().eq("proposal_id", id).then(must)
          .then(function () { return items.length ? sb.from("proposal_slides").insert(items.map(function (x, i) { var row = { proposal_id: id, slide_id: x.id, position: i }; if (hasPrice) row.price = x._price || null; return row; })).then(must) : null; })
          .then(function () { return sb.from("proposals").update({ updated_at: new Date().toISOString() }).eq("id", id); });
      }
      $("#prStd").addEventListener("click", function (e) {
        var btn = e.target; btn.disabled = true;
        hasPropCol().then(function (hp) { return libOnly(sb.from("slides").select("id,title,url,category,video_url,sort_order").in("category", ["Cover & Intro", "Closing"]), hp).order("sort_order").then(must); }).then(function (std) {
          var have = {}; items.forEach(function (x) { have[x.id] = 1; });
          var open = std.filter(function (s) { return s.category === "Cover & Intro" && !have[s.id]; }),
              close = std.filter(function (s) { return s.category === "Closing" && !have[s.id]; });
          if (!std.length) { toast("Upload your opening, client list and thank you slides to the Slides page first, under Cover & Intro and Closing.", true); return null; }
          if (!open.length && !close.length) { toast("Those pages are already in this proposal"); return null; }
          open.concat(close).forEach(function (s) { s._price = ""; });
          items = open.concat(items, close);
          return saveOrder().then(function () { toast((open.length + close.length) + " page" + (open.length + close.length === 1 ? "" : "s") + " added"); viewProposal(id); });
        }).catch(fail).then(function () { btn.disabled = false; });
      });
      // ---- Budget sheet
      var saveBudget = function (r, patch) {
        var row = Object.assign({ proposal_id: id }, patch);
        if (r.rec) return sb.from("proposal_budget").update(patch).eq("id", r.rec.id).select("*").single().then(must).then(function (d) { Object.assign(r.rec, d); return r.rec; });
        if (r.extra) return Promise.reject(new Error("missing line"));
        row.slide_id = r.slide.id; row.opt = r.opt;
        if (!("included" in patch)) row.included = r.included;
        return sb.from("proposal_budget").upsert(row, { onConflict: "proposal_id,slide_id,opt" }).select("*").single().then(must)
          .then(function (d) { recs.push(d); r.rec = d; return d; });
      };
      var drawBudget = function () {
        var box = $("#budgetPanel"); if (!box) return;
        if (!hasBudget) { box.innerHTML = '<h2>Budget sheet <span class="lock">Private</span></h2><p class="note">Run the <strong>add-proposal-budget</strong> SQL in Supabase to switch on your private costs and budget sheet.</p>'; return; }
        var rows = budgetRows(items, recs), t = budgetTotals(rows);
        box.innerHTML = '<div class="budget-head"><div><h2>Budget sheet <span class="lock">Private</span></h2>' +
          '<p class="note">Builds itself from your slides and prices. Costs, profit and this sheet are only on your dashboard: never on the client link or PDF. Tick the lines the client is booking; other price options stay unticked.</p></div>' +
          '<div class="toolbar"><label class="def-mk" title="Used when you type a cost and leave the price empty">Default markup <input type="text" inputmode="decimal" id="bMk" value="' + esc(defMarkup() != null ? fmtNum(defMarkup()) : "") + '" placeholder="e.g. 30"> %</label><button type="button" class="btn small" id="bAdd">+ Add line</button><button type="button" class="btn small primary" id="bCsv">Download for Excel</button></div></div>' +
          '<div class="budget-scroll"><table class="budget"><thead><tr><th title="Include in totals">&#10003;</th><th>Item</th><th>Description</th><th>Times</th><th class="n">Qty</th><th class="n">Unit cost</th><th class="n">Markup</th><th class="n">Unit price</th><th class="n">Total cost</th><th class="n">Total price</th><th class="n">Profit</th><th>Supplier</th><th></th></tr></thead><tbody>' +
          rows.map(function (r, i) {
            var n = r.qty == null ? 1 : r.qty, tc = r.cost != null ? r.cost * n : null, tp = r.price != null ? r.price * n : null, pf = tc != null && tp != null ? tp - tc : null;
            return '<tr data-b="' + i + '" class="' + (r.included ? "" : "off") + (r.extra ? " extra" : "") + '">' +
              '<td><input type="checkbox" data-f="included"' + (r.included ? " checked" : "") + ' aria-label="Include"></td>' +
              '<td><input type="text" data-f="item" value="' + esc(r.item) + '" maxlength="200"></td>' +
              '<td><input type="text" data-f="description" value="' + esc(r.description) + '" maxlength="500" placeholder="e.g. 2 x 45 min sets"></td>' +
              '<td><input type="text" data-f="times" value="' + esc(r.times) + '" maxlength="200" placeholder="7pm&ndash;11pm"></td>' +
              '<td class="n"><input type="text" inputmode="decimal" data-f="qty" value="' + esc(fmtNum(n)) + '"></td>' +
              '<td class="n"><input type="text" inputmode="decimal" data-f="unit_cost" class="cost' + (r.cost == null && r.price != null && r.included ? " need" : "") + '" value="' + esc(fmtNum(r.cost)) + '" placeholder="Cost"></td>' +
              '<td class="n mk">' + (r.cost && r.price != null ? fmtNum(Math.round((r.price / r.cost - 1) * 1000) / 10) + "%" : "&ndash;") + "</td>" +
              '<td class="n"><input type="text" inputmode="decimal" data-f="unit_price" value="' + esc(fmtNum(r.price)) + '" placeholder="Price"' + (r.priceFromSlide && r.price != null ? ' title="From the slide price. Type to override for this sheet only."' : "") + "></td>" +
              '<td class="n">' + aed(tc) + '</td><td class="n">' + aed(tp) + '</td><td class="n' + (pf != null && pf < 0 ? " neg" : "") + '">' + aed(pf) + "</td>" +
              '<td><input type="text" data-f="supplier" value="' + esc(r.supplier) + '" maxlength="200" placeholder="Who supplies it"></td>' +
              "<td>" + (r.extra ? '<button type="button" class="del" data-bdel="' + i + '" title="Remove line">&#10005;</button>' : "") + "</td></tr>";
          }).join("") + "</tbody></table></div>" +
          '<div class="budget-sum"><div><span>Total cost</span><b>' + aed(t.cost) + '</b></div><div><span>Total price (excl. VAT)</span><b>' + aed(t.price) + "</b></div>" +
          '<div><span>VAT 5%</span><b>' + aed(t.price * 0.05) + '</b></div><div><span>Total incl. VAT</span><b>' + aed(t.price * 1.05) + "</b></div>" +
          '<div class="' + (t.profit < 0 ? "neg" : "pos") + '"><span>Profit</span><b>' + aed(t.profit) + '</b></div><div><span>Margin</span><b>' + (t.margin == null ? "&ndash;" : t.margin.toFixed(1) + "%") + "</b></div></div>" +
          (t.missingCost ? '<p class="note warn-note">' + t.missingCost + " ticked line" + (t.missingCost > 1 ? "s have" : " has") + " no cost yet, so profit may look higher than it is.</p>" : "");
        var curRows = rows;
        box.querySelector("tbody").addEventListener("change", function (e) {
          var tr = e.target.closest("[data-b]"), f = e.target.getAttribute("data-f"); if (!tr || !f) return;
          var r = curRows[+tr.getAttribute("data-b")], patch = {};
          if (f === "included") patch.included = e.target.checked;
          else if (f === "qty" || f === "unit_cost" || f === "unit_price") {
            var v = e.target.value.trim(), num = toNum(v);
            if (v && num == null) { toast("Please type a number", true); e.target.focus(); return; }
            patch[f] = f === "qty" ? (num == null ? 1 : num) : num;
          } else patch[f] = e.target.value.trim() || (f === "item" && r.slide ? null : "");
          saveBudget(r, patch).then(function () { drawBudget(); syncCostInputs(); }).catch(fail);
        });
        box.querySelector("tbody").addEventListener("click", function (e) {
          var b = e.target.closest("[data-bdel]"); if (!b) return;
          var r = curRows[+b.getAttribute("data-bdel")];
          if (!confirm("Remove \"" + (r.item || "this line") + "\" from the budget?")) return;
          sb.from("proposal_budget").delete().eq("id", r.rec.id).then(must).then(function () { recs = recs.filter(function (x) { return x !== r.rec; }); drawBudget(); }).catch(fail);
        });
        $("#bMk").addEventListener("change", function () {
          var v = this.value.trim().replace("%", ""), n = v === "" ? null : toNum(v);
          if (v && n == null) { toast("Please type a number", true); return; }
          try { if (n == null) localStorage.removeItem("gh_default_markup"); else localStorage.setItem("gh_default_markup", String(n)); } catch (er) {}
          $all("[data-pm]").forEach(function (i) { i.placeholder = n == null ? "" : fmtNum(n); });
          toast(n == null ? "Default markup cleared" : "Default markup " + fmtNum(n) + "%");
        });
        $("#bAdd").addEventListener("click", function () {
          var pos = recs.reduce(function (m, b) { return Math.max(m, b.position || 0); }, 0) + 1;
          sb.from("proposal_budget").insert({ proposal_id: id, item: "", qty: 1, position: pos, included: true }).select("*").single().then(must)
            .then(function (d) { recs.push(d); drawBudget(); var ins = $all('#budgetPanel tr.extra input[data-f="item"]'); if (ins.length) ins[ins.length - 1].focus(); }).catch(fail);
        });
        $("#bCsv").addEventListener("click", function () {
          var blob = new Blob([budgetCsv(p, budgetRows(items, recs))], { type: "text/csv;charset=utf-8" }), a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = (p.title || "proposal").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") + "-budget-INTERNAL.csv";
          document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        });
      };
      var syncCostInputs = function () {
        $all("[data-prices]").forEach(function (box) {
          var c = costsFor(items[+box.getAttribute("data-prices")]); if (!c) return;
          box.querySelectorAll("[data-pc]").forEach(function (inp) { if (document.activeElement !== inp) { var v = c[+inp.getAttribute("data-pc")]; inp.value = v != null ? fmtNum(+v) : ""; } });
        });
      };
      // Slides from a supplier deck: fill in the cost (and the price at your markup) the first time they're in this proposal.
      var fillable = function () {
        if (isDeck) return items.filter(function (x) { var sc = SC[x.id]; return sc && sc.options && sc.options.length && !x._price; });
        return isTpl || !hasBudget ? [] : items.filter(function (x) {
          var sc = SC[x.id]; return sc && sc.options && sc.options.length && !x._price && !recs.some(function (b) { return b.slide_id === x.id; });
        });
      };
      var fillFromSupplier = function (mk) {
        var list = fillable(); if (!list.length) return Promise.resolve(0);
        // Prices already set on the supplier deck travel with the slide.
        var decks = list.map(function (x) { return x.proposal_id; }).filter(function (v, i, a) { return v && v !== id && a.indexOf(v) === i; });
        var deckPrices = isDeck || !decks.length ? Promise.resolve({}) : sb.from("proposal_slides").select("proposal_id,slide_id,price").in("proposal_id", decks).in("slide_id", list.map(function (x) { return x.id; }))
          .then(function (r) { var m = {}; (r.data || []).forEach(function (row) { if (row.price) m[row.slide_id] = row.price; }); return m; }, function () { return {}; });
        return deckPrices.then(function (DP) { return list.reduce(function (ch, x) {
          return ch.then(function () {
            var sc = SC[x.id], rows = mk == null ? [] : sc.options.map(function (o) { return [o[0] || "Hire", priceWithAmount("", o[1] * (1 + mk / 100))]; });
            var stored = DP[x.id] || (rows.length ? JSON.stringify({ p: rows, n: "" }) : null);
            return (stored && hasPrice ? sb.from("proposal_slides").update({ price: stored }).eq("proposal_id", id).eq("slide_id", x.id).then(must).then(function () { x._price = stored; }) : Promise.resolve())
              .then(function () {
                if (isDeck) return;
                return sb.from("proposal_budget").upsert(sc.options.map(function (o, k) {
                  return { proposal_id: id, slide_id: x.id, opt: k, unit_cost: o[1], supplier: sc.supplier || null, description: sc.notes || null, included: k === 0 };
                }), { onConflict: "proposal_id,slide_id,opt" }).select("*").then(must).then(function (d) { recs = recs.concat(d); });
              });
          });
        }, Promise.resolve()); }).then(function () { return list.length; });
      };
      if (fillable().length && !(isDeck && defMarkup() == null)) {
        var mk0 = defMarkup(), y0 = window.scrollY;
        fillFromSupplier(mk0).then(function (n) {
          toast(isDeck ? n + " slide" + (n > 1 ? "s" : "") + " priced at " + fmtNum(mk0) + "% markup" : mk0 == null ? n + " supplier cost" + (n > 1 ? "s" : "") + " added. Set a Default markup in the budget sheet, then use the % boxes to price them." : n + " slide" + (n > 1 ? "s" : "") + " priced from supplier costs at " + fmtNum(mk0) + "% markup");
          viewProposal(id, y0);
        }).catch(fail);
        return;
      }
      drawBudget();

      var savePrices = function (box, target) {
        box.querySelectorAll(".price-row").forEach(function (row) { var l = row.querySelector("[data-pl]"); l.classList.toggle("need", !l.value.trim() && !!row.querySelector("[data-pa]").value.trim()); });
        var x = items[+box.getAttribute("data-prices")], rows = [];
        box.querySelectorAll(".price-row").forEach(function (row) {
          var l = row.querySelector("[data-pl]").value.trim().slice(0, 30), v = row.querySelector("[data-pa]").value.trim().slice(0, 40);
          if (v) rows.push([l, v]);
        });
        var note = box.querySelector("[data-pn]").value.trim().slice(0, 200);
        if (!hasPrice) { toast("Run the add-proposal-prices SQL in Supabase first, then try again.", true); return Promise.resolve(); }
        var stored = rows.length || note ? JSON.stringify({ p: rows, n: note }) : null;
        var quiet = target && (target.hasAttribute("data-pc") || target.hasAttribute("data-pm"));
        return sb.from("proposal_slides").update({ price: stored }).eq("proposal_id", id).eq("slide_id", x.id).then(must)
          .then(function () { x._price = stored || ""; drawBudget(); if (!quiet) toast(target && target.hasAttribute("data-pn") ? (note ? "Note saved" : "Note removed") : rows.length ? rows.length + " price" + (rows.length > 1 ? "s" : "") + " saved" : (target && target.hasAttribute("data-pl") ? "Add a price next to the name" : "Prices removed")); });
      };
      var grid = $("#prSlides");
      var saveSC = function (x, patch) {
        var cur = SC[x.id] || { options: [], notes: null, supplier: p.supplier };
        var row = Object.assign({ slide_id: x.id, supplier: cur.supplier || p.supplier, options: cur.options || [], notes: cur.notes || null }, patch);
        return sb.from("slide_costs").upsert(row).select("*").single().then(must).then(function (d) { SC[x.id] = d; curSC[x.id] = d; return d; });
      };
      if (isDeck) {
        $("#deckMk").addEventListener("change", function () {
          var v = this.value.trim().replace("%", ""), n = v === "" ? null : toNum(v);
          if (v && n == null) { toast("Please type a number", true); return; }
          try { if (n == null) localStorage.removeItem("gh_default_markup"); else localStorage.setItem("gh_default_markup", String(n)); } catch (er) {}
          $all("[data-pm]").forEach(function (i) { i.placeholder = n == null ? "" : fmtNum(n); });
          toast(n == null ? "Default markup cleared" : "Default markup " + fmtNum(n) + "%");
        });
        $("#deckFill").addEventListener("click", function () {
          var mk = defMarkup(); if (mk == null) { toast("Type a default markup first", true); $("#deckMk").focus(); return; }
          var y = window.scrollY;
          fillFromSupplier(mk).then(function (n) { toast(n ? n + " slide" + (n > 1 ? "s" : "") + " priced at " + fmtNum(mk) + "% markup" : "Every slide already has a price"); viewProposal(id, y); }).catch(fail);
        });
      }
      if (grid) grid.addEventListener("change", function (e) {
        if (isDeck && e.target.hasAttribute("data-scn")) {
          saveSC(items[+e.target.getAttribute("data-scn")], { notes: e.target.value.trim() || null }).then(function () { toast("Supplier note saved (private)"); }).catch(fail);
          return;
        }
        if (isDeck && (e.target.hasAttribute("data-pc") || e.target.hasAttribute("data-pm"))) {
          var dbox = e.target.closest("[data-prices]"), dx = items[+dbox.getAttribute("data-prices")], isM = e.target.hasAttribute("data-pm");
          var uk = +e.target.getAttribute(isM ? "data-pm" : "data-pc"), rEls = dbox.querySelectorAll(".price-row"), rEl = rEls[uk];
          var pa = rEl.querySelector("[data-pa]"), pc = rEl.querySelector("[data-pc]"), pm = rEl.querySelector("[data-pm]"), pl = rEl.querySelector("[data-pl]");
          var cn = toNum(pc.value), mv = pm.value.trim().replace("%", ""), mn = mv === "" ? null : toNum(mv);
          if (pc.value.trim() && cn == null) { toast("Please type a number for the cost", true); return; }
          if (isM && cn == null) { toast("Add the supplier cost first, then the markup", true); return; }
          var useMk = mn != null ? mn : (!isM && !pa.value.trim() ? defMarkup() : null);
          var setP = cn != null && useMk != null && (isM || !pa.value.trim());
          var opt = 0; for (var q2 = 0; q2 < uk; q2++) if (rEls[q2].querySelector("[data-pa]").value.trim() || rEls[q2].querySelector("[data-pc]").value.trim()) opt++;
          var opts = ((SC[dx.id] && SC[dx.id].options) || []).slice();
          if (cn == null) opts.splice(opt, 1); else opts[Math.min(opt, opts.length)] = [pl.value.trim() || "Hire", cn];
          if (setP) { pa.value = priceWithAmount(pa.value.trim(), cn * (1 + useMk / 100)); if (!pl.value.trim()) pl.value = "Hire"; pm.value = fmtNum(useMk); }
          else if (!isM) pm.value = markupOf(cn, pa.value);
          saveSC(dx, { options: opts }).then(function () { return setP ? savePrices(dbox, e.target) : null; })
            .then(function () { toast(setP ? "Cost saved and price set at " + fmtNum(useMk) + "% markup" : cn == null ? "Cost removed" : "Supplier cost saved (private)"); }).catch(fail);
          return;
        }
        var scBox = e.target.closest("[data-sc]");
        if (scBox) {
          var sx2 = items[+scBox.getAttribute("data-sc")], opts = [], bad = false;
          scBox.querySelectorAll(".sc-row").forEach(function (row) {
            var l = row.querySelector("[data-scl]").value.trim().slice(0, 40), cv = row.querySelector("[data-scc]").value.trim(), cn = toNum(cv);
            if (cv && cn == null) bad = true; else if (cn != null) opts.push([l, cn]);
          });
          if (bad) { toast("Please type numbers for the costs", true); return; }
          var sup0 = (SC[sx2.id] && SC[sx2.id].supplier) || p.supplier || null;
          sb.from("slide_costs").upsert({ slide_id: sx2.id, supplier: sup0, options: opts, notes: scBox.querySelector("[data-scn]").value.trim() || null }).select("*").single().then(must)
            .then(function (d) { SC[sx2.id] = d; toast("Supplier cost saved (private)"); }).catch(fail);
          return;
        }
        var box = e.target.closest("[data-prices]"); if (!box) return;
        if (e.target.hasAttribute("data-pc") || e.target.hasAttribute("data-pm")) {
          // Our private cost and markup: the cost goes to the budget sheet only; a markup works out the client price.
          var sx = items[+box.getAttribute("data-prices")], isPm = e.target.hasAttribute("data-pm"), uiK = +e.target.getAttribute(isPm ? "data-pm" : "data-pc");
          var rowEl = box.querySelectorAll(".price-row")[uiK], paEl = rowEl.querySelector("[data-pa]"), pcEl = rowEl.querySelector("[data-pc]"), pmEl = rowEl.querySelector("[data-pm]");
          var cn = toNum(pcEl.value), mv = pmEl.value.trim().replace("%", ""), mn = mv === "" ? null : toNum(mv);
          if (pcEl.value.trim() && cn == null) { toast("Please type a number for the cost", true); return; }
          if (mv && mn == null) { toast("Please type a number for the markup", true); return; }
          if (isPm && mn != null) { try { localStorage.setItem("gh_default_markup", String(mn)); } catch (er) {} }
          var useMk = mn != null ? mn : (!isPm && !paEl.value.trim() ? defMarkup() : null);
          var setPrice = cn != null && useMk != null && (isPm || !paEl.value.trim());
          if (isPm && cn == null) { toast("Add your cost first, then the markup", true); return; }
          var after = function () {
            var opt = 0, rowsEls = box.querySelectorAll(".price-row");
            for (var q = 0; q < uiK; q++) if (rowsEls[q].querySelector("[data-pa]").value.trim()) opt++;
            var rec = recs.filter(function (b) { return b.slide_id === sx.id && b.opt === opt; })[0];
            if (isPm && rec && +rec.unit_cost === cn) { toast("Price updated from your markup"); return Promise.resolve(); }
            var save = rec ? sb.from("proposal_budget").update({ unit_cost: cn }).eq("id", rec.id).select("*").single().then(must).then(function (d) { Object.assign(rec, d); })
              : sb.from("proposal_budget").upsert({ proposal_id: id, slide_id: sx.id, opt: opt, unit_cost: cn, included: opt === 0 }, { onConflict: "proposal_id,slide_id,opt" }).select("*").single().then(must).then(function (d) { recs.push(d); });
            return save.then(function () { drawBudget(); toast(cn == null ? "Cost removed" : setPrice ? "Cost saved (private) and price set at " + fmtNum(useMk) + "% markup" : "Cost saved (private)"); });
          };
          if (setPrice) {
            paEl.value = priceWithAmount(paEl.value.trim(), cn * (1 + useMk / 100));
            if (!rowEl.querySelector("[data-pl]").value.trim()) rowEl.querySelector("[data-pl]").value = ["Solo", "Duo", "Trio"][uiK];
            pmEl.value = fmtNum(useMk);
            savePrices(box, paEl).then(after).catch(fail);
          } else {
            if (!isPm) pmEl.value = markupOf(cn, paEl.value);
            after().catch(fail);
          }
          return;
        }
        savePrices(box, e.target).then(function () {
          box.querySelectorAll(".price-row").forEach(function (row) {
            var pm = row.querySelector("[data-pm]"), pc = row.querySelector("[data-pc]");
            if (pm && pc && document.activeElement !== pm) pm.value = markupOf(toNum(pc.value), row.querySelector("[data-pa]").value);
          });
        }).catch(fail);
      });
      var busy = false;
      function moveTo(from, to) {
        if (busy || from === to || to < 0 || to >= items.length) return;
        busy = true; grid.classList.add("saving");
        var m = items.splice(from, 1)[0]; items.splice(to, 0, m);
        var y = window.scrollY;
        saveOrder().then(function () { toast("Moved to " + (to + 1)); viewProposal(id, y); }).catch(function (err) { busy = false; fail(err); viewProposal(id, y); });
      }
      if (grid) grid.addEventListener("click", function (e) {
        var addP = e.target.closest("[data-addprice]");
        if (addP) {
          var pbox = addP.closest("[data-prices]"), nrow = pbox.querySelectorAll(".price-row").length;
          if (nrow >= MAXP) return;
          var tmp = document.createElement("div"); tmp.innerHTML = priceRow(null, nrow, pbox.querySelector("[data-pc]") ? [] : null);
          addP.parentNode.insertBefore(tmp.firstChild, addP);
          if (nrow + 1 >= MAXP) addP.hidden = true;
          pbox.querySelectorAll(".price-row")[nrow].querySelector("[data-pl]").focus();
          return;
        }
        var b = e.target.closest("button"); if (!b || b.disabled || busy) return;
        if (b.hasAttribute("data-rm")) {
          var gone = items[+b.getAttribute("data-rm")];
          var owned = gone.proposal_id && gone.proposal_id === id;
          if (owned && !confirm(isTpl ? "Removing this page deletes it from the pre-built proposal for good. Continue?" : "This is a one-off slide. Removing it deletes it for good. Continue?")) return;
          busy = true; items.splice(+b.getAttribute("data-rm"), 1); var y = window.scrollY;
          saveOrder().then(function () {
            if (!owned) return null;
            return sb.from("slides").select("design").eq("id", gone.id).maybeSingle().then(function (d) {
              var files = [gone.path].concat(((d.data && d.data.design && d.data.design.photos) || []).map(function (ph) { var m = /\/slides\/(src\/[^?]+)/.exec(ph && ph.url || ""); return m && m[1]; })).filter(Boolean);
              return sb.from("slides").delete().eq("id", gone.id).then(must).then(function () { if (files.length) sb.storage.from(SLIDE_BUCKET).remove(files); });
            });
          }).then(function () { viewProposal(id, y); }).catch(fail);
        } else if (b.hasAttribute("data-mv")) { var from = +b.getAttribute("data-i"); moveTo(from, from + +b.getAttribute("data-mv")); }
      });
      if (grid) grid.addEventListener("change", function (e) {
        var inp = e.target.closest("[data-pos]"); if (!inp) return;
        var to = Math.max(1, Math.min(items.length, parseInt(inp.value, 10) || 1)) - 1, from = +inp.getAttribute("data-pos");
        if (to === from) { inp.value = from + 1; return; }
        moveTo(from, to);
      });
      if (grid) grid.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.hasAttribute("data-pos")) { e.preventDefault(); e.target.blur(); } });
      // drag and drop
      var dragFrom = -1, dropAt = -1, scrollTimer = null;
      function clearMarks() { grid.querySelectorAll(".drop-before,.drop-after,.dragging").forEach(function (c) { c.classList.remove("drop-before", "drop-after", "dragging"); }); }
      if (grid) {
        grid.addEventListener("dragstart", function (e) {
          var h = e.target.closest && e.target.closest("[data-drag]"), c = h && h.closest(".slide"); if (!c || busy) { e.preventDefault(); return; }
          dragFrom = +c.getAttribute("data-card"); dropAt = -1;
          e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", String(dragFrom)); } catch (err) {}
          setTimeout(function () { c.classList.add("dragging"); }, 0);
        });
        grid.addEventListener("dragover", function (e) {
          if (dragFrom < 0) return;
          e.preventDefault(); e.dataTransfer.dropEffect = "move";
          var edge = 90; clearInterval(scrollTimer); scrollTimer = null;
          if (e.clientY < edge) scrollTimer = setInterval(function () { window.scrollBy(0, -18); }, 16);
          else if (e.clientY > window.innerHeight - edge) scrollTimer = setInterval(function () { window.scrollBy(0, 18); }, 16);
          var c = e.target.closest(".slide"); if (!c) return;
          var r = c.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2, i = +c.getAttribute("data-card");
          grid.querySelectorAll(".drop-before,.drop-after").forEach(function (x) { x.classList.remove("drop-before", "drop-after"); });
          c.classList.add(after ? "drop-after" : "drop-before");
          dropAt = after ? i + 1 : i;
        });
        grid.addEventListener("drop", function (e) {
          e.preventDefault(); clearInterval(scrollTimer);
          var from = dragFrom, at = dropAt; dragFrom = -1; clearMarks();
          if (from < 0 || at < 0) return;
          moveTo(from, at > from ? at - 1 : at);
        });
        grid.addEventListener("dragend", function () { clearInterval(scrollTimer); dragFrom = -1; clearMarks(); });
      }
      var cb = $("#prCompact");
      if (cb) cb.addEventListener("click", function () {
        propCompact = !propCompact; grid.classList.toggle("compact-order", propCompact);
        cb.textContent = propCompact ? "Show prices" : "Compact view for reordering";
      });
      restoreY();
    }).catch(fail);
  }

  // Opens the slides as landscape pages and the browser's Save as PDF dialog.
  // Until the video_url column exists, retry slide queries without it.
  function noVideoCol(e) { return e && /video_url/.test(e.message || ""); }
  function cleanVideo(v) {
    v = (v || "").trim(); if (!v) return null;
    if (!/^https?:\/\//i.test(v)) v = "https://" + v;
    v = v.replace(/^http:\/\//i, "https://");
    // Vimeo: turn editor, player and channel links into the plain watch link clients can open.
    var vm = v.match(/^https:\/\/(?:www\.|player\.)?vimeo\.com\/(?:manage\/videos\/|video\/|channels\/[^\/]+\/|groups\/[^\/]+\/videos\/)?(\d{5,})(?:\/([0-9a-f]{6,}))?(?:[^?#]*)?(?:\?[^#]*?\bh=([0-9a-f]{6,}))?/i);
    if (vm) return "https://vimeo.com/" + vm[1] + ((vm[2] || vm[3]) ? "/" + (vm[2] || vm[3]) : "");
    if (/vimeo\.com/i.test(v)) return false;
    return /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(v) ? v : false;
  }
  function videoList(v) { return String(v || "").split(/\s+/).filter(Boolean).slice(0, 3); }
  function videoField(x) {
    var v = videoList(x.video_url), h = '<div class="vid-fields" data-vids="' + x.id + '">';
    for (var i = 0; i < 3; i++) {
      h += '<label class="vid-field' + (v[i] ? " has" : "") + '"><span>&#9654;</span><input type="url" placeholder="' + (i ? "Video " + (i + 1) + " (optional)" : "Paste YouTube link") +
        '" value="' + esc(v[i] || "") + '" data-video="' + x.id + '" aria-label="YouTube link ' + (i + 1) + '"></label>';
    }
    return h + "</div>";
  }
  function saveVideo(input, list) {
    var id = input.getAttribute("data-video"), box = input.closest("[data-vids]");
    var inputs = Array.prototype.slice.call(box.querySelectorAll("[data-video]")), vals = [];
    for (var i = 0; i < inputs.length; i++) {
      var c = cleanVideo(inputs[i].value);
      if (c === false) { toast("Please paste a YouTube or Vimeo video link (on Vimeo, use Share \u2192 Copy link)", true); return; }
      if (c) vals.push(c);
    }
    var v = vals.length ? vals.join("\n") : null;
    sb.from("slides").update({ video_url: v }).eq("id", id).then(function (r) {
      if (noVideoCol(r.error)) throw new Error("Run the add-slide-videos SQL in Supabase first, then try again.");
      return must(r);
    }).then(function () {
      (list || []).forEach(function (x) { if (x.id === id) x.video_url = v; });
      inputs.forEach(function (inp, i) { inp.value = vals[i] || ""; inp.parentNode.classList.toggle("has", !!vals[i]); });
      toast(vals.length ? vals.length + " video link" + (vals.length > 1 ? "s" : "") + " saved" : "Video links removed");
    }).catch(fail);
  }
  function vidButtons(v) {
    return v.length ? '<span class="vids">' + v.map(function (u, i) { return '<a class="vid" href="' + esc(u) + '" target="_blank" rel="noopener">&#9654; ' + (v.length > 1 ? "VIDEO " + (i + 1) : "WATCH VIDEO") + "</a>"; }).join("") + "</span>" : "";
  }
  function printSlides(title, urls, videos, prices) {
    videos = videos || []; prices = prices || [];
    if (!urls.length) { toast("Add some slides first", true); return; }
    var btn = $("#pdfBtn"), label = btn ? btn.textContent : "";
    if (btn) btn.disabled = true;
    GHPDF.make(title, urls.map(function (u, i) { return { url: u, videos: videoList(videos[i]), price: prices[i] || "" }; }), function (n, total) {
      if (btn) btn.textContent = "Making PDF " + n + "/" + total + "\u2026";
    }).then(function () { toast("PDF downloaded"); })
      .catch(fail)
      .then(function () { if (btn) { btn.disabled = false; btn.textContent = label; } });
  }

  // ---------- password ----------
  function viewPassword() {
    app.innerHTML = '<div class="auth"><h1>Set a new password</h1><form id="pwForm">' +
      '<label class="field">New password<input type="password" id="pw1" minlength="8" required autocomplete="new-password"></label>' +
      '<label class="field">Type it again<input type="password" id="pw2" minlength="8" required autocomplete="new-password"></label>' +
      '<button class="btn primary" type="submit">Save password</button></form></div>';
    $("#pwForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var a = $("#pw1").value, b = $("#pw2").value;
      if (a !== b) { toast("The passwords don't match", true); return; }
      sb.auth.updateUser({ password: a }).then(function (r) {
        if (r.error) return fail(r.error);
        toast("Password saved"); location.hash = "#/artists";
      });
    });
  }

  // ---------- start ----------
  GHDB.client().then(function (client) {
    if (!client) return renderSetup();
    sb = client;
    sb.auth.onAuthStateChange(function (event, s) {
      if (event === "PASSWORD_RECOVERY") { session = s; showChrome(true); location.hash = "#/password"; viewPassword(); }
    });
    sb.auth.getSession().then(function (r) {
      session = r.data && r.data.session;
      if (session) afterLogin(); else renderLogin();
    });
  });
})();
