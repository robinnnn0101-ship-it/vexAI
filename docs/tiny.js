/* vex-tiny in the browser. Same math as vexai/tiny.py. No network calls. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VexTiny = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var TOKEN = /[a-z0-9]+(?:[.'-][a-z0-9]+)*|[?!,]/g;
  var MATH = /^[0-9.\s+\-*/()]+$/;

  function normalize(text) {
    text = String(text || "").toLowerCase().replace(/\u2019/g, "'");
    text = text.replace(/[^a-z0-9?.!,'\-\s]+/g, " ");
    return text.replace(/\s+/g, " ").trim();
  }

  function tokenize(text) {
    return normalize(text).match(TOKEN) || [];
  }

  function fnv32(bytes) {
    var h = 2166136261;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function charFeatures(text, dim) {
    var raw = " " + normalize(text) + " ";
    var vec = new Float64Array(dim);
    if (raw.length < 3 || dim <= 0) return vec;
    for (var i = 0; i < raw.length - 2; i++) {
      var gram = [];
      for (var k = 0; k < 3; k++) gram.push(raw.charCodeAt(i + k) & 255);
      var bucket = fnv32(gram) % dim;
      var signed = fnv32([115].concat(gram));
      vec[bucket] += (signed & 1) === 0 ? 1 : -1;
    }
    var norm = 0;
    for (var n = 0; n < dim; n++) norm += vec[n] * vec[n];
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (var j = 0; j < dim; j++) vec[j] /= norm;
    }
    return vec;
  }

  function decodeF32(b64) {
    var bin;
    if (typeof atob === "function") bin = atob(b64);
    else bin = Buffer.from(b64, "base64").toString("binary");
    var view = new DataView(new ArrayBuffer(bin.length));
    var bytes = new Uint8Array(view.buffer);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 255;
    var out = new Float64Array(bin.length / 4);
    for (var j = 0; j < out.length; j++) out[j] = view.getFloat32(j * 4, true);
    return out;
  }

  function matvec(matrix, rows, cols, vec) {
    var out = new Float64Array(rows);
    for (var r = 0; r < rows; r++) {
      var off = r * cols;
      var total = 0;
      for (var c = 0; c < cols; c++) total += matrix[off + c] * vec[c];
      out[r] = total;
    }
    return out;
  }

  function dot(a, b, off) {
    var total = 0;
    for (var i = 0; i < b.length; i++) total += a[off + i] * b[i];
    return total;
  }

  function tryArith(text) {
    var raw = String(text || "").trim();
    if (!raw || !MATH.test(raw)) return null;
    var i = 0;
    function skip() {
      while (raw[i] === " ") i++;
    }
    function parseExpr() {
      var left = parseTerm();
      for (;;) {
        skip();
        var op = raw[i];
        if (op !== "+" && op !== "-") break;
        i++;
        var right = parseTerm();
        left = op === "+" ? left + right : left - right;
      }
      return left;
    }
    function parseTerm() {
      var left = parseUnary();
      for (;;) {
        skip();
        var op = raw[i];
        if (op !== "*" && op !== "/") break;
        i++;
        var right = parseUnary();
        left = op === "*" ? left * right : left / right;
      }
      return left;
    }
    function parseUnary() {
      skip();
      if (raw[i] === "+") {
        i++;
        return parseUnary();
      }
      if (raw[i] === "-") {
        i++;
        return -parseUnary();
      }
      return parsePrimary();
    }
    function parsePrimary() {
      skip();
      if (raw[i] === "(") {
        i++;
        var inner = parseExpr();
        skip();
        if (raw[i] !== ")") throw new Error("paren");
        i++;
        return inner;
      }
      var start = i;
      if (raw[i] === ".") i++;
      while ((raw[i] >= "0" && raw[i] <= "9") || raw[i] === ".") i++;
      if (start === i) throw new Error("num");
      var value = Number(raw.slice(start, i));
      if (!isFinite(value)) throw new Error("num");
      return value;
    }
    try {
      var value = parseExpr();
      skip();
      if (i !== raw.length || typeof value !== "number" || !isFinite(value)) return null;
      if (Math.abs(value - Math.round(value)) < 1e-9) return String(Math.round(value));
      return String(value);
    } catch (err) {
      return null;
    }
  }

  function load(meta) {
    var embedDim = meta.embed_dim;
    var hidden = meta.hidden;
    var charDim = meta.char_dim;
    var embed = decodeF32(meta.weights.embed);
    var W1 = decodeF32(meta.weights.W1);
    var b1 = decodeF32(meta.weights.b1);
    var proto = decodeF32(meta.weights.proto);
    var protoY = meta.proto_y;
    var stoi = Object.create(null);
    meta.tokens.forEach(function (tok, i) { stoi[tok] = i; });
    var unk = meta.unk_id;
    var protoNorm = [];
    for (var p = 0; p < protoY.length; p++) {
      var acc = 0;
      var off = p * hidden;
      for (var h = 0; h < hidden; h++) acc += proto[off + h] * proto[off + h];
      protoNorm.push(Math.sqrt(acc) + 1e-8);
    }

    function tokenIds(text) {
      return tokenize(text).map(function (tok) {
        return Object.prototype.hasOwnProperty.call(stoi, tok) ? stoi[tok] : unk;
      });
    }

    function features(text) {
      var ids = tokenIds(text);
      var mean = new Float64Array(embedDim);
      if (ids.length) {
        for (var t = 0; t < ids.length; t++) {
          var off = ids[t] * embedDim;
          for (var d = 0; d < embedDim; d++) mean[d] += embed[off + d];
        }
        for (var k = 0; k < embedDim; k++) mean[k] /= ids.length;
      }
      var chars = charFeatures(text, charDim);
      var feat = new Float64Array(embedDim + charDim);
      feat.set(mean, 0);
      feat.set(chars, embedDim);
      return feat;
    }

    function hiddenOf(text) {
      var feat = features(text);
      var pre = matvec(W1, hidden, embedDim + charDim, feat);
      var out = new Float64Array(hidden);
      for (var i = 0; i < hidden; i++) out[i] = Math.tanh(pre[i] + b1[i]);
      return out;
    }

    function nearest(text) {
      var vec = hiddenOf(text);
      var hn = Math.sqrt(dot(vec, vec, 0)) + 1e-8;
      var bestI = 0;
      var bestS = -2;
      for (var i = 0; i < protoY.length; i++) {
        var sim = dot(proto, vec, i * hidden) / (protoNorm[i] * hn);
        if (sim > bestS) {
          bestS = sim;
          bestI = protoY[i];
        }
      }
      return { label: bestI, sim: bestS };
    }

    function answer(text) {
      var arith = tryArith(text);
      if (arith !== null) return arith;
      if (!tokenize(text).length) return meta.answers[meta.oos_index];
      var hit = nearest(text);
      var label = hit.sim < meta.threshold ? meta.oos_index : hit.label;
      return meta.answers[label];
    }

    return { answer: answer, nearest: nearest, meta: meta };
  }

  return { load: load, tokenize: tokenize, tryArith: tryArith };
});
