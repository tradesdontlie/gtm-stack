import type { Voice } from "../../copy/voices/voice.ts";

export const voice = (more: Partial<Voice> = {}): Voice => ({
  id: "peer-note", name: "Peer note", family: "warmth", version: "1.0.0", summary: "One owner writes to another.", humor: "light",
  moves: [{ name: "Notice", how: "Opens with one thing it noticed." }], never: ["Uses a slogan."], clashes: [], limits: {}, samples: [], prints: "", ...more,
});
