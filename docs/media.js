/* Local picture, GIF, and short video. Nothing is uploaded. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VexMedia = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function fnv(text) {
    var h = 2166136261;
    var s = String(text || "vex");
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function kindOf(prompt) {
    var p = String(prompt || "").toLowerCase();
    if (/\b(city|skyline|street|neon)\b/.test(p)) return "city";
    if (/\b(space|star|planet|orbit|galaxy)\b/.test(p)) return "space";
    if (/\b(ocean|sea|wave|water)\b/.test(p)) return "ocean";
    if (/\b(forest|nature|hill|mountain|tree|sun)\b/.test(p)) return "nature";
    if (/\b(fire|lava|ember)\b/.test(p)) return "fire";
    if (/\b(ice|snow|frost)\b/.test(p)) return "ice";
    return "quantum";
  }

  var INK = {
    quantum: ["#05060b", "#102033", "#22d3ee", "#9945ff", "#34d399"],
    city: ["#070814", "#1b1030", "#22d3ee", "#ff4d8d", "#f4f7fb"],
    space: ["#02030a", "#0b1026", "#d5dcff", "#22d3ee", "#9945ff"],
    ocean: ["#021018", "#04324a", "#1aa6b8", "#d8fff8", "#34d399"],
    nature: ["#07140c", "#16321c", "#e7c15a", "#d6f5c6", "#34d399"],
    fire: ["#140402", "#3a0d06", "#ff6a00", "#ffd27a", "#7a1208"],
    ice: ["#061018", "#102838", "#9be7ff", "#e8f7ff", "#7ec8e3"]
  };

  function drawScene(ctx, w, h, prompt, t) {
    var kind = kindOf(prompt);
    var ink = INK[kind];
    var rng = mulberry32(fnv(kind + "|" + prompt));
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, ink[1]);
    sky.addColorStop(1, ink[0]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    if (kind === "city") drawCity(ctx, w, h, rng, ink, t);
    else if (kind === "space") drawSpace(ctx, w, h, rng, ink, t);
    else if (kind === "ocean") drawOcean(ctx, w, h, ink, t);
    else if (kind === "nature") drawNature(ctx, w, h, rng, ink, t);
    else if (kind === "fire" || kind === "ice") drawField(ctx, w, h, rng, ink, t);
    else drawQuantum(ctx, w, h, rng, ink, t);

    var vignette = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.72);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(244,247,251,0.86)";
    ctx.font = "600 " + Math.max(12, Math.round(w / 48)) + "px ui-monospace, monospace";
    ctx.fillText(String(prompt || "vex-tiny").slice(0, 42), Math.round(w * 0.05), h - Math.round(h * 0.07));
  }

  function drawQuantum(ctx, w, h, rng, ink, t) {
    ctx.strokeStyle = "rgba(34,211,238,0.18)";
    ctx.lineWidth = 1;
    var gap = Math.max(18, Math.round(w / 28));
    for (var x = 0; x < w; x += gap) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    var cx = w * 0.5;
    var cy = h * 0.46;
    for (var i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.strokeStyle = i % 2 ? ink[2] : ink[3];
      ctx.globalAlpha = 0.35 + (i % 3) * 0.12;
      ctx.lineWidth = 2;
      ctx.ellipse(cx, cy, (0.12 + i * 0.06) * w, (0.08 + i * 0.045) * h, t * Math.PI * 2 * (i % 2 ? 1 : -1) * 0.08, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    var core = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.12);
    core.addColorStop(0, "#f4f7fb");
    core.addColorStop(0.45, ink[2]);
    core.addColorStop(1, "rgba(34,211,238,0)");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.12, 0, Math.PI * 2);
    ctx.fill();
    for (var k = 0; k < 18; k++) {
      var ang = rng() * Math.PI * 2 + t * 2;
      var rad = (0.16 + rng() * 0.28) * w;
      ctx.fillStyle = k % 2 ? ink[4] : ink[2];
      ctx.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad * 0.62, 3, 3);
    }
  }

  function drawCity(ctx, w, h, rng, ink, t) {
    var ground = h * 0.78;
    ctx.fillStyle = ink[3];
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.22 + Math.sin(t * Math.PI * 2) * 6, Math.min(w, h) * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    var x = 0;
    while (x < w) {
      var bw = 28 + rng() * 54;
      var bh = h * (0.18 + rng() * 0.42);
      ctx.fillStyle = rng() > 0.5 ? "#0c1018" : "#141826";
      ctx.fillRect(x, ground - bh, bw - 4, bh);
      ctx.fillStyle = ink[2];
      for (var wy = ground - bh + 8; wy < ground - 8; wy += 12) {
        for (var wx = x + 6; wx < x + bw - 10; wx += 10) {
          if (rng() > 0.45) ctx.fillRect(wx, wy, 3, 4);
        }
      }
      x += bw;
    }
    ctx.fillStyle = ink[0];
    ctx.fillRect(0, ground, w, h - ground);
  }

  function drawSpace(ctx, w, h, rng, ink, t) {
    for (var i = 0; i < 80; i++) {
      ctx.globalAlpha = 0.3 + rng() * 0.7;
      ctx.fillStyle = i % 5 ? "#f4f7fb" : ink[2];
      var sx = rng() * w;
      var sy = rng() * h;
      ctx.fillRect(sx, sy + Math.sin(t * 6 + i) * 1.5, rng() > 0.9 ? 2 : 1, 1);
    }
    ctx.globalAlpha = 1;
    var px = w * 0.62;
    var py = h * 0.42;
    var pr = Math.min(w, h) * 0.22;
    var planet = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.3, pr * 0.1, px, py, pr);
    planet.addColorStop(0, ink[3]);
    planet.addColorStop(1, ink[4]);
    ctx.fillStyle = planet;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(244,247,251,0.7)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(px, py, pr * 1.6, pr * 0.28, -0.4 + t * 0.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawOcean(ctx, w, h, ink, t) {
    for (var band = 0; band < 6; band++) {
      ctx.beginPath();
      ctx.strokeStyle = band % 2 ? ink[2] : ink[4];
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2;
      var y = h * (0.35 + band * 0.1);
      for (var x = 0; x <= w; x += 8) {
        var yy = y + Math.sin(x * 0.02 + t * Math.PI * 2 + band) * (10 + band * 2);
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawNature(ctx, w, h, rng, ink, t) {
    var sunY = h * 0.28 + Math.sin(t * Math.PI * 2) * 8;
    ctx.fillStyle = ink[2];
    ctx.beginPath();
    ctx.arc(w * 0.72, sunY, Math.min(w, h) * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink[1];
    ctx.beginPath();
    ctx.moveTo(0, h * 0.72);
    ctx.quadraticCurveTo(w * 0.25, h * 0.48, w * 0.5, h * 0.7);
    ctx.quadraticCurveTo(w * 0.75, h * 0.9, w, h * 0.58);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.fill();
    ctx.fillStyle = ink[4];
    for (var i = 0; i < 5; i++) {
      var tx = rng() * w;
      var ty = h * 0.62;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + 18, ty + 70);
      ctx.lineTo(tx - 18, ty + 70);
      ctx.fill();
    }
  }

  function drawField(ctx, w, h, rng, ink, t) {
    for (var i = 0; i < 24; i++) {
      var x = rng() * w;
      var y = h * (0.2 + rng() * 0.7) - t * 40;
      y = ((y % h) + h) % h;
      ctx.fillStyle = ink[2 + (i % 3)];
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(x, y, 6 + rng() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function canvasFor(prompt, size, t) {
    var canvas = document.createElement("canvas");
    canvas.width = size[0];
    canvas.height = size[1];
    drawScene(canvas.getContext("2d"), size[0], size[1], prompt, t || 0);
    return canvas;
  }

  function quantize(image, w, h) {
    var data = image.data;
    var idx = new Uint8Array(w * h);
    var used = Object.create(null);
    var palette = [];
    function nearest(r, g, b) {
      var qr = Math.round(r / 51) * 51;
      var qg = Math.round(g / 51) * 51;
      var qb = Math.round(b / 51) * 51;
      var key = qr + "," + qg + "," + qb;
      if (used[key] == null) {
        if (palette.length < 255) {
          used[key] = palette.length;
          palette.push([qr, qg, qb]);
        } else used[key] = 0;
      }
      return used[key];
    }
    for (var i = 0; i < w * h; i++) {
      idx[i] = nearest(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    }
    if (!palette.length) palette.push([0, 0, 0]);
    return { idx: idx, palette: palette };
  }

  function bitsWriter() {
    var bytes = [];
    var acc = 0;
    var n = 0;
    return {
      write: function (code, size) {
        acc = (acc | (code << n)) >>> 0;
        n += size;
        while (n >= 8) {
          bytes.push(acc & 255);
          acc = acc >>> 8;
          n -= 8;
        }
      },
      finish: function () {
        if (n) bytes.push(acc & 255);
        return bytes;
      }
    };
  }

  function lzw(indices, minSize) {
    var clear = 1 << minSize;
    var eoi = clear + 1;
    var codeSize = minSize + 1;
    var next = eoi + 1;
    var dict = Object.create(null);
    var out = bitsWriter();
    out.write(clear, codeSize);
    var prefix = String(indices[0]);
    for (var i = 1; i < indices.length; i++) {
      var k = indices[i];
      var combo = prefix + "," + k;
      if (dict[combo] != null) prefix = combo;
      else {
        var code = prefix.indexOf(",") === -1 ? Number(prefix) : dict[prefix];
        out.write(code, codeSize);
        if (next < 4096) {
          dict[combo] = next++;
          if (next === (1 << codeSize) && codeSize < 12) codeSize++;
        } else {
          out.write(clear, codeSize);
          dict = Object.create(null);
          codeSize = minSize + 1;
          next = eoi + 1;
        }
        prefix = String(k);
      }
    }
    var last = prefix.indexOf(",") === -1 ? Number(prefix) : dict[prefix];
    out.write(last, codeSize);
    out.write(eoi, codeSize);
    return out.finish();
  }

  function subblocks(bytes) {
    var out = [];
    for (var i = 0; i < bytes.length; i += 255) {
      var n = Math.min(255, bytes.length - i);
      out.push(n);
      for (var j = 0; j < n; j++) out.push(bytes[i + j]);
    }
    out.push(0);
    return out;
  }

  function byteStr(list) {
    var s = "";
    for (var i = 0; i < list.length; i++) s += String.fromCharCode(list[i]);
    return s;
  }

  function encodeGif(frames, w, h, delayCs) {
    var first = quantize(frames[0], w, h);
    var table = 7;
    var packed = 0x80 | 0x70 | table;
    var bytes = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, (w >> 8) & 255, h & 255, (h >> 8) & 255, packed, 0, 0];
    var pal = first.palette.slice();
    while (pal.length < 256) pal.push([0, 0, 0]);
    for (var p = 0; p < 256; p++) bytes.push(pal[p][0], pal[p][1], pal[p][2]);
    bytes.push(0x21, 0xff, 0x0b);
    "NETSCAPE2.0".split("").forEach(function (ch) { bytes.push(ch.charCodeAt(0)); });
    bytes.push(3, 1, 0, 0, 0);
    frames.forEach(function (frame, index) {
      var map = index === 0 ? first.idx : remap(frame, w, h, first.palette);
      bytes.push(0x21, 0xf9, 4, 0x04, delayCs & 255, (delayCs >> 8) & 255, 0, 0);
      bytes.push(0x2c, 0, 0, 0, 0, w & 255, (w >> 8) & 255, h & 255, (h >> 8) & 255, 0, 8);
      subblocks(lzw(map, 8)).forEach(function (b) { bytes.push(b); });
    });
    bytes.push(0x3b);
    return new Blob([Uint8Array.from(bytes)], { type: "image/gif" });
  }

  function remap(image, w, h, palette) {
    var data = image.data;
    var idx = new Uint8Array(w * h);
    for (var i = 0; i < w * h; i++) {
      var r = data[i * 4];
      var g = data[i * 4 + 1];
      var b = data[i * 4 + 2];
      var best = 0;
      var bestD = 1e9;
      for (var p = 0; p < palette.length; p++) {
        var dr = r - palette[p][0];
        var dg = g - palette[p][1];
        var db = b - palette[p][2];
        var d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      idx[i] = best;
    }
    return idx;
  }

  function frameImage(prompt, w, h, t) {
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    drawScene(canvas.getContext("2d"), w, h, prompt, t);
    return canvas.getContext("2d").getImageData(0, 0, w, h);
  }

  function makeGif(prompt) {
    var w = 240;
    var h = 135;
    var frames = [];
    for (var i = 0; i < 8; i++) frames.push(frameImage(prompt, w, h, i / 8));
    return encodeGif(frames, w, h, 12);
  }

  function download(filename, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  }

  return {
    drawScene: drawScene,
    canvasFor: canvasFor,
    makeGif: makeGif,
    encodeGif: encodeGif,
    download: download,
    fnv: fnv
  };
});
