/* Greenhouse Events dashboard: Accounts.
   P&L, events, client invoices, supplier bills, cash flow and the team's commission.
   Talks to Supabase directly; the database's security rules decide what each
   signed-in person can see. Owners and Accounts see the whole company.
   Account managers see only their own accounts, and never the company totals. */
window.GHFinance = (function () {
  "use strict";

  var ROUTES = ["pl", "events", "invoices", "bills", "cashflow", "team"];
  var ctx = null;          // { sb, app, esc, toast, fail, must, fmtDate }
  var me = { email: null, role: null };

  function handles(first) { return ROUTES.indexOf(first) !== -1; }

  // ---------- helpers ----------
  function money(n) {
    if (n == null || isNaN(n)) return "—";
    return Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function money0(n) {
    if (n == null || isNaN(n)) return "—";
    return Math.round(Number(n)).toLocaleString("en-US");
  }
  function pct(n) { return n == null || isNaN(n) ? "—" : Number(n).toFixed(1) + "%"; }
  function esc(v) { return ctx.esc(v); }
  function el() { return ctx.app; }
  function setHTML(h) { ctx.app.innerHTML = h; }
  function loading() { setHTML('<p class="muted center">Loading&hellip;</p>'); }
  function monthLabel(m) {
    if (!m) return "No date";
    var p = String(m).split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, 1);
    return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }
  function dmy(d) { return d ? ctx.fmtDate(d) : "—"; }
  function thisMonth() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }
  function isFinance() { return me.role === "owner" || me.role === "accounts"; }
  function q(name) { return new URLSearchParams(location.hash.split("?")[1] || "").get(name); }

  var STATUS = ["enquiry", "quoted", "confirmed", "delivered", "invoiced", "closed", "cancelled"];
  var INV_STATUS = ["draft", "sent", "part_paid", "paid", "overdue", "cancelled"];
  var BILL_STATUS = ["submitted", "query", "approved", "scheduled", "paid", "rejected"];

  // ---------- who am I ----------
  function whoAmI() {
    return ctx.sb.auth.getUser().then(function (r) {
      me.email = (r && r.data && r.data.user && r.data.user.email || "").toLowerCase();
      return ctx.sb.from("app_users").select("email,role,commission_pct").eq("email", me.email).maybeSingle();
    }).then(function (r) {
      me.role = (r && r.data && r.data.role) || null;
      if (!me.role) {
        // falls back to the original admins list so nothing breaks mid-migration
        return ctx.sb.from("admins").select("email").eq("email", me.email).maybeSingle().then(function (a) {
          me.role = (a && a.data) ? "owner" : null;
        });
      }
    });
  }

  // ---------- router ----------
  function route(h) {
    if (!me.role) { return whoAmI().then(function () { dispatch(h); }); }
    dispatch(h);
  }
  function dispatch(h) {
    if (!me.role) { setHTML('<div class="panel"><p class="muted center">This account doesn\'t have access to Accounts yet.</p></div>'); return; }
    if (h[0] === "pl") return viewPL();
    if (h[0] === "events" && h[1]) return viewEvent(h[1] === "new" ? null : h[1]);
    if (h[0] === "events") return viewEvents();
    if (h[0] === "invoices") return viewInvoices();
    if (h[0] === "bills") return viewBills();
    if (h[0] === "cashflow") return viewCashflow();
    if (h[0] === "team") return viewTeam();
  }

  // ================= P&L =================
  function viewPL() {
    loading();
    var month = q("m") || null;
    Promise.all([
      ctx.sb.from("v_monthly_pl").select("*").order("month", { ascending: false }),
      ctx.sb.from("v_event_pl").select("*").order("event_date", { ascending: false }),
      ctx.sb.from("v_pl_completeness").select("*")
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var months = r[0].data || [], events = r[1].data || [], comp = r[2].data || [];
      if (!month) month = months.length ? months[0].month : thisMonth();
      var m = months.filter(function (x) { return x.month === month; })[0] || null;
      var evs = events.filter(function (x) { return x.month === month && x.status !== "cancelled"; });
      var cp = comp.filter(function (x) { return x.month === month; });

      var h = '<div class="pagehead"><h1>Profit &amp; Loss</h1>' +
        '<div class="toolbar"><label class="field">Month<select id="plMonth">' +
        months.map(function (x) {
          return '<option value="' + esc(x.month) + '"' + (x.month === month ? " selected" : "") + '>' + esc(monthLabel(x.month)) + "</option>";
        }).join("") + "</select></label>" +
        '<a class="btn small" href="#/cashflow">Cash flow</a>' +
        '<button class="btn small" type="button" id="plCsv">Export CSV</button></div></div>';

      if (m) {
        h += '<div class="fin-tiles">' +
          tile("Sale", money0(m.sale)) +
          tile("Cost", money0(m.cost)) +
          tile("Profit", money0(m.profit), "good") +
          tile("Margin", pct(m.margin_pct)) +
          tile("Received", money0(m.received)) +
          tile("Owed to you", money0(m.outstanding), Number(m.outstanding) > 0 ? "warn" : "") +
          tile("Owed to suppliers", money0(m.owed_to_suppliers)) +
          (Number(m.commission) > 0 ? tile("Commission", money0(m.commission)) : "") +
          "</div>";
      } else {
        h += '<div class="panel"><p class="muted center">Nothing recorded for this month yet.</p></div>';
      }

      h += '<div class="panel"><h2>Events</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
        "<th>Event</th><th>Client</th><th>Date</th><th>Status</th>" +
        '<th class="r">Sale</th><th class="r">Cost</th><th class="r">Profit</th><th class="r">%</th>' +
        '<th class="r">Received</th><th class="r">Outstanding</th>' +
        (isFinance() ? '<th class="r">Commission</th>' : "") +
        "</tr></thead><tbody>" +
        (evs.length ? evs.map(function (e) {
          return '<tr class="click" data-go="#/events/' + esc(e.event_id) + '">' +
            "<td><b>" + esc(e.title) + "</b></td><td>" + esc(e.client || "—") + "</td>" +
            "<td>" + dmy(e.event_date) + '</td><td><span class="pill st-' + esc(e.status) + '">' + esc(e.status) + "</span></td>" +
            '<td class="r">' + money(e.sale) + '</td><td class="r">' + money(e.cost) + '</td>' +
            '<td class="r"><b>' + money(e.profit) + '</b></td><td class="r">' + pct(e.margin_pct) + "</td>" +
            '<td class="r">' + money(e.received) + '</td><td class="r' + (Number(e.outstanding) > 0 ? " warn" : "") + '">' + money(e.outstanding) + "</td>" +
            (isFinance() ? '<td class="r">' + (Number(e.commission) ? money(e.commission) : "—") + "</td>" : "") +
            "</tr>";
        }).join("") : '<tr><td colspan="11" class="muted center">No events this month.</td></tr>') +
        "</tbody>" +
        (m ? "<tfoot><tr><th colspan=\"4\">Total</th>" +
          '<th class="r">' + money(m.sale) + '</th><th class="r">' + money(m.cost) + '</th>' +
          '<th class="r">' + money(m.profit) + '</th><th class="r">' + pct(m.margin_pct) + "</th>" +
          '<th class="r">' + money(m.received) + '</th><th class="r">' + money(m.outstanding) + "</th>" +
          (isFinance() ? '<th class="r">' + money(m.commission) + "</th>" : "") +
          "</tr></tfoot>" : "") +
        "</table></div></div>";

      // month-end checklist
      if (cp.length) {
        h += '<div class="panel"><h2>Month end</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
          "<th>Account manager</th><th>Deadline</th><th>Days left</th>" +
          '<th class="r">Missing cost</th><th class="r">Missing price</th>' +
          '<th class="r">No client invoice</th><th class="r">No supplier bill</th><th>Status</th>' +
          "</tr></thead><tbody>" +
          cp.map(function (c) {
            var bad = !c.complete;
            return "<tr><td>" + esc(c.account_manager || "—") + "</td><td>" + dmy(c.deadline) + "</td>" +
              "<td>" + (c.days_left == null ? "—" : c.days_left) + "</td>" +
              '<td class="r' + (c.lines_missing_cost ? " warn" : "") + '">' + (c.lines_missing_cost || 0) + "</td>" +
              '<td class="r' + (c.lines_missing_price ? " warn" : "") + '">' + (c.lines_missing_price || 0) + "</td>" +
              '<td class="r' + (c.events_without_client_invoice ? " warn" : "") + '">' + (c.events_without_client_invoice || 0) + "</td>" +
              '<td class="r' + (c.costs_without_supplier_invoice ? " warn" : "") + '">' + (c.costs_without_supplier_invoice || 0) + "</td>" +
              '<td><span class="pill ' + (c.complete ? "live" : "new") + '">' + (c.complete ? "complete" : esc(c.deadline_status || "open")) + "</span></td></tr>";
          }).join("") + "</tbody></table></div></div>";
      }

      setHTML(h);
      wireRows();
      document.getElementById("plMonth").addEventListener("change", function () {
        location.hash = "#/pl?m=" + this.value;
      });
      document.getElementById("plCsv").addEventListener("click", function () {
        csv("greenhouse-pl-" + month + ".csv",
          ["Event", "Client", "Date", "Status", "Sale", "Cost", "Profit", "Margin %", "Received", "Outstanding", "Commission"],
          evs.map(function (e) {
            return [e.title, e.client, e.event_date, e.status, e.sale, e.cost, e.profit, e.margin_pct, e.received, e.outstanding, e.commission];
          }));
      });
    }).catch(ctx.fail);
  }

  function tile(label, value, cls) {
    return '<div class="fin-tile ' + (cls || "") + '"><span class="ft-l">' + esc(label) + '</span><span class="ft-v">' + value + "</span></div>";
  }

  // ================= EVENTS =================
  function viewEvents() {
    loading();
    ctx.sb.from("v_event_pl").select("*").order("event_date", { ascending: false }).then(function (r) {
      if (r.error) throw r.error;
      var rows = r.data || [];
      var h = '<div class="pagehead"><h1>Events</h1><div class="toolbar">' +
        '<input id="evQ" class="field" placeholder="Search event or client">' +
        '<a class="btn primary small" href="#/events/new">New event</a></div></div>' +
        '<div class="panel"><div class="fin-scroll"><table class="fin" id="evTable"><thead><tr>' +
        "<th>Event</th><th>Client</th><th>Date</th><th>Status</th>" +
        '<th class="r">Sale</th><th class="r">Profit</th><th class="r">Outstanding</th><th>Manager</th>' +
        "</tr></thead><tbody>" +
        rows.map(function (e) {
          return '<tr class="click" data-go="#/events/' + esc(e.event_id) + '" data-s="' +
            esc(((e.title || "") + " " + (e.client || "")).toLowerCase()) + '">' +
            "<td><b>" + esc(e.title) + "</b></td><td>" + esc(e.client || "—") + "</td><td>" + dmy(e.event_date) + "</td>" +
            '<td><span class="pill st-' + esc(e.status) + '">' + esc(e.status) + "</span></td>" +
            '<td class="r">' + money(e.sale) + '</td><td class="r">' + money(e.profit) + "</td>" +
            '<td class="r' + (Number(e.outstanding) > 0 ? " warn" : "") + '">' + money(e.outstanding) + "</td>" +
            "<td>" + esc((e.account_manager || "").split("@")[0]) + "</td></tr>";
        }).join("") + "</tbody></table></div></div>";
      setHTML(h);
      wireRows();
      document.getElementById("evQ").addEventListener("input", function () {
        var v = this.value.toLowerCase();
        Array.prototype.forEach.call(document.querySelectorAll("#evTable tbody tr"), function (tr) {
          tr.hidden = v && tr.dataset.s.indexOf(v) === -1;
        });
      });
    }).catch(ctx.fail);
  }

  function viewEvent(id) {
    loading();
    Promise.all([
      id ? ctx.sb.from("events").select("*").eq("id", id).maybeSingle() : Promise.resolve({ data: null }),
      id ? ctx.sb.from("event_lines").select("*").eq("event_id", id).eq("active", true).order("position") : Promise.resolve({ data: [] }),
      id ? ctx.sb.from("v_event_pl").select("*").eq("event_id", id).maybeSingle() : Promise.resolve({ data: null }),
      ctx.sb.from("clients").select("id,name").order("name"),
      id ? ctx.sb.from("invoices").select("*").eq("event_id", id).order("issued_at") : Promise.resolve({ data: [] }),
      id ? ctx.sb.from("payments").select("*").eq("event_id", id).order("paid_at") : Promise.resolve({ data: [] }),
      id ? ctx.sb.from("v_event_lpo_cover").select("*").eq("event_id", id).maybeSingle() : Promise.resolve({ data: null })
    ]).then(function (r) {
      var ev = r[0].data, lines = r[1].data || [], pl = r[2].data, clients = r[3].data || [],
        invs = r[4].data || [], pays = r[5].data || [], lpo = r[6].data;

      var h = '<div class="pagehead"><a class="linkbtn" href="#/events">&larr; Events</a>' +
        "<h1>" + esc(ev ? ev.title : "New event") + "</h1></div>";

      h += '<div class="panel"><form id="evForm" class="grid2">' +
        '<label class="field">Event name<input id="fTitle" value="' + esc(ev ? ev.title : "") + '" required></label>' +
        '<label class="field">Client<select id="fClient"><option value="">—</option>' +
        clients.map(function (c) {
          return '<option value="' + esc(c.id) + '"' + (ev && ev.client_id === c.id ? " selected" : "") + ">" + esc(c.name) + "</option>";
        }).join("") + "</select></label>" +
        '<label class="field">Venue<input id="fVenue" value="' + esc(ev && ev.venue || "") + '"></label>' +
        '<label class="field">Date<input type="date" id="fDate" value="' + esc(ev && ev.event_date || "") + '"></label>' +
        '<label class="field">Status<select id="fStatus">' +
        STATUS.map(function (s) { return '<option' + (ev && ev.status === s ? " selected" : "") + ">" + s + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="field">Payment terms<input id="fTerms" value="' + esc(ev && ev.payment_terms || "") + '"></label>' +
        '<label class="field span2">Notes<textarea id="fNotes" rows="2">' + esc(ev && ev.notes || "") + "</textarea></label>" +
        '<div class="actions span2"><button class="btn primary" type="submit">Save</button></div></form></div>';

      if (pl) {
        h += '<div class="fin-tiles">' +
          tile("Sale", money0(pl.sale)) + tile("Cost", money0(pl.cost)) +
          tile("Profit", money0(pl.profit), "good") + tile("Margin", pct(pl.margin_pct)) +
          tile("Received", money0(pl.received)) +
          tile("Outstanding", money0(pl.outstanding), Number(pl.outstanding) > 0 ? "warn" : "") +
          tile("Owed to suppliers", money0(pl.owed_to_suppliers)) +
          (Number(pl.commission) ? tile("Commission", money0(pl.commission)) : "") +
          "</div>";
      }

      if (lpo && lpo.lpo_numbers) {
        h += '<div class="panel"><h2>Purchase orders</h2><p class="muted small">' +
          esc(lpo.lpo_numbers) + " &middot; covering AED " + money(lpo.lpo_covered) + "</p></div>";
      }

      if (id) {
        h += '<div class="panel"><h2>Lines</h2><div class="fin-scroll"><table class="fin" id="lineTable"><thead><tr>' +
          "<th>Item</th><th>Supplier</th>" +
          '<th class="r">Qty</th><th class="r">Unit cost</th><th class="r">Unit price</th>' +
          '<th class="r">Cost</th><th class="r">Sale</th><th class="r">Profit</th><th></th>' +
          "</tr></thead><tbody>" +
          lines.map(lineRow).join("") +
          "</tbody></table></div>" +
          '<div class="actions"><button class="btn small" type="button" id="addLine">Add line</button>' +
          '<button class="btn primary small" type="button" id="saveLines">Save lines</button></div></div>';

        h += '<div class="panel"><h2>Invoices</h2>' +
          (invs.length ? '<div class="fin-scroll"><table class="fin"><thead><tr><th>Number</th><th>Issued</th><th>Due</th>' +
            '<th class="r">Amount</th><th>Status</th><th>Paid</th></tr></thead><tbody>' +
            invs.map(function (i) {
              return "<tr><td><b>" + esc(i.number) + "</b></td><td>" + dmy(i.issued_at) + "</td><td>" + dmy(i.due_at) + "</td>" +
                '<td class="r">' + money(Number(i.amount) + Number(i.vat || 0)) + "</td>" +
                '<td><span class="pill ' + (i.status === "paid" ? "live" : "new") + '">' + esc(i.status) + "</span></td>" +
                "<td>" + (i.paid_at ? dmy(i.paid_at) + " · " + money(i.paid_amount) : "—") + "</td></tr>";
            }).join("") + "</tbody></table></div>"
            : '<p class="muted">No invoices raised yet.</p>') +
          '<div class="actions"><a class="btn small" href="#/invoices">Go to invoices</a></div></div>';

        if (pays.length) {
          h += '<div class="panel"><h2>Payments</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
            "<th>Direction</th><th>Party</th><th>Date</th><th>Reference</th>" +
            '<th class="r">Amount</th></tr></thead><tbody>' +
            pays.map(function (p) {
              return "<tr><td>" + (p.direction === "in" ? "In" : "Out") + "</td><td>" + esc(p.party || "—") + "</td>" +
                "<td>" + dmy(p.paid_at) + "</td><td>" + esc(p.reference || "—") + "</td>" +
                '<td class="r">' + money(p.amount) + "</td></tr>";
            }).join("") + "</tbody></table></div></div>";
        }
      } else {
        h += '<div class="panel"><p class="muted">Save the event first, then add its lines.</p></div>';
      }

      setHTML(h);

      document.getElementById("evForm").addEventListener("submit", function (e) {
        e.preventDefault();
        var body = {
          title: document.getElementById("fTitle").value.trim(),
          client_id: document.getElementById("fClient").value || null,
          venue: document.getElementById("fVenue").value.trim() || null,
          event_date: document.getElementById("fDate").value || null,
          status: document.getElementById("fStatus").value,
          payment_terms: document.getElementById("fTerms").value.trim() || null,
          notes: document.getElementById("fNotes").value.trim() || null,
          updated_at: new Date().toISOString()
        };
        var p = id
          ? ctx.sb.from("events").update(body).eq("id", id).select().maybeSingle()
          : ctx.sb.from("events").insert(Object.assign(body, { owner_email: me.email })).select().maybeSingle();
        p.then(function (r2) {
          if (r2.error) throw r2.error;
          ctx.toast("Saved");
          if (!id) location.hash = "#/events/" + r2.data.id; else viewEvent(id);
        }).catch(ctx.fail);
      });

      if (!id) return;
      document.getElementById("addLine").addEventListener("click", function () {
        var tb = document.querySelector("#lineTable tbody");
        tb.insertAdjacentHTML("beforeend", lineRow({ id: "", item: "", supplier: "", qty: 1, unit_cost: "", unit_price: "" }));
        recalc();
      });
      document.getElementById("lineTable").addEventListener("input", recalc);
      document.getElementById("lineTable").addEventListener("click", function (e) {
        var b = e.target.closest("[data-del]"); if (!b) return;
        b.closest("tr").remove(); recalc();
      });
      document.getElementById("saveLines").addEventListener("click", function () { saveLines(id); });
      recalc();
    }).catch(ctx.fail);
  }

  function lineRow(l) {
    var cost = (Number(l.qty || 0) * Number(l.unit_cost || 0)) || 0;
    var sale = (Number(l.qty || 0) * Number(l.unit_price || 0)) || 0;
    return '<tr data-id="' + esc(l.id || "") + '">' +
      '<td><input class="ln" data-f="item" value="' + esc(l.item || "") + '"></td>' +
      '<td><input class="ln" data-f="supplier" value="' + esc(l.supplier || "") + '"></td>' +
      '<td class="r"><input class="ln num" data-f="qty" type="number" step="any" value="' + esc(l.qty == null ? 1 : l.qty) + '"></td>' +
      '<td class="r"><input class="ln num" data-f="unit_cost" type="number" step="any" value="' + esc(l.unit_cost == null ? "" : l.unit_cost) + '"></td>' +
      '<td class="r"><input class="ln num" data-f="unit_price" type="number" step="any" value="' + esc(l.unit_price == null ? "" : l.unit_price) + '"></td>' +
      '<td class="r c-cost">' + money(cost) + '</td><td class="r c-sale">' + money(sale) + '</td>' +
      '<td class="r c-profit">' + money(sale - cost) + "</td>" +
      '<td><button class="linkbtn small" type="button" data-del title="Remove">&times;</button></td></tr>';
  }

  function recalc() {
    var tc = 0, ts = 0;
    Array.prototype.forEach.call(document.querySelectorAll("#lineTable tbody tr"), function (tr) {
      var g = function (f) { var i = tr.querySelector('[data-f="' + f + '"]'); return i ? Number(i.value || 0) : 0; };
      var c = g("qty") * g("unit_cost"), s = g("qty") * g("unit_price");
      tr.querySelector(".c-cost").textContent = money(c);
      tr.querySelector(".c-sale").textContent = money(s);
      tr.querySelector(".c-profit").textContent = money(s - c);
      tc += c; ts += s;
    });
    var foot = document.getElementById("lineFoot");
    var html = '<div id="lineFoot" class="budget-sum">Cost <b>' + money(tc) + "</b> &nbsp; Sale <b>" + money(ts) +
      "</b> &nbsp; Profit <b>" + money(ts - tc) + "</b> &nbsp; Margin <b>" + (ts ? pct(100 * (ts - tc) / ts) : "—") + "</b></div>";
    if (foot) foot.outerHTML = html;
    else { var t = document.getElementById("lineTable"); if (t) t.insertAdjacentHTML("afterend", html); }
  }

  function saveLines(eventId) {
    var rows = Array.prototype.map.call(document.querySelectorAll("#lineTable tbody tr"), function (tr, i) {
      var g = function (f) { var x = tr.querySelector('[data-f="' + f + '"]'); return x ? x.value.trim() : ""; };
      return {
        id: tr.dataset.id || null, event_id: eventId, position: i,
        item: g("item") || null, supplier: g("supplier") || null,
        qty: g("qty") === "" ? 1 : Number(g("qty")),
        unit_cost: g("unit_cost") === "" ? null : Number(g("unit_cost")),
        unit_price: g("unit_price") === "" ? null : Number(g("unit_price")),
        updated_at: new Date().toISOString()
      };
    });
    var keep = rows.filter(function (r) { return r.id; }).map(function (r) { return r.id; });
    var updates = rows.filter(function (r) { return r.id; });
    var inserts = rows.filter(function (r) { return !r.id; }).map(function (r) { delete r.id; return r; });

    // anything the user removed is switched off rather than deleted, so the history stays
    ctx.sb.from("event_lines").select("id").eq("event_id", eventId).eq("active", true)
      .then(function (r) {
        if (r.error) throw r.error;
        var gone = (r.data || []).map(function (x) { return x.id; })
          .filter(function (x) { return keep.indexOf(x) === -1; });
        var jobs = [];
        if (gone.length) jobs.push(ctx.sb.from("event_lines").update({ active: false }).in("id", gone));
        updates.forEach(function (u) { jobs.push(ctx.sb.from("event_lines").update(u).eq("id", u.id)); });
        if (inserts.length) jobs.push(ctx.sb.from("event_lines").insert(inserts));
        return Promise.all(jobs);
      })
      .then(function () { ctx.toast("Lines saved"); viewEvent(eventId); })
      .catch(ctx.fail);
  }

  // ================= CLIENT INVOICES =================
  function viewInvoices() {
    loading();
    Promise.all([
      ctx.sb.from("v_invoice_status").select("*"),
      ctx.sb.from("invoices").select("id,number").order("issued_at", { ascending: false })
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var rows = r[0].data || [];
      var byNum = {}; (r[1].data || []).forEach(function (x) { byNum[x.number] = x.id; });
      var total = rows.reduce(function (a, b) { return a + Number(b.outstanding || 0); }, 0);
      var over = rows.filter(function (x) { return x.days_overdue > 0; })
        .reduce(function (a, b) { return a + Number(b.outstanding || 0); }, 0);

      var h = '<div class="pagehead"><h1>Client invoices</h1></div>' +
        '<div class="fin-tiles">' + tile("Outstanding", money0(total), total ? "warn" : "") +
        tile("Overdue", money0(over), over ? "warn" : "") + "</div>" +
        '<div class="panel"><div class="fin-scroll"><table class="fin"><thead><tr>' +
        "<th>Invoice</th><th>Client</th><th>Event</th><th>Issued</th><th>Due</th>" +
        '<th class="r">Total</th><th class="r">Outstanding</th><th>Status</th>' +
        (isFinance() ? "<th>Mark paid</th>" : "<th>Paid</th>") +
        "</tr></thead><tbody>" +
        (rows.length ? rows.map(function (i) {
          var id = byNum[i.number];
          return '<tr data-inv="' + esc(id || "") + '"><td><b>' + esc(i.number) + "</b></td>" +
            "<td>" + esc(i.client || "—") + "</td><td>" + esc(i.event || "—") + "</td>" +
            "<td>" + dmy(i.issued_at) + "</td><td>" + dmy(i.due_at) +
            (i.days_overdue ? ' <span class="pill new">' + i.days_overdue + "d late</span>" : "") + "</td>" +
            '<td class="r">' + money(i.total) + '</td>' +
            '<td class="r' + (Number(i.outstanding) > 0 ? " warn" : "") + '">' + money(i.outstanding) + "</td>" +
            '<td><span class="pill ' + (i.status === "paid" ? "live" : "new") + '">' + esc(i.status) + "</span></td>" +
            "<td>" + (i.status === "paid"
              ? dmy(i.paid_at) + '<br><span class="muted small">' + esc(i.confirmed_by || "") + "</span>"
              : (isFinance() ? '<button class="btn sm" type="button" data-pay="' + esc(id || "") + '">Mark paid</button>' : "—")) +
            "</td></tr>";
        }).join("") : '<tr><td colspan="9" class="muted center">Nothing outstanding.</td></tr>') +
        "</tbody></table></div></div>";

      if (!isFinance()) {
        h += '<p class="muted small center">Only the owner or accounts can mark an invoice paid. You\'ll see it update here once they do.</p>';
      }
      setHTML(h);

      Array.prototype.forEach.call(document.querySelectorAll("[data-pay]"), function (b) {
        b.addEventListener("click", function () { markPaid(b.dataset.pay); });
      });
    }).catch(ctx.fail);
  }

  function markPaid(id) {
    if (!id) return;
    var amt = prompt("Amount received (AED)?");
    if (amt === null) return;
    var n = Number(String(amt).replace(/[^0-9.]/g, ""));
    if (!n) { ctx.toast("Enter the amount received", true); return; }
    var ref = prompt("Bank reference (optional)") || null;
    var today = new Date().toISOString().slice(0, 10);
    ctx.sb.from("invoices").select("amount,vat,event_id,client_id").eq("id", id).maybeSingle()
      .then(function (r) {
        if (r.error) throw r.error;
        var due = Number(r.data.amount) + Number(r.data.vat || 0);
        var status = n + 0.005 >= due ? "paid" : "part_paid";
        return ctx.sb.from("invoices").update({
          paid_at: today, paid_amount: n, status: status, bank_ref: ref, updated_at: new Date().toISOString()
        }).eq("id", id).then(function (u) {
          if (u.error) throw u.error;
          // mirror it into payments so the P&L "received" agrees
          return ctx.sb.from("payments").insert({
            event_id: r.data.event_id, direction: "in", amount: n, paid_at: today, reference: ref, method: "bank"
          });
        });
      })
      .then(function () { ctx.toast("Marked paid"); viewInvoices(); })
      .catch(ctx.fail);
  }

  // ================= SUPPLIER BILLS =================
  function viewBills() {
    loading();
    Promise.all([
      ctx.sb.from("supplier_invoices").select("*").order("submitted_at", { ascending: false }),
      ctx.sb.from("events").select("id,title").order("event_date", { ascending: false })
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var rows = r[0].data || [], evs = r[1].data || [];
      var evName = {}; evs.forEach(function (e) { evName[e.id] = e.title; });
      var owed = rows.filter(function (b) { return b.status !== "paid" && b.status !== "rejected"; })
        .reduce(function (a, b) { return a + Number(b.amount || 0) + Number(b.vat || 0) - Number(b.paid_amount || 0); }, 0);

      var h = '<div class="pagehead"><h1>Supplier bills</h1>' +
        '<div class="toolbar"><button class="btn primary small" type="button" id="newBill">Add bill</button></div></div>' +
        '<div class="fin-tiles">' + tile("Owed to suppliers", money0(owed), owed ? "warn" : "") + "</div>" +
        '<div class="panel"><div class="fin-scroll"><table class="fin"><thead><tr>' +
        "<th>Supplier</th><th>Number</th><th>Event</th><th>Invoice date</th><th>Due</th>" +
        '<th class="r">Total</th><th>Status</th>' + (isFinance() ? "<th>Action</th>" : "") +
        "</tr></thead><tbody>" +
        (rows.length ? rows.map(function (b) {
          return "<tr><td><b>" + esc(b.supplier) + "</b></td><td>" + esc(b.number || "—") + "</td>" +
            "<td>" + esc(evName[b.event_id] || "—") + "</td><td>" + dmy(b.invoice_date) + "</td><td>" + dmy(b.due_at) + "</td>" +
            '<td class="r">' + money(Number(b.amount) + Number(b.vat || 0)) + "</td>" +
            '<td><span class="pill ' + (b.status === "paid" ? "live" : "new") + '">' + esc(b.status) + "</span></td>" +
            (isFinance() ? "<td>" + (b.status === "paid" ? dmy(b.paid_at) :
              '<button class="btn sm" type="button" data-bill="' + esc(b.id) + '">' +
              (b.status === "submitted" ? "Approve" : "Mark paid") + "</button>") + "</td>" : "") +
            "</tr>";
        }).join("") : '<tr><td colspan="8" class="muted center">No supplier bills yet.</td></tr>') +
        "</tbody></table></div></div>" +
        '<div class="panel" id="billForm" hidden><h2>Add a supplier bill</h2><form class="grid2" id="bf">' +
        '<label class="field">Supplier<input id="bSup" required></label>' +
        '<label class="field">Invoice number<input id="bNum"></label>' +
        '<label class="field">Event<select id="bEv"><option value="">—</option>' +
        evs.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.title) + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="field">Amount (AED)<input id="bAmt" type="number" step="any" required></label>' +
        '<label class="field">VAT<input id="bVat" type="number" step="any" value="0"></label>' +
        '<label class="field">Invoice date<input id="bDate" type="date"></label>' +
        '<label class="field">Due date<input id="bDue" type="date"></label>' +
        '<label class="field span2">Notes<input id="bNotes"></label>' +
        '<div class="actions span2"><button class="btn primary" type="submit">Submit bill</button>' +
        '<button class="btn" type="button" id="bCancel">Cancel</button></div></form></div>';
      setHTML(h);

      document.getElementById("newBill").addEventListener("click", function () {
        document.getElementById("billForm").hidden = false;
        document.getElementById("bSup").focus();
      });
      document.getElementById("bCancel").addEventListener("click", function () {
        document.getElementById("billForm").hidden = true;
      });
      document.getElementById("bf").addEventListener("submit", function (e) {
        e.preventDefault();
        ctx.sb.from("supplier_invoices").insert({
          supplier: document.getElementById("bSup").value.trim(),
          number: document.getElementById("bNum").value.trim() || null,
          event_id: document.getElementById("bEv").value || null,
          amount: Number(document.getElementById("bAmt").value),
          vat: Number(document.getElementById("bVat").value || 0),
          invoice_date: document.getElementById("bDate").value || null,
          due_at: document.getElementById("bDue").value || null,
          notes: document.getElementById("bNotes").value.trim() || null,
          submitted_by: me.email
        }).then(function (r2) {
          if (r2.error) throw r2.error;
          ctx.toast("Bill submitted"); viewBills();
        }).catch(ctx.fail);
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-bill]"), function (b) {
        b.addEventListener("click", function () { advanceBill(b.dataset.bill, b.textContent.trim()); });
      });
    }).catch(ctx.fail);
  }

  function advanceBill(id, action) {
    var today = new Date().toISOString().slice(0, 10);
    if (action === "Approve") {
      ctx.sb.from("supplier_invoices").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", id)
        .then(function (r) { if (r.error) throw r.error; ctx.toast("Approved"); viewBills(); }).catch(ctx.fail);
      return;
    }
    ctx.sb.from("supplier_invoices").select("amount,vat,event_id,supplier").eq("id", id).maybeSingle()
      .then(function (r) {
        if (r.error) throw r.error;
        var total = Number(r.data.amount) + Number(r.data.vat || 0);
        return ctx.sb.from("supplier_invoices").update({
          status: "paid", paid_at: today, paid_amount: total, updated_at: new Date().toISOString()
        }).eq("id", id).then(function (u) {
          if (u.error) throw u.error;
          return ctx.sb.from("payments").insert({
            event_id: r.data.event_id, direction: "out", party: r.data.supplier,
            amount: total, paid_at: today, method: "bank"
          });
        });
      })
      .then(function () { ctx.toast("Marked paid"); viewBills(); })
      .catch(ctx.fail);
  }

  // ================= CASH FLOW =================
  function viewCashflow() {
    loading();
    Promise.all([
      ctx.sb.from("v_cashflow").select("*").order("due_date"),
      ctx.sb.from("v_cashflow_weekly").select("*")
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var rows = r[0].data || [], wk = r[1].data || [];
      var inTot = rows.filter(function (x) { return x.direction === "in"; }).reduce(function (a, b) { return a + Number(b.amount || 0); }, 0);
      var outTot = rows.filter(function (x) { return x.direction === "out"; }).reduce(function (a, b) { return a + Number(b.amount || 0); }, 0);

      var h = '<div class="pagehead"><h1>Cash flow</h1></div>' +
        '<div class="fin-tiles">' + tile("Due in", money0(inTot), "good") +
        tile("Due out", money0(outTot)) +
        tile("Net", money0(inTot - outTot), inTot - outTot < 0 ? "warn" : "") + "</div>";

      h += '<div class="panel"><h2>By week</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
        '<th>Week beginning</th><th class="r">In</th><th class="r">Out</th><th class="r">Net</th><th class="r">Running</th>' +
        "</tr></thead><tbody>" +
        (wk.length ? wk.map(function (w) {
          return "<tr><td>" + dmy(w.week) + '</td><td class="r">' + money(w.money_in) + "</td>" +
            '<td class="r">' + money(w.money_out) + "</td>" +
            '<td class="r' + (Number(w.net) < 0 ? " warn" : "") + '">' + money(w.net) + "</td>" +
            '<td class="r' + (Number(w.running_position) < 0 ? " warn" : "") + '"><b>' + money(w.running_position) + "</b></td></tr>";
        }).join("") : '<tr><td colspan="5" class="muted center">Nothing scheduled.</td></tr>') +
        "</tbody></table></div></div>";

      h += '<div class="panel"><h2>Every movement</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
        "<th>Due</th><th>In / out</th><th>Type</th><th>Reference</th><th>Who</th><th>Event</th>" +
        '<th class="r">Amount</th><th>Status</th></tr></thead><tbody>' +
        (rows.length ? rows.map(function (x) {
          var late = x.due_date && new Date(x.due_date) < new Date() && x.direction === "in";
          return "<tr><td>" + dmy(x.due_date) + (late ? ' <span class="pill new">late</span>' : "") + "</td>" +
            "<td>" + (x.direction === "in" ? "In" : "Out") + "</td><td>" + esc(x.kind) + "</td>" +
            "<td>" + esc(x.reference || "—") + "</td><td>" + esc(x.party || "—") + "</td>" +
            "<td>" + esc(x.event || "—") + "</td>" +
            '<td class="r' + (x.direction === "out" ? " out" : "") + '">' + money(x.amount) + "</td>" +
            "<td>" + esc(x.status || "—") + "</td></tr>";
        }).join("") : '<tr><td colspan="8" class="muted center">Nothing scheduled.</td></tr>') +
        "</tbody></table></div></div>";
      setHTML(h);
    }).catch(ctx.fail);
  }

  // ================= TEAM =================
  function viewTeam() {
    if (!isFinance()) { setHTML('<div class="panel"><p class="muted center">Only the owner or accounts can see the team settings.</p></div>'); return; }
    loading();
    Promise.all([
      ctx.sb.from("app_users").select("*").order("role"),
      ctx.sb.from("company_settings").select("*").eq("id", 1).maybeSingle(),
      ctx.sb.from("v_commission_due").select("*"),
      ctx.sb.from("clients").select("id,name,account_manager,sourced_by,payment_terms_days").order("name")
    ]).then(function (r) {
      if (r[0].error) throw r[0].error;
      var users = r[0].data || [], s = r[1].data || {}, due = r[2].data || [], clients = r[3].data || [];

      var h = '<div class="pagehead"><h1>Team &amp; settings</h1></div>';

      h += '<div class="panel"><h2>Commission &amp; deadlines</h2><form class="grid2" id="setForm">' +
        '<label class="field">Their own client (%)<input id="sOwn" type="number" step="any" value="' + esc(s.commission_own_client_pct == null ? 50 : s.commission_own_client_pct) + '"></label>' +
        '<label class="field">Company client (%)<input id="sHouse" type="number" step="any" value="' + esc(s.commission_house_client_pct == null ? 25 : s.commission_house_client_pct) + '"></label>' +
        '<label class="field">P&amp;L deadline (days before month end)<input id="sDead" type="number" value="' + esc(s.pl_deadline_days_before_month_end == null ? 4 : s.pl_deadline_days_before_month_end) + '"></label>' +
        '<label class="field">Commission paid (days after month end)<input id="sComm" type="number" value="' + esc(s.commission_pay_days_after_month_end == null ? 30 : s.commission_pay_days_after_month_end) + '"></label>' +
        '<label class="field">Default supplier terms (days)<input id="sSup" type="number" value="' + esc(s.default_supplier_terms_days == null ? 30 : s.default_supplier_terms_days) + '"></label>' +
        '<label class="field">Default VAT rate (%)<input id="sVat" type="number" step="any" value="' + esc(s.default_vat_rate == null ? 0 : s.default_vat_rate) + '"></label>' +
        '<div class="actions span2"><button class="btn primary" type="submit">Save settings</button></div></form></div>';

      h += '<div class="panel"><h2>People</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
        "<th>Email</th><th>Name</th><th>Role</th><th>Engagement</th>" +
        '<th class="r">Override %</th><th></th></tr></thead><tbody>' +
        users.map(function (u) {
          return '<tr data-u="' + esc(u.email) + '"><td>' + esc(u.email) + "</td>" +
            '<td><input class="uf" data-f="full_name" value="' + esc(u.full_name || "") + '"></td>' +
            '<td><select class="uf" data-f="role">' +
            ["owner", "accounts", "manager"].map(function (x) {
              return "<option" + (u.role === x ? " selected" : "") + ">" + x + "</option>";
            }).join("") + "</select></td>" +
            '<td><select class="uf" data-f="engagement">' +
            ["owner", "employee", "freelance"].map(function (x) {
              return "<option" + (u.engagement === x ? " selected" : "") + ">" + x + "</option>";
            }).join("") + "</select></td>" +
            '<td class="r"><input class="uf num" data-f="commission_pct" type="number" step="any" value="' + esc(u.commission_pct == null ? "" : u.commission_pct) + '"></td>' +
            '<td><button class="btn sm" type="button" data-save="' + esc(u.email) + '">Save</button></td></tr>';
        }).join("") + "</tbody></table></div>" +
        '<form class="grid2" id="addUser"><label class="field">Add someone — email<input id="nuEmail" type="email" required></label>' +
        '<label class="field">Role<select id="nuRole"><option>manager</option><option>accounts</option><option>owner</option></select></label>' +
        '<div class="actions span2"><button class="btn" type="submit">Add</button></div></form></div>';

      h += '<div class="panel"><h2>Clients</h2><p class="muted small">Whoever is set as "brought in by" earns the higher rate on that client\'s work.</p>' +
        '<div class="fin-scroll"><table class="fin"><thead><tr><th>Client</th><th>Account manager</th><th>Brought in by</th>' +
        '<th class="r">Terms (days)</th><th></th></tr></thead><tbody>' +
        clients.map(function (c) {
          var opts = function (sel) {
            return '<option value="">—</option>' + users.map(function (u) {
              return '<option value="' + esc(u.email) + '"' + (sel === u.email ? " selected" : "") + ">" + esc(u.email) + "</option>";
            }).join("");
          };
          return '<tr data-c="' + esc(c.id) + '"><td><b>' + esc(c.name) + "</b></td>" +
            '<td><select class="cf" data-f="account_manager">' + opts(c.account_manager) + "</select></td>" +
            '<td><select class="cf" data-f="sourced_by">' + opts(c.sourced_by) + "</select></td>" +
            '<td class="r"><input class="cf num" data-f="payment_terms_days" type="number" value="' + esc(c.payment_terms_days == null ? 30 : c.payment_terms_days) + '"></td>' +
            '<td><button class="btn sm" type="button" data-csave="' + esc(c.id) + '">Save</button></td></tr>';
        }).join("") + "</tbody></table></div></div>";

      if (due.length) {
        h += '<div class="panel"><h2>Commission owed</h2><div class="fin-scroll"><table class="fin"><thead><tr>' +
          "<th>Person</th><th>Month</th>" +
          '<th class="r">Company profit</th><th class="r">Earned</th><th class="r">Paid</th><th class="r">Still to pay</th>' +
          "</tr></thead><tbody>" +
          due.map(function (d) {
            return "<tr><td>" + esc(d.account_manager) + "</td><td>" + esc(monthLabel(d.month)) + "</td>" +
              '<td class="r">' + money(d.company_profit) + '</td><td class="r">' + money(d.commission_earned) + "</td>" +
              '<td class="r">' + money(d.commission_paid) + '</td><td class="r"><b>' + money(d.still_to_pay) + "</b></td></tr>";
          }).join("") + "</tbody></table></div></div>";
      }

      setHTML(h);

      document.getElementById("setForm").addEventListener("submit", function (e) {
        e.preventDefault();
        ctx.sb.from("company_settings").update({
          commission_own_client_pct: Number(document.getElementById("sOwn").value || 0),
          commission_house_client_pct: Number(document.getElementById("sHouse").value || 0),
          pl_deadline_days_before_month_end: Number(document.getElementById("sDead").value || 4),
          commission_pay_days_after_month_end: Number(document.getElementById("sComm").value || 30),
          default_supplier_terms_days: Number(document.getElementById("sSup").value || 30),
          default_vat_rate: Number(document.getElementById("sVat").value || 0),
          updated_at: new Date().toISOString()
        }).eq("id", 1).then(function (r2) {
          if (r2.error) throw r2.error; ctx.toast("Settings saved");
        }).catch(ctx.fail);
      });

      Array.prototype.forEach.call(document.querySelectorAll("[data-save]"), function (b) {
        b.addEventListener("click", function () {
          var tr = b.closest("tr"), body = {};
          Array.prototype.forEach.call(tr.querySelectorAll(".uf"), function (i) {
            var v = i.value.trim();
            body[i.dataset.f] = i.dataset.f === "commission_pct" ? (v === "" ? null : Number(v)) : (v || null);
          });
          ctx.sb.from("app_users").update(body).eq("email", b.dataset.save)
            .then(function (r2) { if (r2.error) throw r2.error; ctx.toast("Saved"); }).catch(ctx.fail);
        });
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-csave]"), function (b) {
        b.addEventListener("click", function () {
          var tr = b.closest("tr"), body = {};
          Array.prototype.forEach.call(tr.querySelectorAll(".cf"), function (i) {
            var v = i.value.trim();
            body[i.dataset.f] = i.dataset.f === "payment_terms_days" ? Number(v || 30) : (v || null);
          });
          body.updated_at = new Date().toISOString();
          ctx.sb.from("clients").update(body).eq("id", b.dataset.csave)
            .then(function (r2) { if (r2.error) throw r2.error; ctx.toast("Saved"); }).catch(ctx.fail);
        });
      });
      document.getElementById("addUser").addEventListener("submit", function (e) {
        e.preventDefault();
        ctx.sb.from("app_users").insert({
          email: document.getElementById("nuEmail").value.trim().toLowerCase(),
          role: document.getElementById("nuRole").value
        }).then(function (r2) {
          if (r2.error) throw r2.error; ctx.toast("Added"); viewTeam();
        }).catch(ctx.fail);
      });
    }).catch(ctx.fail);
  }

  // ---------- shared ----------
  function wireRows() {
    Array.prototype.forEach.call(document.querySelectorAll("tr.click"), function (tr) {
      tr.addEventListener("click", function (e) {
        if (e.target.closest("button,a,input,select")) return;
        location.hash = tr.dataset.go;
      });
    });
  }

  function csv(filename, head, rows) {
    var q = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    var body = [head.map(q).join(",")].concat(rows.map(function (r) { return r.map(q).join(","); })).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + body], { type: "text/csv;charset=utf-8" }));
    a.download = filename; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  return {
    handles: handles,
    init: function (c) { ctx = c; return whoAmI(); },
    route: route,
    role: function () { return me.role; }
  };
})();
