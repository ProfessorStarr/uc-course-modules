/* Small, safe Markdown subset shared by the player and the speaker view.
   Supports paragraphs, ### headings, - and 1. lists, pipe tables, fenced ``` code blocks,
   **bold**, *italic*, `code` and [links](https://...).
   All text is escaped first, so content can't inject HTML. */
(function () {
  "use strict";

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function inlineMd(text) {
    var s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_, label, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener">' + label + '<span class="sr-only"> (opens in a new tab)</span></a>';
    });
    return s;
  }

  function cells(line) {
    return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(function (c) { return c.trim(); });
  }

  function table(lines) {
    var head = cells(lines[0]), body = lines.slice(2).map(cells);
    return '<div class="table-wrap" tabindex="0" role="region" aria-label="Table"><table><thead><tr>' +
      head.map(function (c) { return '<th scope="col">' + inlineMd(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      body.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + inlineMd(c) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>";
  }

  function blocksMd(text) {
    return text.split(/\n{2,}/).map(function (block) {
      var lines = block.split("\n").filter(function (l) { return l.trim() !== ""; });
      if (!lines.length) return "";
      if (/^###\s+/.test(lines[0]) && lines.length === 1) return "<h3>" + inlineMd(lines[0].replace(/^###\s+/, "")) + "</h3>";
      if (lines.length >= 2 && lines.every(function (l) { return /^\s*\|.*\|\s*$/.test(l); }) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[1])) return table(lines);
      if (lines.every(function (l) { return /^\s*[-*]\s+/.test(l); })) {
        return "<ul>" + lines.map(function (l) { return "<li>" + inlineMd(l.replace(/^\s*[-*]\s+/, "")) + "</li>"; }).join("") + "</ul>";
      }
      if (lines.every(function (l) { return /^\s*\d+\.\s+/.test(l); })) {
        return "<ol>" + lines.map(function (l) { return "<li>" + inlineMd(l.replace(/^\s*\d+\.\s+/, "")) + "</li>"; }).join("") + "</ol>";
      }
      return "<p>" + inlineMd(lines.join(" ")) + "</p>";
    }).join("");
  }

  function md(text) {
    if (!text) return "";
    var src = String(text).replace(/\r/g, ""), out = "", last = 0, m;
    var fence = /(^|\n)```[^\n]*\n([\s\S]*?)\n```(?=\n|$)/g;
    while ((m = fence.exec(src))) {
      out += blocksMd(src.slice(last, m.index));
      out += '<pre tabindex="0"><code>' + escapeHtml(m[2]) + "</code></pre>";
      last = fence.lastIndex;
    }
    return out + blocksMd(src.slice(last));
  }

  window.UCMarkdown = { escapeHtml: escapeHtml, inlineMd: inlineMd, md: md };
})();
