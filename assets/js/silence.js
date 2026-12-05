/* Silence timers + statutory deadline chips + default clocks — DearDougCollins.com.
   Every chip anchors to a date in the underlying document or SEND-LOG;
   the counts are computed in the reader's browser (America/New_York
   calendar days) so a ticking silence never needs a rebuild.
   .silence[data-since]            -> "Unanswered for N days — since <date>"
   .silence[data-since][data-answered] -> "Answered after N days — <date>"
   .deadline[data-due]            -> "N days left — due <date>" / past-due
   .defaultclock[data-since]      -> "IN DEFAULT for N days — the records
      deadline was <date>" (ticks UP from a blown records deadline;
      zero-grace rule, Oct 28, 2026). Optional [data-cured] freezes it:
      "Cured after N days — full production received <date>". */
(function () {
  function nyToday() {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric"
    }).formatToParts(new Date());
    var y, m, d;
    parts.forEach(function (p) {
      if (p.type === "year") y = +p.value;
      if (p.type === "month") m = +p.value;
      if (p.type === "day") d = +p.value;
    });
    return Date.UTC(y, m - 1, d);
  }
  function parse(iso) {
    var p = iso.split("-");
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }
  function fmt(iso) {
    var p = iso.split("-");
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return dt.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  }
  var today = nyToday();
  var DAY = 86400000;
  document.querySelectorAll(".silence[data-since]").forEach(function (el) {
    var since = el.getAttribute("data-since");
    var label = el.getAttribute("data-label") || "Unanswered";
    if (el.hasAttribute("data-answered")) {
      var ans = el.getAttribute("data-answered");
      var waited = Math.round((parse(ans) - parse(since)) / DAY);
      el.textContent = "✓ Answered after " + waited + (waited === 1 ? " day" : " days") + " — " + fmt(ans);
      el.classList.add("answered");
    } else {
      var n = Math.round((today - parse(since)) / DAY);
      if (n < 0) n = 0;
      el.textContent = "⏱ " + label + " for " + n + (n === 1 ? " day" : " days") + " — since " + fmt(since);
    }
  });
  document.querySelectorAll(".defaultclock[data-since]").forEach(function (el) {
    var since = el.getAttribute("data-since");
    if (el.hasAttribute("data-cured")) {
      var cured = el.getAttribute("data-cured");
      var late = Math.round((parse(cured) - parse(since)) / DAY);
      el.textContent = "✓ Cured after " + late + (late === 1 ? " day" : " days") + " in default — full production received " + fmt(cured);
      el.classList.add("cured");
    } else {
      var n = Math.round((today - parse(since)) / DAY);
      if (n < 0) n = 0;
      el.textContent = "⚠ IN DEFAULT for " + n + (n === 1 ? " day" : " days") + " — the records deadline was " + fmt(since);
    }
  });
  document.querySelectorAll(".deadline[data-due]").forEach(function (el) {
    var due = el.getAttribute("data-due");
    var label = el.getAttribute("data-label") || "Deadline";
    var left = Math.round((parse(due) - today) / DAY);
    if (left > 0) {
      el.textContent = "⏳ " + left + (left === 1 ? " day" : " days") + " left — " + label + " " + fmt(due);
    } else if (left === 0) {
      el.textContent = "⏳ Due today — " + label + " " + fmt(due);
    } else {
      el.textContent = "⚠ " + (-left) + ((-left) === 1 ? " day" : " days") + " PAST — " + label + " was " + fmt(due);
      el.classList.add("overdue");
    }
  });
})();
