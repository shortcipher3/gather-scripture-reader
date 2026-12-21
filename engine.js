/* Pure reading state. Clock injection makes timer behavior deterministic in tests. */
(function (root) {
  "use strict";
  const normalize = (w) => w.toLowerCase().replaceAll("’", "'");
  const tokenize = (text) =>
    Array.from(text.matchAll(/[\p{L}]+(?:['’][\p{L}]+)*/gu), (m) => ({
      text: m[0],
      key: normalize(m[0]),
      offset: m.index,
    }));
  class Session {
    constructor(readers, paragraphs, clock = () => performance.now()) {
      this.readers = readers;
      this.paragraphs = paragraphs;
      this.clock = clock;
      this.tokens = paragraphs.flatMap((p, verse) =>
        tokenize(p.text).map((t) => ({ ...t, verse })),
      );
      this.active = readers[0]?.id ?? "adult";
      this.position = 0;
      this.elapsed = {};
      this.events = {};
      this.undoStack = [];
      this.started = null;
    }
    elapsedFor(id) {
      return (
        (this.elapsed[id] || 0) +
        (this.started !== null && id === this.active
          ? Math.max(0, this.clock() - this.started)
          : 0)
      );
    }
    pause() {
      if (this.started !== null) {
        this.elapsed[this.active] = this.elapsedFor(this.active);
        this.started = null;
      }
    }
    start() {
      if (
        this.active !== "adult" &&
        this.position < this.tokens.length &&
        this.started === null
      )
        this.started = this.clock();
    }
    toggle() {
      this.started === null ? this.start() : this.pause();
    }
    switchTo(id) {
      this.pause();
      this.active = id;
    }
    mark(correct) {
      if (this.position >= this.tokens.length) return;
      const pos = this.position;
      this.undoStack.push({
        position: pos,
        previous: this.events[pos] ?? null,
      });
      if (this.active === "adult") delete this.events[pos];
      else
        this.events[pos] = {
          reader: this.active,
          key: this.tokens[pos].key,
          correct: !!correct,
          timed: this.started !== null,
        };
      this.position++;
      if (this.position === this.tokens.length) this.pause();
    }
    undo() {
      this.pause();
      const last = this.undoStack.pop();
      if (!last) return;
      this.position = last.position;
      if (last.navigation) return;
      if (last.previous) this.events[last.position] = last.previous;
      else delete this.events[last.position];
    }
    jump(position) {
      this.pause();
      this.undoStack.push({ position: this.position, navigation: true });
      this.position = Math.max(0, Math.min(this.tokens.length, position));
    }
    stats(id) {
      const events = Object.values(this.events).filter((e) => e.reader === id);
      const correct = events.filter((e) => e.correct).length,
        elapsedMs = Math.round(this.elapsedFor(id));
      const timedCorrect = events.filter((e) => e.correct && e.timed).length;
      return {
        id,
        attempted: events.length,
        correct,
        timedCorrect,
        timedAttempted: events.filter((e) => e.timed).length,
        elapsedMs,
        wpm: elapsedMs > 0 ? (timedCorrect * 60000) / elapsedMs : null,
      };
    }
    candidates(id) {
      const vocab = new Set(
          this.readers.find((r) => r.id === id)?.vocabulary || [],
        ),
        result = {};
      for (const e of Object.values(this.events).filter(
        (e) => e.reader === id,
      )) {
        if (!result[e.key])
          result[e.key] = {
            word: e.key,
            known: vocab.has(e.key),
            correct: 0,
            missed: 0,
          };
        result[e.key][e.correct ? "correct" : "missed"]++;
      }
      return Object.values(result)
        .filter((e) => (!e.known && e.correct) || e.missed)
        .sort((a, b) => a.word.localeCompare(b.word));
    }
    snapshot() {
      return {
        active: this.active,
        position: this.position,
        elapsed: Object.fromEntries(
          this.readers.map((r) => [r.id, this.elapsedFor(r.id)]),
        ),
        events: this.events,
        undoStack: this.undoStack,
      };
    }
    restore(saved) {
      Object.assign(this, {
        active: saved.active,
        position: saved.position,
        elapsed: saved.elapsed,
        events: saved.events,
        undoStack: saved.undoStack,
      });
      this.started = null;
    }
  }
  // Approximate English Flesch–Kincaid: deliberately not a Lexile conversion.
  function difficulty(text) {
    const ws = tokenize(text);
    if (!ws.length) return { words: 0, grade: null };
    const sentences = Math.max(1, (text.match(/[.!?]+(?=\s|$)/g) || []).length);
    const syllables = ws.reduce((sum, w) => {
      let s = w.key.replace(/[^a-z]/g, "");
      if (s.length <= 3) return sum + 1;
      s = s.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
      return sum + Math.max(1, (s.match(/[aeiouy]{1,2}/g) || []).length);
    }, 0);
    return {
      words: ws.length,
      sentences,
      grade: Math.max(
        0,
        (0.39 * ws.length) / sentences + (11.8 * syllables) / ws.length - 15.59,
      ),
    };
  }
  const api = { Session, tokenize, normalize, difficulty };
  if (typeof module !== "undefined") module.exports = api;
  else root.ReaderEngine = api;
})(globalThis);
