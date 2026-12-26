/** The five moods. A higher score is a better mood. */
export const MOODS = [
  { id: "happy", label: "開心", score: 2 },
  { id: "calm", label: "平靜", score: 1 },
  { id: "okay", label: "還好", score: 0 },
  { id: "sad", label: "難過", score: -1 },
  { id: "angry", label: "生氣", score: -2 },
];

const known = new Map(MOODS.map((m) => [m.id, m]));

export const moodLabel = (id) => known.get(id).label;
export const moodScore = (id) => known.get(id).score;
export const moodImage = (id) => `/img/mood-${id}.webp`;
