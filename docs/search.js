/* Answers from Wikipedia, or a live Open-Meteo reading. The text shown is the source text. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VexSearch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var STOP = {
    a: 1, an: 1, the: 1, of: 1, who: 1, what: 1, when: 1, where: 1, why: 1, how: 1,
    is: 1, are: 1, was: 1, were: 1, do: 1, does: 1, did: 1, to: 1, for: 1, in: 1,
    on: 1, and: 1, or: 1, please: 1, tell: 1, me: 1, about: 1, explain: 1, that: 1,
    this: 1, with: 1, from: 1, your: 1, have: 1
  };
  var WEATHER = {
    0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "fog", 48: "fog", 51: "drizzle", 53: "drizzle", 55: "drizzle",
    61: "rain", 63: "rain", 65: "heavy rain", 71: "snow", 73: "snow", 75: "heavy snow",
    80: "showers", 81: "showers", 82: "heavy showers", 95: "thunderstorm"
  };

  function words(text) {
    return String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  }

  function terms(text) {
    return words(text).filter(function (w) { return w.length > 3 && !STOP[w]; });
  }

  function wiki(params) {
    var parts = ["format=json", "origin=*"];
    Object.keys(params).forEach(function (key) {
      parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(params[key]));
    });
    return fetch("https://en.wikipedia.org/w/api.php?" + parts.join("&")).then(function (res) {
      if (!res.ok) throw new Error("wiki");
      return res.json();
    });
  }

  function queriesFor(query) {
    var list = [query];
    var old = query.match(/^how old is (.+)/i);
    if (old) list.unshift("age of " + old[1]);
    if (/who won/i.test(query) && /world cup/i.test(query)) list.push("FIFA World Cup");
    var seen = {};
    return list.filter(function (q) {
      var key = q.toLowerCase();
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    }).slice(0, 2);
  }

  function search(query) {
    return wiki({
      action: "query",
      generator: "search",
      gsrsearch: query,
      gsrlimit: "6",
      prop: "extracts|pageprops|info",
      exintro: "1",
      explaintext: "1",
      exchars: "700",
      ppprop: "wikibase-shortdesc",
      inprop: "url"
    }).then(function (data) {
      var pages = data && data.query && data.query.pages;
      return pages ? Object.keys(pages).map(function (key) { return pages[key]; }) : [];
    });
  }

  function score(query, page) {
    var title = page.title || "";
    var extract = page.extract || "";
    var desc = (page.pageprops && page.pageprops["wikibase-shortdesc"]) || "";
    var s = 12 - (page.index || 6);
    var bag = (title + " " + extract).toLowerCase();
    terms(query).forEach(function (word) {
      if (title.toLowerCase().indexOf(word) !== -1) s += 4;
      if (extract.toLowerCase().indexOf(word) !== -1) s += 2;
    });
    if (/^who /i.test(query) && /invent|scienti|engineer|writer|author|founder/.test((desc + " " + extract).toLowerCase())) s += 5;
    if (/inventor of the/i.test(desc)) s += 12;
    if (/credited with|invented by|patenting the first|has been [A-Z]|estimated to be \d|reigning champion is/.test(extract)) s += 8;
    if (/how old|age of|when /i.test(query) && /\d+(?:\.\d+)?\s*(?:billion|million|years)/i.test(extract)) s += 8;
    if (/^(timeline|list) of/i.test(title) && !/^(timeline|list)/i.test(query)) s -= 4;
    if (/disambiguation|magazine/i.test(title + " " + desc)) s -= 6;
    if (query.toLowerCase().indexOf(title.toLowerCase()) !== -1) s += 3;
    return s + (bag ? 0 : -20);
  }

  function bestPage(query) {
    var jobs = queriesFor(query).map(search);
    return Promise.all(jobs).then(function (groups) {
      var pages = [];
      var seen = {};
      groups.forEach(function (group) {
        group.forEach(function (page) {
          if (!page.extract || seen[page.title]) return;
          seen[page.title] = 1;
          pages.push(page);
        });
      });
      pages.sort(function (a, b) { return score(query, b) - score(query, a); });
      return pages[0] || null;
    });
  }

  function fromPage(page) {
    return {
      ok: true,
      title: page.title,
      url: page.fullurl || ("https://en.wikipedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"))),
      extract: page.extract,
      text: page.extract
    };
  }

  function geocode(name) {
    return fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(name)).then(function (res) {
      if (!res.ok) throw new Error("geo");
      return res.json();
    }).then(function (data) {
      var hit = data.results && data.results[0];
      if (!hit) return null;
      return { lat: hit.latitude, lon: hit.longitude, name: hit.name + (hit.country ? ", " + hit.country : "") };
    });
  }

  function reading(spot) {
    var url = "https://api.open-meteo.com/v1/forecast?timezone=auto&current=temperature_2m,weather_code,wind_speed_10m&latitude=" + spot.lat + "&longitude=" + spot.lon;
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("meteo");
      return res.json();
    }).then(function (data) {
      var now = data.current;
      var text = spot.name + " right now: " + now.temperature_2m + "°C, " + (WEATHER[now.weather_code] || "code " + now.weather_code) + ", wind " + now.wind_speed_10m + " km/h.";
      return { ok: true, title: "Open-Meteo", url: "https://open-meteo.com/", extract: text, text: text };
    });
  }

  function placeOf(query) {
    var named = query.match(/\b(?:in|at|for|near|around)\s+([A-Za-z][A-Za-z .'-]{1,40})/);
    if (named) return named[1].replace(/\b(today|tonight|now|please)\b/ig, "").replace(/[?]/g, "").trim();
    var rest = query.replace(/\b(what'?s|what is|the|weather|forecast|today|tonight|now|like|please|current|temperature|outside)\b/ig, " ");
    rest = rest.replace(/[^A-Za-z .'-]/g, " ").replace(/\s+/g, " ").trim();
    return rest;
  }

  function here() {
    return new Promise(function (resolve) {
      var geo = typeof navigator !== "undefined" && navigator.geolocation;
      if (!geo) return resolve(null);
      geo.getCurrentPosition(function (pos) {
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: "Your location" });
      }, function () { resolve(null); }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    });
  }

  function weather(query) {
    var place = placeOf(query);
    var spot = place ? geocode(place) : here();
    return Promise.resolve(spot).then(function (found) {
      if (!found) {
        return {
          ok: false,
          reason: "where",
          text: "Say a city and I will read the live weather. Example: weather in Ludhiana."
        };
      }
      return reading(found);
    });
  }

  function lookup(raw) {
    var query = String(raw || "").trim();
    if (!query) return Promise.resolve({ ok: false, reason: "empty", text: "Type a question." });
    var job = /\b(weather|forecast|temperature)\b/i.test(query) ? weather(query) : Promise.resolve(null);
    return job.then(function (live) {
      if (live && live.ok) return live;
      return bestPage(query).then(function (page) {
        if (page) return fromPage(page);
        if (live) return live;
        return { ok: false, reason: "miss", text: "Wikipedia returned no page for that." };
      });
    }).catch(function () {
      return { ok: false, reason: "network", text: "The source did not respond. Try the question again." };
    });
  }

  return { lookup: lookup, score: score, queriesFor: queriesFor };
});
