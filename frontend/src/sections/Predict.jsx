import { useEffect, useState } from 'react';
import { MaskRise, Odometer, Scramble } from '../components/text';
import { formatHour } from '../components/ForecastChart';
import { weatherAPI } from '../services/api';

const FIELDS = [
  { name: 'hours_from_now', label: 'Hours from now', unit: ' h', min: 1, max: 24, step: 1 },
  { name: 'humidity', label: 'Humidity', unit: '%', min: 0, max: 100, step: 1 },
  { name: 'pressure', label: 'Pressure', unit: ' hPa', min: 950, max: 1050, step: 1 },
  { name: 'wind_speed', label: 'Wind speed', unit: ' m/s', min: 0, max: 30, step: 0.5 },
];
const CLASSIC = ['XGBoost', 'Random Forest', 'Linear Regression'];

export default function Predict({ city, weather, weatherError, typicalMiss, onEstimate }) {
  const [form, setForm] = useState(null);
  const [edited, setEdited] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const reset = () => {
    if (!weather) return;
    setForm(Object.fromEntries(FIELDS.map(({ name }) => [name, Math.round((weather[name] ?? 6) * 10) / 10])));
    setEdited(false);
  };
  useEffect(reset, [weather]);

  useEffect(() => {
    if (!form || !city || !weather) return undefined;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const data = await weatherAPI.predict({
          ...form, latitude: city.latitude, longitude: city.longitude,
          wind_direction: weather.wind_direction, // only the classic models use it
        });
        if (stale) return;
        setResult(data);
        setError(null);
        onEstimate(data.prediction);
      } catch (e) {
        if (!stale) setError(e.error || 'The prediction failed. Is the server running?');
      }
    }, 140);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [form, city, weather, onEstimate]);

  return (
    <section id="predict" className="scene">
      <div className="panel">
        <Scramble as="p" className="tag" text="Predict" />
        <MaskRise lines={['Change the air,', 'read the heat']} />
        <p>
          Set the weather for an hour in the next day. Chronos-3 combines it with the last 90 days
          in {city?.name ?? 'your city'}.
          {typicalMiss && ` In tests it was ${typicalMiss.toFixed(1)} °C off on average.`}
        </p>

        {form ? (
          <form onSubmit={(e) => e.preventDefault()}>
            {FIELDS.map(({ name, label, unit, ...range }) => (
              <label className="slider" key={name}>
                <span>{label}</span>
                <output>{form[name]}{unit}</output>
                <input
                  type="range" {...range} value={form[name]}
                  style={{ '--fill': `${((form[name] - range.min) / (range.max - range.min)) * 100}%` }}
                  onChange={(e) => {
                    const value = +e.target.value;
                    setForm((f) => ({ ...f, [name]: value }));
                    setEdited(true);
                  }}
                />
              </label>
            ))}
            <button type="button" className="button" onClick={reset} disabled={!edited}>Use current conditions</button>
          </form>
        ) : (
          <p role="status" className={weatherError ? 'error' : 'pending'}>{weatherError ?? 'Reading current conditions'}</p>
        )}
        {error && <p role="alert" className="error">{error}</p>}
      </div>

      <div className="reading">
        <p className="tag">{result ? formatHour(result.time) : 'Prediction'}</p>
        <p className="huge"><Odometer value={result?.prediction} /></p>
        {result && (
          <>
            {result.low != null && <p>Likely {result.low.toFixed(0)} to {result.high.toFixed(0)} °C</p>}
            <dl className="facts">
              {CLASSIC.filter((name) => name in result.predictions).map((name) => (
                <div key={name}><dt>{name}</dt><dd>{result.predictions[name].toFixed(1)} °C</dd></div>
              ))}
            </dl>
          </>
        )}
      </div>
    </section>
  );
}
