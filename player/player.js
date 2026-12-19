/* UC Course Studio player.
   Loads a module's content.json and renders it as a guided, narrated lesson.
   Open with: player/index.html?m=<course>/<module>   e.g. ?m=demo/M00-player-tour
   Plain JavaScript, no dependencies, no build step. */
(function () {
  "use strict";

  var state = { data: null, base: "", parts: [], current: 0, presenter: false, m: null, script: null, channel: null };
  var els = {};
  var speech = { supported: "speechSynthesis" in window, voices: [], queue: [], speaking: false, paused: false, part: -1, session: 0 };
  var STORE_KEY = "ucPlayer.prefs";
  // Mermaid draws diagrams from text. Pinned version with an integrity hash; loaded only when a module has diagrams.
  var MERMAID = {
    url: "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.min.js",
    integrity: "sha384-EOXBFmc3gx5mb+vn0vPvvGqACToJD24hhacX5Yx+8NUUQrHIle/Qi5Bg9o3zKwW2"
  };

  // ---------- utilities ----------
  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k.slice(0, 2) === "on" && typeof v === "function") node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? "" : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  var escapeHtml = window.UCMarkdown.escapeHtml, inlineMd = window.UCMarkdown.inlineMd, md = window.UCMarkdown.md;

  function announce(msg) {
    els.announcer.textContent = "";
    window.setTimeout(function () { els.announcer.textContent = msg; }, 50);
  }

  function loadPrefs() {
    try { return JSON.parse(window.localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch (e) { /* storage unavailable: ignore */ }
  }
  var prefs = loadPrefs();

  // Deterministic shuffle so print and screen match and reloads are stable
  function shuffled(arr, seedText) {
    var a = arr.slice(), seed = 0, i;
    for (i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    var same = a.every(function (v, k) { return v === arr[k]; });
    if (same && a.length > 1) { a.push(a.shift()); }
    return a;
  }

  function contrastWithWhite(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return 0;
    var n = parseInt(m[1], 16), rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (c) {
      c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    var L = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    return 1.05 / (L + 0.05);
  }

  // ---------- loading ----------
  function moduleParam() {
    var m = new URLSearchParams(window.location.search).get("m") || "";
    return /^[a-z0-9-]+\/[A-Za-z0-9_-]+$/.test(m) ? m : null;
  }

  function fetchJson(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status + " " + url);
      return r.json().then(function (data) { return { data: data, url: url }; });
    });
  }

  function load() {
    var m = moduleParam();
    if (!m) {
      showError("No module selected. Open your module from the link in Canvas.");
      return;
    }
    state.m = m;
    var parts = m.split("/");
    var published = "../" + parts[0] + "/" + parts[1] + "/content.json";            // public site layout
    var source = "../courses/" + parts[0] + "/modules/" + parts[1] + "/content.json"; // private repo layout (local preview)
    fetchJson(published).catch(function () { return fetchJson(source); }).then(function (res) {
      state.base = res.url.replace(/content\.json$/, "");
      start(res.data);
    }).catch(function () {
      showError("This module couldn't be loaded. Check the link, or if you're previewing locally, open it through Live Preview rather than straight from the file.");
    });
  }

  function showError(msg) {
    els.title.textContent = "Module unavailable";
    els.courseName.textContent = "UC course module";
    els.sections.innerHTML = "";
    els.sections.appendChild(el("p", { class: "error", role: "alert", text: msg }));
    els.prev.hidden = true; els.next.hidden = true;
    els.progressText.textContent = "";
  }

  // ---------- rendering ----------
  function start(data) {
    state.data = data;
    var course = data.course || {}, mod = data.module || {};

    if (course.accent && contrastWithWhite(course.accent) >= 4.5) {
      document.documentElement.style.setProperty("--accent", course.accent);
    }
    els.courseName.textContent = [course.code, course.title].filter(Boolean).join(" · ") || "Course module";
    els.title.textContent = mod.title || "Untitled module";
    document.title = (mod.title || "Module") + " | " + (course.code || "UC");
    if (data.banner) { els.banner.textContent = data.banner; els.banner.hidden = false; }
    // Copyright notice: course.copyright overrides the default
    els.copyright.textContent = course.copyright ||
      ("\u00A9 " + new Date().getFullYear() + " Brett J. Starr. All rights reserved." +
       (course.code && course.code !== "DEMO" ? " Provided for students enrolled in " + course.code + "." : ""));

    state.parts = [];
    state.parts.push({ id: "overview", title: "Overview", render: renderOverview });
    (data.sections || []).forEach(function (s, i) {
      state.parts.push({ id: s.id || ("sec-" + (i + 1)), title: s.title || ("Section " + (i + 1)), section: s, render: renderSection });
    });
    state.parts.push({ id: "wrap-up", title: "Wrap-up", render: renderWrapUp });

    els.tocList.innerHTML = "";
    els.sections.innerHTML = "";
    state.parts.forEach(function (p, i) {
      var link = el("a", { href: "#" + p.id, text: p.title, onclick: function (e) { e.preventDefault(); go(i, true); closeTocOnMobile(); } });
      p.link = link;
      els.tocList.appendChild(el("li", null, [link]));
      var sec = el("section", { class: "section", id: p.id, "aria-labelledby": p.id + "-h", hidden: true });
      p.node = sec;
      p.render(sec, p, i);
      els.sections.appendChild(sec);
    });

    if (state.parts.some(function (p) { return p.diagram; })) loadMermaid();
    loadSpeakerScript();
    setPresenter(!!prefs.presenter, false);
    var fromHash = indexForHash(window.location.hash);
    go(fromHash >= 0 ? fromHash : 0, false);
  }

  function heading(p) {
    return el("h2", { id: p.id + "-h", tabindex: "-1", text: p.title });
  }

  function renderOverview(sec, p) {
    var mod = state.data.module || {};
    sec.appendChild(heading(p));
    if (mod.overview) sec.appendChild(el("div", { html: md(mod.overview) }));
    if (mod.estimatedMinutes) sec.appendChild(el("p", { text: "Estimated time: about " + mod.estimatedMinutes + " minutes." }));
    if (mod.objectives && mod.objectives.length) {
      sec.appendChild(el("h3", { text: "By the end of this module, you will be able to:" }));
      var ul = el("ul", { class: "objectives" });
      mod.objectives.forEach(function (o) {
        var li = el("li", { html: inlineMd(o.text || o) });
        if (o.bloom) li.appendChild(el("span", { class: "bloom", text: o.bloom }));
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
    sec.appendChild(el("h3", { text: "How this module works" }));
    sec.appendChild(el("ul", null, [
      el("li", { text: "Move through the sections in order with Next and Previous, or jump to any section from the list." }),
      el("li", { text: "Each section has narration. Press Play to listen, or open the transcript to read it." }),
      el("li", { text: "Try the activities and practice questions. They're not graded; they're there to check your understanding." })
    ]));
  }

  function renderSection(sec, p) {
    var s = p.section;
    sec.appendChild(heading(p));
    sec.appendChild(renderNarration(s, p));
    if (s.concept) sec.appendChild(el("div", { class: "concept", html: md(s.concept) }));
    (s.images || []).forEach(function (img) { sec.appendChild(renderImage(img)); });
    if (s.diagram && s.diagram.source) sec.appendChild(renderDiagramSlot(s.diagram, p));
    if (s.example) {
      var ex = el("div", { class: "card example" }, [el("p", { class: "card-label", text: "Example" })]);
      if (s.example.title) ex.appendChild(el("h3", { text: s.example.title }));
      ex.appendChild(el("div", { html: md(s.example.body || s.example) }));
      sec.appendChild(ex);
    }
    if (s.interaction) sec.appendChild(renderInteraction(s.interaction, p.id + "-act"));
    if (s.check && s.check.length) {
      var wrap = el("div", { class: "activity checks" }, [el("h3", { text: s.check.length > 1 ? "Practice questions" : "Practice question" })]);
      s.check.forEach(function (q, qi) {
        var options = (q.options || []).map(function (o, oi) {
          return { text: o, correct: oi === q.answer };
        });
        wrap.appendChild(renderChoice({ prompt: q.question, options: options, rationale: q.rationale }, p.id + "-q" + qi));
      });
      sec.appendChild(wrap);
    }
  }

  function renderImage(img) {
    var alt = img.alt;
    if (alt === undefined) { alt = ""; if (window.console) console.warn("Image missing alt text:", img.src); }
    var fig = el("figure", null, [el("img", { src: state.base + img.src, alt: alt, loading: "lazy" })]);
    if (img.caption) fig.appendChild(el("figcaption", { html: inlineMd(img.caption) }));
    if (img.longDescription) {
      fig.appendChild(el("details", null, [el("summary", { text: "Text description of this image" }), el("div", { html: md(img.longDescription) })]));
    }
    return fig;
  }

  function renderWrapUp(sec, p) {
    var d = state.data, sum = d.summary || {}, pres = d.presence || {};
    sec.appendChild(heading(p));
    if (sum.takeaways && sum.takeaways.length) {
      sec.appendChild(el("h3", { text: "Key takeaways" }));
      sec.appendChild(el("ul", null, sum.takeaways.map(function (t) { return el("li", { html: inlineMd(t) }); })));
    }
    if (pres.overview || pres.discussion) {
      var card = el("div", { class: "card" }, [el("p", { class: "card-label", text: "From your instructor" })]);
      if (pres.overview) card.appendChild(el("div", { html: md(pres.overview) }));
      if (pres.discussion) {
        card.appendChild(el("h3", { text: "Discussion" }));
        card.appendChild(el("div", { html: md(pres.discussion) }));
      }
      sec.appendChild(card);
    }
    if (sum.next) {
      sec.appendChild(el("h3", { text: "What's next" }));
      sec.appendChild(el("div", { html: md(sum.next) }));
    }
  }

  // ---------- diagrams ----------
  // A section's "diagram" holds Mermaid text: { title, source, description?, steps?: [{ text, highlight: [ids] }] }
  function renderDiagramSlot(d, p) {
    var fig = el("figure", { class: "diagram" });
    var capId = p.id + "-dg-cap";
    var canvas = el("div", { class: "diagram-canvas", role: "img", "aria-labelledby": capId, tabindex: "0" });
    canvas.appendChild(el("p", { class: "diagram-loading", text: "Loading diagram…" }));
    fig.appendChild(el("figcaption", { id: capId, html: inlineMd(d.title || "Diagram") }));
    fig.appendChild(canvas);
    var desc = d.description ? md(d.description) : describeMermaid(d.source);
    fig.appendChild(el("details", { class: "diagram-desc" }, [el("summary", { text: "Text description of this diagram" }), el("div", { html: desc })]));
    p.diagram = { def: d, fig: fig, canvas: canvas, step: -1 };
    if (d.steps && d.steps.length) {
      var text = el("p", { class: "step-text", "aria-live": "polite" });
      var prev = el("button", { type: "button", class: "btn btn-small", text: "\u2190 Previous step", onclick: function () { diagramStep(p, p.diagram.step - 1); } });
      var next = el("button", { type: "button", class: "btn btn-small", text: "Next step \u2192", onclick: function () { diagramStep(p, p.diagram.step + 1); } });
      var all = el("button", { type: "button", class: "btn btn-small", text: "Show whole diagram", onclick: function () { diagramStep(p, -1); } });
      var ctl = el("div", { class: "diagram-steps" }, [text, el("div", { class: "actions" }, [prev, next, all])]);
      fig.insertBefore(ctl, fig.querySelector("figcaption"));
      p.diagram.ui = { text: text, prev: prev, next: next, all: all };
      // Steps also teach when the renderer is slow or unavailable.
      diagramStep(p, 0);
    }
    return fig;
  }

  function diagramFallback(p, message) {
    var d = p.diagram;
    d.canvas.removeAttribute("role");
    d.canvas.removeAttribute("aria-labelledby");
    d.canvas.removeAttribute("tabindex");
    d.canvas.textContent = message;
    d.fig.querySelector(".diagram-desc").open = true;
  }

  function loadMermaid() {
    if (window.mermaid) { renderDiagrams(); return; }
    var sc = document.createElement("script");
    sc.src = MERMAID.url; sc.integrity = MERMAID.integrity; sc.crossOrigin = "anonymous";
    sc.onload = renderDiagrams;
    sc.onerror = function () {
      state.parts.forEach(function (p) {
        if (p.diagram) diagramFallback(p, "The diagram couldn't load. See the text description below.");
      });
    };
    document.head.appendChild(sc);
  }

  function renderDiagrams() {
    window.mermaid.initialize({
      startOnLoad: false, suppressErrorRendering: true, securityLevel: "strict", theme: "base",
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif",
      flowchart: { nodeSpacing: 30, rankSpacing: 40, padding: 12, diagramPadding: 8 },
      themeVariables: {
        fontSize: "16px", primaryColor: "#f4f5f7", primaryTextColor: "#1a1a1a", primaryBorderColor: "#1a1a1a",
        lineColor: "#4a4a4a", secondaryColor: "#ffffff", tertiaryColor: "#ffffff", textColor: "#1a1a1a",
        edgeLabelBackground: "#ffffff", attributeBackgroundColorOdd: "#ffffff", attributeBackgroundColorEven: "#f4f5f7",
        // xychart (line and bar charts): dark plot colors so data marks meet 3:1 non-text contrast (WCAG 2.1 SC 1.4.11)
        xyChart: { backgroundColor: "#ffffff", titleColor: "#1a1a1a", xAxisLabelColor: "#1a1a1a", yAxisLabelColor: "#1a1a1a",
          xAxisTitleColor: "#1a1a1a", yAxisTitleColor: "#1a1a1a", xAxisLineColor: "#4a4a4a", yAxisLineColor: "#4a4a4a",
          xAxisTickColor: "#4a4a4a", yAxisTickColor: "#4a4a4a", plotColorPalette: "#1f4e9c, #B5001B, #2d6a2d, #6b3fa0" }
      }
    });
    var chain = Promise.resolve();
    state.parts.forEach(function (p) {
      if (!p.diagram) return;
      chain = chain.then(function () {
        return window.mermaid.render("dg-" + p.id, p.diagram.def.source).then(function (out) {
          p.diagram.canvas.innerHTML = out.svg;
          var svg = p.diagram.canvas.querySelector("svg");
          if (svg) {
            svg.setAttribute("aria-hidden", "true");
            // Draw at natural size (16px text) so labels stay readable; the frame scrolls sideways if a diagram is wider than the page
            var vb = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
            if (vb.length === 4 && vb[2] > 0) p.diagram.natural = { w: vb[2], h: vb[3] };
            svg.style.maxWidth = "none";
            sizeDiagram(p);
          }
          indexDiagram(p);
          diagramStep(p, p.diagram.step);
        }).catch(function (err) {
          diagramFallback(p, "The diagram source has an error. See the text description below.");
          if (window.console) console.warn("Diagram error in " + p.id, err);
        });
      });
    });
  }

  // Natural size keeps 16px labels; if that's wider than the frame, shrink to fit but never below 70% (then the frame scrolls)
  function sizeDiagram(p) {
    var d = p.diagram, svg = d && d.canvas.querySelector("svg");
    if (!svg || !d.natural) return;
    var style = getComputedStyle(d.canvas);
    var avail = (d.canvas.clientWidth || els.sections.clientWidth || 700)
      - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    var scale = Math.min(1, Math.max(0.7, avail / d.natural.w));
    svg.setAttribute("width", Math.ceil(d.natural.w * scale));
    svg.setAttribute("height", Math.ceil(d.natural.h * scale));
  }

  // Work out which drawn shapes belong to which node or entity name, so steps can highlight them
  function indexDiagram(p) {
    var svg = p.diagram.canvas.querySelector("svg"), nodes = Object.create(null), edges = [];
    if (!svg) return;
    svg.querySelectorAll("g[id]").forEach(function (g) {
      var m = /(?:flowchart|entity)-(.+)-\d+$/.exec(g.id);
      if (m && (g.classList.contains("node") || /entity-/.test(g.id))) (nodes[m[1]] = nodes[m[1]] || []).push(g);
    });
    var links = svg.querySelectorAll("path.flowchart-link, path.relationshipLine");
    var labels = svg.querySelectorAll("g.edgeLabel, g.relationshipLabel, .relationshipLabelBox");
    Array.prototype.forEach.call(links, function (path, i) {
      var id = path.getAttribute("data-id") || "", from = null, to = null, m;
      if ((m = /entity-(.+?)-\d+_entity-(.+?)-\d+_\d+$/.exec(id))) { from = m[1]; to = m[2]; }
      else if ((m = /^L_(.+)_\d+$/.exec(id))) {
        // IDs can contain underscores. Match exact known endpoints at a separator.
        var pair = m[1];
        for (var k = pair.indexOf("_"); k >= 0; k = pair.indexOf("_", k + 1)) {
          if (nodes[pair.slice(0, k)] && nodes[pair.slice(k + 1)]) {
            from = pair.slice(0, k); to = pair.slice(k + 1); break;
          }
        }
      }
      edges.push({ path: path, label: labels[i] || null, from: from, to: to });
    });
    p.diagram.nodes = nodes; p.diagram.edges = edges;
  }

  function diagramStep(p, i) {
    var d = p.diagram, steps = d.def.steps || [];
    if (i >= steps.length) i = steps.length - 1;
    if (i < -1) i = -1;
    d.step = i;
    if (state.parts[state.current] === p) window.setTimeout(broadcastState, 0);
    var svg = d.canvas.querySelector("svg");
    var on = i >= 0 ? (steps[i].highlight || []) : null;
    if (svg && d.nodes) {
      svg.classList.toggle("stepping", !!on);
      Object.keys(d.nodes).forEach(function (name) {
        var lit = !on || on.indexOf(name) >= 0;
        d.nodes[name].forEach(function (g) { g.classList.toggle("dim", !lit); g.classList.toggle("hl", !!on && lit); });
      });
      d.edges.forEach(function (e) {
        var lit = !on || (e.from && e.to && on.indexOf(e.from) >= 0 && on.indexOf(e.to) >= 0);
        e.path.classList.toggle("dim", !lit);
        if (e.label) e.label.classList.toggle("dim", !lit);
      });
    }
    if (d.ui) {
      d.ui.text.innerHTML = i >= 0 ? "<strong>Step " + (i + 1) + " of " + steps.length + ":</strong> " + inlineMd(steps[i].text || "") : "Showing the whole diagram.";
      var focused = document.activeElement;
      d.ui.prev.disabled = i <= 0;
      d.ui.next.disabled = i >= steps.length - 1;
      d.ui.all.disabled = i === -1;
      if (d.fig.contains(focused) && focused.disabled) {
        (d.ui.next.disabled ? (d.ui.prev.disabled ? d.ui.all : d.ui.prev) : d.ui.next).focus();
      }
    }
  }

  // Plain-language description generated from the diagram source (flowcharts and ER diagrams)
  function describeMermaid(src) {
    var lines = String(src).split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var kind = (lines[0] || "").split(/\s+/)[0];
    if (/^(flowchart|graph)$/i.test(kind)) return describeFlow(lines.slice(1));
    if (/^erDiagram$/i.test(kind)) return describeEr(lines.slice(1));
    return "<p>Diagram source:</p><pre>" + escapeHtml(src) + "</pre>";
  }

  function cleanLabel(t) {
    return String(t).replace(/^"|"$/g, "").replace(/<br\s*\/?>/gi, ", ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  }

  function describeFlow(lines) {
    var labels = Object.create(null), order = [], links = [], groups = [], stack = [];
    var nodeRe = /^([A-Za-z0-9_]+)(?:\s*(\[\(|\(\[|\(\(|\[\[|\[\/|\{\{|\[|\(|\{|>)("[^"]*"|.*?)(\)\]|\]\)|\)\)|\]\]|\/\]|\}\}|\]|\)|\}))?/;
    var arrowRe = /^(?:--\s*([^>|\-][^>|]*?)\s*-->|(-->|---|-\.->|==>|--x|--o)(?:\|([^|]*)\|)?)/;
    lines.forEach(function (l) {
      if (/^(%%|classDef |class\s|style\s|linkStyle |direction |accTitle|accDescr)/.test(l)) return;
      if (/^subgraph\s/.test(l)) {
        var title = l.replace(/^subgraph\s+/, "").replace(/^\w+\s*\[(.*)\]$/, "$1");
        var group = { title: cleanLabel(title), ids: [] };
        groups.push(group); stack.push(group); return;
      }
      if (l === "end") { stack.pop(); return; }
      var rest = l, prev = null, label = null, arrow = false, expectNode = true, guard = 0, m;
      while (rest && guard++ < 50) {
        rest = rest.replace(/^\s+/, "");
        if (!rest) break;
        if (!expectNode && (m = arrowRe.exec(rest))) {
          label = m[1] || m[3] || null; arrow = true; expectNode = true; rest = rest.slice(m[0].length); continue;
        }
        if (expectNode && (m = nodeRe.exec(rest)) && m[0]) {
          var id = m[1];
          if (order.indexOf(id) < 0) { order.push(id); labels[id] = id; }
          stack.forEach(function (g) { if (g.ids.indexOf(id) < 0) g.ids.push(id); });
          if (m[3] !== undefined) labels[id] = cleanLabel(m[3]) || id;
          if (prev !== null && arrow) links.push({ from: prev, to: id, label: label ? cleanLabel(label) : null });
          prev = id; arrow = false; label = null; expectNode = false; rest = rest.slice(m[0].length); continue;
        }
        break;
      }
    });
    var html = "<p>Flowchart with " + order.length + (order.length === 1 ? " part." : " parts.") + "</p>";
    groups.forEach(function (g) {
      html += "<p>Group " + escapeHtml(g.title) + ": " + g.ids.map(function (id) { return escapeHtml(labels[id]); }).join(", ") + ".</p>";
    });
    if (links.length) {
      html += "<ul>" + links.map(function (k) {
        return "<li>" + escapeHtml(labels[k.from]) + " leads to " + escapeHtml(labels[k.to]) + (k.label ? " (" + escapeHtml(k.label) + ")" : "") + ".</li>";
      }).join("") + "</ul>";
    }
    var isolated = order.filter(function (id) {
      return !links.some(function (link) { return link.from === id || link.to === id; });
    });
    if (isolated.length) {
      html += "<ul>" + isolated.map(function (n) { return "<li>" + escapeHtml(labels[n]) + "</li>"; }).join("") + "</ul>";
    }
    return html;
  }

  function describeEr(lines) {
    var leftCard = { "||": "exactly one", "|o": "zero or one", "}|": "one or more", "}o": "zero or more" };
    var rightCard = { "||": "exactly one", "o|": "zero or one", "|{": "one or more", "o{": "zero or more" };
    var rels = [], entities = Object.create(null), current = null;
    lines.forEach(function (l) {
      var m;
      if (/^%%/.test(l)) return;
      if (current) {
        if (l === "}") { current = null; return; }
        var f = l.split(/\s+/);
        if (f.length >= 2) entities[current].push(f[1] + " (" + f[0] + (f[2] && /^(PK|FK|UK)/.test(f[2]) ? ", " + f.slice(2).join(" ").replace(/,/g, ", ") : "") + ")");
        return;
      }
      if ((m = /^"?([A-Za-z0-9_-]+)"?$/.exec(l))) { entities[m[1]] = entities[m[1]] || []; return; }
      if ((m = /^"?([A-Za-z0-9_-]+)"?\s*\{$/.exec(l))) { current = m[1]; entities[current] = entities[current] || []; return; }
      if ((m = /^"?([A-Za-z0-9_-]+)"?\s+([|}][|o]|[|o][|{])(--|\.\.)([|o][|{]|[|}][|o])\s+"?([A-Za-z0-9_-]+)"?\s*:\s*"?([^"]*)"?$/.exec(l))) {
        rels.push({ a: m[1], ac: leftCard[m[2]] || m[2], b: m[5], bc: rightCard[m[4]] || m[4], label: m[6], identifying: m[3] === "--" });
      }
    });
    var html = "<p>Entity-relationship diagram.</p>";
    if (rels.length) {
      html += "<h3>Relationships</h3><ul>" + rels.map(function (r) {
        return "<li>Each " + escapeHtml(r.a) + " " + escapeHtml(r.label || "relates to") + " " + escapeHtml(r.bc) + " " + escapeHtml(r.b) + ". Each " + escapeHtml(r.b) + " is linked to " + escapeHtml(r.ac) + " " + escapeHtml(r.a) + " (" + (r.identifying ? "identifying" : "non-identifying") + " relationship).</li>";
      }).join("") + "</ul>";
    }
    var names = Object.keys(entities);
    if (names.length) {
      html += "<h3>Entities and attributes</h3><ul>" + names.map(function (n) {
        return "<li>" + escapeHtml(n) + ": " + escapeHtml(entities[n].join("; ") || "no attributes listed") + "</li>";
      }).join("") + "</ul>";
    }
    return html;
  }

  // ---------- interactions ----------
  function renderInteraction(it, uid) {
    var box = el("div", { class: "activity" });
    if (it.title) box.appendChild(el("h3", { text: it.title }));
    if (it.type === "choice") box.appendChild(renderChoice(it, uid));
    else if (it.type === "reveal") box.appendChild(renderReveal(it));
    else if (it.type === "order") box.appendChild(renderOrder(it, uid));
    else if (it.type === "classify") box.appendChild(renderClassify(it, uid));
    else box.appendChild(el("p", { text: "This activity type isn't supported yet." }));
    return box;
  }

  function renderChoice(it, uid) {
    var multi = it.options.filter(function (o) { return o.correct; }).length > 1;
    var fs = el("fieldset");
    fs.appendChild(el("legend", { html: inlineMd(it.prompt || "Choose an answer") + (multi ? " <span>(choose all that apply)</span>" : "") }));
    var inputs = it.options.map(function (o, i) {
      var id = uid + "-o" + i;
      var input = el("input", { type: multi ? "checkbox" : "radio", name: uid, id: id, value: String(i) });
      fs.appendChild(el("div", { class: "option" }, [input, el("label", { for: id, html: inlineMd(o.text) })]));
      return input;
    });
    var fb = el("div", { class: "feedback", "aria-live": "polite" });
    var btn = el("button", { type: "button", class: "btn btn-small", text: "Check answer", onclick: function () {
      var picked = inputs.filter(function (x) { return x.checked; }).map(function (x) { return +x.value; });
      fb.className = "feedback"; fb.innerHTML = "";
      if (!picked.length) { fb.className = "feedback bad"; fb.appendChild(el("strong", { text: "Choose an answer first." })); return; }
      var right = it.options.every(function (o, i) { return !!o.correct === (picked.indexOf(i) >= 0); });
      fb.className = "feedback " + (right ? "good" : "bad");
      fb.appendChild(el("strong", { text: right ? "Correct." : "Not quite." }));
      var notes = picked.map(function (i) { return it.options[i].feedback; }).filter(Boolean);
      notes.forEach(function (n) { fb.appendChild(el("p", { html: inlineMd(n) })); });
      if (it.rationale && (right || !notes.length)) fb.appendChild(el("p", { html: inlineMd(it.rationale) }));
      if (!right) fb.appendChild(el("p", { text: "Try again, or move on and come back to it." }));
    } });
    fs.appendChild(el("div", { class: "actions" }, [btn]));
    fs.appendChild(fb);
    return fs;
  }

  function renderReveal(it) {
    var wrap = el("div");
    if (it.prompt) wrap.appendChild(el("p", { html: inlineMd(it.prompt) }));
    (it.items || []).forEach(function (item) {
      wrap.appendChild(el("details", null, [el("summary", { html: inlineMd(item.label) }), el("div", { html: md(item.content) })]));
    });
    return wrap;
  }

  function renderOrder(it, uid) {
    var correct = it.items.slice();
    var current = shuffled(correct, uid);
    var wrap = el("div");
    wrap.appendChild(el("p", { id: uid + "-p", html: inlineMd(it.prompt || "Put these in the right order.") }));
    var list = el("ol", { class: "order-list", "aria-labelledby": uid + "-p" });
    var fb = el("div", { class: "feedback", "aria-live": "polite" });
    wrap.appendChild(list);

    function draw(focusIndex, focusDir) {
      list.innerHTML = "";
      current.forEach(function (text, i) {
        var up = el("button", { type: "button", class: "btn btn-small", "aria-label": "Move \u201C" + text + "\u201D up", disabled: i === 0, text: "\u2191 Up",
          onclick: function () { move(i, -1); } });
        var down = el("button", { type: "button", class: "btn btn-small", "aria-label": "Move \u201C" + text + "\u201D down", disabled: i === current.length - 1, text: "\u2193 Down",
          onclick: function () { move(i, 1); } });
        list.appendChild(el("li", null, [el("span", { class: "pos", "aria-hidden": "true", text: (i + 1) + "." }), el("span", { class: "text", text: text }), el("span", { class: "mark" }), up, down]));
        if (focusIndex === i) {
          var target = focusDir < 0 ? up : down;
          if (target.disabled) target = focusDir < 0 ? down : up;
          window.setTimeout(function () { target.focus(); }, 0);
        }
      });
    }
    function move(i, dir) {
      var j = i + dir;
      if (j < 0 || j >= current.length) return;
      var t = current[i]; current[i] = current[j]; current[j] = t;
      fb.className = "feedback"; fb.innerHTML = "";
      draw(j, dir);
      announce("\u201C" + current[j] + "\u201D moved to position " + (j + 1) + " of " + current.length + ".");
    }
    draw();
    var check = el("button", { type: "button", class: "btn btn-small", text: "Check order", onclick: function () {
      var right = 0;
      Array.prototype.forEach.call(list.children, function (li, i) {
        var ok = current[i] === correct[i];
        if (ok) right++;
        var mark = li.querySelector(".mark");
        mark.className = "mark " + (ok ? "good" : "bad");
        mark.textContent = ok ? "\u2713 Correct position" : "\u2717 Wrong position";
      });
      var all = right === correct.length;
      fb.className = "feedback " + (all ? "good" : "bad"); fb.innerHTML = "";
      fb.appendChild(el("strong", { text: all ? "Correct order." : right + " of " + correct.length + " in the right position." }));
      if (all && it.rationale) fb.appendChild(el("p", { html: inlineMd(it.rationale) }));
    } });
    var reset = el("button", { type: "button", class: "btn btn-small", text: "Shuffle again", onclick: function () {
      current = shuffled(correct, uid + Date.now()); fb.className = "feedback"; fb.innerHTML = ""; draw();
    } });
    wrap.appendChild(el("div", { class: "actions" }, [check, reset]));
    wrap.appendChild(fb);
    return wrap;
  }

  function renderClassify(it, uid) {
    var wrap = el("div");
    wrap.appendChild(el("p", { html: inlineMd(it.prompt || "Sort each item into the right category.") }));
    // Shuffle items deterministically (same order on screen and in print) so authoring order gives nothing away
    var rows = shuffled(it.items || [], uid + "-classify").map(function (item, i) {
      var id = uid + "-c" + i;
      var sel = el("select", { id: id }, [el("option", { value: "", text: "Choose…" })].concat(
        it.categories.map(function (c) { return el("option", { value: c, text: c }); })));
      var mark = el("span", { class: "mark" });
      wrap.appendChild(el("div", { class: "classify-row" }, [el("label", { for: id, html: inlineMd(item.text) }), sel, mark]));
      return { item: item, sel: sel, mark: mark };
    });
    var fb = el("div", { class: "feedback", "aria-live": "polite" });
    var check = el("button", { type: "button", class: "btn btn-small", text: "Check answers", onclick: function () {
      var right = 0, blank = 0;
      rows.forEach(function (r) {
        if (!r.sel.value) { blank++; r.mark.className = "mark"; r.mark.textContent = ""; return; }
        var ok = r.sel.value === r.item.category;
        if (ok) right++;
        r.mark.className = "mark " + (ok ? "good" : "bad");
        r.mark.textContent = ok ? "\u2713 Correct" : "\u2717 Not quite";
      });
      fb.className = "feedback " + (right === rows.length ? "good" : "bad"); fb.innerHTML = "";
      fb.appendChild(el("strong", { text: right === rows.length ? "All correct." : right + " of " + rows.length + " correct" + (blank ? " (" + blank + " not answered yet)." : ".") }));
      if (right === rows.length && it.rationale) fb.appendChild(el("p", { html: inlineMd(it.rationale) }));
    } });
    wrap.appendChild(el("div", { class: "actions" }, [check]));
    wrap.appendChild(fb);
    return wrap;
  }

  // ---------- narration ----------
  function renderNarration(s, p) {
    var box = el("div", { class: "narration", role: "region", "aria-label": "Narration for " + p.title });
    var controls = el("div", { class: "narration-controls" }, [el("span", { class: "narration-label", text: "Narration" })]);
    box.appendChild(controls);

    if (s.audio) {
      controls.appendChild(el("audio", { controls: true, preload: "none", src: state.base + s.audio }, [
        "Your browser can't play this audio. Use the transcript below."
      ]));
    } else if (speech.supported && s.narration) {
      var playBtn = el("button", { type: "button", class: "btn btn-small play-btn", text: "\u25B6 Play" });
      var stopBtn = el("button", { type: "button", class: "btn btn-small", text: "\u25A0 Stop", disabled: true });
      var rate = el("select", { "aria-label": "Narration speed" }, [0.85, 1, 1.15, 1.3].map(function (r) {
        return el("option", { value: String(r), text: r + "\u00D7", selected: String(prefs.rate || 1) === String(r) });
      }));
      var voice = el("select", { class: "voice-select", "aria-label": "Narration voice" });
      var status = el("span", { class: "narration-status", "aria-live": "polite" });
      playBtn.addEventListener("click", function () { togglePlay(p, s.narration, playBtn, stopBtn, status); });
      stopBtn.addEventListener("click", function () { stopSpeech(); });
      rate.addEventListener("change", function () { prefs.rate = rate.value; savePrefs(prefs); syncRates(); if (speech.speaking) restartSpeech(); });
      voice.addEventListener("change", function () { prefs.voice = voice.value; savePrefs(prefs); syncVoices(); if (speech.speaking) restartSpeech(); });
      p.speech = { play: playBtn, stop: stopBtn, status: status, rate: rate, voice: voice, text: s.narration };
      controls.appendChild(playBtn); controls.appendChild(stopBtn);
      controls.appendChild(rate); controls.appendChild(voice); controls.appendChild(status);
      fillVoiceSelect(voice);
    } else if (s.narration) {
      controls.appendChild(el("span", { class: "narration-status", text: "Audio isn't available in this browser. Read the transcript below." }));
    }

    if (s.narration) {
      box.appendChild(el("details", { class: "transcript" }, [el("summary", { text: "Transcript" }), el("div", { html: md(s.narration) })]));
    }
    return box;
  }

  function scoreVoice(v) {
    var n = v.name.toLowerCase(), score = 0;
    if (/natural|neural|online|premium|enhanced/.test(n)) score += 4;
    if (/google/.test(n)) score += 2;
    if (/aria|jenny|guy|ava|samantha|allison|evan|zoe|andrew|emma|brian/.test(n)) score += 1;
    if (/^en-us/i.test(v.lang)) score += 1;
    return score;
  }

  function loadVoices() {
    if (!speech.supported) return;
    speech.voices = window.speechSynthesis.getVoices().filter(function (v) { return /^en/i.test(v.lang); })
      .sort(function (a, b) { return scoreVoice(b) - scoreVoice(a); });
    state.parts.forEach(function (p) { if (p.speech) fillVoiceSelect(p.speech.voice); });
  }

  function fillVoiceSelect(sel) {
    sel.innerHTML = "";
    if (!speech.voices.length) { sel.appendChild(el("option", { value: "", text: "Default voice" })); return; }
    speech.voices.forEach(function (v) {
      sel.appendChild(el("option", { value: v.name, text: v.name.replace(/^Microsoft\s+/, "").replace(/\s*\(.*\)$/, "") + (scoreVoice(v) >= 4 ? " (natural)" : ""), selected: prefs.voice === v.name }));
    });
    if (!prefs.voice) sel.selectedIndex = 0;
  }

  function syncVoices() { state.parts.forEach(function (p) { if (p.speech && prefs.voice) p.speech.voice.value = prefs.voice; }); }
  function syncRates() { state.parts.forEach(function (p) { if (p.speech) p.speech.rate.value = String(prefs.rate || 1); }); }

  function chosenVoice() {
    var name = prefs.voice;
    return speech.voices.filter(function (v) { return v.name === name; })[0] || speech.voices[0] || null;
  }

  function sentences(text) {
    var plain = String(text).replace(/\*\*|\*|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim();
    var parts = plain.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [plain];
    var out = [];
    parts.forEach(function (s) {
      s = s.trim();
      while (s.length > 220) { var cut = s.lastIndexOf(",", 220); if (cut < 80) cut = s.lastIndexOf(" ", 220); out.push(s.slice(0, cut + 1)); s = s.slice(cut + 1).trim(); }
      if (s) out.push(s);
    });
    return out;
  }

  function setSpeechUi(p, mode) {
    if (!p || !p.speech) return;
    var ui = p.speech;
    ui.play.textContent = mode === "playing" ? "\u275A\u275A Pause" : "\u25B6 " + (mode === "paused" ? "Resume" : "Play");
    ui.stop.disabled = mode === "stopped";
    ui.status.textContent = mode === "playing" ? "Playing" : mode === "paused" ? "Paused" : "";
  }

  function togglePlay(p, text, playBtn, stopBtn, status) {
    var synth = window.speechSynthesis;
    if (speech.speaking && speech.part === state.parts.indexOf(p)) {
      if (speech.paused) { synth.resume(); speech.paused = false; setSpeechUi(p, "playing"); }
      else { synth.pause(); speech.paused = true; setSpeechUi(p, "paused"); }
      return;
    }
    startSpeech(p, text, 0);
  }

  function startSpeech(p, text, fromChunk) {
    var synth = window.speechSynthesis;
    stopSpeech();
    var chunks = sentences(text), voice = chosenVoice(), rate = parseFloat(prefs.rate || 1);
    var session = ++speech.session;
    speech.speaking = true; speech.paused = false; speech.part = state.parts.indexOf(p); speech.chunk = fromChunk || 0;
    speech.queue = chunks;
    setSpeechUi(p, "playing");
    chunks.slice(speech.chunk).forEach(function (c, k) {
      var u = new SpeechSynthesisUtterance(c);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : "en-US";
      u.rate = rate;
      u.onstart = function () { if (session === speech.session) speech.chunk = (fromChunk || 0) + k; };
      if (k === chunks.length - 1 - (fromChunk || 0)) {
        u.onend = function () { if (session === speech.session) { speech.speaking = false; speech.part = -1; setSpeechUi(p, "stopped"); } };
      }
      synth.speak(u);
    });
  }

  function restartSpeech() {
    var p = state.parts[speech.part];
    if (p && p.speech) startSpeech(p, p.speech.text, speech.chunk || 0);
  }

  function stopSpeech() {
    if (!speech.supported) return;
    var prev = state.parts[speech.part];
    speech.session++;
    speech.speaking = false; speech.paused = false;
    window.speechSynthesis.cancel();
    if (prev) setSpeechUi(prev, "stopped");
    speech.part = -1;
  }

  // ---------- speaker view (instructor only) ----------
  // The speaker script lives in courses/<course>/instructor/<module>/script.json, which is never published.
  // It's only looked for when the player runs from Brett's own computer (Live Preview), never on the public site.
  function isLocal() {
    return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
  }

  function loadSpeakerScript() {
    if (!isLocal() || !state.m) return;
    var parts = state.m.split("/");
    fetch("../courses/" + parts[0] + "/instructor/" + parts[1] + "/script.json", { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (script) {
        state.script = script;
        els.speaker.hidden = false;
        if ("BroadcastChannel" in window) {
          state.channel = new BroadcastChannel("ucPlayer:" + state.m);
          state.channel.onmessage = function (e) {
            var msg = e.data || {};
            if (msg.type === "hello") broadcastState();
            else if (msg.type === "nav") advance(msg.dir > 0 ? 1 : -1);
            else if (msg.type === "goto" && typeof msg.index === "number") go(msg.index, false);
          };
          // Heartbeat so an open speaker view knows this window is still here; say goodbye when it closes
          window.setInterval(broadcastState, 3000);
          window.addEventListener("pagehide", function () { state.channel.postMessage({ type: "bye" }); });
        }
      })
      .catch(function () { /* no private script for this module: nothing to show */ });
  }

  function openSpeakerView() {
    var w = window.open("speaker.html?m=" + encodeURIComponent(state.m), "ucSpeaker", "popup,width=1100,height=780");
    if (!w) announce("Your browser blocked the speaker window. Allow pop-ups for this page and try again.");
  }

  function broadcastState() {
    if (!state.channel) return;
    var p = state.parts[state.current], d = p && p.diagram, steps = d && d.def.steps ? d.def.steps : [];
    state.channel.postMessage({
      type: "state", index: state.current, id: p ? p.id : null,
      step: d ? d.step : -1, steps: steps.length,
      stepText: d && d.step >= 0 && steps[d.step] ? steps[d.step].text || "" : ""
    });
  }

  // Next/previous for presenter keys and the speaker view: diagram steps first, then sections
  function advance(dir) {
    var p = state.parts[state.current], d = p && p.diagram;
    var steps = d && d.def.steps ? d.def.steps.length : 0;
    if (dir > 0) {
      if (steps && d.step >= 0 && d.step < steps - 1) diagramStep(p, d.step + 1);
      else go(state.current + 1, true);
    } else {
      if (steps && d.step > 0) diagramStep(p, d.step - 1);
      else go(state.current - 1, true);
    }
  }

  // ---------- navigation ----------
  function indexForHash(hash) {
    var id = (hash || "").replace(/^#/, "");
    for (var i = 0; i < state.parts.length; i++) if (state.parts[i].id === id) return i;
    return -1;
  }

  function go(i, moveFocus) {
    if (i < 0 || i >= state.parts.length) return;
    stopSpeech();
    document.querySelectorAll("audio").forEach(function (a) { a.pause(); });
    state.current = i;
    var dg = state.parts[i].diagram;
    if (dg && dg.def.steps && dg.def.steps.length) diagramStep(state.parts[i], 0);
    state.parts.forEach(function (p, k) {
      p.node.hidden = k !== i;
      if (k === i) p.link.setAttribute("aria-current", "step"); else p.link.removeAttribute("aria-current");
    });
    var total = state.parts.length;
    els.progressText.textContent = "Part " + (i + 1) + " of " + total + ": " + state.parts[i].title;
    els.progressFill.style.width = Math.round(((i + 1) / total) * 100) + "%";
    els.prev.disabled = i === 0;
    els.next.disabled = i === total - 1;
    els.next.textContent = i === total - 1 ? "End of module" : "Next \u2192";
    if (window.history && window.history.replaceState) window.history.replaceState(null, "", "#" + state.parts[i].id);
    if (dg) sizeDiagram(state.parts[i]);
    broadcastState();
    if (moveFocus) {
      window.scrollTo(0, 0);
      var h = $(state.parts[i].id + "-h");
      if (h) h.focus();
    }
  }

  function setPresenter(on, persist) {
    state.presenter = on;
    document.body.classList.toggle("presenter", on);
    els.presenter.setAttribute("aria-pressed", on ? "true" : "false");
    if (on) stopSpeech();
    if (persist) { prefs.presenter = on; savePrefs(prefs); announce(on ? "Presenter mode on." : "Presenter mode off."); }
  }

  function closeTocOnMobile() {
    if (window.matchMedia("(max-width: 50rem)").matches) {
      els.toc.setAttribute("data-collapsed", "true");
      els.tocToggle.setAttribute("aria-expanded", "false");
    }
  }

  // ---------- startup ----------
  document.addEventListener("DOMContentLoaded", function () {
    els = {
      courseName: $("course-name"), title: $("module-title"), banner: $("banner"),
      progressText: $("progress-text"), progressFill: $("progress-fill"),
      sections: $("sections"), tocList: $("toc-list"), toc: $("toc"), tocToggle: $("toc-toggle"),
      prev: $("prev-btn"), next: $("next-btn"), presenter: $("presenter-toggle"), print: $("print-btn"), speaker: $("speaker-btn"),
      announcer: $("announcer"), copyright: $("copyright")
    };

    els.prev.addEventListener("click", function () { go(state.current - 1, true); });
    els.next.addEventListener("click", function () { go(state.current + 1, true); });
    els.presenter.addEventListener("click", function () { setPresenter(!state.presenter, true); });
    els.print.addEventListener("click", function () { window.print(); });
    els.speaker.addEventListener("click", openSpeakerView);
    els.tocToggle.addEventListener("click", function () {
      var open = els.tocToggle.getAttribute("aria-expanded") === "true";
      els.tocToggle.setAttribute("aria-expanded", open ? "false" : "true");
      els.toc.setAttribute("data-collapsed", open ? "true" : "false");
    });
    if (window.matchMedia("(max-width: 50rem)").matches) els.toc.setAttribute("data-collapsed", "true");

    // Arrow keys and Page Up/Down move between sections in presenter mode only (avoids clashing with screen readers)
    document.addEventListener("keydown", function (e) {
      if (!state.presenter || e.altKey || e.ctrlKey || e.metaKey) return;
      // Keep native scrolling available to keyboard users in a wide diagram.
      if (e.target.closest && e.target.closest(".diagram-canvas")) return;
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea" || e.target.isContentEditable) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); advance(1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); advance(-1); }
    });

    var resizeTimer;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () { var p = state.parts[state.current]; if (p && p.diagram) sizeDiagram(p); }, 150);
    });

    window.addEventListener("hashchange", function () {
      var i = indexForHash(window.location.hash);
      if (i >= 0 && i !== state.current) go(i, true);
    });

    // Print: open every collapsed panel so the handout is complete, then restore
    var reopened = [];
    window.addEventListener("beforeprint", function () {
      stopSpeech();
      reopened = Array.prototype.filter.call(document.querySelectorAll(".section details:not(.transcript)"), function (d) { return !d.open; });
      reopened.forEach(function (d) { d.open = true; });
    });
    window.addEventListener("afterprint", function () { reopened.forEach(function (d) { d.open = false; }); reopened = []; });

    if (speech.supported) {
      loadVoices();
      window.speechSynthesis.addEventListener ? window.speechSynthesis.addEventListener("voiceschanged", loadVoices) : (window.speechSynthesis.onvoiceschanged = loadVoices);
      window.addEventListener("pagehide", function () { window.speechSynthesis.cancel(); });
    }

    load();
  });
})();
