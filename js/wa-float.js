/* Floating metallic-gold WhatsApp button, on every public page.
   The message is pre-filled with what the visitor was looking at. */
(function () {
  if (document.getElementById("waFloat")) return;
  var NUMBER = "971552537712";
  var file = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
  var TOPIC = {
    "index": "your events and entertainment",
    "ramadan": "Ramadan decor and entertainment",
    "ramadan-entertainment-dubai": "Ramadan entertainment",
    "festive-seasonal": "festive and Christmas entertainment",
    "entertainment": "booking entertainment",
    "talent": "booking some of your artists",
    "photobooths": "your photo booths",
    "private-events": "planning a private event",
    "corporate-events": "a corporate event",
    "staging-av": "staging, sound and AV",
    "permanent-transformations": "a space transformation",
    "customised-decor": "customised decor",
    "wardrobe-costumes": "wardrobe and costumes",
    "wedding-entertainment-dubai": "wedding entertainment",
    "corporate-entertainment-dubai": "corporate event entertainment",
    "kids-entertainment-dubai": "kids entertainment",
    "dj-hire-dubai": "hiring a DJ",
    "live-bands-dubai": "live bands and singers",
    "roaming-entertainment-dubai": "roaming and LED entertainment",
    "our-services": "your services",
    "contact": "your services",
    "join-our-roster": "joining your roster"
  };
  var topic = TOPIC[file] || "your services";
  var msg = file === "join-our-roster"
    ? "Hi Greenhouse Events, I'd like to ask about joining your roster."
    : "Hi Greenhouse Events, I'm interested in " + topic + ". Could you help?";
  var label = { ar: "تواصل عبر واتساب", ru: "Написать в WhatsApp", fr: "Écrire sur WhatsApp", de: "Per WhatsApp schreiben", hi: "व्हाट्सऐप पर बात करें", "zh-Hans": "WhatsApp 咨询" }[document.documentElement.lang] || "Chat on WhatsApp";

  var css = document.createElement("style");
  css.textContent =
    "#waFloat{position:fixed;right:22px;bottom:22px;z-index:9990;width:60px;height:60px;border-radius:50%;display:flex;align-items:center;justify-content:center;" +
    "background:linear-gradient(135deg,#8B6914 0%,#C9A84C 25%,#F5E9B8 50%,#C9A84C 75%,#8B6914 100%);background-size:200% 200%;" +
    "box-shadow:0 10px 28px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.35);color:#0b1a18;text-decoration:none;" +
    "transition:transform .25s ease,box-shadow .25s ease,background-position .6s ease;animation:waIn .5s ease .8s both}" +
    "#waFloat:hover{transform:translateY(-3px) scale(1.05);background-position:100% 100%;box-shadow:0 14px 34px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,255,255,.5)}" +
    "#waFloat svg{width:30px;height:30px}" +
    "#waFloat .wa-tip{position:absolute;right:72px;top:50%;transform:translateY(-50%);white-space:nowrap;background:#04100c;color:#E8CC7A;border:1px solid rgba(201,168,76,.55);" +
    "font:500 .78rem 'DM Sans',sans-serif;letter-spacing:.5px;padding:.45rem .8rem;opacity:0;pointer-events:none;transition:opacity .25s ease}" +
    "#waFloat:hover .wa-tip{opacity:1}" +
    "html[dir=rtl] #waFloat{right:auto;left:22px}html[dir=rtl] #waFloat .wa-tip{right:auto;left:72px}" +
    "@keyframes waIn{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}" +
    "@media(max-width:700px){#waFloat{width:54px;height:54px;right:16px;bottom:16px}html[dir=rtl] #waFloat{left:16px}#waFloat svg{width:27px;height:27px}#waFloat .wa-tip{display:none}}" +
    "@media print{#waFloat{display:none}}";
  document.head.appendChild(css);

  var a = document.createElement("a");
  a.id = "waFloat";
  a.href = "https://wa.me/" + NUMBER + "?text=" + encodeURIComponent(msg);
  a.target = "_blank"; a.rel = "noopener";
  a.setAttribute("aria-label", label);
  a.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.472-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12.001 2C6.478 2 2 6.478 2 12c0 1.876.52 3.63 1.42 5.13L2 22l4.998-1.395A9.956 9.956 0 0012.001 22C17.523 22 22 17.522 22 12S17.523 2 12.001 2zm0 18.2a8.16 8.16 0 01-4.166-1.14l-.299-.177-3.096.864.83-3.02-.194-.31A8.19 8.19 0 013.8 12c0-4.522 3.678-8.2 8.201-8.2 4.522 0 8.199 3.678 8.199 8.2 0 4.523-3.677 8.2-8.199 8.2z"/></svg>' +
    '<span class="wa-tip">' + label + "</span>";
  document.body.appendChild(a);

  // Carry an artist shortlist from the roster onto every other page.
  try {
    if (!window.GHShortlist && !document.querySelector('script[src*="shortlist.js"]') && JSON.parse(localStorage.getItem("gh_shortlist_v1") || "[]").length) {
      var s = document.createElement("script"); s.src = "/js/shortlist.js?v=2"; s.defer = true; document.body.appendChild(s);
    }
  } catch (e) {}
})();
