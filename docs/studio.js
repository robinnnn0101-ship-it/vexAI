(function () {
  var logEl = document.getElementById("log");
  var intro = document.getElementById("intro");
  var chips = document.getElementById("chips");
  var form = document.getElementById("form");
  var box = document.getElementById("box");
  var send = document.getElementById("send");
  var status = document.getElementById("status");
  var stage = document.getElementById("stage");
  var view = document.getElementById("view");
  var actions = document.getElementById("actions");
  var screen = document.getElementById("screen");
  var qbox = document.getElementById("quantum-box");
  var model = null;
  var mode = "chat";
  var listening = false;
  var recognizer = null;
  var dontKnow = "";

  var CHIPS = {
    chat: ["Is vexAI free?", "How do I run it?", "Who are you?", "What can you do?"],
    talk: ["Start listening", "Stop", "ping"],
    search: ["Ada Lovelace", "Quantum computing", "Capital of France"],
    image: ["cyan quantum rings", "neon city at night", "planet with a ring"],
    video: ["orbit of a pale planet", "neon city"],
    gif: ["quantum rings", "ocean waves"],
    voice: ["Read the token policy"],
    control: ["search Ada Lovelace", "image quantum rings", "quantum bell", "tour"],
    quantum: ["Bell pair"]
  };

  function setStatus(text) { status.textContent = text; }

  function clearIntro() {
    if (intro) intro.remove();
    intro = null;
  }

  function paintChips() {
    chips.innerHTML = "";
    (CHIPS[mode] || []).forEach(function (label) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", function () { submit(label); });
      chips.appendChild(b);
    });
  }

  function add(kind, who, text, link) {
    clearIntro();
    var label = document.createElement("div");
    label.className = "who";
    label.textContent = who;
    var wrap = document.createElement("div");
    wrap.className = "msg " + kind;
    var bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    if (link) {
      bubble.appendChild(document.createElement("br"));
      var a = document.createElement("a");
      a.href = link;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.textContent = link;
      bubble.appendChild(a);
    }
    wrap.appendChild(bubble);
    logEl.appendChild(label);
    logEl.appendChild(wrap);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function setMode(next) {
    mode = next;
    Array.prototype.forEach.call(document.querySelectorAll("#modes button"), function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-mode") === next);
    });
    var show = next === "image" || next === "video" || next === "gif" || next === "quantum" || next === "control";
    stage.hidden = !show;
    view.hidden = !(next === "image" || next === "video" || next === "gif");
    qbox.hidden = next !== "quantum";
    screen.hidden = true;
    actions.innerHTML = "";
    qbox.innerHTML = "";
    if (next === "quantum") buildQuantum();
    if (next === "control") buildControl();
    if (next === "voice") buildVoice();
    paintChips();
    var hints = {
      chat: "Ask about vexAI. Unknown world questions fall through to Wikipedia.",
      talk: "Speech recognition in Chrome may be processed by the browser vendor.",
      search: "Quotes Wikipedia. No live weather, prices, or scores.",
      image: "Drawn on this device. Not a photo model.",
      video: "A short WebM of that drawing, if the browser can record.",
      gif: "An animated GIF made here. Not the Giphy catalog.",
      voice: "Text to speech stays in the browser.",
      control: "Drives this page only. It cannot control your computer.",
      quantum: "A 6-qubit statevector simulator. Not a quantum cloud."
    };
    setStatus(hints[next] || "");
  }

  function commandOf(text) {
    var s = String(text || "").trim();
    var low = s.toLowerCase();
    if (/^(tour|show me what you can do|demo)$/.test(low)) return { type: "tour" };
    if (/^(stop|stop talking|stop listening)$/.test(low)) return { type: "stop" };
    if (/^(clear|reset)$/.test(low)) return { type: "clear" };
    if (/^(listen|start listening)$/.test(low)) return { type: "listen" };
    if (/^bell( pair)?$/.test(low) || low === "quantum bell") return { type: "bell" };
    var tail = function (m) { return s.slice(s.length - m[1].length).trim(); };
    var m = low.match(/^(?:search|look up|wiki)\s+(.+)/);
    if (m) return { type: "search", q: tail(m) };
    m = low.match(/^(?:image|draw|picture)\s+(?:of\s+)?(.+)/);
    if (m) return { type: "image", q: tail(m) };
    m = low.match(/^(?:gif|giphy)\s+(?:of\s+)?(.+)/);
    if (m) return { type: "gif", q: tail(m) };
    m = low.match(/^(?:video|film|animate)\s+(?:of\s+)?(.+)/);
    if (m) return { type: "video", q: tail(m) };
    m = low.match(/^(?:say|speak|read)\s+(.+)/);
    if (m) return { type: "speak", q: s.replace(/^(?:say|speak|read)\s+/i, "") };
    if (low === "share screen" || low === "share my screen") return { type: "screen" };
    return null;
  }

  function button(label, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ghost";
    b.textContent = label;
    b.addEventListener("click", fn);
    actions.appendChild(b);
    return b;
  }

  function showPicture(prompt) {
    setMode("image");
    VexMedia.drawScene(view.getContext("2d"), view.width, view.height, prompt, 0);
    button("Download PNG", function () {
      view.toBlob(function (blob) { VexMedia.download("vex-image.png", blob); });
    });
    add("sys", "image", "Local picture ready. It is generative art, not a photograph.");
  }

  function showGif(prompt) {
    setMode("gif");
    VexMedia.drawScene(view.getContext("2d"), view.width, view.height, prompt, 0);
    add("sys", "gif", "Building a GIF on this device…");
    setTimeout(function () {
      var blob = VexMedia.makeGif(prompt);
      button("Download GIF", function () { VexMedia.download("vex.gif", blob); });
      button("Open Giphy search", function () {
        window.open("https://giphy.com/search/" + encodeURIComponent(prompt), "_blank", "noreferrer");
      });
      add("sys", "gif", "GIF ready. This is not the Giphy catalog. The other button just opens their site.");
    }, 30);
  }

  function showVideo(prompt) {
    setMode("video");
    if (!view.captureStream || typeof MediaRecorder === "undefined") {
      add("sys", "video", "This browser cannot record a WebM. Use GIF mode instead.");
      showGif(prompt);
      return;
    }
    var t0 = performance.now();
    var stream = view.captureStream(12);
    var rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : undefined });
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      var blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
      button("Download WebM", function () { VexMedia.download("vex-clip.webm", blob); });
      add("sys", "video", "Clip ready. It is the local drawing in motion, not a film model.");
    };
    rec.start();
    function frame(now) {
      var t = Math.min(1, (now - t0) / 3000);
      VexMedia.drawScene(view.getContext("2d"), view.width, view.height, prompt, t);
      if (t < 1) requestAnimationFrame(frame);
      else rec.stop();
    }
    requestAnimationFrame(frame);
  }

  function speak(text) {
    return new Promise(function (resolve) {
      if (!window.speechSynthesis) return resolve();
      var u = new SpeechSynthesisUtterance(String(text || "").slice(0, 500));
      u.lang = "en-US";
      u.onend = resolve;
      u.onerror = resolve;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    });
  }

  function buildVoice() {
    stage.hidden = false;
    view.hidden = true;
    qbox.hidden = false;
    qbox.innerHTML = "";
    var area = document.createElement("textarea");
    area.value = "vexAI is free for everyone. Local models are unmetered.";
    area.style.width = "min(960px, 100%)";
    area.style.minHeight = "80px";
    qbox.appendChild(area);
    button("Speak", function () { speak(area.value); });
  }

  function buildControl() {
    stage.hidden = false;
    view.hidden = true;
    screen.hidden = false;
    button("Share a window", shareScreen);
    button("Run the tour", function () { tour(); });
    add("sys", "control", "Commands: search …, image …, video …, gif …, speak …, quantum bell, tour, stop. Sharing a window only previews it here. There is no vision model, so I will not pretend to see what is on it.");
  }

  function shareScreen() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      add("sys", "control", "This browser cannot share a window.");
      return;
    }
    navigator.mediaDevices.getDisplayMedia({ video: true }).then(function (stream) {
      screen.hidden = false;
      screen.srcObject = stream;
      add("sys", "control", "Preview is local. I am not describing the picture, because I cannot see it.");
    }).catch(function () {
      add("sys", "control", "Screen share was cancelled.");
    });
  }

  var qState = { n: 2, gates: [] };

  function buildQuantum() {
    qbox.innerHTML = "";
    actions.innerHTML = "";
    var gates = document.createElement("div");
    gates.className = "qgates";
    qbox.appendChild(gates);
    var probs = document.createElement("div");
    probs.className = "probs";
    qbox.appendChild(probs);
    function paint() {
      gates.innerHTML = "";
      if (!qState.gates.length) gates.textContent = "Empty circuit. |0…0⟩ with probability 1.";
      qState.gates.forEach(function (g, i) {
        var s = document.createElement("span");
        s.textContent = g.op === "CNOT" ? "CNOT " + g.c + "→" + g.t : g.op + " q" + g.q;
        gates.appendChild(s);
        var x = document.createElement("button");
        x.type = "button";
        x.className = "ghost";
        x.textContent = "remove";
        x.addEventListener("click", function () { qState.gates.splice(i, 1); paint(); runCircuit(probs); });
        gates.appendChild(x);
      });
    }
    function addGate(g) { qState.gates.push(g); paint(); runCircuit(probs); }
    [["H", 0], ["X", 0], ["Z", 0]].forEach(function (pair) {
      button(pair[0] + " on q0", function () { addGate({ op: pair[0], q: 0 }); });
    });
    button("H on q1", function () { addGate({ op: "H", q: 1 }); });
    button("CNOT 0→1", function () { addGate({ op: "CNOT", c: 0, t: 1 }); });
    button("Bell pair", function () {
      qState.n = 2;
      qState.gates = [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }];
      paint();
      runCircuit(probs);
    });
    button("Reset", function () { qState.gates = []; paint(); runCircuit(probs); });
    paint();
    runCircuit(probs);
  }

  function runCircuit(probsEl) {
    var target = probsEl || qbox.querySelector(".probs");
    if (!target) return;
    var out = VexQuantum.run(qState.n, qState.gates);
    target.innerHTML = "";
    out.probs.forEach(function (p, i) {
      if (p < 0.0005) return;
      var row = document.createElement("div");
      row.className = "prob";
      var name = document.createElement("span");
      name.textContent = "|" + VexQuantum.bits(i, qState.n) + "⟩ " + (p * 100).toFixed(1) + "%";
      var bar = document.createElement("div");
      bar.className = "bar";
      var fill = document.createElement("span");
      fill.style.width = Math.min(100, p * 100) + "%";
      bar.appendChild(fill);
      row.appendChild(name);
      row.appendChild(bar);
      target.appendChild(row);
    });
  }

  function isDontKnow(text) {
    return String(text || "").indexOf("I don't know that") === 0 || String(text || "").indexOf("I don't have") === 0;
  }

  function replyFromModel(question) {
    var answer = model.answer(question);
    if (!isDontKnow(answer)) {
      add("bot", "vex-tiny", answer);
      return Promise.resolve(answer);
    }
    return VexSearch.lookup(question).then(function (hit) {
      if (hit.ok) {
        var text = hit.extract + "\n\nSource: Wikipedia. This can be incomplete. Open the article before you rely on it.";
        add("bot", "wikipedia", text, hit.url);
        return text;
      }
      add("bot", "vex-tiny", hit.text || answer);
      return hit.text || answer;
    });
  }

  function submit(text) {
    var question = String(text || "").trim();
    if (!question || !model) return;
    add("user", "you", question);
    var cmd = commandOf(question);
    if (cmd) return runCommand(cmd);
    if (mode === "search") return runCommand({ type: "search", q: question });
    if (mode === "image") return runCommand({ type: "image", q: question });
    if (mode === "video") return runCommand({ type: "video", q: question });
    if (mode === "gif") return runCommand({ type: "gif", q: question });
    if (mode === "voice") return speak(question);
    if (mode === "quantum" && /bell/i.test(question)) return runCommand({ type: "bell" });
    replyFromModel(question).then(function (spoken) {
      if (mode === "talk") speak(spoken);
    });
  }

  function runCommand(cmd) {
    if (cmd.type === "stop") {
      listening = false;
      if (recognizer) recognizer.stop();
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      add("sys", "control", "Stopped.");
      return;
    }
    if (cmd.type === "clear") {
      logEl.innerHTML = "";
      chips = document.createElement("div");
      chips.id = "chips";
      chips.className = "chips";
      logEl.appendChild(chips);
      paintChips();
      return;
    }
    if (cmd.type === "listen") return startTalk();
    if (cmd.type === "search") {
      setMode("search");
      add("sys", "control", "Searching Wikipedia for “" + cmd.q + "”.");
      return VexSearch.lookup(cmd.q).then(function (hit) {
        if (hit.ok) add("bot", "wikipedia", hit.extract + "\n\nSource: Wikipedia. Check the article.", hit.url);
        else add("bot", "search", hit.text);
      });
    }
    if (cmd.type === "image") return showPicture(cmd.q);
    if (cmd.type === "gif") return showGif(cmd.q);
    if (cmd.type === "video") return showVideo(cmd.q);
    if (cmd.type === "speak") return speak(cmd.q);
    if (cmd.type === "screen") return shareScreen();
    if (cmd.type === "bell") {
      setMode("quantum");
      qState.n = 2;
      qState.gates = [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }];
      buildQuantum();
      add("sys", "quantum", "Bell pair: H on qubit 0, then CNOT onto qubit 1. |00⟩ and |11⟩ should each be about 50%.");
      return;
    }
    if (cmd.type === "tour") return tour();
  }

  function tour() {
    add("sys", "control", "Tour: Wikipedia, then a Bell pair, then a local picture. I am clicking the studio, not your computer.");
    return VexSearch.lookup("Ada Lovelace").then(function (hit) {
      setMode("search");
      if (hit.ok) add("bot", "wikipedia", hit.extract, hit.url);
      setMode("quantum");
      qState = { n: 2, gates: [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }] };
      buildQuantum();
      add("sys", "quantum", "That circuit is entanglement, not a chat answer.");
      showPicture("cyan quantum rings");
    });
  }

  function startTalk() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) {
      add("sys", "talk", "This browser has no speech recognizer. Type instead, or use Voice mode to hear text.");
      return;
    }
    listening = true;
    setMode("talk");
    recognizer = new R();
    recognizer.lang = "en-US";
    recognizer.onresult = function (event) {
      var said = event.results[0][0].transcript;
      listening = false;
      submit(said);
    };
    recognizer.onerror = function () {
      listening = false;
      add("sys", "talk", "I didn't catch that. Chrome may also block the mic until you allow it.");
    };
    recognizer.start();
    add("sys", "talk", "Listening. One phrase, then I answer.");
  }

  document.getElementById("modes").addEventListener("click", function (event) {
    var btn = event.target.closest("button");
    if (!btn) return;
    setMode(btn.getAttribute("data-mode"));
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var value = box.value;
    box.value = "";
    submit(value);
  });

  box.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  fetch("vex-tiny.json").then(function (res) {
    if (!res.ok) throw new Error("load");
    return res.json();
  }).then(function (meta) {
    model = VexTiny.load(meta);
    dontKnow = meta.answers[meta.oos_index];
    send.disabled = false;
    setMode("chat");
    setStatus("Ready · " + meta.param_count.toLocaleString() + " parameters · billed 0 · Wikipedia when the handbook doesn't know");
  }).catch(function () {
    setStatus("The model file did not load.");
  });
})();
