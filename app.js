(function () {
  "use strict";

  const STORE_KEY = "bigo-daily:v1";
  const FOCUS_SHARE = 0.6; // 選了主題時，每日題目有 60% 機率出自該主題，其餘出自已練過的主題

  // ---------- 儲存 ----------
  function defaultState() {
    return {
      settings: { lang: "python", askSpace: true, focus: "all" },
      history: {}, // 日期 -> { id, done, time: {pick, correct}, space: {pick, correct} }
      seen: {} // 題目 id -> { first, last, times, result: "correct" | "wrong" | null }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        settings: Object.assign(base.settings, parsed.settings || {}),
        history: parsed.history || {},
        seen: parsed.seen || {}
      };
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      /* 私密視窗等情況存不了，就只在這次瀏覽有效 */
    }
  }

  // ---------- 亂數與日期 ----------
  function hashString(str) {
    let h1 = 0xdeadbeef ^ 0, h2 = 0x41c6ce57 ^ 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0) ^ (h1 >>> 0);
  }

  function seededRandom(seedText) {
    let a = hashString(seedText) >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(list, rand) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function dateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function shiftDays(key, delta) {
    const parts = key.split("-").map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + delta);
    return dateKey(d);
  }

  // ---------- 題目挑選 ----------
  function topicIndex(key) {
    return topics.findIndex(function (t) { return t.key === key; });
  }

  function poolsFor(focus) {
    if (focus === "all" || topicIndex(focus) < 0) {
      return { focusPool: questions, learnedPool: questions };
    }
    const idx = topicIndex(focus);
    const learned = new Set(topics.slice(0, idx + 1).map(function (t) { return t.key; }));
    return {
      focusPool: questions.filter(function (q) { return q.topic === focus; }),
      learnedPool: questions.filter(function (q) { return learned.has(q.topic); })
    };
  }

  // 在候選清單裡優先挑沒看過的；全部看過的話，挑最久沒看到的
  function preferUnseen(ordered) {
    const unseen = ordered.filter(function (q) { return !state.seen[q.id]; });
    if (unseen.length) return unseen[0];
    return ordered.slice().sort(function (a, b) {
      return state.seen[a.id].last < state.seen[b.id].last ? -1 : state.seen[a.id].last > state.seen[b.id].last ? 1 : 0;
    })[0];
  }

  function pickDaily(day, focus) {
    const rand = seededRandom(day + "|" + focus);
    const pools = poolsFor(focus);
    let pool = rand() < FOCUS_SHARE ? pools.focusPool : pools.learnedPool;
    if (!pool.length) pool = pools.learnedPool.length ? pools.learnedPool : questions;
    return preferUnseen(shuffled(pool, rand));
  }

  function pickPractice(excludeId) {
    const pool = poolsFor(state.settings.focus).learnedPool.filter(function (q) { return q.id !== excludeId; });
    const list = pool.length ? pool : questions;
    return preferUnseen(shuffled(list, Math.random));
  }

  function markSeen(id) {
    const rec = state.seen[id] || { first: today, last: today, times: 0, result: null };
    rec.last = today;
    rec.times = (rec.times || 0) + 1;
    state.seen[id] = rec;
  }

  function ensureDaily() {
    const entry = state.history[today];
    if (entry && byId[entry.id]) return;
    const q = pickDaily(today, state.settings.focus);
    state.history[today] = { id: q.id, done: false, focus: state.settings.focus };
    markSeen(q.id);
    saveState();
  }

  // ---------- 統計 ----------
  function computeStats() {
    const days = Object.keys(state.history).filter(function (k) { return state.history[k].done; });
    let perfect = 0;
    days.forEach(function (k) {
      const h = state.history[k];
      if (h.time && h.time.correct && (!h.space || h.space.correct)) perfect++;
    });
    let streak = 0;
    let cursor = state.history[today] && state.history[today].done ? today : shiftDays(today, -1);
    while (state.history[cursor] && state.history[cursor].done) {
      streak++;
      cursor = shiftDays(cursor, -1);
    }
    const seenCount = questions.filter(function (q) { return state.seen[q.id]; }).length;
    return {
      streak: streak,
      days: days.length,
      rate: days.length ? Math.round((perfect / days.length) * 100) : null,
      seenCount: seenCount
    };
  }

  function renderStats() {
    const s = computeStats();
    const items = [
      [s.streak + " 天", "連續作答"],
      [String(s.days), "累計天數"],
      [s.rate === null ? "—" : s.rate + "%", "每日題全對率"],
      [s.seenCount + " / " + questions.length, "已看過題目"]
    ];
    el.stats.innerHTML = items.map(function (it) {
      return '<div class="stat"><b>' + it[0] + "</b><span>" + it[1] + "</span></div>";
    }).join("");
  }

  // ---------- 小工具 ----------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function richText(s) {
    return escapeHtml(s)
      .split(/\n{2,}/)
      .map(function (para) {
        return "<p>" + para.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\n/g, "<br>") + "</p>";
      })
      .join("");
  }

  function topicName(key) {
    const t = topics[topicIndex(key)];
    return t ? t.name : key;
  }

  function weekLabel(key) {
    const idx = topicIndex(key);
    return "W" + String(idx + 1).padStart(2, "0");
  }

  // ---------- 題目卡 ----------
  let current = null; // { q, mode: "daily" | "practice", picks: {time, space}, result }

  function asksSpace(q) {
    return state.settings.askSpace && !!q.space;
  }

  function loadCurrentDaily() {
    ensureDaily();
    const entry = state.history[today];
    current = {
      q: byId[entry.id],
      mode: "daily",
      picks: { time: entry.time ? entry.time.pick : null, space: entry.space ? entry.space.pick : null },
      result: entry.done ? entry : null
    };
  }

  function renderCard() {
    const q = current.q;
    const lang = state.settings.lang;
    const done = !!current.result;
    const groups = [{ key: "time", label: "時間複雜度" }];
    const showSpace = done ? !!current.result.space : asksSpace(q);
    if (showSpace) groups.push({ key: "space", label: "空間複雜度" });

    const meta =
      '<div class="card-meta">' +
      (current.mode === "practice" ? '<span class="pill practice">練習</span>' : '<span class="pill">' + today + "</span>") +
      '<span class="pill">' + weekLabel(q.topic) + " · " + escapeHtml(topicName(q.topic)) + "</span>" +
      '<span class="mono">' + escapeHtml(q.id) + "</span>" +
      "</div>";

    const code = q.code[lang].join("\n");
    let html = meta +
      "<h2>" + escapeHtml(q.title) + "</h2>" +
      (q.context ? '<p class="context">' + escapeHtml(q.context) + "</p>" : "") +
      '<pre class="code"><code class="language-' + (lang === "csharp" ? "csharp" : "python") + '">' + escapeHtml(code) + "</code></pre>";

    groups.forEach(function (g) {
      const block = q[g.key];
      const order = shuffled(block.choices, seededRandom(q.id + "|" + g.key));
      const picked = current.picks[g.key];
      html += '<div class="q-group"><h3>' + g.label + "是？</h3><div class=\"choices\">";
      order.forEach(function (choice) {
        let cls = "choice";
        if (done) {
          if (choice === block.answer) cls += " is-correct";
          else if (choice === picked) cls += " is-wrong";
        } else if (choice === picked) {
          cls += " is-picked";
        }
        html += '<button type="button" class="' + cls + '" data-group="' + g.key + '" data-choice="' + escapeHtml(choice) + '"' + (done ? " disabled" : "") + ">" + escapeHtml(choice) + "</button>";
      });
      html += "</div></div>";
    });

    if (done) {
      const r = current.result;
      const parts = groups.map(function (g) {
        const ok = r[g.key] && r[g.key].correct;
        return '<span class="verdict ' + (ok ? "good" : "bad") + '">' + g.label + (ok ? " 答對" : " 答錯") + "</span>";
      });
      html += '<div class="submit-row">' + parts.join("") + "</div>";
      html += '<div class="explain"><h3>解釋</h3>' + richText(q.explain) + "</div>";
    } else {
      const ready = groups.every(function (g) { return current.picks[g.key]; });
      html += '<div class="submit-row"><button type="button" class="btn" id="submit"' + (ready ? "" : " disabled") + ">送出答案</button>" +
        (groups.length > 1 ? '<span class="muted">兩題都選好再送出</span>' : "") + "</div>";
    }

    el.card.innerHTML = html;

    const codeEl = el.card.querySelector("pre.code code");
    if (window.hljs && codeEl) {
      try { window.hljs.highlightElement(codeEl); } catch (e) { /* 沒有上色也能玩 */ }
    }

    el.backDaily.hidden = current.mode !== "practice";
  }

  function submit() {
    const q = current.q;
    const result = { time: { pick: current.picks.time, correct: current.picks.time === q.time.answer } };
    if (asksSpace(q)) {
      result.space = { pick: current.picks.space, correct: current.picks.space === q.space.answer };
    }
    const allCorrect = result.time.correct && (!result.space || result.space.correct);
    const rec = state.seen[q.id];
    if (rec) rec.result = allCorrect ? "correct" : "wrong";

    if (current.mode === "daily") {
      const entry = state.history[today];
      entry.done = true;
      entry.time = result.time;
      if (result.space) entry.space = result.space;
      current.result = entry;
    } else {
      current.result = result;
    }
    saveState();
    renderCard();
    renderStats();
  }

  // ---------- 題庫清單 ----------
  function renderBank() {
    const onlyUnseen = el.onlyUnseen.checked;
    const s = computeStats();
    el.bankSummary.textContent = "共 " + questions.length + " 題，已看過 " + s.seenCount + " 題，還有 " + (questions.length - s.seenCount) + " 題沒看過。";

    el.bank.innerHTML = topics.map(function (t, idx) {
      const list = questions.filter(function (q) { return q.topic === t.key; });
      const seenN = list.filter(function (q) { return state.seen[q.id]; }).length;
      const shown = onlyUnseen ? list.filter(function (q) { return !state.seen[q.id]; }) : list;
      const items = shown.map(function (q) {
        const rec = state.seen[q.id];
        let status = '<span class="status">沒看過</span>';
        if (rec && rec.result === "correct") status = '<span class="status correct">答對</span>';
        else if (rec && rec.result === "wrong") status = '<span class="status wrong">答錯</span>';
        else if (rec) status = '<span class="status seen">看過</span>';
        const sub = rec ? "最近 " + rec.last + "（共 " + rec.times + " 次）" : q.id;
        return "<li>" + status +
          '<span class="q-title">' + escapeHtml(q.title) + "<small>" + escapeHtml(sub) + "</small></span>" +
          '<button type="button" class="btn-ghost" data-play="' + escapeHtml(q.id) + '">練這題</button></li>';
      }).join("");
      const open = state.settings.focus === t.key ? " open" : "";
      return '<details class="topic"' + open + "><summary><span>" + weekLabel(t.key) + " · " + escapeHtml(t.name) + "</span>" +
        '<span class="count">' + seenN + " / " + list.length + " 看過</span></summary>" +
        (items ? "<ul>" + items + "</ul>" : '<p class="muted" style="padding:0 14px 12px;margin:0">這個主題的題目都看過了。</p>') +
        "</details>";
    }).join("");
  }

  function startPractice(q) {
    markSeen(q.id);
    saveState();
    current = { q: q, mode: "practice", picks: { time: null, space: null }, result: null };
    showView("quiz");
    renderCard();
    renderStats();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- 畫面切換與設定 ----------
  function showView(name) {
    el.viewQuiz.hidden = name !== "quiz";
    el.viewBank.hidden = name !== "bank";
    document.querySelectorAll(".tab").forEach(function (b) {
      b.classList.toggle("is-active", b.dataset.view === name);
    });
    if (name === "bank") renderBank();
  }

  function renderSettings() {
    el.focus.innerHTML = '<option value="all">全部主題（不偏向）</option>' + topics.map(function (t) {
      return '<option value="' + t.key + '">' + weekLabel(t.key) + " · " + escapeHtml(t.name) + "</option>";
    }).join("");
    el.focus.value = topicIndex(state.settings.focus) >= 0 ? state.settings.focus : "all";
    el.askSpace.checked = !!state.settings.askSpace;
    document.querySelectorAll("[data-lang]").forEach(function (b) {
      b.classList.toggle("is-active", b.dataset.lang === state.settings.lang);
    });
  }

  function bindEvents() {
    el.card.addEventListener("click", function (ev) {
      const choice = ev.target.closest(".choice");
      if (choice && !choice.disabled && !current.result) {
        current.picks[choice.dataset.group] = choice.dataset.choice;
        renderCard();
        return;
      }
      if (ev.target.id === "submit") submit();
    });

    document.querySelectorAll("[data-lang]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.settings.lang = b.dataset.lang;
        saveState();
        renderSettings();
        renderCard();
      });
    });

    el.askSpace.addEventListener("change", function () {
      state.settings.askSpace = el.askSpace.checked;
      saveState();
      if (!current.result) {
        if (!state.settings.askSpace) current.picks.space = null;
        renderCard();
      }
    });

    el.focus.addEventListener("change", function () {
      state.settings.focus = el.focus.value;
      // 今天的題目還沒作答，就依新主題重新挑；答過就保留
      const entry = state.history[today];
      if (entry && !entry.done) delete state.history[today];
      saveState();
      if (current.mode === "daily") {
        loadCurrentDaily();
        renderCard();
      }
      renderStats();
    });

    el.practice.addEventListener("click", function () {
      startPractice(pickPractice(current && current.q.id));
    });

    el.backDaily.addEventListener("click", function () {
      loadCurrentDaily();
      renderCard();
    });

    document.querySelectorAll(".tab").forEach(function (b) {
      b.addEventListener("click", function () { showView(b.dataset.view); });
    });

    el.onlyUnseen.addEventListener("change", renderBank);

    el.bank.addEventListener("click", function (ev) {
      const btn = ev.target.closest("[data-play]");
      if (btn && byId[btn.dataset.play]) startPractice(byId[btn.dataset.play]);
    });
  }

  // ---------- 啟動 ----------
  const el = {
    stats: document.getElementById("stats"),
    card: document.getElementById("card"),
    focus: document.getElementById("focus"),
    askSpace: document.getElementById("ask-space"),
    practice: document.getElementById("practice"),
    backDaily: document.getElementById("back-daily"),
    viewQuiz: document.getElementById("view-quiz"),
    viewBank: document.getElementById("view-bank"),
    bank: document.getElementById("bank"),
    bankSummary: document.getElementById("bank-summary"),
    onlyUnseen: document.getElementById("only-unseen")
  };

  const state = loadState();
  const today = dateKey(new Date());
  let topics = [];
  let questions = [];
  let byId = {};

  fetch("data/questions.json", { cache: "no-cache" })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      topics = data.topics;
      questions = data.questions;
      byId = {};
      questions.forEach(function (q) { byId[q.id] = q; });
      renderSettings();
      bindEvents();
      loadCurrentDaily();
      renderCard();
      renderStats();
    })
    .catch(function (err) {
      el.card.innerHTML = '<p class="muted">題庫載入失敗（' + escapeHtml(err.message) + "）。請重新整理頁面。</p>";
    });
})();
