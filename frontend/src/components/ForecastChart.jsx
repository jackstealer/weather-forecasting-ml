import { useMemo } from 'react';

const W = 1000, H = 240;

export const formatHour = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

// Past 24 hours, then the forecast line with its 80% band. A native slider sits on
// top as the crosshair, so mouse, touch and keyboard all read values the same way.
export default function ForecastChart({ data, active, onActive }) {
  const { history, forecast } = data;
  const shape = useMemo(() => {
    const past = history.slice(-24);
    const values = [...past.map((p) => p.temperature), ...forecast.flatMap((p) => [p.low, p.high])];
    const step = [1, 2, 5, 10, 20].find((s) => (Math.max(...values) - Math.min(...values)) / s <= 4) ?? 40;
    const min = Math.floor(Math.min(...values) / step) * step;
    const max = Math.ceil(Math.max(...values) / step) * step || min + step;
    const total = past.length + forecast.length - 1;
    const x = (i) => (i / total) * W;
    const y = (t) => H - ((t - min) / (max - min || 1)) * H;
    const line = (points) => `M${points.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join('L')}`;
    const last = past.length - 1;
    const now = [x(last), y(past[last].temperature)];
    const at = (key) => forecast.map((p, i) => [x(last + 1 + i), y(p[key])]);
    return {
      past: line(past.map((p, i) => [x(i), y(p.temperature)])),
      median: line([now, ...at('temperature')]),
      band: `${line([now, ...at('high'), ...at('low').reverse()])}Z`,
      ticks: Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step),
      start: x(last + 1) / W, now: now[0], x: (i) => x(last + 1 + i), y,
    };
  }, [history, forecast]);

  const point = forecast[active];
  return (
    <figure className="chart">
      <div className="chart-plot">
        {shape.ticks.map((t) => (
          <span className="chart-tick" key={t} style={{ top: `${(shape.y(t) / H) * 100}%` }}>{t}°</span>
        ))}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {shape.ticks.map((t) => <line className="chart-grid" key={t} x1="0" x2={W} y1={shape.y(t)} y2={shape.y(t)} />)}
          <path className="chart-band" d={shape.band} />
          <path className="chart-past" d={shape.past} />
          <path className="chart-line" d={shape.median} />
          <line className="chart-now" x1={shape.now} x2={shape.now} y1="0" y2={H} />
          <line className="chart-cross" x1={shape.x(active)} x2={shape.x(active)} y1="0" y2={H} />
        </svg>
        <span
          className="chart-dot"
          style={{ left: `${(shape.x(active) / W) * 100}%`, top: `${(shape.y(point.temperature) / H) * 100}%` }}
        />
        <input
          type="range"
          className="chart-scrub"
          aria-label="Forecast hour"
          aria-valuetext={`${formatHour(point.time)}: ${point.temperature} °C, likely ${point.low} to ${point.high}`}
          style={{ left: `${shape.start * 100}%` }}
          min="0"
          max={forecast.length - 1}
          value={active}
          onChange={(e) => onActive(+e.target.value)}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return;
            const box = e.currentTarget.getBoundingClientRect();
            const i = Math.round(((e.clientX - box.left) / box.width) * (forecast.length - 1));
            onActive(Math.max(0, Math.min(forecast.length - 1, i)));
          }}
        />
      </div>
      <figcaption>
        <span><i className="key key-past" />Last 24 hours</span>
        <span><i className="key key-line" />Forecast</span>
        <span><i className="key key-band" />80% range</span>
      </figcaption>
    </figure>
  );
}
