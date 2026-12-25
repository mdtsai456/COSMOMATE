import { levelImage } from "./achievements.js";
import { shortDay, todayKey } from "./dates.js";
import { escapeHtml } from "./html.js";
import { moodImage } from "./moods.js";
import { completion, studentLevel } from "./progress.js";
import { buildReport } from "./report.js";
import { caseTitle, earnedCount, selectedCase, state } from "./state.js";

const percent = (n) => (n == null ? "—" : `${Math.round(n * 100)}%`);

function signed(n) {
  if (n == null) return "—";
  const text = n.toFixed(1);
  return Number(text) > 0 ? `+${text}` : text;
}

function trendLabel(change) {
  if (change == null) return { dir: "flat", label: "資料不足" };
  if (Math.abs(change) < 0.15) return { dir: "flat", label: "→ 持平" };
  return change < 0 ? { dir: "down", label: "↓ 下降" } : { dir: "up", label: "↑ 上升" };
}

function volatilityLabel(index) {
  if (index == null) return "—";
  if (index < 0.35) return "低";
  return index < 0.7 ? "中" : "高";
}

function deltaChip(delta, { invert = false, asPct = false } = {}) {
  if (delta == null) return `<span class="status-delta is-flat">無前期資料</span>`;
  if (Math.abs(delta) < 0.015) return `<span class="status-delta is-flat">持平</span>`;
  const down = delta < 0;
  const bad = invert ? !down : down;
  const abs = asPct
    ? `${Math.round(Math.abs(delta) * 100)}%`
    : Math.abs(delta).toFixed(1);
  return `<span class="status-delta ${bad ? "is-down" : "is-up"}">${
    down ? "↓" : "↑"
  } ${abs}</span>`;
}

const CHART = { w: 520, h: 168, left: 44, right: 20, top: 14, bottom: 34 };
const AXIS = "#5a6a80";
const PLOT_W = CHART.w - CHART.left - CHART.right;
const PLOT_H = CHART.h - CHART.top - CHART.bottom;

/** Draws `marks` over horizontal grid lines, with day labels thinned to fit. */
function chart({ label, ticks, marks, days, xAt }) {
  const { w, h, left, right } = CHART;
  const grid = ticks
    .map(
      ({ y, text }) => `
        <line x1="${left}" x2="${w - right}" y1="${y}" y2="${y}" stroke="#e6ebf2" />
        <text x="${left - 8}" y="${y + 4}" text-anchor="end" fill="${AXIS}" font-size="11">${text}</text>`
    )
    .join("");
  // Counted back from the last day, so today is always named and no two labels collide.
  const step = days.length > 16 ? 4 : days.length > 8 ? 2 : 1;
  const labels = days
    .map((key, i) =>
      (days.length - 1 - i) % step
        ? ""
        : `<text x="${xAt(i)}" y="${h - 8}" text-anchor="middle" fill="${AXIS}" font-size="11">${shortDay(key)}</text>`
    )
    .join("");
  return `<svg class="status-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${grid}${marks}${labels}</svg>`;
}

function ewmaChart(series) {
  const xAt = (i) => CHART.left + (i / (series.length - 1)) * PLOT_W;
  const yAt = (score) => CHART.top + ((2 - score) / 4) * PLOT_H;
  const recorded = series
    .map((d, i) => ({ ...d, x: xAt(i), y: d.ewma == null ? null : yAt(d.ewma) }))
    .filter((d) => d.y != null);
  const points = recorded.map((d) => `${d.x},${d.y}`).join(" ");
  // A dot for each day, which names its value when pointed at.
  const dots = recorded
    .map(
      (d) =>
        `<circle cx="${d.x}" cy="${d.y}" r="3.2" fill="#fff" stroke="#0e9cc4" stroke-width="2"><title>${shortDay(d.key)}：${signed(d.ewma)}</title></circle>`
    )
    .join("");
  return chart({
    label: "情緒趨勢 EWMA",
    ticks: [-2, -1, 0, 1, 2].map((s) => ({ y: yAt(s), text: s > 0 ? `+${s}` : s })),
    marks: `<polyline fill="none" stroke="#0e9cc4" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${points}" />${dots}`,
    days: series.map((d) => d.key),
    xAt,
  });
}

function taskBars(days) {
  const slot = PLOT_W / days.length;
  const barW = slot - (days.length > 20 ? 2 : 6);
  const xAt = (i) => CHART.left + (i + 0.5) * slot;
  const yAt = (rate) => CHART.top + (1 - rate) * PLOT_H;
  const bars = days.map((d, i) => {
    if (d.pct == null) return "";
    // A day on which nothing was done keeps a line, which a day without tasks has not.
    const height = Math.max(d.pct * PLOT_H, 3);
    return `<rect x="${xAt(i) - barW / 2}" y="${yAt(0) - height}" width="${barW}" height="${height}"
      rx="${Math.min(4, height / 2)}" fill="#1c4f8f"><title>${shortDay(d.key)}：${percent(d.pct)}</title></rect>`;
  });
  return chart({
    label: "任務完成度",
    ticks: [0, 0.25, 0.5, 0.75, 1].map((rate) => ({ y: yAt(rate), text: percent(rate) })),
    marks: bars.join(""),
    days: days.map((d) => d.key),
    xAt,
  });
}

export function statusSection() {
  const selected = selectedCase();
  const days = state.statusRangeDays;
  const report = buildReport({
    tasks: state.tasks,
    moods: state.moods,
    days,
    today: todayKey(),
  });
  const stats = completion(state.tasks);
  const level = studentLevel(earnedCount());
  const trend = trendLabel(report.trend);
  const rangeOpts = [7, 14, 30]
    .map(
      (n) =>
        `<option value="${n}"${n === days ? " selected" : ""}>近 ${n} 天</option>`
    )
    .join("");
  const sharesHtml = report.moodShares
    .map(
      (m) => `
        <li>
          <img src="${moodImage(m.id)}" alt="" width="28" height="28" />
          <span>${m.label}</span>
          <span class="status-dist-track" aria-hidden="true">
            <span class="status-dist-fill status-dist-fill--${m.id}" style="width:${percent(
              m.share
            )}"></span>
          </span>
          <strong>${percent(m.share)}</strong>
        </li>`
    )
    .join("");

  return `
    <section class="status-section">
      <header class="section-head">
        <div class="status-title">
          <span class="portrait"><img src="${levelImage(level)}" alt="" width="64" height="64" /></span>
          <div>
            <h2>${escapeHtml(selected.student_name)}的情緒與任務</h2>
            <p>${escapeHtml(caseTitle(selected))}，目前 Level ${level}</p>
          </div>
        </div>
        <select class="select" id="status-range" aria-label="統計區間">${rangeOpts}</select>
      </header>
      <div class="status-kpi">
        <article class="card">
          <p class="card-title">情緒趨勢</p>
          <p class="status-kpi-value is-${trend.dir}">${trend.label}</p>
          <p class="note">EWMA ${signed(report.ewmaLast)}</p>
        </article>
        <article class="card">
          <p class="card-title">7日平均情緒</p>
          <p class="status-kpi-value">${signed(report.avg7)}</p>
          ${deltaChip(report.avg7Delta)}
        </article>
        <article class="card">
          <p class="card-title">任務完成度</p>
          <p class="status-kpi-value">${percent(report.taskRate)}</p>
          ${deltaChip(report.taskDelta, { asPct: true })}
        </article>
        <article class="card">
          <p class="card-title">負向情緒比例</p>
          <p class="status-kpi-value">${percent(report.negRatio)}</p>
          ${deltaChip(report.negRatioDelta, { invert: true, asPct: true })}
        </article>
        <article class="card">
          <p class="card-title">情緒恢復率</p>
          <p class="status-kpi-value">${percent(report.recovery)}</p>
          ${deltaChip(report.recoveryDelta, { asPct: true })}
        </article>
      </div>
      <div class="status-charts">
        <article class="card">
          <div class="status-chart-head">
            <div>
              <p class="card-title">情緒趨勢</p>
              <p class="note">EWMA</p>
            </div>
            <p class="status-chart-note">趨勢：${trend.label}</p>
          </div>
          ${
            report.hasMoods
              ? ewmaChart(report.series)
              : `<p class="empty">這段期間還沒有心情紀錄</p>`
          }
        </article>
        <article class="card">
          <div class="status-chart-head">
            <div>
              <p class="card-title">任務完成度</p>
              <p class="note">各天截止的任務完成了多少，到今天為止共 ${stats.pct}%</p>
            </div>
          </div>
          ${taskBars(report.dailyTasks)}
        </article>
      </div>
      <div class="status-split">
        <article class="card">
          <p class="card-title">情緒狀態分布</p>
          ${
            report.hasMoods
              ? `<ul class="status-dist">${sharesHtml}</ul>`
              : `<p class="empty">尚無分布資料</p>`
          }
        </article>
        <article class="card">
          <p class="card-title">情緒波動</p>
          <div class="status-vol">
            <p>波動程度<strong>${volatilityLabel(report.volIndex)}</strong></p>
            <p>波動指數<strong>${
              report.volIndex == null ? "—" : report.volIndex.toFixed(2)
            }</strong></p>
            <p>情緒變化<strong>↕ ${report.changes} 次</strong></p>
            <p>情緒恢復<strong>${percent(report.recovery)}</strong></p>
          </div>
        </article>
      </div>
    </section>`;
}
