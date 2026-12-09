/* Greenhouse Events: artist shortlist.
   A heart on every artist card adds them to a shortlist that follows the visitor
   around the site. One tap sends the enquiry (saved to the dashboard and emailed),
   or opens WhatsApp with the list already written. */
(function () {
  "use strict";
  var KEY = "gh_shortlist_v1", WA = "971552537712";
  var FORM_URL = "https://script.google.com/macros/s/AKfycbwisteh6wZhsus--yJC7Reks4xBHaA-i942WtZhgMGJqaAz3viQMNg3sGcGJ7qUgjrK7g/exec";
  var CARD_SEL = ".ram-card, .singer-card, .band-card, .dj-card, .sax-card, .classical-card, .percussion-card";

  var list = [];
  try { list = JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch (e) { list = []; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function keyOf(a) { return a.id || ("name:" + a.name.toLowerCase()); }
  function has(a) { var k = keyOf(a); return list.some(function (x) { return keyOf(x) === k; }); }

  var css = document.createElement("style");
  css.textContent =
    ".sl-heart{position:absolute;top:.65rem;right:.65rem;z-index:4;width:40px;height:40px;border-radius:50%;border:1px solid rgba(201,168,76,.7);" +
    "background:rgba(4,16,12,.72);color:#E8CC7A;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .2s ease,background .2s ease;padding:0}" +
    ".sl-heart:hover{transform:scale(1.08)}.sl-heart svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:2}" +
    ".sl-heart.on{background:linear-gradient(135deg,#8B6914,#C9A84C 30%,#F5E9B8 50%,#C9A84C 70%,#8B6914);color:#0b1a18;border-color:transparent}.sl-heart.on svg{fill:currentColor}" +
    ".sl-heart .sl-tip{position:absolute;right:46px;white-space:nowrap;background:#04100c;color:#E8CC7A;font:500 .7rem 'DM Sans',sans-serif;padding:.3rem .55rem;border:1px solid rgba(201,168,76,.5);opacity:0;pointer-events:none;transition:opacity .2s}" +
    ".sl-heart:hover .sl-tip{opacity:1}" +
    "#slBar{position:fixed;left:50%;bottom:22px;transform:translate(-50%,140%);z-index:9989;display:flex;align-items:center;gap:.9rem;background:#04100c;border:1px solid #C9A84C;" +
    "box-shadow:0 14px 36px rgba(0,0,0,.45);padding:.55rem .6rem .55rem 1.1rem;color:#F4F0E8;font:500 .9rem 'DM Sans',sans-serif;transition:transform .35s ease;max-width:calc(100vw - 110px)}" +
    "#slBar.show{transform:translate(-50%,0)}#slBar .sl-faces{display:flex}#slBar .sl-faces img{width:30px;height:30px;border-radius:50%;object-fit:cover;border:1.5px solid #04100c;margin-left:-8px}#slBar .sl-faces img:first-child{margin-left:0}" +
    "#slBar button{font:700 .72rem 'DM Sans',sans-serif;letter-spacing:1.2px;text-transform:uppercase;cursor:pointer;border:0;padding:.7rem 1.1rem;white-space:nowrap}" +
    "#slBar .sl-go{background:linear-gradient(135deg,#8B6914,#C9A84C 25%,#F5E9B8 50%,#C9A84C 75%,#8B6914);color:#0b1a18}#slBar .sl-view{background:transparent;color:#E8CC7A;padding:.7rem .5rem}" +
    "#slPanel{position:fixed;inset:0;z-index:9995;background:rgba(0,0,0,.6);display:flex;justify-content:flex-end}#slPanel[hidden]{display:none}" +
    "#slPanel .sl-box{width:min(480px,100%);height:100%;overflow:auto;background:#F8F2E6;color:#0b2a1e;padding:1.6rem 1.5rem 2rem;font-family:'DM Sans',sans-serif;box-shadow:-20px 0 40px rgba(0,0,0,.3)}" +
    "#slPanel h2{font-family:'Cormorant Garamond',serif;font-weight:600;font-size:1.9rem;margin:0 0 .2rem}#slPanel .sl-sub{color:#5b6b60;font-size:.9rem;margin-bottom:1.2rem}" +
    "#slPanel .sl-close{float:right;background:none;border:0;font-size:1.8rem;line-height:1;cursor:pointer;color:#0b2a1e}" +
    "#slPanel .sl-list{display:grid;gap:.5rem;margin-bottom:1.3rem}#slPanel .sl-item{display:flex;align-items:center;gap:.7rem;background:#fff;border:1px solid rgba(201,168,76,.4);padding:.45rem .6rem}" +
    "#slPanel .sl-item img{width:44px;height:44px;object-fit:cover}#slPanel .sl-item span{flex:1;font-weight:500}#slPanel .sl-item button{background:none;border:0;color:#8a6d1f;cursor:pointer;font-size:1.2rem}" +
    "#slPanel label{display:block;font-size:.72rem;letter-spacing:1px;text-transform:uppercase;color:#7A5A16;margin:.75rem 0 .25rem}" +
    "#slPanel input,#slPanel select,#slPanel textarea{width:100%;box-sizing:border-box;border:1px solid rgba(11,42,30,.25);background:#fff;padding:.7rem .75rem;font:400 .95rem 'DM Sans',sans-serif;color:#0b2a1e}" +
    "#slPanel .sl-row{display:grid;grid-template-columns:1fr 1fr;gap:0 .7rem}#slPanel .sl-privacy{font-size:.72rem;opacity:.65;margin:.7rem 0 0}.sl-privacy a{color:inherit;text-decoration:underline}.sl-actions{display:grid;gap:.6rem;margin-top:1.3rem}" +
    "#slPanel .sl-send{background:linear-gradient(135deg,#8B6914,#C9A84C 25%,#F5E9B8 50%,#C9A84C 75%,#8B6914);color:#0b1a18;border:0;padding:1rem;font:700 .8rem 'DM Sans',sans-serif;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer}" +
    "#slPanel .sl-wa{background:#0b2a1e;color:#E8CC7A;border:0;padding:.9rem;font:700 .75rem 'DM Sans',sans-serif;letter-spacing:1.3px;text-transform:uppercase;cursor:pointer}" +
    "#slPanel .sl-msg{margin-top:.8rem;font-size:.92rem}#slPanel .sl-msg.err{color:#a3271b}#slPanel .sl-hp{position:absolute;left:-9999px}" +
    "#slPanel .sl-empty{padding:1rem;background:#fff;border:1px dashed rgba(201,168,76,.6);font-size:.92rem}" +
    "@media(max-width:700px){#slBar{bottom:16px;left:16px;right:84px;transform:translateY(140%);max-width:none;justify-content:space-between}#slBar.show{transform:none}#slBar .sl-faces{display:none}#slPanel .sl-row{grid-template-columns:1fr}}";
  document.head.appendChild(css);

  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.3 2.4h2c.7-1.2 2.2-2.4 4.3-2.4 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"/></svg>';

  function cardData(card) {
    var h = card.querySelector("h3"); if (!h) return null;
    var name = card.getAttribute("data-artist-name") || h.textContent.trim();
    var img = card.querySelector("img");
    return { id: card.getAttribute("data-artist-id") || "", name: name, img: img ? (img.currentSrc || img.src) : "" };
  }
  function decorate(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(CARD_SEL), function (card) {
      if (card.querySelector(".sl-heart")) return;
      var a = cardData(card); if (!a) return;
      var host = card.querySelector(".act-photo") || card.querySelector("img") && card.querySelector("img").parentNode || card;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      var b = document.createElement("button");
      b.type = "button"; b.className = "sl-heart"; b.innerHTML = HEART + '<span class="sl-tip"></span>';
      b._a = a; paint(b);
      host.appendChild(b);
    });
  }
  function paint(b) {
    var on = has(b._a); b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", (on ? "Remove " : "Add ") + b._a.name + (on ? " from" : " to") + " your enquiry");
    b.querySelector(".sl-tip").textContent = on ? "Added to enquiry" : "Add to enquiry";
  }
  function repaintAll() { Array.prototype.forEach.call(document.querySelectorAll(".sl-heart"), paint); drawBar(); if (!panel.hidden) drawPanel(); }
  function toggle(a) {
    if (has(a)) { var k = keyOf(a); list = list.filter(function (x) { return keyOf(x) !== k; }); }
    else list.push({ id: a.id, name: a.name, img: a.img });
    save(); repaintAll();
  }

  // floating bar
  var bar = document.createElement("div"); bar.id = "slBar"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Your shortlist");
  document.body.appendChild(bar);
  function drawBar() {
    var n = list.length;
    bar.classList.toggle("show", n > 0);
    if (!n) return;
    bar.innerHTML = '<span class="sl-faces">' + list.slice(0, 4).map(function (a) { return a.img ? '<img src="' + esc(a.img) + '" alt="">' : ""; }).join("") + "</span>" +
      "<span><strong>" + n + "</strong> artist" + (n === 1 ? "" : "s") + " selected</span>" +
      '<button type="button" class="sl-view">View</button><button type="button" class="sl-go">Send enquiry</button>';
  }
  bar.addEventListener("click", function (e) { if (e.target.closest("button")) openPanel(); });

  // panel
  var panel = document.createElement("div"); panel.id = "slPanel"; panel.hidden = true;
  document.body.appendChild(panel);
  var draft = {};
  function field(k) { var el = panel.querySelector('[name="' + k + '"]'); return el ? el.value.trim() : ""; }
  function keepDraft() { ["name", "phone", "email", "event_date", "event_type", "venue", "guests", "message"].forEach(function (k) { var el = panel.querySelector('[name="' + k + '"]'); if (el) draft[k] = el.value; }); }
  function drawPanel() {
    keepDraft();
    var v = function (k) { return esc(draft[k] || ""); };
    var types = ["Wedding", "Corporate event", "Private party", "Ramadan / Iftar / Suhoor", "Christmas / New Year", "Hotel or venue residency", "Other"];
    panel.innerHTML = '<div class="sl-box" role="dialog" aria-modal="true" aria-labelledby="slTitle"><button type="button" class="sl-close" aria-label="Close">&times;</button>' +
      '<h2 id="slTitle">Your enquiry</h2><p class="sl-sub">Tell us a little about your event and we\'ll come back with availability and a proposal, usually within 24 hours.</p>' +
      (list.length ? '<div class="sl-list">' + list.map(function (a, i) {
        return '<div class="sl-item">' + (a.img ? '<img src="' + esc(a.img) + '" alt="">' : "") + "<span>" + esc(a.name) + '</span><button type="button" data-rm="' + i + '" aria-label="Remove ' + esc(a.name) + '">&times;</button></div>';
      }).join("") + "</div>" : '<p class="sl-empty">No artists selected yet. Tap the &#9825; on any artist to add them, or just send us your event details.</p>') +
      '<form id="slForm" novalidate><input class="sl-hp" type="text" name="company_website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<label for="slName">Your name *</label><input id="slName" name="name" autocomplete="name" required value="' + v("name") + '">' +
      '<div class="sl-row"><div><label for="slPhone">WhatsApp / phone *</label><input id="slPhone" name="phone" type="tel" autocomplete="tel" required value="' + v("phone") + '"></div>' +
      '<div><label for="slEmail">Email</label><input id="slEmail" name="email" type="email" autocomplete="email" value="' + v("email") + '"></div></div>' +
      '<div class="sl-row"><div><label for="slDate">Event date</label><input id="slDate" name="event_date" type="date" value="' + v("event_date") + '"></div>' +
      '<div><label for="slType">Event type</label><select id="slType" name="event_type"><option value="">Choose…</option>' + types.map(function (t) { return "<option" + (draft.event_type === t ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select></div></div>" +
      '<div class="sl-row"><div><label for="slVenue">Venue / area</label><input id="slVenue" name="venue" value="' + v("venue") + '"></div>' +
      '<div><label for="slGuests">Guests</label><input id="slGuests" name="guests" inputmode="numeric" value="' + v("guests") + '"></div></div>' +
      '<label for="slMsg">Anything else?</label><textarea id="slMsg" name="message" rows="3" placeholder="Timings, theme, budget range…">' + v("message") + "</textarea>" +
      '<div class="sl-actions"><button type="submit" class="sl-send">Send enquiry</button><button type="button" class="sl-wa">Send on WhatsApp instead</button></div>' +
      '<p class="sl-privacy">We use your details only to reply and plan your event. <a href="' + (/\/(ar|ru|fr|de|hi|zh)\//.test(location.pathname) ? "../" : "") + 'privacy-policy.html" target="_blank">Privacy Policy</a></p>' +
      '<p class="sl-msg" id="slMsgOut" role="status"></p></form></div>';
  }
  function openPanel() { drawPanel(); panel.hidden = false; document.body.style.overflow = "hidden"; var f = panel.querySelector("#slName"); if (f && !f.value) setTimeout(function () { f.focus(); }, 50); }
  function closePanel() { keepDraft(); panel.hidden = true; document.body.style.overflow = ""; }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) closePanel(); });
  panel.addEventListener("click", function (e) {
    if (e.target === panel || e.target.closest(".sl-close")) return closePanel();
    var rm = e.target.closest("[data-rm]");
    if (rm) { list.splice(+rm.getAttribute("data-rm"), 1); save(); repaintAll(); return; }
    if (e.target.closest(".sl-wa")) return sendWhatsApp();
  });
  panel.addEventListener("submit", function (e) { e.preventDefault(); send(); });

  function summary() {
    var lines = [];
    if (list.length) lines.push("Artists: " + list.map(function (a) { return a.name; }).join(", "));
    [["event_date", "Date"], ["event_type", "Event"], ["venue", "Venue"], ["guests", "Guests"]].forEach(function (p) { var x = field(p[0]); if (x) lines.push(p[1] + ": " + x); });
    var m = field("message"); if (m) lines.push(m);
    return lines;
  }
  function record() {
    return {
      name: field("name"), phone: field("phone") || null, email: field("email") || null, event_date: field("event_date") || null,
      event_type: field("event_type") || null, venue: field("venue") || null, guests: field("guests") || null, message: field("message") || null,
      artists: list.map(function (a) { return { id: a.id || null, name: a.name, img: a.img || null }; }),
      page: location.pathname, lang: document.documentElement.lang || "en"
    };
  }
  function saveToDashboard(row) {
    if (!window.GHDB) return Promise.resolve(false);
    return GHDB.client().then(function (sb) {
      if (!sb) return false;
      return sb.from("enquiries").insert(row).then(function (r) { return !r.error; });
    }).catch(function () { return false; });
  }
  function emailTeam(row) {
    var fd = new FormData();
    fd.append("name", row.name); fd.append("email", row.email || ""); fd.append("phone", row.phone || "");
    fd.append("event_date", row.event_date || ""); fd.append("service", "Entertainment shortlist (" + row.artists.length + " artists)");
    fd.append("message", summary().join("\n"));
    return fetch(FORM_URL, { method: "POST", body: fd }).then(function () { return true; }).catch(function () { return false; });
  }
  function msg(t, err) { var el = panel.querySelector("#slMsgOut"); if (el) { el.textContent = t; el.classList.toggle("err", !!err); } }
  function valid() {
    if (field("company_website")) return false;
    if (!field("name")) { msg("Please add your name.", true); panel.querySelector("#slName").focus(); return false; }
    if (!field("phone") && !field("email")) { msg("Please add a WhatsApp number or email so we can reply.", true); panel.querySelector("#slPhone").focus(); return false; }
    return true;
  }
  function send() {
    if (!valid()) return;
    var btn = panel.querySelector(".sl-send"); btn.disabled = true; btn.textContent = "Sending…";
    var row = record();
    Promise.all([saveToDashboard(row), emailTeam(row)]).then(function (res) {
      if (res[0] || res[1]) {
        list = []; save(); draft = {}; drawBar(); repaintAll();
        panel.querySelector(".sl-box").innerHTML = '<button type="button" class="sl-close" aria-label="Close">&times;</button><h2>Thank you</h2>' +
          '<p class="sl-sub">Your enquiry has been sent. Our team will be in touch within 24 hours with availability and a proposal.</p>' +
          '<div class="sl-actions"><button type="button" class="sl-wa">Chat with us on WhatsApp now</button></div>';
      } else {
        btn.disabled = false; btn.textContent = "Send enquiry";
        msg("Sorry, that didn't send. Please try WhatsApp instead.", true);
      }
    });
  }
  function sendWhatsApp() {
    var lines = ["Hi Greenhouse Events, I'd like to enquire about:"].concat(summary());
    if (field("name")) lines.push("Name: " + field("name"));
    if (field("name") && (field("phone") || field("email"))) saveToDashboard(record());
    window.open("https://wa.me/" + WA + "?text=" + encodeURIComponent(lines.join("\n")), "_blank", "noopener");
  }

  document.addEventListener("click", function (e) {
    var h = e.target.closest(".sl-heart"); if (!h) return;
    e.preventDefault(); e.stopPropagation(); toggle(h._a);
  }, true);
  window.addEventListener("storage", function (e) { if (e.key === KEY) { try { list = JSON.parse(e.newValue || "[]"); } catch (x) { list = []; } repaintAll(); } });

  decorate(); drawBar();
  document.addEventListener("gh:roster-ready", function () { decorate(); });
  new MutationObserver(function (m) { for (var i = 0; i < m.length; i++) if (m[i].addedNodes.length) { decorate(); break; } })
    .observe(document.querySelector(".roster-list") || document.body, { childList: true, subtree: true });
  window.GHShortlist = { open: openPanel };
})();
