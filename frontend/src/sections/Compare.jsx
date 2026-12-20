import { MaskRise, Scramble } from '../components/text';

const day = (iso) => new Date(`${iso}T12:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const TESTS = [['results', 'Forecast'], ['predict', 'Predict']];

export default function Compare({ info, error, test, onTest, method, onMethod }) {
  const backtest = info?.backtest;
  const scores = backtest && Object.entries(backtest[test]).sort((a, b) => a[1].MAE - b[1].MAE);
  const worst = scores && Math.max(...scores.map(([, r]) => r.MAE));

  return (
    <section id="compare" className="scene">
      <div className="panel">
        <Scramble as="p" className="tag" text="Compare" />
        <MaskRise lines={['How far off', 'is each one?']} />
        {error && <p role="alert" className="error">{error}</p>}
        {backtest && (
          <>
            <p>
              Average miss on real weather in {backtest.cities} cities, {day(backtest.from)} to {day(backtest.to)}.
              No classic model saw these days. Lower is better.
            </p>
            <fieldset className="choices">
              <legend className="sr-only">Test</legend>
              {TESTS.map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name="test" checked={test === value} onChange={() => onTest(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="methods">
              <legend className="sr-only">Show the score of</legend>
              {scores.map(([name, r]) => (
                <label key={name}>
                  <input type="radio" name="method" checked={method === name} onChange={() => onMethod(name)} />
                  <span className="method-name">{name}</span>
                  <span className="method-score">{r.MAE.toFixed(2)} °C</span>
                  <span className="method-bar" aria-hidden="true"><i style={{ transform: `scaleX(${r.MAE / worst})` }} /></span>
                  <span className="method-note">{Math.round(r.within_2c * 100)}% within 2 °C</span>
                </label>
              ))}
            </fieldset>
            <p className="small">
              {test === 'results'
                ? `${backtest.windows} forecasts of ${backtest.horizon_hours} hours. The 80% range held the real temperature ${Math.round(backtest.band_coverage * 100)}% of the time.`
                : `${backtest.predict_hours.slice(0, -1).join(', ')} and ${backtest.predict_hours.at(-1)} hours ahead. Every model was told that hour’s real humidity, pressure and wind. Chronos-3 also read the city’s last 90 days.`}
            </p>
          </>
        )}
        {info && !backtest && <p>No test results yet. Run <code>python -m ml.backtest</code>.</p>}
        {info?.performance && (
          <details>
            <summary>Overfitting check for the classic models</summary>
            <table>
              <thead><tr><th scope="col">Average miss</th><th scope="col">Training days</th><th scope="col">Unseen days</th></tr></thead>
              <tbody>
                {Object.entries(info.performance).map(([name, r]) => (
                  <tr key={name}><th scope="row">{name}</th><td>{r.train_MAE?.toFixed(2)} °C</td><td>{r.MAE.toFixed(2)} °C</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>
      {backtest && <p className="reading score-caption tag only-3d">{method}, average miss in °C</p>}
    </section>
  );
}
