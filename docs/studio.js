(function () {
  var mode = "chat";
  var model = null;
  var picture = "";
  var recognizer = null;
  var gates = [];
  var recording = false;
  var view = document.getElementById("view");
  var box = document.getElementById("box");
  var go = document.getElementById("go");
  var form = document.getElementById("form");
  var status = document.getElementById("status");
  var png = document.getElementById("png");
  var gif = document.getElementById("gif");
  var video = document.getElementById("video");
  var saveVideo = document.getElementById("save-video");

  var LABEL = { chat: "Send", talk: "Listen", search: "Search", image: "Draw", voice: "Speak", quantum: "Bell pair" };
  var PLACE = {
    chat: "Ask something",
    talk: "Or type a sentence to say aloud",
    search: "Search, or weather in a city",
    image: "Describe a picture",
    voice: "Text to read aloud",
    quantum: "Bell pair is the button on the right"
  };

  function say(text) { status.textContent = text || ""; }

  function setMode(next) {
    stopListen();
    mode = next;
    Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (btn) {
      var on = btn.getAttribute("data-mode") === next;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".panel"), function (panel) {
      panel.hidden = panel.getAttribute("data-panel") !== next;
    });
    box.placeholder = PLACE[next];
    go.textContent = mode === "talk" && box.value.trim() ? "Send" : LABEL[next];
    document.querySelector("main").scrollTop = 0;
    if (next === "image" && !picture) draw("cyan quantum rings", true);
    say(next.charAt(0).toUpperCase() + next.slice(1) + " is open.");
  }

  function addMsg(log, role, who, text, url) {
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

  function quick(question) {
    var q = question.toLowerCase();
    if (/how are you|how're you|how r u/.test(q)) {
      return "Working. Use the tabs: Chat, Talk, Search, Image, Voice, Quantum. Each one does that job.";
    }
    return "";
  }

  function dontKnow(text) {
    text = String(text || "");
    return text.indexOf("I don't know that") === 0 || text.indexOf("I don't have") === 0;
  }

  function showAnswer(log, question, spoken) {
    var canned = quick(question);
    if (canned) {
      addMsg(log, "bot", "vex-tiny", canned);
      if (spoken) speak(canned);
      return;
    }
    if (!model) {
      say("Still loading the model…");
      VexSearch.lookup(question).then(function (hit) {
        if (hit.ok) addMsg(log, "bot", hit.title || "Source", hit.extract, hit.url);
        else addMsg(log, "bot", "vexAI", hit.text);
        say(mode.charAt(0).toUpperCase() + mode.slice(1) + " is open.");
      });
      return;
    }
    var local = model.answer(question);
    var live = /\b(weather|forecast|temperature)\b/i.test(question) || dontKnow(local);
    if (!live) {
      addMsg(log, "bot", "vex-tiny", local);
      if (spoken) speak(local);
      return;
    }
    say("Looking it up…");
    VexSearch.lookup(question).then(function (hit) {
      say(mode.charAt(0).toUpperCase() + mode.slice(1) + " is open.");
      if (hit.ok) {
        addMsg(log, "bot", hit.title || "Source", hit.extract, hit.url);
        if (spoken) speak(hit.extract);
      } else {
        addMsg(log, "bot", "vexAI", hit.text || local);
        if (spoken) speak(hit.text || local);
      }
    });
  }

  function speak(text) {
    var line = String(text || "").trim();
    if (!line) line = "vexAI is free. Local use has no token bill.";
    if (!window.speechSynthesis) {
      say("This browser cannot speak.");
      return;
    }
    var utter = new SpeechSynthesisUtterance(line.slice(0, 500));
    utter.lang = "en-US";
    var pick = document.getElementById("voice-pick");
    if (pick && pick.value) {
      var voice = window.speechSynthesis.getVoices().filter(function (item) { return item.name === pick.value; })[0];
      if (voice) utter.voice = voice;
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    say("Speaking.");
  }

  function stopSpeak() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    say("Stopped.");
  }

  function stopListen() {
    if (!recognizer) return;
    recognizer.onresult = null;
    recognizer.onerror = null;
    try { recognizer.stop(); } catch (err) { /* already stopped */ }
    recognizer = null;
  }

  function listen() {
    var Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    var log = document.getElementById("talk-log");
    if (!Rec) {
      addMsg(log, "bot", "vexAI", "This browser has no microphone recognition. Type in the box and press Send. Voice can still read text aloud.");
      say("No microphone recognition in this browser.");
      return;
    }
    stopListen();
    stopSpeak();
    recognizer = new Rec();
    recognizer.lang = "en-US";
    recognizer.onresult = function (event) {
      var said = event.results[0][0].transcript;
      recognizer = null;
      go.textContent = LABEL.talk;
      addMsg(log, "user", "You", said);
      showAnswer(log, said, true);
    };
    recognizer.onerror = function () {
      recognizer = null;
      go.textContent = LABEL.talk;
      addMsg(log, "bot", "vexAI", "I didn't hear anything, or the microphone was blocked. Type the sentence and press Send.");
      say("Microphone produced no speech.");
    };
    try {
      recognizer.start();
    } catch (err) {
      recognizer = null;
      say("Microphone could not start. Type the sentence and press Send.");
      return;
    }
    say("Listening. Say one sentence.");
    go.textContent = "Listening…";
    setTimeout(function () {
      if (!recognizer) return;
      stopListen();
      go.textContent = LABEL.talk;
      addMsg(log, "bot", "vexAI", "I didn't hear anything. Type the sentence and press Send.");
      say("No speech detected.");
    }, 8000);
  }

  function draw(prompt, silent) {
    picture = String(prompt || "").trim() || "cyan quantum rings";
    VexMedia.drawScene(view.getContext("2d"), view.width, view.height, picture, 0);
    if (!silent) say("Picture ready. PNG and GIF download now. Record video, then Save video.");
    return picture;
  }

  function saveBlob(filename, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function downloadPng() {
    draw(picture || "cyan quantum rings", true);
    var a = document.createElement("a");
    a.href = view.toDataURL("image/png");
    a.download = "vex-image.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    say("PNG downloaded.");
  }

  function downloadGif() {
    draw(picture || "cyan quantum rings", true);
    gif.disabled = true;
    try {
      saveBlob("vex.gif", VexMedia.makeGif(picture));
      say("GIF downloaded.");
    } catch (err) {
      say("Could not build the GIF.");
    }
    gif.disabled = false;
  }

  function recordVideo() {
    if (recording) return;
    draw(picture || "cyan quantum rings", true);
    saveVideo.hidden = true;
    if (!view.captureStream || typeof MediaRecorder === "undefined") {
      say("This browser cannot record video. Download GIF instead.");
      return;
    }
    var mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8" : (MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "");
    var rec;
    try {
      rec = new MediaRecorder(view.captureStream(12), mime ? { mimeType: mime } : undefined);
    } catch (err) {
      say("This browser cannot record video. Download GIF instead.");
      return;
    }
    var chunks = [];
    recording = true;
    video.disabled = true;
    say("Recording 3 seconds…");
    rec.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    rec.onstop = function () {
      recording = false;
      video.disabled = false;
      var blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
      if (!blob.size) { say("Recording was empty. Download GIF instead."); return; }
      saveVideo.href = URL.createObjectURL(blob);
      saveVideo.hidden = false;
      say("Recording finished. Press Save video.");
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
    if (!q) { say("Type what to look up, then press Search."); return; }
    say("Looking up " + q + "…");
    VexSearch.lookup(q).then(function (hit) {
      var card = document.createElement("article");
      card.className = "card";
      var title = document.createElement("h2");
      title.textContent = hit.title || "Result";
      var body = document.createElement("p");
      body.textContent = hit.ok ? hit.extract : hit.text;
      card.appendChild(title);
      card.appendChild(body);
      if (hit.ok && hit.url) {
        card.appendChild(document.createElement("br"));
        var link = document.createElement("a");
        link.href = hit.url;
        link.target = "_blank";
        link.rel = "noreferrer";
        link.textContent = "Open source";
        card.appendChild(link);
      }
      var log = document.getElementById("search-log");
      log.insertBefore(card, log.firstChild);
      say(hit.ok ? "Result: " + (hit.title || "source") : "No source page.");
    }).catch(function () {
      say("The lookup failed. Press Search again.");
    });
  }

  function paintCircuit() {
    var line = document.getElementById("circuit");
    line.textContent = gates.length ? gates.map(function (gate) {
      return gate.op === "CNOT" ? "CNOT " + gate.c + "→" + gate.t : gate.op + " q" + gate.q;
    }).join("   ") : "Empty circuit. |00⟩ is 100%.";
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

  function runBell() {
    gates = [{ op: "H", q: 0 }, { op: "CNOT", c: 0, t: 1 }];
    paintCircuit();
    say("Bell pair. |00⟩ and |11⟩ should each be about 50%.");
  }

  function wire(host, label, fn) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", fn);
    host.appendChild(button);
    return button;
  }

  function submit(raw) {
    var text = String(raw == null ? box.value : raw).trim();
    if (mode === "quantum") { runBell(); return; }
    if (mode === "talk" && !text) { listen(); return; }
    if (mode === "voice" && !text) { speak(box.value); return; }
    if (mode === "image" && !text) { draw(picture || "cyan quantum rings"); return; }
    if (!text) { say("Type something first."); return; }
    box.value = "";
    go.textContent = LABEL[mode];
    if (mode === "chat" || mode === "talk") {
      var log = document.getElementById(mode + "-log");
      addMsg(log, "user", "You", text);
      showAnswer(log, text, mode === "talk");
      return;
    }
    if (mode === "search") searchFor(text);
    else if (mode === "image") draw(text);
    else if (mode === "voice") speak(text);
  }

  document.getElementById("tabs").addEventListener("click", function (event) {
    var button = event.target.closest("button");
    if (!button) return;
    setMode(button.getAttribute("data-mode"));
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    submit();
  });
  box.addEventListener("input", function () {
    box.style.height = "auto";
    box.style.height = Math.min(120, box.scrollHeight) + "px";
    if (mode === "talk") go.textContent = box.value.trim() ? "Send" : "Listen";
  });
  box.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  });

  document.getElementById("listen").addEventListener("click", listen);
  document.getElementById("stop-talk").addEventListener("click", function () { stopListen(); stopSpeak(); });
  document.getElementById("speak").addEventListener("click", function () { speak(box.value); });
  document.getElementById("stop-voice").addEventListener("click", stopSpeak);
  png.addEventListener("click", downloadPng);
  gif.addEventListener("click", downloadGif);
  video.addEventListener("click", recordVideo);

  [
    ["Is vexAI free?", "chat"],
    ["What do the tabs do?", "chat"],
    ["How do I draw a picture?", "chat"]
  ].forEach(function (item) {
    wire(document.getElementById("chat-suggest"), item[0], function () {
      addMsg(document.getElementById("chat-log"), "user", "You", item[0]);
      showAnswer(document.getElementById("chat-log"), item[0], false);
    });
  });
  ["Ada Lovelace", "quantum computing", "weather in Ludhiana"].forEach(function (label) {
    wire(document.getElementById("search-suggest"), label, function () { searchFor(label); });
  });
  ["cyan quantum rings", "neon city at night", "planet with a ring"].forEach(function (label) {
    wire(document.getElementById("image-suggest"), label, function () { draw(label); });
  });

  var gatesHost = document.getElementById("gates");
  wire(gatesHost, "H q0", function () { gates.push({ op: "H", q: 0 }); paintCircuit(); say("Applied H q0."); });
  wire(gatesHost, "X q0", function () { gates.push({ op: "X", q: 0 }); paintCircuit(); say("Applied X q0."); });
  wire(gatesHost, "Z q0", function () { gates.push({ op: "Z", q: 0 }); paintCircuit(); say("Applied Z q0."); });
  wire(gatesHost, "H q1", function () { gates.push({ op: "H", q: 1 }); paintCircuit(); say("Applied H q1."); });
  wire(gatesHost, "CNOT 0→1", function () { gates.push({ op: "CNOT", c: 0, t: 1 }); paintCircuit(); say("Applied CNOT 0 to 1."); });
  wire(gatesHost, "Bell pair", runBell);
  wire(gatesHost, "Reset", function () { gates = []; paintCircuit(); say("Circuit cleared."); });
  paintCircuit();

  if (window.speechSynthesis) {
    var fillVoices = function () {
      var pick = document.getElementById("voice-pick");
      if (pick.options.length) return;
      window.speechSynthesis.getVoices().forEach(function (voice) {
        var option = document.createElement("option");
        option.value = voice.name;
        option.textContent = voice.name;
        pick.appendChild(option);
      });
    };
    fillVoices();
    window.speechSynthesis.onvoiceschanged = fillVoices;
  }

  setMode("chat");
  fetch("vex-tiny.json").then(function (res) {
    if (!res.ok) throw new Error("load");
    return res.json();
  }).then(function (meta) {
    model = VexTiny.load(meta);
    say("Ready. Chat is open.");
  }).catch(function () {
    say("Model file failed. Search, Image, Voice, and Quantum still work.");
  });
})();
