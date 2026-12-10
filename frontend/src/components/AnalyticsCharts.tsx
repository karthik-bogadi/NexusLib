export function LineTrendChart({
  title,
  data,
  series,
  emptyMessage = "Not enough recorded activity yet.",
}: {
  title?: string;
  data: Array<{ label: string; values: number[] }>;
  series: Array<{ name: string; color: string }>;
  emptyMessage?: string;
}) {
  if (
    data.length === 0 ||
    data.every((d) => d.values.every((v) => v === 0))
  ) {
    return (
      <div className="analytics-chart-empty" role="status">
        {title && <h4 className="analytics-chart-title">{title}</h4>}
        <p>{emptyMessage}</p>
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => d.values)
  );

  const xFor = (idx: number) =>
    data.length === 1
      ? padL + innerW / 2
      : padL + (idx / (data.length - 1)) * innerW;

  const yFor = (val: number) =>
    padT + innerH - (val / maxVal) * innerH;

  return (
    <div className="analytics-chart-wrap">
      {title && <h4 className="analytics-chart-title">{title}</h4>}
      <div className="analytics-legend">
        {series.map((s) => (
          <span key={s.name} className="analytics-legend-item">
            <span
              className="analytics-legend-dot"
              style={{ backgroundColor: s.color }}
              aria-hidden="true"
            />
            <span>{s.name}</span>
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="analytics-svg-chart"
        role="img"
        aria-label={title ?? "Trend line chart"}
      >
        {[0, 0.5, 1].map((step) => {
          const y = padT + innerH * (1 - step);
          const tickVal = Math.round(maxVal * step);
          return (
            <g key={step}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                className="analytics-axis-label"
              >
                {tickVal}
              </text>
            </g>
          );
        })}

        {series.map((s, sIdx) => {
          const pts = data.map((d, i) => `${xFor(i)},${yFor(d.values[sIdx] ?? 0)}`).join(" ");
          return (
            <g key={s.name}>
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={pts}
              />
              {data.map((d, i) => {
                const v = d.values[sIdx] ?? 0;
                return (
                  <circle
                    key={`${s.name}-${d.label}-${i}`}
                    cx={xFor(i)}
                    cy={yFor(v)}
                    r="3.5"
                    fill={s.color}
                  >
                    <title>{`${d.label} · ${s.name}: ${v}`}</title>
                  </circle>
                );
              })}
            </g>
          );
        })}

        {data.map((d, i) => {
          if (data.length > 10 && i % Math.ceil(data.length / 8) !== 0 && i !== data.length - 1) {
            return null;
          }
          return (
            <text
              key={`${d.label}-${i}`}
              x={xFor(i)}
              y={height - 8}
              textAnchor="middle"
              className="analytics-axis-label"
            >
              {d.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function HorizontalBarChart({
  items,
  emptyMessage = "No recorded data yet.",
  accentColor = "var(--accent)",
}: {
  items: Array<{ label: string; value: number; sublabel?: string }>;
  emptyMessage?: string;
  accentColor?: string;
}) {
  if (items.length === 0) {
    return <p className="analytics-empty-inline">{emptyMessage}</p>;
  }

  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="analytics-bar-list">
      {items.map((item) => {
        const pct = Math.max(item.value > 0 ? 6 : 0, Math.round((item.value / maxVal) * 100));
        return (
          <div key={item.label} className="analytics-bar-row">
            <div className="analytics-bar-meta">
              <span className="analytics-bar-label">{item.label}</span>
              <span className="analytics-bar-val">
                <strong>{item.value}</strong>
                {item.sublabel ? <span className="analytics-bar-sub"> · {item.sublabel}</span> : null}
              </span>
            </div>
            <div className="analytics-bar-track" aria-hidden="true">
              <div
                className="analytics-bar-fill"
                style={{ width: `${pct}%`, backgroundColor: accentColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DonutChart({
  centerLabel,
  centerValue,
  segments,
}: {
  centerLabel: string;
  centerValue: number | string;
  segments: Array<{ label: string; value: number; color: string }>;
}) {
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="analytics-donut-wrap">
      <div className="analytics-donut-svg-box">
        <svg viewBox="0 0 140 140" className="analytics-donut-svg" role="img" aria-label={centerLabel}>
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="transparent"
            stroke="var(--border)"
            strokeWidth="16"
          />
          {total > 0 &&
            segments.map((seg) => {
              if (seg.value <= 0) return null;
              const segLen = (seg.value / total) * circumference;
              const dashArray = `${segLen} ${circumference - segLen}`;
              const dashOffset = -offset;
              offset += segLen;
              return (
                <circle
                  key={seg.label}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="transparent"
                  stroke={seg.color}
                  strokeWidth="16"
                  strokeDasharray={dashArray}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 70 70)"
                >
                  <title>{`${seg.label}: ${seg.value}`}</title>
                </circle>
              );
            })}
          <text x="70" y="68" textAnchor="middle" className="analytics-donut-val">
            {centerValue}
          </text>
          <text x="70" y="84" textAnchor="middle" className="analytics-donut-lbl">
            {centerLabel}
          </text>
        </svg>
      </div>
      <div className="analytics-donut-legend">
        {segments.map((seg) => (
          <div key={seg.label} className="analytics-donut-legend-row">
            <span className="analytics-legend-dot" style={{ backgroundColor: seg.color }} />
            <span>{seg.label}</span>
            <strong>{seg.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function ActivityHeatmap({
  cells,
  maxCount,
}: {
  cells: Array<{ dayOfWeek: number; hourOfDay: number; count: number }>;
  maxCount: number;
}) {
  if (maxCount === 0) {
    return (
      <div className="analytics-chart-empty" role="status">
        <p>No timestamped library activity recorded in the selected date window.</p>
      </div>
    );
  }

  const lookup = new Map<string, number>();
  for (const c of cells) {
    lookup.set(`${c.dayOfWeek}:${c.hourOfDay}`, c.count);
  }

  const getLevel = (count: number): number => {
    if (count === 0) return 0;
    const ratio = count / maxCount;
    if (ratio >= 0.75) return 4;
    if (ratio >= 0.45) return 3;
    if (ratio >= 0.2) return 2;
    return 1;
  };

  return (
    <div className="analytics-heatmap-scroll">
      <div className="analytics-heatmap-grid" role="grid" aria-label="Library activity heatmap by day and hour">
        <div className="analytics-heatmap-hours">
          <span className="analytics-heatmap-day-lbl" />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="analytics-heatmap-hour-lbl">
              {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
            </span>
          ))}
        </div>
        {DAY_LABELS.map((dayName, dayIdx) => (
          <div key={dayName} className="analytics-heatmap-row" role="row">
            <span className="analytics-heatmap-day-lbl">{dayName}</span>
            {Array.from({ length: 24 }, (_, hour) => {
              const count = lookup.get(`${dayIdx}:${hour}`) ?? 0;
              const lvl = getLevel(count);
              return (
                <div
                  key={hour}
                  role="gridcell"
                  className={`analytics-heatmap-cell heat-lvl-${lvl}`}
                  title={`${dayName} ${String(hour).padStart(2, "0")}:00 — ${count} activity event(s)`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="analytics-heatmap-scale">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={`analytics-heatmap-cell heat-lvl-${l}`} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}
