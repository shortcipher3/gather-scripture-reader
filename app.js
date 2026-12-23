"use strict";
const engine = ReaderEngine;
const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const uid = () =>
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (
      Number(c) ^
      (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))
    ).toString(16),
  );
let readers = [],
  session = null,
  title = "",
  sessionId = "",
  page = "setup",
  priorPage = "setup",
  draft = null,
  storageWarning = false;
const draftKey = window.GatherStorage?.draftKey || "gather-reading-draft-v1";
let readerMappings = {};
function message(text = "") {
  const banner = $("message");
  banner.replaceChildren();
  if (!text) return;

  const content = document.createElement("span");
  content.textContent = text;
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "quiet dismiss-message";
  dismiss.textContent = "Dismiss ×";
  dismiss.setAttribute("aria-label", "Dismiss notification");
  dismiss.onclick = () => message();
  banner.append(content, dismiss);
}
async function api(path, data) {
  if (window.GatherStorage) return GatherStorage.api(path, data);
  const r = await fetch(
    path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const body = await r.json();
  if (!r.ok) throw Error(body.error || "Unable to complete request");
  return body;
}
function show(view) {
  page = view;
  for (const id of ["setup", "reading", "review", "history"])
    $(id).hidden = id !== view;
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}
function duration(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
function persist() {
  if (!session) return;
  try {
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        id: sessionId,
        title,
        readers: session.readers,
        paragraphs: session.paragraphs,
        state: session.snapshot(),
      }),
    );
  } catch (e) {
    if (!storageWarning) {
      storageWarning = true;
      message(
        "Browser draft storage is unavailable or full. Keep this tab open and save your session before leaving.",
      );
    }
  }
}
function renderReaders() {
  $("readerList").innerHTML = readers.length
    ? readers
        .map(
          (r) =>
            `<div class="reader-chip">${esc(r.name)}<small>${r.vocabulary.length} known words</small></div>`,
        )
        .join("")
    : "<p>Add your first reader to get started.</p>";
}
async function bootstrap() {
  readers = (await api("/api/bootstrap")).readers;
  renderReaders();
}
function load(paragraphs, newTitle) {
  if (!readers.length) {
    message("Add at least one child before loading a passage.");
    return;
  }
  if (draft && !session) {
    message("Resume or discard your unfinished session first.");
    return;
  }
  paragraphs = paragraphs.filter((p) => engine.tokenize(p.text).length);
  if (!paragraphs.length) {
    message("This passage has no readable words.");
    return;
  }
  if (paragraphs.reduce((n, p) => n + p.text.length, 0) > 200000) {
    message("Please load a shorter excerpt (at most 200,000 characters).");
    return;
  }
  session = new engine.Session(readers, paragraphs);
  title = newTitle || "Reading";
  sessionId = uid();
  message();
  setupReading();
  persist();
}
function setupReading() {
  $("passageTitle").textContent = title;
  const d = engine.difficulty(session.paragraphs.map((p) => p.text).join("\n"));
  $("difficulty").textContent =
    `${d.words.toLocaleString()} words · Approximate English grade ${d.grade?.toFixed(1) ?? "—"} (Flesch–Kincaid; not Lexile). ${d.words < 100 ? "Short passage: estimate is especially unstable. " : ""}Names, archaic language, and verse punctuation can skew this estimate.`;
  $("activeReader").innerHTML =
    session.readers
      .map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`)
      .join("") + '<option value="adult">Adult · untimed</option>';
  let pos = 0;
  $("verses").innerHTML = session.paragraphs
    .map((p, verse) => {
      let last = 0;
      let html = "";
      for (const t of engine.tokenize(p.text)) {
        html +=
          esc(p.text.slice(last, t.offset)) +
          `<span class="word" data-pos="${pos++}">${esc(t.text)}</span>`;
        last = t.offset + t.text.length;
      }
      html += esc(p.text.slice(last));
      return `<article class="verse"><div class="verse-number">${esc(p.label)}</div><div><div class="verse-text">${html}</div><div class="verse-count" data-verse="${verse}"></div></div></article>`;
    })
    .join("");
  show("reading");
  render();
}
function render() {
  if (!session) return;
  const adult = session.active === "adult",
    vocab = new Set(
      session.readers.find((r) => r.id === session.active)?.vocabulary || [],
    );
  $("activeReader").value = session.active;
  document.querySelectorAll(".word").forEach((el) => {
    const i = Number(el.dataset.pos);
    el.classList.toggle("current", i === session.position);
    el.classList.toggle("unknown", !adult && !vocab.has(session.tokens[i].key));
    el.classList.toggle("scored", !!session.events[i]);
  });
  const counts = session.paragraphs.map(() => ({
    known: 0,
    total: 0,
    unique: new Set(),
    uniqueKnown: new Set(),
  }));
  for (const t of session.tokens) {
    const c = counts[t.verse];
    c.total++;
    c.unique.add(t.key);
    if (vocab.has(t.key)) {
      c.known++;
      c.uniqueKnown.add(t.key);
    }
  }
  document.querySelectorAll(".verse-count").forEach((el) => {
    const c = counts[el.dataset.verse];
    el.textContent = adult
      ? `${c.total} words · Adult turn (no child stats)`
      : `${c.known} known / ${c.total} words · ${c.total - c.known} not yet known · ${c.uniqueKnown.size} known / ${c.unique.size} unique words`;
  });
  $("correctBtn").innerHTML = adult
    ? "Next word <kbd>C</kbd>"
    : "Correct <kbd>C</kbd>";
  $("correctBtn").disabled = session.position >= session.tokens.length;
  $("missBtn").disabled = adult || session.position >= session.tokens.length;
  $("undoBtn").disabled = !session.undoStack.length;
  $("endMessage").hidden = session.position < session.tokens.length;
  $("readingHint").textContent = adult
    ? "Adult turn: children’s timers are paused. Use C for the next word or J to skip to the next verse. No child receives words or vocabulary from your turn."
    : "Start the timer when your child begins. Switching readers pauses it; press S to begin the next turn. Click a word to move there without scoring skipped words.";
  updateTimer();
}
function updateTimer() {
  if (!session) return;
  const adult = session.active === "adult",
    s = session.stats(session.active);
  $("timer").textContent = adult ? "Untimed" : duration(s.elapsedMs);
  $("timerStatus").textContent = adult
    ? "Children paused"
    : session.started !== null
      ? "Timing this turn"
      : "Paused";
  $("correct").textContent = adult ? "—" : `${s.correct} / ${s.attempted}`;
  $("wpm").textContent = adult || s.wpm === null ? "—" : s.wpm.toFixed(1);
  $("timerBtn").innerHTML =
    session.started !== null
      ? "Pause timer <kbd>S</kbd>"
      : "Start timer <kbd>S</kbd>";
  $("timerBtn").disabled = adult || session.position >= session.tokens.length;
}
function act(fn) {
  if (page !== "reading") return;
  fn();
  render();
  persist();
  const current = document.querySelector(".current");
  if (current) {
    const rect = current.getBoundingClientRect();
    if (rect.bottom > innerHeight - 70 || rect.top < 200)
      current.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}
function nextReader() {
  const ids = [...session.readers.map((r) => r.id), "adult"];
  session.switchTo(ids[(ids.indexOf(session.active) + 1) % ids.length]);
}
function verseJump(delta) {
  const verse =
    session.tokens[session.position]?.verse ?? session.paragraphs.length;
  const target = verse + delta;
  const i = session.tokens.findIndex((t) => t.verse === target);
  if (i >= 0) session.jump(i);
  else if (delta > 0) session.jump(session.tokens.length);
}
function review() {
  session.pause();
  persist();
  show("review");
  message();
  $("reviewRows").innerHTML = session.readers
    .map((r) => {
      const s = session.stats(r.id),
        candidates = session.candidates(r.id),
        add = candidates.filter((c) => !c.known && c.correct),
        remove = candidates.filter((c) => c.known && c.missed);
      const choice = (c, type) =>
        `<label class="word-choice"><input type="checkbox" data-reader="${esc(r.id)}" data-word="${esc(c.word)}" data-change="${type}" ${type === "add" && !c.missed ? "checked" : ""}>${esc(c.word)} <small>(${c.correct} correct, ${c.missed} helped)</small></label>`;
      return `<section class="panel"><h2>${esc(r.name)}</h2><div class="stat-grid"><div><strong>${s.correct} / ${s.attempted}</strong><span>correct / attempted</span></div><div><strong>${s.attempted ? ((s.correct * 100) / s.attempted).toFixed(0) + "%" : "—"}</strong><span>accuracy</span></div><div><strong>${duration(s.elapsedMs)}</strong><span>timed reading</span></div><div><strong>${s.wpm === null ? "—" : s.wpm.toFixed(1)}</strong><span>correct words / minute</span></div></div><p class="hint">${s.timedAttempted} timed attempts; ${s.attempted - s.timedAttempted} untimed. Speed uses only correct words marked while the timer was running.</p><h3>Add to known vocabulary</h3>${add.length ? add.map((c) => choice(c, "add")).join("") : '<p class="hint">No new words to add this time.</p>'}<h3>Review known words that needed help</h3>${remove.length ? '<p class="hint">Check a word to remove it from known vocabulary. Nothing is removed automatically.</p>' + remove.map((c) => choice(c, "remove")).join("") : '<p class="hint">No known words marked as needing help.</p>'}</section>`;
    })
    .join("");
}
function recoverReaders(currentReaders, missing) {
  $("readerRecovery")?.remove();
  const panel = document.createElement("section");
  panel.id = "readerRecovery";
  panel.className = "panel";
  panel.innerHTML = `<h2>Reconnect this draft’s readers</h2>
    <p>This draft refers to profiles missing from the current database. If you moved the app, restart it with your original <code>data</code> folder to keep all history.</p>
    <p>Otherwise, choose the matching profile below. Restoring a missing reader copies their name and vocabulary from this draft; it cannot restore earlier session history.</p>`;
  if (window.GatherStorage) {
    panel.querySelector("p").textContent = "This draft refers to profiles missing from this browser. Match each reader below or restore their profile from the draft.";
  }
  const choices = missing.map((reader) => {
    const label = document.createElement("label");
    label.textContent = reader.name;
    const select = document.createElement("select");
    select.dataset.draftReader = reader.id;
    select.add(new Option("Choose a profile…", ""));
    for (const current of currentReaders)
      select.add(new Option(current.name, current.id));
    select.add(new Option(`Restore ${reader.name} from this draft`, "restore"));
    const matches = currentReaders.filter((r) => r.name === reader.name);
    if (matches.length === 1) select.value = matches[0].id;
    label.append(select);
    panel.append(label);
    return { reader, select };
  });
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.id = "confirmReaderRecovery";
  confirm.textContent = "Confirm reader choices & retry save";
  confirm.onclick = async () => {
    confirm.disabled = true;
    $("saveBtn").disabled = true;
    try {
      if (choices.some((c) => !c.select.value))
        throw Error("Choose a profile or Restore for every missing reader.");
      // Validate the entire mapping before creating any restored profiles.
      const targets = session.readers.map((r) => {
        const choice = choices.find((c) => c.reader.id === r.id);
        return choice
          ? choice.select.value === "restore"
            ? `restore:${r.name}`
            : choice.select.value
          : readerMappings[r.id] || r.id;
      });
      if (new Set(targets).size !== targets.length)
        throw Error("Each draft reader must map to a different profile.");
      for (const { reader, select } of choices) {
        if (select.value === "restore") {
          const result = await api("/api/readers", {
            name: reader.name,
            vocabulary: reader.vocabulary.join("\n"),
          });
          const restored = result.readers.find(
            (r) => r.name === reader.name.trim(),
          );
          if (!restored)
            throw Error(
              "The restored profile could not be found. Retry Save to refresh the reader list.",
            );
          readerMappings[reader.id] = restored.id;
          select.add(new Option(restored.name, restored.id));
          select.value = restored.id;
        } else readerMappings[reader.id] = select.value;
      }
      panel.remove();
      await save();
    } catch (e) {
      message(
        `Reader recovery needs attention: ${e.message} Your reading draft is still available.`,
      );
    } finally {
      confirm.disabled = false;
      $("saveBtn").disabled = false;
    }
  };
  panel.append(confirm);
  $("reviewRows").prepend(panel);
  panel.scrollIntoView({ block: "center" });
  message(
    "Your draft is intact. Confirm the reader choices below before saving.",
  );
}
async function save() {
  const button = $("saveBtn");
  button.disabled = true;
  message();
  try {
    const currentReaders = (await api("/api/bootstrap")).readers;
    const missing = session.readers.filter(
      (r) =>
        !currentReaders.some(
          (current) => current.id === (readerMappings[r.id] || r.id),
        ),
    );
    if (missing.length) {
      recoverReaders(currentReaders, missing);
      return;
    }
    const rows = session.readers.map((r) => {
      const s = session.stats(r.id);
      return { ...s, add: [], remove: [] };
    });
    document
      .querySelectorAll("#reviewRows input:checked")
      .forEach((el) =>
        rows
          .find((r) => r.id === el.dataset.reader)
          [el.dataset.change].push(el.dataset.word),
      );
    for (const row of rows) row.id = readerMappings[row.id] || row.id;
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw Error("Each draft reader must map to a different profile.");
    const result = await api("/api/session", {
      id: sessionId,
      title,
      readers: rows,
      difficulty: engine.difficulty(
        session.paragraphs.map((p) => p.text).join("\n"),
      ),
    });
    try {
      localStorage.removeItem(draftKey);
    } catch (e) {}
    draft = null;
    session = null;
    readerMappings = {};
    $("resumeBox").hidden = true;
    await bootstrap();
    await history();
    priorPage = "setup";
    message(
      result.warning || "Saved. Vocabulary and reading history are up to date.",
    );
  } catch (e) {
    message(
      `Could not complete save: ${e.message} Your draft is still available. If the connection failed, check that the server is running; otherwise resolve the error above and retry.`,
    );
  } finally {
    button.disabled = false;
  }
}
async function history() {
  if (session) {
    session.pause();
    persist();
  }
  const data = await api("/api/history");
  priorPage = page;
  show("history");
  $("historyRows").innerHTML = data.length
    ? `<div class="table-wrap"><table><thead><tr><th>Date / passage</th><th>Reader</th><th>Correct / attempted</th><th>Time</th><th>Correct WPM</th><th>Vocabulary</th></tr></thead><tbody>${data.flatMap((s) => s.readers.map((r) => `<tr><td>${esc(new Date(s.created).toLocaleString())}<br>${esc(s.title)}</td><td>${esc(r.name)}</td><td>${r.correct} / ${r.attempted}</td><td>${duration(r.elapsedMs)}</td><td>${r.elapsedMs ? ((r.timedCorrect * 60000) / r.elapsedMs).toFixed(1) : "—"}</td><td>+${r.added} / −${r.removed}</td></tr>`)).join("")}</tbody></table></div>`
    : "<p>No sessions saved yet. Your first reading will appear here.</p>";
}
function safely(fn) {
  return async (event) => {
    try {
      await fn(event);
    } catch (e) {
      message(e.message);
    }
  };
}
$("readerForm").onsubmit = safely(async (e) => {
  e.preventDefault();
  await api("/api/readers", {
    name: $("readerName").value,
    vocabulary: $("readerVocab").value,
  });
  $("readerForm").reset();
  await bootstrap();
  message("Reader added.");
});
$("vocabFile").onchange = safely(async () => {
  const f = $("vocabFile").files[0];
  if (f) $("readerVocab").value = await f.text();
});
$("scriptureTab").onclick = () => {
  $("scriptureForm").hidden = false;
  $("textForm").hidden = true;
};
$("textTab").onclick = () => {
  $("scriptureForm").hidden = true;
  $("textForm").hidden = false;
};
$("scriptureForm").onsubmit = safely(async (e) => {
  e.preventDefault();
  const data = await api(
    `/api/scripture?book=${encodeURIComponent($("book").value.trim())}&chapter=${$("chapter").value}`,
  );
  load(data.paragraphs, data.title);
});
$("textForm").onsubmit = (e) => {
  e.preventDefault();
  load(
    $("passage")
      .value.split(/\n+/)
      .filter((s) => s.trim())
      .map((text, i) => ({ label: String(i + 1), text })),
    $("textTitle").value,
  );
};
$("sourceFile").onchange = safely(async () => {
  const f = $("sourceFile").files[0];
  if (!f) return;
  if (f.size > 10000000) throw Error("Choose a file smaller than 10 MB.");
  message("Importing…");
  const bytes = new Uint8Array(await f.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const result = await api("/api/import", { name: f.name, data: btoa(binary) });
  $("passage").value = result.text;
  $("textTitle").value = f.name.replace(/\.[^.]+$/, "");
  message(
    "Imported. You can edit the text or keep just one chapter before loading.",
  );
});
$("demoBtn").onclick = () =>
  load(
    [
      {
        label: "1",
        text: "In the beginning God created the heaven and the earth.",
      },
      {
        label: "2",
        text: "And the earth was without form, and void; and darkness was upon the face of the deep. And the Spirit of God moved upon the face of the waters.",
      },
      {
        label: "3",
        text: "And God said, Let there be light: and there was light.",
      },
    ],
    "Genesis 1:1–3 · sample",
  );
$("activeReader").onchange = () =>
  act(() => session.switchTo($("activeReader").value));
$("timerBtn").onclick = () => act(() => session.toggle());
$("correctBtn").onclick = () => act(() => session.mark(true));
$("missBtn").onclick = () => act(() => session.mark(false));
$("undoBtn").onclick = () => act(() => session.undo());
$("switchBtn").onclick = () => act(nextReader);
$("adultBtn").onclick = () => act(() => session.switchTo("adult"));
$("nextVerseBtn").onclick = () => act(() => verseJump(1));
$("previousVerseBtn").onclick = () => act(() => verseJump(-1));
$("verses").onclick = (e) => {
  const target = e.target.closest("[data-pos]");
  if (target) act(() => session.jump(Number(target.dataset.pos)));
};
$("finishBtn").onclick = review;
$("backBtn").onclick = () => {
  show("reading");
  render();
};
$("saveBtn").onclick = save;
$("historyBtn").onclick = safely(history);
$("homeBtn").onclick = () => {
  show(session ? priorPage : "setup");
  if (page === "reading") render();
};
$("textSize").oninput = () =>
  document.documentElement.style.setProperty(
    "--font-size",
    $("textSize").value + "px",
  );
$("resumeBtn").onclick = () => {
  session = new engine.Session(draft.readers, draft.paragraphs);
  session.restore(draft.state);
  sessionId = draft.id;
  title = draft.title;
  setupReading();
  message("Resumed with timers paused. Press S when your child begins.");
};
$("discardBtn").onclick = () => {
  if (
    confirm(
      "Discard the unsaved reading draft? Saved history and vocabulary will stay.",
    )
  ) {
    try {
      localStorage.removeItem(draftKey);
    } catch (e) {}
    draft = null;
    $("resumeBox").hidden = true;
    message();
  }
};
document.addEventListener("keydown", (e) => {
  if (
    page !== "reading" ||
    e.repeat ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest('input,textarea,select,[contenteditable="true"]')
  )
    return;
  const actions = {
    c: () => session.mark(true),
    v: () => session.active !== "adult" && session.mark(false),
    b: () => session.undo(),
    x: nextReader,
    a: () => session.switchTo("adult"),
    s: () => session.toggle(),
    t: () => session.toggle(),
    j: () => verseJump(1),
    k: () => verseJump(-1),
  };
  if (actions[e.key.toLowerCase()]) {
    e.preventDefault();
    act(actions[e.key.toLowerCase()]);
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && session) {
    session.pause();
    persist();
    render();
  }
});
window.addEventListener("pagehide", () => {
  if (session) {
    session.pause();
    persist();
  }
});
setInterval(() => {
  if (session && page === "reading") {
    updateTimer();
    persist();
  }
}, 1000);
(async () => {
  try {
    await bootstrap();
    try {
      draft = JSON.parse(localStorage.getItem(draftKey) || "null");
    } catch (e) {
      message(
        "Could not read a browser draft. Saved server history is unaffected.",
      );
    }
    if (draft) {
      $("resumeBox").hidden = false;
      $("resumeTitle").textContent = draft.title;
    }
  } catch (e) {
    message("Unable to connect to the reader server: " + e.message);
  }
})();

if (window.GatherStorage) {
  $("browserTools").hidden = false;
  $("scriptureImport").hidden = false;
  $("scriptureHelp").textContent = "Scriptures are included. Choose a book and chapter, or import a different compatible JSON file.";
  $("storageMode").textContent = "Saved on this browser · Export backups to move between computers. No automatic sync.";
  $("backupDownload").onclick = safely(e => { e.preventDefault(); GatherStorage.exportBackup(); });
  $("statsDownload").onclick = safely(e => { e.preventDefault(); GatherStorage.exportCSV(); });
  $("exportLocalBackup").onclick = safely(() => GatherStorage.exportBackup());
  $("scriptureJSON").onchange = safely(async () => {
    const file = $("scriptureJSON").files[0]; if (!file) return;
    if (file.size > 60000000) throw Error("Choose a scripture JSON smaller than 60 MB.");
    message("Importing scriptures into this browser…");
    const count = await GatherStorage.importScriptures(await file.text());
    message(`Imported ${count.toLocaleString()} verses. Choose a book and chapter to read.`);
  });
  $("backupJSON").onchange = safely(async () => {
    const file = $("backupJSON").files[0]; if (!file) return;
    try {
      if (session || draft) throw Error("Finish and save or discard the unfinished reading before importing a backup.");
      if (file.size > 20000000) throw Error("Backup exceeds 20 MB.");
      const text = await file.text();
      const state = GatherStorage.validate(JSON.parse(text));
      const merging = $("backupMode").value === "merge";
      const preview = merging ? GatherStorage.previewMerge(text) : null;
      const prompt = merging
        ? `Merge these profiles?\n${preview.matches.join("\n")}\n\nAdd ${preview.added} sessions; skip ${preview.skipped} already saved sessions. Known words will be combined, including words removed in the other copy. A backup of current data will be downloaded first.`
        : `Replace this browser's readers and saved history with ${state.readers.length} readers and ${state.sessions.length} sessions from this backup? A backup of the current saved data will be downloaded first.`;
      if (!confirm(prompt)) return;
      GatherStorage.exportBackup();
      if (merging) await GatherStorage.mergeBackup(text, preview.revision);
      else await GatherStorage.importBackup(text);
      await bootstrap();
      message("Backup imported. Readers, vocabulary and saved history are ready on this browser.");
    } finally { $("backupJSON").value = ""; }
  });
}
