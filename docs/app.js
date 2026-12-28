(function () {
  var log = document.getElementById("log");
  var intro = document.getElementById("intro");
  var chips = document.getElementById("chips");
  var form = document.getElementById("form");
  var box = document.getElementById("box");
  var send = document.getElementById("send");
  var status = document.getElementById("status");
  var model = null;

  function add(role, text, foot) {
    var wrap = document.createElement("div");
    wrap.className = "msg " + role;
    var who = document.createElement("div");
    who.className = "who";
    who.textContent = role === "user" ? "You" : "vex-tiny";
    var bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    log.appendChild(who);
    wrap.appendChild(bubble);
    log.appendChild(wrap);
    if (foot) {
      var meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = foot;
      log.appendChild(meta);
    }
    log.scrollTop = log.scrollHeight;
  }

  function ask(text) {
    var question = text.trim();
    if (!question || !model) return;
    if (intro) intro.remove();
    if (chips) chips.remove();
    intro = null;
    chips = null;
    add("user", question);
    var answer = model.answer(question);
    add("bot", answer, "local · unmetered · billed 0");
    box.value = "";
    box.focus();
  }

  chips.addEventListener("click", function (event) {
    var button = event.target.closest("button");
    if (!button) return;
    ask(button.textContent);
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    ask(box.value);
  });

  box.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  fetch("vex-tiny.json")
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (meta) {
      model = VexTiny.load(meta);
      send.disabled = false;
      status.textContent = "Model ready · " + meta.param_count.toLocaleString() + " parameters · no token meter";
    })
    .catch(function () {
      status.textContent = "The model file did not load. Open this page over http, not as a raw file.";
    });
})();
