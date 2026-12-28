/* Statevector simulator. Complex amplitudes are pairs [re, im]. Qubit 0 is the least significant bit. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VexQuantum = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var S2 = 1 / Math.sqrt(2);

  function zeros(n) {
    var state = new Float64Array(2 * (1 << n));
    state[0] = 1;
    return state;
  }

  function cmul(a, b) {
    return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  }

  function cadd(a, b) {
    return [a[0] + b[0], a[1] + b[1]];
  }

  function amp(state, i) {
    return [state[i * 2], state[i * 2 + 1]];
  }

  function put(state, i, v) {
    state[i * 2] = v[0];
    state[i * 2 + 1] = v[1];
  }

  function apply1(state, n, q, g) {
    var bit = 1 << q;
    var next = new Float64Array(state.length);
    var size = 1 << n;
    for (var i = 0; i < size; i++) {
      if (i & bit) continue;
      var j = i | bit;
      var a = amp(state, i);
      var b = amp(state, j);
      put(next, i, cadd(cmul(g[0][0], a), cmul(g[0][1], b)));
      put(next, j, cadd(cmul(g[1][0], a), cmul(g[1][1], b)));
    }
    return next;
  }

  function H(state, n, q) {
    var s = S2;
    return apply1(state, n, q, [[[s, 0], [s, 0]], [[s, 0], [-s, 0]]]);
  }

  function X(state, n, q) {
    return apply1(state, n, q, [[[0, 0], [1, 0]], [[1, 0], [0, 0]]]);
  }

  function Z(state, n, q) {
    return apply1(state, n, q, [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]]);
  }

  function CNOT(state, n, control, target) {
    if (control === target) return state;
    var cbit = 1 << control;
    var tbit = 1 << target;
    var next = new Float64Array(state.length);
    var size = 1 << n;
    for (var i = 0; i < size; i++) {
      var j = (i & cbit) ? (i ^ tbit) : i;
      next[j * 2] = state[i * 2];
      next[j * 2 + 1] = state[i * 2 + 1];
    }
    return next;
  }

  function run(n, gates) {
    var state = zeros(n);
    gates.forEach(function (gate) {
      if (gate.op === "H") state = H(state, n, gate.q);
      else if (gate.op === "X") state = X(state, n, gate.q);
      else if (gate.op === "Z") state = Z(state, n, gate.q);
      else if (gate.op === "CNOT") state = CNOT(state, n, gate.c, gate.t);
    });
    var size = 1 << n;
    var probs = [];
    for (var i = 0; i < size; i++) {
      var re = state[i * 2];
      var im = state[i * 2 + 1];
      probs.push(re * re + im * im);
    }
    return { state: state, probs: probs };
  }

  function bits(i, n) {
    var s = i.toString(2);
    while (s.length < n) s = "0" + s;
    return s.split("").reverse().join("");
  }

  return { run: run, bits: bits, bell: function () { return run(2, [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }]); } };
});
