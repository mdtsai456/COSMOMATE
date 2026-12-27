/** Small pieces that several parts of the page are made of. */

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { moodImage, moodLabel } from "../js/moods.js";
import { levelImage } from "../js/progress.js";
import { drafts } from "../js/store.js";

const PATHS = {
  cases: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z",
  today: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  records: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3",
  status: "M3 12h4l2.5-6 5 12 2.5-6H21",
  achievements: "M8 5h8v5a4 4 0 0 1-8 0V5ZM8 7H5a2 2 0 0 0 2 4M16 7h3a2 2 0 0 1-2 4M12 14v3M9 20h6",
  bell: "M6 9a6 6 0 1 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9M10 20a2 2 0 0 0 4 0",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20a7.5 7.5 0 0 1 15 0",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  comment: "M21 12a8.5 8.5 0 0 1-8.5 8.5H8l-4 3v-3.5A8.5 8.5 0 1 1 21 12Z",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  lock: "M7 10.5h10a1.5 1.5 0 0 1 1.5 1.5v6.5A1.5 1.5 0 0 1 17 20H7a1.5 1.5 0 0 1-1.5-1.5V12A1.5 1.5 0 0 1 7 10.5M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5",
};

export const Icon = ({ name }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export const Badge = ({ count }) => count > 0 && <span class="badge">{count > 99 ? "99+" : count}</span>;

export const Portrait = ({ level, size }) => (
  <span class="portrait" style={{ width: `${size}px` }}>
    <img src={levelImage(level)} alt="" width={size} height={size} />
  </span>
);

export const Mood = ({ mood, size = 32 }) => (
  <img class="mood" src={moodImage(mood)} alt={moodLabel(mood)} width={size} height={size} />
);

/** The moon, lit from the left as far as `share` says: 0 is a new moon, and 1 a full one. */
export function Moon({ share }) {
  // The dark runs down the right limb and back along the edge of the light, which is half an
  // ellipse: it bulges into the dark once more than half is lit.
  const reach = (Math.abs(1 - 2 * share) * 50).toFixed(1);
  const dark = `M50 0A50 50 0 0 1 50 100A${reach} 50 0 0 ${share > 0.5 ? 0 : 1} 50 0Z`;
  return (
    <div class={`moon${share === 1 ? " is-full" : ""}`}>
      <img src="/img/moon.webp" alt="" width="720" height="720" />
      {share < 1 && (
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path d={dark} />
        </svg>
      )}
    </div>
  );
}

/** A few stars that fly off when something good happened. */
export const Sparks = () => (
  <span class="sparks" aria-hidden="true">
    {Array.from({ length: 8 }, (_, i) => (
      <i key={i} style={{ "--turn": `${i * 45}deg` }} />
    ))}
  </span>
);

/** What a view is about, and beside it what can be done there. */
export const ViewHead = ({ title, about, children }) => (
  <header class="section-head">
    <div>
      <h1>{title}</h1>
      <p>{about}</p>
    </div>
    {children}
  </header>
);

/** A choice between a few, given as pairs of a value and its name. */
export const Segments = ({ label, options, chosen, onChoose }) => (
  <div class="segments" role="group" aria-label={label}>
    {options.map(([value, name]) => (
      <button key={value} type="button" aria-pressed={value === chosen} onClick={() => onChoose(value)}>
        {name}
      </button>
    ))}
  </div>
);

/** Something that is on or off, with what that means. Without `onToggle` it only says so. */
export const Setting = ({ title, about, error, isOn, busy, onToggle }) => (
  <section class="setting">
    <div>
      <h3>{title}</h3>
      <p class="note">{about}</p>
      <ErrorText>{error}</ErrorText>
    </div>
    {onToggle && (
      <button type="button" role="switch" class="switch" aria-checked={isOn} aria-label={title}
        aria-disabled={busy} onClick={onToggle} />
    )}
  </section>
);

const PAGE = 30;

/** A long list, so many at a time: thousands of rows would take the browser a while to draw. */
export function LongList({ items, children, size = PAGE, unit = "筆", ...rest }) {
  const [shown, setShown] = useState(size);
  const list = useRef(null);
  useLayoutEffect(() => {
    // The keyboard goes on where the list does, also when the button is gone.
    const next = shown > size && list.current.children[shown - size];
    if (!next) return;
    next.tabIndex = -1;
    (next.querySelector("button") ?? next).focus();
  }, [shown]);
  const left = items.length - shown;
  return (
    <>
      <ul ref={list} {...rest}>{items.slice(0, shown).map(children)}</ul>
      {left > 0 && (
        <button type="button" class="btn btn--quiet more" onClick={() => setShown(shown + size)}>
          再顯示 {Math.min(left, size)} {unit}
        </button>
      )}
    </>
  );
}

/**
 * Runs what a button asks for, one at a time, and says what went wrong beside it.
 * `run` tells whether it went well.
 */
export function useRequest() {
  const [{ busy, error }, setNow] = useState({ busy: false, error: "" });
  const run = async (request) => {
    if (busy) return false;
    setNow({ busy: true, error: "" });
    try {
      await request();
      setNow({ busy: false, error: "" });
      return true;
    } catch (failure) {
      setNow({ busy: false, error: failure.message });
      return false;
    }
  };
  return { busy, error, run };
}

/**
 * What is being written about something, and how to change it. It is there again after the form was
 * closed. As long as it says what is `saved`, there is nothing to keep, and that shows as it comes in.
 */
export function useDraft(about, saved) {
  const [, redraw] = useState(0);
  const write = (value) => {
    if (JSON.stringify(value) === JSON.stringify(saved)) drafts.delete(about);
    else drafts.set(about, value);
    redraw((n) => n + 1);
  };
  return [drafts.get(about) ?? saved, write];
}

export const ErrorText = ({ children }) => (
  <p class="error" role="alert">
    {children}
  </p>
);
