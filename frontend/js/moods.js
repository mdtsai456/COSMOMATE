/** The five moods. A higher score is a better mood. */
export const MOODS = [
  { id: "happy", label: "開心", score: 2 },
  { id: "calm", label: "平靜", score: 1 },
  { id: "okay", label: "還好", score: 0 },
  { id: "sad", label: "難過", score: -1 },
  { id: "angry", label: "生氣", score: -2 },
];

export const moodLabel = (id) => MOODS.find((m) => m.id === id).label;

export const moodImage = (id) => `/img/mood-${id}.webp`;
