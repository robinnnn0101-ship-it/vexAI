/* Wikipedia lookup. Sends the query to Wikipedia only. Never invents a source. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VexSearch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var STOP = {
    a: 1, an: 1, the: 1, of: 1, who: 1, what: 1, when: 1, where: 1, why: 1, how: 1,
    is: 1, are: 1, was: 1, were: 1, do: 1, does: 1, did: 1, to: 1, for: 1, in: 1,
    on: 1, and: 1, or: 1, invented: 1, inventor: 1, please: 1, tell: 1, me: 1,
    about: 1, explain: 1, define: 1, meaning: 1
  };

  function words(text) {
    return (String(text || "").toLowerCase().match(/[a-z0-9]+/g) || []);
  }

  function contentQuery(text) {
    var kept = words(text).filter(function (w) { return !STOP[w] && w.length > 1; });
    return kept.join(" ");
  }

  function titleOk(query, title) {
    var q = words(query).filter(function (w) { return w.length > 3 && !STOP[w]; });
    var t = words(title);
    if (!q.length || !t.length) return false;
    var hit = q.some(function (w) { return t.indexOf(w) !== -1; });
    if (hit) return true;
    var qt = q.join(" ");
    var tt = t.join(" ");
    return tt.indexOf(qt) !== -1 || qt.indexOf(tt) !== -1;
  }

  function liveQuery(text) {
    return /\b(today|tonight|right now|currently|weather|forecast|stock price|share price|score|latest news)\b/i.test(text);
  }

  function opensearch(q) {
    var url = "https://en.wikipedia.org/w/api.php?action=opensearch&limit=1&namespace=0&format=json&origin=*&search=" + encodeURIComponent(q);
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("wiki");
      return res.json();
    }).then(function (data) {
      var title = data && data[1] && data[1][0];
      var link = data && data[3] && data[3][0];
      if (!title || !link) return null;
      return { title: title, url: link };
    });
  }

  function summary(title) {
    var url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/ /g, "_"));
    return fetch(url, { headers: { accept: "application/json" } }).then(function (res) {
      if (!res.ok) throw new Error("summary");
      return res.json();
    });
  }

  function lookup(raw) {
    var query = String(raw || "").trim();
    if (!query) return Promise.resolve({ ok: false, reason: "empty", text: "Type something to look up." });
    if (liveQuery(query)) {
      return Promise.resolve({
        ok: false,
        reason: "live",
        text: "I don't have a live feed for weather, prices, scores, or today's news, so I won't guess. Ask for a person, place, or concept and I will quote Wikipedia with a link."
      });
    }
    var first = opensearch(query);
    var second = contentQuery(query);
    return first.then(function (hit) {
      if (hit || !second || second.toLowerCase() === query.toLowerCase()) return hit;
      return opensearch(second);
    }).then(function (hit) {
      if (!hit || !titleOk(second || query, hit.title)) {
        return {
          ok: false,
          reason: "miss",
          text: "Wikipedia has no close article for that, so I won't invent an answer."
        };
      }
      return summary(hit.title).then(function (page) {
        var extract = (page && page.extract) || "";
        if (!extract) {
          return { ok: false, reason: "empty-page", text: "Wikipedia has a title for that but no summary I can quote." };
        }
        return {
          ok: true,
          title: page.title || hit.title,
          url: (page.content_urls && page.content_urls.desktop && page.content_urls.desktop.page) || hit.url,
          extract: extract,
          text: extract
        };
      });
    }).catch(function () {
      return { ok: false, reason: "network", text: "Wikipedia could not be reached from this browser, so I have no sourced answer." };
    });
  }

  return { lookup: lookup, titleOk: titleOk, contentQuery: contentQuery, liveQuery: liveQuery };
});
