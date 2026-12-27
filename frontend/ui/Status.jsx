import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { dayLabel, shortDay, todayKey } from "../js/dates.js";
import { MOODS, moodLabel } from "../js/moods.js";
import { buildReport } from "../js/report.js";
import { currentCase, state } from "../js/store.js";
import { Mood } from "./parts.jsx";
import { openDay } from "./Records.jsx";

const percent = (share) => `${Math.round(share * 100)}%`;

const TREND = {
  down: { text: "比之前低落", tone: "bad" },
  up: { text: "比之前好", tone: "good" },
  same: { text: "和之前差不多", tone: "" },
};

/** How a number changed, in the unit it is counted in. */
function Change({ by, unit, isGood, days }) {
  if (by == null) return <small>紀錄不夠，還不能比較</small>;
  if (!by) return <small>和前 {days} 天一樣</small>;
  return (
    <small class={isGood ? "is-good" : "is-bad"}>
      比前 {days} 天{by > 0 ? "多" : "少"} {Math.abs(by)} {unit}
    </small>
  );
}

const LEFT = 44;
const RIGHT = 12;
const MOOD_H = 170;
const TASK_H = 84;
const GAP = 34;
const TOP = 12;
const H = TOP + MOOD_H + GAP + TASK_H + 28;

/** The moods and the tasks of the same days, one over the other. Each day can be pointed at and opened. */
function Chart({ series }) {
  const box = useRef(null);
  // Drawn as wide as there is room for, so its words are as large as those around it.
  const [W, setWidth] = useState(640);
  const [at, setAt] = useState(null);
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const slot = (W - LEFT - RIGHT) / series.length;
  const xOf = (i) => LEFT + (i + 0.5) * slot;
  const yOf = (score) => TOP + ((2 - score) / 4) * (MOOD_H - 16) + 8;
  const base = TOP + MOOD_H + GAP + TASK_H;
  const line = series
    .map((d, i) => d.level != null && `${xOf(i)},${yOf(d.level)}`)
    .filter(Boolean)
    .join(" ");
  // Counted back from the last day, so today is always named and no two labels collide.
  const step = Math.ceil(48 / slot);
  const barWidth = Math.max(1, Math.min(24, slot - 4));
  const shown = at == null ? null : series[at];
  return (
    <div class="chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        {MOODS.map((m) => (
          <g key={m.id}>
            <line class="grid" x1={LEFT} x2={W - RIGHT} y1={yOf(m.score)} y2={yOf(m.score)} />
            <text x={LEFT - 10} y={yOf(m.score) + 4} text-anchor="end">
              {m.label}
            </text>
          </g>
        ))}
        {[0, 1].map((share) => (
          <g key={share}>
            <line class="grid" x1={LEFT} x2={W - RIGHT} y1={base - share * TASK_H} y2={base - share * TASK_H} />
            <text x={LEFT - 10} y={base - share * TASK_H + 4} text-anchor="end">
              {percent(share)}
            </text>
          </g>
        ))}
        {shown && <line class="crosshair" x1={xOf(at)} x2={xOf(at)} y1={TOP} y2={base} />}
        <polyline class="trend" points={line} />
        {series.map((d, i) => (
          <g key={d.key}>
            {d.mood && (
              <circle class="dot" cx={xOf(i)} cy={yOf(MOODS.find((m) => m.id === d.mood.mood).score)} r={i === at ? 6 : 4.5} />
            )}
            {d.due > 0 && (
              <>
                <rect class="bar-due" x={xOf(i) - barWidth / 2} y={base - TASK_H} width={barWidth} height={TASK_H} rx="4" />
                <rect class="bar-done" x={xOf(i) - barWidth / 2} y={base - (d.done / d.due) * TASK_H}
                  width={barWidth} height={(d.done / d.due) * TASK_H} rx="4" />
              </>
            )}
            {(series.length - 1 - i) % step === 0 && (
              <text x={xOf(i)} y={H - 8} text-anchor="middle">
                {shortDay(d.key)}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div class="chart-days" style={{ left: `${LEFT}px`, right: `${RIGHT}px` }}
        onPointerLeave={() => setAt(null)}>
        {series.map((d, i) => (
          <button key={d.key} type="button" onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)}
            onBlur={() => setAt(null)} onClick={() => openDay(d.key)}
            aria-label={`${dayLabel(d.key)}：${d.mood ? moodLabel(d.mood.mood) : "沒有心情紀錄"}，${
              d.due ? `任務完成 ${d.done} / ${d.due}` : "沒有任務"
            }`} />
        ))}
      </div>
      {shown && (
        <p class="chart-tip" aria-hidden="true" style={{ left: `clamp(5.5rem, ${xOf(at)}px, 100% - 5.5rem)` }}>
          <strong>{dayLabel(shown.key)}</strong>
          <span>{shown.mood ? moodLabel(shown.mood.mood) : "沒有心情紀錄"}</span>
          <span>{shown.due ? `任務 ${shown.done} / ${shown.due}` : "沒有任務"}</span>
        </p>
      )}
    </div>
  );
}

function Report({ report, days }) {
  const trend = TREND[report.trend];
  const rateChange = report.rateChange == null ? null : Math.round(report.rateChange * 100);
  return (
    <>
      <div class="card findings">
        <p>
          <span>心情</span>
          <strong class={trend?.tone && `is-${trend.tone}`}>{trend?.text ?? "還看不出來"}</strong>
          <small>{trend ? `${report.noted} 天有紀錄` : "前後各要有三天以上的紀錄"}</small>
        </p>
        <p>
          <span>難過或生氣</span>
          <strong>{report.noted ? `${report.low} 天` : "—"}</strong>
          <Change by={report.lowChange} unit="天" isGood={report.lowChange < 0} days={days} />
        </p>
        <p>
          <span>這段期間到期的任務</span>
          <strong>{report.due ? `完成 ${percent(report.rate)}` : "—"}</strong>
          <Change by={rateChange} unit="個百分點" isGood={rateChange > 0} days={days} />
        </p>
      </div>
      <figure class="card">
        <figcaption>
          <h2 class="card-title">每天的心情與任務</h2>
          <p class="chart-legend">
            <span>當天的心情</span>
            <span class="is-line">心情走向</span>
            <span class="is-bar">完成的任務</span>
          </p>
        </figcaption>
        <Chart series={report.series} />
      </figure>
      <section>
        <h2>值得留意的日子</h2>
        {report.notable.length === 0 && <p class="card empty">這段期間沒有特別低落或停擺的日子</p>}
        <ul class="notable">
          {report.notable.slice(0, 8).map((d) => (
            <li key={d.key}>
              <button type="button" class="card" onClick={() => openDay(d.key)}>
                {d.mood ? <Mood mood={d.mood.mood} size={40} /> : <i />}
                <span>
                  <strong>{dayLabel(d.key)}</strong>
                  <span>{d.mood?.note || (d.mood ? moodLabel(d.mood.mood) : "沒有寫心情")}</span>
                  {d.due > 0 && <small>任務完成 {d.done} / {d.due}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function StatusView() {
  const [days, setDays] = useState(14);
  const { tasks, moods } = state.session;
  const report = buildReport({ tasks, moods, days, today: todayKey() });
  return (
    <section class="status">
      <header class="section-head">
        <div>
          <h1>{currentCase().student_name}最近的狀態</h1>
          <p>和再之前的 {days} 天相比</p>
        </div>
        <div class="segments" role="group" aria-label="統計區間">
          {[7, 14, 30].map((n) => (
            <button key={n} type="button" aria-pressed={n === days} onClick={() => setDays(n)}>
              {n} 天
            </button>
          ))}
        </div>
      </header>
      {report.noted || report.due ? (
        <Report report={report} days={days} />
      ) : (
        <p class="card empty">最近 {days} 天沒有心情，也沒有到期的任務</p>
      )}
    </section>
  );
}
