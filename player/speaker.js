/* Speaker view: shows Brett's private script for the section on screen, synced with the presentation window.
   Open it from the "Speaker view" button in the player. Works only from Brett's own computer (Live Preview),
   because the script lives in courses/<course>/instructor/, which is never published. */
(function () {
  "use strict";

  var md = window.UCMarkdown.md, inlineMd = window.UCMarkdown.inlineMd;
  var S = { m: null, content: null, script: null, parts: [], index: 0, step: null, connected: false, channel: null,
            timerStart: null, timerElapsed: 0, timerId: null };
  var $ = function (id) { return document.getElementById(id); };

  function isLocal() { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname); }

  function fetchJson(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }

  function status(msg) { $("sp-status").textContent = msg; }

  function fail(msg) {
    $("sp-title").textContent = "Speaker view unavailable";
    $("sp-module").textContent = "";
    $("sp-script").innerHTML = "";
    var p = document.createElement("p"); p.className = "error"; p.setAttribute("role", "alert"); p.textContent = msg;
    $("sp-script").appendChild(p);
    $("sp-prev").disabled = true; $("sp-next-btn").disabled = true;
  }

  function init() {
    var m = new URLSearchParams(window.location.search).get("m") || "";
    if (!/^[a-z0-9-]+\/[A-Za-z0-9_-]+$/.test(m)) { fail("No module selected. Open the speaker view from the player's Speaker view button."); return; }
    if (!isLocal()) { fail("The speaker view only works from your own copy of the private repo, opened through VS Code Live Preview. Your script is never on the public site."); return; }
    S.m = m;
    var parts = m.split("/");
    var content = fetchJson("../" + parts[0] + "/" + parts[1] + "/content.json")
      .catch(function () { return fetchJson("../courses/" + parts[0] + "/modules/" + parts[1] + "/content.json"); });
    var script = fetchJson("../courses/" + parts[0] + "/instructor/" + parts[1] + "/script.json");
    Promise.all([content, script]).then(function (res) {
      S.content = res[0]; S.script = res[1];
      build();
      connect();
    }).catch(function () {
      fail("Couldn't load this module's script. Check that courses/" + parts[0] + "/instructor/" + parts[1] + "/script.json exists in your copy of the repo.");
    });
  }

  function build() {
    var c = S.content, mod = c.module || {}, course = c.course || {};
    S.parts = [{ id: "overview", title: "Overview" }];
    (c.sections || []).forEach(function (s, i) { S.parts.push({ id: s.id || ("sec-" + (i + 1)), title: s.title || ("Section " + (i + 1)), section: s }); });
    S.parts.push({ id: "wrap-up", title: "Wrap-up" });
    $("sp-module").textContent = [course.code, course.title].filter(Boolean).join(" · ");
    $("sp-title").textContent = mod.title || "Module";
    document.title = "Speaker view | " + (mod.title || "Module");
    var planned = S.parts.reduce(function (sum, p) { var e = entry(p.id); return sum + (e && e.minutes ? Number(e.minutes) : 0); }, 0);
    S.planned = planned;
    buildPrint();
    render();
  }

  function entry(id) { return (S.script.sections || {})[id] || null; }

  function cuesHtml(e) {
    if (!e || !e.cues) return "";
    if (Array.isArray(e.cues)) return "<ul>" + e.cues.map(function (c) { return "<li>" + inlineMd(c) + "</li>"; }).join("") + "</ul>";
    return md(e.cues);
  }

  function firstSentence(text) {
    var plain = String(text || "").replace(/[*`#]/g, "").replace(/\s+/g, " ").trim();
    var m = plain.match(/^.*?[.!?](\s|$)/);
    return (m ? m[0] : plain).trim();
  }

  function render() {
    var p = S.parts[S.index], e = entry(p.id), total = S.parts.length;
    $("sp-part").textContent = "Part " + (S.index + 1) + " of " + total + ": " + p.title + (e && e.minutes ? " (about " + e.minutes + " min)" : "");
    $("sp-script").innerHTML = e && e.script ? md(e.script) : '<p class="sp-empty">No script for this section yet.</p>';
    var cues = cuesHtml(e);
    $("sp-cues").innerHTML = cues || '<p class="sp-empty">No cues.</p>';
    var stepBox = $("sp-step-box");
    if (S.step && S.step.steps > 0) {
      stepBox.hidden = false;
      $("sp-step").innerHTML = S.step.step >= 0
        ? "<strong>Step " + (S.step.step + 1) + " of " + S.step.steps + ":</strong> " + inlineMd(S.step.text || "")
        : "Showing the whole diagram.";
    } else if (p.section && p.section.diagram && p.section.diagram.steps && p.section.diagram.steps.length) {
      stepBox.hidden = false;
      $("sp-step").textContent = "This section has a " + p.section.diagram.steps.length + "-step diagram. Advance steps through it before moving on.";
    } else {
      stepBox.hidden = true;
    }
    var next = S.parts[S.index + 1];
    if (next) {
      var ne = entry(next.id);
      $("sp-next").innerHTML = "<strong>" + inlineMd(next.title) + "</strong>" + (ne && ne.script ? "<br>" + inlineMd(firstSentence(ne.script)) : "");
    } else {
      $("sp-next").innerHTML = '<span class="sp-empty">End of module.</span>';
    }
    $("sp-prev").disabled = !S.connected && S.index === 0;
    $("sp-next-btn").disabled = !S.connected && S.index === total - 1;
  }

  function buildPrint() {
    var c = S.content, mod = c.module || {}, course = c.course || {};
    var html = "<h1>" + inlineMd(mod.title || "Module") + ": speaker script</h1>";
    html += '<p class="sp-print-meta">' + inlineMd([course.code, course.title].filter(Boolean).join(" · ")) +
      (S.planned ? " · about " + S.planned + " minutes" : "") + " · Private: not for students</p>";
    S.parts.forEach(function (p, i) {
      var e = entry(p.id);
      html += "<section><h2>" + (i + 1) + ". " + inlineMd(p.title) + (e && e.minutes ? " (about " + e.minutes + " min)" : "") + "</h2>";
      html += e && e.script ? md(e.script) : "<p><em>No script for this section yet.</em></p>";
      var cues = cuesHtml(e);
      if (cues) html += "<h3>Cues</h3>" + cues;
      if (p.section && p.section.diagram && p.section.diagram.steps) {
        html += "<h3>Diagram steps</h3><ol>" + p.section.diagram.steps.map(function (st) { return "<li>" + inlineMd(st.text || "") + "</li>"; }).join("") + "</ol>";
      }
      html += "</section>";
    });
    $("sp-print-all").innerHTML = html;
  }

  // ---------- sync with the presentation window ----------
  function connect() {
    if (!("BroadcastChannel" in window)) { status("This browser can't sync with the presentation. Browsing the script on its own."); return; }
    S.channel = new BroadcastChannel("ucPlayer:" + S.m);
    S.channel.onmessage = function (e) {
      var msg = e.data || {};
      if (msg.type === "bye") { disconnected(); return; }
      if (msg.type !== "state") return;
      S.lastSeen = Date.now();
      if (!S.connected) { S.connected = true; status("Connected to the presentation window."); }
      S.index = Math.max(0, Math.min(S.parts.length - 1, msg.index | 0));
      S.step = { step: msg.step, steps: msg.steps, text: msg.stepText };
      render();
    };
    S.channel.postMessage({ type: "hello" });
    window.setInterval(function () { if (S.connected && Date.now() - S.lastSeen > 7000) disconnected(); }, 2000);
    status("Looking for the presentation window…");
    window.setTimeout(function () {
      if (!S.connected) status("Not connected to a presentation window. Browsing the script on its own. Open this from the player's Speaker view button to sync.");
    }, 1500);
  }

  function disconnected() {
    if (!S.connected) return;
    S.connected = false; S.step = null;
    status("The presentation window closed. Browsing the script on its own.");
    render();
  }

  function move(dir) {
    if (S.connected && S.channel) { S.channel.postMessage({ type: "nav", dir: dir }); return; }
    var i = S.index + dir;
    if (i < 0 || i >= S.parts.length) return;
    S.index = i; S.step = null; render();
  }

  // ---------- timer ----------
  function fmt(ms) {
    var s = Math.floor(ms / 1000), m = Math.floor(s / 60);
    return m + ":" + String(s % 60).padStart(2, "0");
  }
  function tick() {
    var ms = S.timerElapsed + (S.timerStart ? Date.now() - S.timerStart : 0);
    $("sp-elapsed").textContent = fmt(ms);
  }
  function toggleTimer() {
    if (S.timerStart) {
      S.timerElapsed += Date.now() - S.timerStart; S.timerStart = null;
      window.clearInterval(S.timerId); $("sp-timer").textContent = "Resume timer";
    } else {
      S.timerStart = Date.now(); S.timerId = window.setInterval(tick, 500); $("sp-timer").textContent = "Pause timer";
    }
    tick();
  }
  function resetTimer() {
    window.clearInterval(S.timerId); S.timerStart = null; S.timerElapsed = 0;
    $("sp-timer").textContent = "Start timer"; tick();
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("sp-prev").addEventListener("click", function () { move(-1); });
    $("sp-next-btn").addEventListener("click", function () { move(1); });
    $("sp-timer").addEventListener("click", toggleTimer);
    $("sp-reset").addEventListener("click", resetTimer);
    $("sp-print").addEventListener("click", function () { window.print(); });
    document.addEventListener("keydown", function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); move(1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); move(-1); }
    });
    var planEl = $("sp-plan");
    var obs = window.setInterval(function () {
      if (S.planned !== undefined) { planEl.textContent = S.planned ? "of about " + S.planned + " min" : ""; window.clearInterval(obs); }
    }, 200);
    init();
  });
})();
