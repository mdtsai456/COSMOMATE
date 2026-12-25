/** The moon, lit from the left as far as `share` says: 0 is a new moon, and 1 a full one. */
export function moonPhase(share) {
  // The dark runs down the right limb and back along the edge of the light, which is half an
  // ellipse: it bulges into the dark once more than half is lit.
  const reach = Math.abs(1 - 2 * share) * 50;
  const edge = `A${reach.toFixed(1)} 50 0 0 ${share > 0.5 ? 0 : 1} 50 0`;
  return `
    <div class="moon">
      <img src="/img/moon.webp" alt="" width="720" height="720" />
      ${share < 1 ? `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 0A50 50 0 0 1 50 100${edge}Z" /></svg>` : ""}
    </div>`;
}
