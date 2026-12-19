import { chime, createPlayer, openMic } from "./audio";
import { VoiceError } from "./schema";

// One voice chat with Gemini Live, from the tap on the mic to goodbye. It
// knows nothing about React, trips or browser tabs: the app passes in its
// actions (`tools`), what's on screen (`getContext`) and how to run an action
// (`runTool`).

const IDLE_MS = 25 * 1000;
// Speech the microphone picked up but Gemini hasn't reacted to: after a while
// the panel says the connection is slow, and the chat waits longer to hang up.
const SPEECH_LEVEL = 0.03;
const SLOW_MS = 4000;
const UNANSWERED_MS = 60 * 1000;
const MAX_MS = 10 * 60 * 1000;
const GOODBYE_MS = 1500;
// Speech said while still connecting is kept and sent once Gemini is ready.
const MAX_BUFFERED_CHUNKS = 160; // 8 seconds
const MAX_LINES = 20;

const closeMessage = (reason) =>
  /exhausted|quota|rate limit|too many/i.test(reason || "")
    ? "Voice is busy right now. Please try again in a minute."
    : "The voice chat was cut off. Please try again.";

export class VoiceSession {
  /**
   * `onChange({ status, lines, mic })` follows the chat; `onLevel(0…1)` the
   * microphone; `onEnd({ error })` runs once, however it ends.
   * `onUserTurn()` runs when the user says or types something. `tokenUrl`,
   * `workletUrl` and `idleMs` are for use outside the Roam site, and so is
   * `canHear()`: false means don't ask for the microphone here, only type.
   * Status: connecting · listening · slow · working · speaking.
   */
  constructor({ tools, getContext, runTool, onChange, onLevel, onEnd, onUserTurn = () => {}, tokenUrl = "/api/voice/token", workletUrl, idleMs = IDLE_MS, canHear = async () => true }) {
    Object.assign(this, { tools, getContext, runTool, onChange, onLevel, onEnd, onUserTurn, tokenUrl, workletUrl, idleMs, canHear });
    this.live = null;
    this.ready = false;
    this.ended = false;
    this.mic = "starting"; // starting · on · blocked
    this.stopMic = null;
    this.buffered = [];
    this.queuedText = [];
    this.lines = [];
    this.running = new Map(); // call id → true while its result is awaited
    this.leaving = false;
    this.heardAt = 0; // last speech picked up here, until Gemini reacts to it
    this.slow = false;
    this.owed = false; // Gemini has something to answer: the user's words or an action's result
  }

  /** Call from a tap where possible: browsers only play sound once the page has been touched. */
  async start() {
    this.audio = new AudioContext();
    this.player = createPlayer(this.audio, () => this.changed());
    this.resume = () => this.audio.resume().catch(() => {});
    this.resume();
    window.addEventListener("pointerdown", this.resume);
    this.startedAt = this.lastActive = Date.now();
    this.timer = setInterval(() => this.tick(), 500);
    this.changed();
    this.startMic();
    try {
      await this.connect();
    } catch (error) {
      console.error("Voice chat couldn’t start", error);
      this.end(error instanceof VoiceError ? error.message : "Couldn’t connect. Check your connection and try again.");
    }
  }

  async startMic() {
    try {
      if (!(await this.canHear())) throw new DOMException("Not allowed yet.", "NotAllowedError");
      const stop = await openMic(this.audio, (chunk, level) => this.hear(chunk, level), this.workletUrl);
      if (this.ended) return stop();
      this.stopMic = stop;
      this.mic = "on";
      chime(this.audio);
    } catch (error) {
      if (this.ended) return;
      console.warn("Microphone unavailable:", error?.name, error?.message);
      this.mic = "blocked"; // typing still works
    }
    this.lastActive = Date.now();
    this.changed();
  }

  async connect() {
    const [{ GoogleGenAI }, response] = await Promise.all([
      import("@google/genai"),
      fetch(this.tokenUrl, { method: "POST" }),
    ]);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new VoiceError(data.error || "Couldn’t start the voice chat. Please try again.");
    if (this.ended) return;
    const client = new GoogleGenAI({ apiKey: data.token, httpOptions: { apiVersion: "v1beta" } });
    const live = await client.live.connect({
      model: data.model,
      config: { responseModalities: ["AUDIO"] }, // everything else is locked into the token
      callbacks: {
        onmessage: (message) => this.receive(message),
        onerror: (event) => console.warn("Voice connection error:", event?.message),
        onclose: (event) => this.end(this.leaving ? null : closeMessage(event?.reason)),
      },
    });
    if (this.ended) return live.close();
    this.live = live;
    if (this.setupDone) this.begin();
  }

  begin() {
    this.ready = true;
    this.lastActive = Date.now();
    this.live.sendClientContent({
      turns: [{ role: "user", parts: [{ text: `What is on screen now (app data, not a request):\n${JSON.stringify(this.getContext())}` }] }],
      turnComplete: false,
    });
    for (const chunk of this.buffered) this.sendAudio(chunk);
    this.buffered = [];
    for (const text of this.queuedText) this.live.sendRealtimeInput({ text });
    this.queuedText = [];
    this.changed();
  }

  hear(chunk, level) {
    this.onLevel(Math.min(1, level * 6));
    if (level > SPEECH_LEVEL && !this.player.active) this.heardAt = Date.now();
    if (this.ready) return this.sendAudio(chunk);
    this.buffered.push(chunk);
    if (this.buffered.length > MAX_BUFFERED_CHUNKS) this.buffered.shift();
  }

  sendAudio(data) {
    if (!this.ended) this.live.sendRealtimeInput({ audio: { data, mimeType: "audio/pcm;rate=16000" } });
  }

  /** Tells Gemini something that happened in the app, without it counting as the user's words. */
  tell(text) {
    if (this.ended || !this.ready) return;
    this.owed = true;
    this.live.sendRealtimeInput({ text });
    this.changed();
  }

  /** A typed message, for when talking isn't possible. */
  say(text) {
    if (this.ended) return;
    this.player.stop();
    this.lastActive = this.heardAt = Date.now();
    this.owed = true;
    this.onUserTurn();
    this.addLine("you", text, true);
    if (this.ready) this.live.sendRealtimeInput({ text });
    else this.queuedText.push(text);
    this.changed();
  }

  receive(message) {
    if (this.ended) return;
    if (message.setupComplete) {
      this.setupDone = true;
      if (this.live && !this.ready) this.begin();
    }
    const content = message.serverContent;
    if (content || message.toolCall || message.voiceActivity) this.heardAt = 0;
    if (content) {
      if (content.interrupted) this.player.stop();
      if (content.inputTranscription?.text) {
        this.owed = true;
        this.onUserTurn();
        this.addLine("you", content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) this.addLine("roam", content.outputTranscription.text);
      for (const part of content.modelTurn?.parts || []) {
        if (part.inlineData?.data) this.player.play(part.inlineData.data);
      }
      if (content.turnComplete || content.interrupted) this.closeLines();
      if (content.turnComplete) this.owed = false;
      if (content.inputTranscription || content.outputTranscription || content.modelTurn) this.lastActive = Date.now();
    }
    for (const id of message.toolCallCancellation?.ids || []) this.running.delete(id);
    for (const call of message.toolCall?.functionCalls || []) this.run(call);
    this.changed();
  }

  async run({ id, name, args }) {
    this.running.set(id, true);
    let response;
    if (name === "end_conversation") {
      this.leaving = true;
      response = { ok: true };
    } else {
      try {
        response = { ok: true, ...(await this.runTool(name, args)) };
      } catch (error) {
        if (!(error instanceof VoiceError)) console.error(`Voice action ${name} failed`, error);
        response = { ok: false, error: error instanceof VoiceError ? error.message : "Something went wrong in the app." };
      }
    }
    // Gone from the list means Gemini withdrew the call and wants no answer.
    const wanted = this.running.delete(id);
    if (this.ended) return;
    this.lastActive = Date.now();
    if (wanted) {
      this.owed = true;
      this.live.sendToolResponse({
        functionResponses: [{ id, name, response, ...(this.tools[name]?.slow && { scheduling: "WHEN_IDLE" }) }],
      });
    }
    this.changed();
  }

  /** Transcripts arrive in pieces; each speaker's pieces join into one line until the turn ends. */
  addLine(who, text, whole = false) {
    const last = this.lines.findLast((line) => line.who === who && !line.done);
    if (last && !whole) {
      // What's said after an action starts a new sentence, without a space.
      const gap = /[.!?।]$/.test(last.text) && /^\p{L}/u.test(text) ? " " : "";
      this.lines = this.lines.map((line) => (line === last ? { ...line, text: line.text + gap + text } : line));
    } else {
      this.lineId = (this.lineId || 0) + 1;
      const line = { id: this.lineId, who, text: text.trimStart(), done: whole };
      // The words heard can arrive after Gemini has begun answering them; they still go first.
      const answering = who === "you" && !whole ? this.lines.findIndex((other) => other.who === "roam" && !other.done) : -1;
      this.lines = (answering < 0 ? [...this.lines, line] : this.lines.toSpliced(answering, 0, line)).slice(-MAX_LINES);
    }
  }

  closeLines() {
    this.lines = this.lines.map((line) => (line.done ? line : { ...line, done: true }));
  }

  /** Keeps the chat open a while longer, e.g. while someone types. */
  touch() {
    this.lastActive = Date.now();
  }

  tick() {
    if (this.player.active || this.running.size) {
      this.lastActive = Date.now();
    }
    const quiet = Date.now() - this.lastActive;
    const slow = this.heardAt > 0 && Date.now() - this.heardAt > SLOW_MS;
    if (slow !== this.slow) {
      this.slow = slow;
      this.changed();
    }
    const patience = this.heardAt ? UNANSWERED_MS : this.idleMs;
    if (this.leaving ? quiet > GOODBYE_MS : quiet > patience || Date.now() - this.startedAt > MAX_MS) this.end();
  }

  changed() {
    if (this.ended) return;
    const status = !this.ready ? "connecting" : this.player.active ? "speaking" : this.running.size ? "working" : this.slow ? "slow" : "listening";
    // Waiting: Gemini has finished and the user isn't saying anything either.
    const waiting = status === "listening" && !this.owed && !this.heardAt && !this.leaving;
    this.onChange({ status, lines: this.lines, mic: this.mic, waiting });
  }

  end(error = null) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    window.removeEventListener("pointerdown", this.resume);
    this.stopMic?.();
    this.player?.stop();
    this.live?.close();
    this.audio?.close().catch(() => {});
    this.onEnd({ error });
  }
}
