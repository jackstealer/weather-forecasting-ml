import ForecastChart, { formatHour } from '../components/ForecastChart';
import { MaskRise, Odometer, Scramble } from '../components/text';

const HORIZONS = [[24, '24 h'], [48, '48 h'], [72, '3 days'], [168, '7 days']];

export default function Forecast({ city, hours, onHours, data, loading, error, onRetry, active, onActive }) {
  const points = data?.forecast;
  const point = points?.[active];
  const peak = points?.reduce((a, b) => (b.temperature > a.temperature ? b : a));
  const low = points?.reduce((a, b) => (b.temperature < a.temperature ? b : a));

  return (
    <section id="forecast" className="scene scene-forecast">
      <div className="panel">
        <Scramble as="p" className="tag" text="Forecast" />
        <MaskRise lines={['Every block', 'is an hour']} />
        <p>
          Chronos-3, a pretrained model from Hugging Face, reads the last 90 days in {city?.name ?? 'your city'} and
          continues the pattern.<span className="only-3d"> Taller, brighter blocks are warmer.</span>
        </p>
        <fieldset className="choices">
          <legend>Look ahead</legend>
          {HORIZONS.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="hours" checked={hours === value} onChange={() => onHours(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {loading && <p role="status" className="pending">Forecasting. The first run loads the model.</p>}
        {error && !loading && (
          <div role="alert" className="error">
            <p>{error}</p>
            <button type="button" className="button" onClick={onRetry}>Try again</button>
          </div>
        )}
      </div>

      {point && (
        <div className={`strip ${loading ? 'stale' : ''}`}>
          <div className="strip-reading">
            <p className="tag">{formatHour(point.time)}</p>
            <p className="large"><Odometer value={point.temperature} /></p>
            <dl className="facts">
              <div><dt>Likely range</dt><dd>{point.low.toFixed(0)} to {point.high.toFixed(0)} °C</dd></div>
              <div><dt>Warmest</dt><dd>{peak.temperature.toFixed(0)} °C, {formatHour(peak.time)}</dd></div>
              <div><dt>Coldest</dt><dd>{low.temperature.toFixed(0)} °C, {formatHour(low.time)}</dd></div>
            </dl>
          </div>
          <ForecastChart data={data} active={active} onActive={onActive} />
          <details>
            <summary>All {points.length} hours as a table</summary>
            <div className="table-scroll" tabIndex="0" role="region" aria-label="Hourly forecast">
              <table>
                <thead><tr><th scope="col">Local time</th><th scope="col">Forecast</th><th scope="col">80% range</th></tr></thead>
                <tbody>
                  {points.map((p) => (
                    <tr key={p.time}>
                      <th scope="row">{formatHour(p.time)}</th>
                      <td>{p.temperature.toFixed(1)} °C</td>
                      <td>{p.low.toFixed(1)} to {p.high.toFixed(1)} °C</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
