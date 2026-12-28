(function () {
  var mode = "chat";
  var model = null;
  var picture = "";
  var recognizer = null;
  var gates = [];
  var view = document.getElementById("view");
  var box = document.getElementById("box");
  var go = document.getElementById("go");
  var form = document.getElementById("form");
  var hint = document.getElementById("hint");
  var dock = document.getElementById("dock");
  var png = document.getElementById("png");
  var gif = document.getElementById("gif");
  var video = document.getElementById("video");

  var HINT = {
    chat: "Questions about vexAI stay on device. Other facts are the source text.",
    talk: "Listen uses the microphone once. Chrome may send that audio to the browser vendor.",
    search: "Wikipedia introduction, or a live temperature when you name a city.",
    image: "Draw makes the picture here. PNG, GIF, and video all use that picture.",
    voice: "Speak reads this box aloud. Stop cuts it off. Nothing is uploaded.",
    quantum: "H, X, Z, and CNOT are applied in order. Bell pair is H on qubit 0, then CNOT onto qubit 1."
  };
  var PLACE = {
    chat: "Ask something",
    talk: "Or type, and I will answer aloud",
    search: "Search, or weather in a city",
    image: "Describe a picture",
    voice: "Text to read aloud",
    quantum: ""
  };
  var ACTION = { chat: "Send", talk: "Listen", search: "Search", image: "Draw", voice: "Speak", quantum: "Run" };

  function say(text) { hint.textContent = text || ""; }

  function slash(raw) {
    var text = String(raw || "").trim();
    if (!text || text.charAt(0) !== "/") return null;
    var body = text.slice(1).trim();
    var cut = body.indexOf(" ");
    var name = (cut === -1 ? body : body.slice(0, cut)).toLowerCase();
    var rest = cut === -1 ? "" : body.slice(cut + 1).trim();
    var alias = { draw: "image", picture: "image", speak: "voice", say: "voice", wiki: "search", gif: "image", video: "image" };
    if (name === "stop") return { name: "stop", rest: "" };
    if (name === "bell") return { name: "bell", rest: "" };
    name = alias[name] || name;
    if (["chat", "talk", "search", "image", "voice", "quantum"].indexOf(name) === -1) return { name: "bad", rest: "" };
    return { name: name, rest: rest };
  }

  function setPressed(next) {
    Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-mode") === next ? "true" : "false");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".panel"), function (panel) {
      panel.hidden = panel.getAttribute("data-panel") !== next;
    });
  }

  function retitle() {
    if (mode === "talk" && box.value.trim()) go.textContent = "Send";
    else go.textContent = ACTION[mode];
  }

  function setMode(next) {
    stopListen();
    mode = next;
    setPressed(next);
    dock.hidden = next === "quantum";
    box.placeholder = PLACE[next];
    retitle();
    say(HINT[next]);
    if (next !== "quantum") box.focus();
  }

  function addMsg(log, role, who, text, url) {
    if (log.id === "chat-log") {
      var hero = document.getElementById("chat-empty");
      if (hero) hero.remove();
    }
    var wrap = document.createElement("div");
    wrap.className = "msg " + role;
    var name = document.createElement("div");
    name.className = "who";
    name.textContent = who;
    var p = document.createElement("p");
    p.textContent = text;
    wrap.appendChild(name);
    wrap.appendChild(p);
    if (url) {
      var a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.textContent = "Open source";
      wrap.appendChild(a);
    }
    log.appendChild(wrap);
    wrap.scrollIntoView({ block: "nearest" });
  }

  function dontKnow(text) {
    text = String(text || "");
    return text.indexOf("I don't know that") === 0 || text.indexOf("I don't have") === 0;
  }

  function showAnswer(log, question, spoken) {
    function paint(who, text, url) {
      addMsg(log, "bot", who, text, url);
      if (spoken) speak(text);
    }
    if (!model) {
      return VexSearch.lookup(question).then(function (hit) {
        if (hit.ok) paint(hit.title || "Source", hit.extract, hit.url);
        else paint("vexAI", hit.text);
      });
    }
    var local = model.answer(question);
    var live = /\b(weather|forecast|temperature)\b/i.test(question) || dontKnow(local);
    if (!live) {
      paint("vex-tiny", local);
      return Promise.resolve();
    }
    say("Looking it up…");
    return VexSearch.lookup(question).then(function (hit) {
      say(HINT[mode]);
      if (hit.ok) paint(hit.title || "Source", hit.extract, hit.url);
      else paint("vexAI", hit.text || local);
    });
  }

  function speak(text) {
    return new Promise(function (resolve) {
      if (!window.speechSynthesis) {
        say("This browser cannot speak.");
        resolve();
        return;
      }
      var utter = new SpeechSynthesisUtterance(String(text || "").slice(0, 500));
      utter.lang = "en-US";
      var pick = document.getElementById("voice-pick");
      if (pick && pick.value) {
        var voice = window.speechSynthesis.getVoices().filter(function (item) { return item.name === pick.value; })[0];
        if (voice) utter.voice = voice;
      }
      utter.onend = resolve;
      utter.onerror = resolve;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    });
  }

  function stopSpeak() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  function stopListen() {
    if (recognizer) {
      recognizer.onresult = null;
      recognizer.onerror = null;
      try { recognizer.stop(); } catch (err) { /* already stopped */ }
      recognizer = null;
    }
  }

  function listen() {
    var Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) {
      say("This browser has no microphone recognition. Type instead, or use Voice to hear text.");
      return;
    }
    stopListen();
    stopSpeak();
    recognizer = new Rec();
    recognizer.lang = "en-US";
    recognizer.onresult = function (event) {
      var said = event.results[0][0].transcript;
      recognizer = null;
      retitle();
      addMsg(document.getElementById("talk-log"), "user", "You", said);
      showAnswer(document.getElementById("talk-log"), said, true);
    };
    recognizer.onerror = function () {
      recognizer = null;
      retitle();
      say("No speech detected, or the microphone was blocked.");
    };
    recognizer.start();
    go.textContent = "Listening…";
    say("Listening. Say one sentence.");
  }

  function draw(prompt) {
    picture = String(prompt || "").trim();
    if (!picture) {
      say("Describe a picture first.");
      return;
    }
    VexMedia.drawScene(view.getContext("2d"), view.width, view.height, picture, 0);
    view.hidden = false;
    png.disabled = false;
    gif.disabled = false;
    video.disabled = false;
    say("Picture ready. Download PNG, GIF, or video.");
  }

  function downloadPng() {
    if (!picture) return;
    view.toBlob(function (blob) {
      if (!blob) { say("Could not export the PNG."); return; }
      VexMedia.download("vex-image.png", blob);
      say("PNG downloaded.");
    });
  }

  function downloadGif() {
    if (!picture || gif.disabled) return;
    gif.disabled = true;
    gif.textContent = "Making GIF…";
    setTimeout(function () {
      try {
        VexMedia.download("vex.gif", VexMedia.makeGif(picture));
        say("GIF downloaded. It is drawn here, not pulled from Giphy.");
      } catch (err) {
        say("Could not build the GIF.");
      }
      gif.disabled = false;
      gif.textContent = "Download GIF";
    }, 40);
  }

  function downloadVideo() {
    if (!picture || video.disabled) return;
    if (!view.captureStream || typeof MediaRecorder === "undefined") {
      say("This browser cannot record video. Download a GIF instead.");
      return;
    }
    var mime = "";
    if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8")) mime = "video/webm;codecs=vp8";
    else if (MediaRecorder.isTypeSupported("video/webm")) mime = "video/webm";
    var rec;
    try {
      rec = new MediaRecorder(view.captureStream(12), mime ? { mimeType: mime } : undefined);
    } catch (err) {
      say("This browser cannot record video. Download a GIF instead.");
      return;
    }
    var chunks = [];
    video.disabled = true;
    video.textContent = "Recording…";
    rec.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    rec.onstop = function () {
      video.disabled = false;
      video.textContent = "Download video";
      var blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
      if (!blob.size) { say("The recording was empty. Download a GIF instead."); return; }
      VexMedia.download("vex-clip.webm", blob);
      say("Video downloaded.");
    };
    rec.start();
    var started = performance.now();
    function frame(now) {
      var t = Math.min(1, (now - started) / 2800);
      VexMedia.drawScene(view.getContext("2d"), view.width, view.height, picture, t);
      if (t < 1) requestAnimationFrame(frame);
      else rec.stop();
    }
    requestAnimationFrame(frame);
  }

  function searchFor(query) {
    var q = String(query || "").trim();
    if (!q) { say("Type what you want to look up."); return; }
    var empty = document.getElementById("search-empty");
    if (empty) empty.remove();
    say("Looking it up…");
    VexSearch.lookup(q).then(function (hit) {
      say(HINT.search);
      var card = document.createElement("article");
      card.className = "card";
      var title = document.createElement("h2");
      title.textContent = hit.title || "Result";
      var body = document.createElement("p");
      body.textContent = hit.ok ? hit.extract : hit.text;
      card.appendChild(title);
      card.appendChild(body);
      if (hit.ok && hit.url) {
        var link = document.createElement("a");
        link.href = hit.url;
        link.target = "_blank";
        link.rel = "noreferrer";
        link.textContent = "Open source";
        card.appendChild(document.createElement("br"));
        card.appendChild(link);
      }
      var log = document.getElementById("search-log");
      log.insertBefore(card, log.firstChild);
    });
  }

  function paintCircuit() {
    var line = document.getElementById("circuit");
    if (!gates.length) line.textContent = "Empty circuit. |00⟩ probability is 1.";
    else {
      line.textContent = gates.map(function (gate) {
        return gate.op === "CNOT" ? "CNOT " + gate.c + "→" + gate.t : gate.op + " q" + gate.q;
      }).join("  ·  ");
    }
    var out = VexQuantum.run(2, gates);
    var host = document.getElementById("probs");
    host.innerHTML = "";
    out.probs.forEach(function (prob, index) {
      if (prob < 0.0005) return;
      var row = document.createElement("div");
      row.className = "prob";
      var label = document.createElement("span");
      label.textContent = "|" + VexQuantum.bits(index, 2) + "⟩  " + (prob * 100).toFixed(1) + "%";
      var bar = document.createElement("div");
      bar.className = "bar";
      var fill = document.createElement("span");
      fill.style.width = Math.min(100, prob * 100) + "%";
      bar.appendChild(fill);
      row.appendChild(label);
      row.appendChild(bar);
      host.appendChild(row);
    });
  }

  function addGate(gate) {
    gates.push(gate);
    paintCircuit();
  }

  function runBell() {
    gates = [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }];
    paintCircuit();
    say("Bell pair. |00⟩ and |11⟩ should each be about 50%.");
  }

  function wireGates() {
    var host = document.getElementById("gates");
    [
      ["H q0", function () { addGate({ op: "H", q: 0 }); }],
      ["X q0", function () { addGate({ op: "X", q: 0 }); }],
      ["Z q0", function () { addGate({ op: "Z", q: 0 }); }],
      ["H q1", function () { addGate({ op: "H", q: 1 }); }],
      ["CNOT 0→1", function () { addGate({ op: "CNOT", c: 0, t: 1 }); }],
      ["Bell pair", runBell],
      ["Reset", function () { gates = []; paintCircuit(); say(HINT.quantum); }]
    ].forEach(function (item) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = item[0];
      button.addEventListener("click", item[1]);
      host.appendChild(button);
    });
    paintCircuit();
  }

  function suggestions(id, rows, fn) {
    var host = document.getElementById(id);
    rows.forEach(function (label) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", function () { fn(label); });
      host.appendChild(button);
    });
  }

  function fillVoices() {
    var pick = document.getElementById("voice-pick");
    if (!window.speechSynthesis || pick.options.length) return;
    var voices = window.speechSynthesis.getVoices();
    if (!voices.length) return;
    voices.forEach(function (voice) {
      var option = document.createElement("option");
      option.value = voice.name;
      option.textContent = voice.name;
      pick.appendChild(option);
    });
  }

  function submit(raw) {
    var text = String(raw || "").trim();
    var cmd = slash(text);
    if (cmd) {
      box.value = "";
      retitle();
      if (cmd.name === "bad") { say("Unknown command. Use /search, /image, /speak, /bell, or /stop."); return; }
      if (cmd.name === "stop") { stopListen(); stopSpeak(); say("Stopped."); return; }
      if (cmd.name === "bell") { setMode("quantum"); runBell(); return; }
      setMode(cmd.name);
      if (cmd.name === "search" && cmd.rest) searchFor(cmd.rest);
      else if (cmd.name === "image" && cmd.rest) draw(cmd.rest);
      else if (cmd.name === "voice" && cmd.rest) { box.value = cmd.rest; speak(cmd.rest); }
      else if ((cmd.name === "chat" || cmd.name === "talk") && cmd.rest) {
        var log = document.getElementById(cmd.name + "-log");
        addMsg(log, "user", "You", cmd.rest);
        showAnswer(log, cmd.rest, cmd.name === "talk");
      }
      return;
    }
    if (!text && mode === "talk") { listen(); return; }
    if (!text) { say("Type something first."); return; }
    box.value = "";
    retitle();
    if (mode === "chat" || mode === "talk") {
      var thread = document.getElementById(mode + "-log");
      addMsg(thread, "user", "You", text);
      showAnswer(thread, text, mode === "talk");
      return;
    }
    if (mode === "search") { searchFor(text); return; }
    if (mode === "image") { draw(text); return; }
    if (mode === "voice") { speak(text); return; }
  }

  document.getElementById("tabs").addEventListener("click", function (event) {
    var button = event.target.closest("button");
    if (!button) return;
    setMode(button.getAttribute("data-mode"));
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    submit(box.value);
  });
  box.addEventListener("input", function () {
    box.style.height = "auto";
    box.style.height = Math.min(140, box.scrollHeight) + "px";
    retitle();
  });
  box.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit(box.value);
    }
  });
  png.addEventListener("click", downloadPng);
  gif.addEventListener("click", downloadGif);
  video.addEventListener("click", downloadVideo);
  document.getElementById("stop-voice").addEventListener("click", function () {
    stopSpeak();
    say("Stopped.");
  });

  suggestions("chat-suggest", ["Is vexAI free?", "What do the tabs do?", "How do I draw a picture?"], function (label) {
    addMsg(document.getElementById("chat-log"), "user", "You", label);
    showAnswer(document.getElementById("chat-log"), label, false);
  });
  suggestions("search-suggest", ["Ada Lovelace", "quantum computing", "weather in Ludhiana"], searchFor);
  suggestions("image-suggest", ["cyan quantum rings", "neon city at night", "planet with a ring"], draw);
  wireGates();
  if (window.speechSynthesis) {
    fillVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) window.speechSynthesis.onvoiceschanged = fillVoices;
  }

  fetch("vex-tiny.json").then(function (res) {
    if (!res.ok) throw new Error("load");
    return res.json();
  }).then(function (meta) {
    model = VexTiny.load(meta);
    go.disabled = false;
    setMode("chat");
    say("Ready. " + meta.param_count.toLocaleString() + " parameters. No token bill.");
  }).catch(function () {
    go.disabled = false;
    setMode("chat");
    say("The local model file did not load. Search, Image, Voice, and Quantum still work.");
  });
})();
