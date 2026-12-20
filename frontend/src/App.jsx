import { useCallback, useEffect, useRef, useState } from 'react';
import { MaskRise, Odometer, Scramble } from './components/text';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import Compare from './sections/Compare';
import Forecast from './sections/Forecast';
import Predict from './sections/Predict';
import { weatherAPI } from './services/api';

const SCENES = [['home', 'Home'], ['predict', 'Predict'], ['forecast', 'Forecast'], ['compare', 'Compare']];
const SERVER_DOWN = 'Cannot reach the server. Start it with: python backend/app.py';
const readable = (e) => (e.error && !/network|timeout|status code/i.test(e.error) ? e.error : SERVER_DOWN);

// 0 to 3: whole numbers while a section fills the screen, fractions in the gaps.
function scrollProgress() {
  const sections = SCENES.map(([id]) => document.getElementById(id).getBoundingClientRect());
  for (let i = sections.length - 1; i >= 0; i--) {
    if (sections[i].top <= 1) {
      const next = sections[i + 1];
      if (!next) return i;
      const left = sections[i].bottom - innerHeight; // below zero once this section starts to leave
      const gap = next.top - left;
      return i + Math.min(1, Math.max(0, -left / gap));
    }
  }
  return 0;
}

function useWorld(canvas) {
  const [world, setWorld] = useState(null);
  const [open, setOpen] = useState(false); // the opening has reached the point where the page appears
  useEffect(() => {
    let instance;
    let cancelled = false;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const start = async () => {
      try {
        const [{ World }] = await Promise.all([
          import('./world/World'),
          document.fonts.load('800 230px "Martian Mono Variable"', '0123456789.'),
        ]);
        if (cancelled) return;
        instance = new World(canvas.current, {
          still: still.matches, opening: scrollY < 40, onOpen: () => setOpen(true),
        });
        setWorld(instance);
        if (import.meta.env.DEV) window.world = instance;
      } catch (e) {
        document.documentElement.classList.add('no-3d');
        setOpen(true);
        console.warn('3D view unavailable, using the plain background.', e);
      }
    };
    start();
    return () => {
      cancelled = true;
      instance?.dispose();
    };
  }, []);
  return [world, open];
}

// Inertial scrolling for wheels and in-page links. Touch keeps the native feel.
function useSmoothScroll() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const lenis = new Lenis({
      lerp: 0.075, wheelMultiplier: 0.9, autoRaf: true, allowNestedScroll: true, anchors: { duration: 2 },
    });
    return () => lenis.destroy();
  }, []);
}

export default function App() {
  const canvas = useRef(null);
  const [world, open] = useWorld(canvas);
  useSmoothScroll();
  const [scene, setScene] = useState(0);
  const [cities, setCities] = useState([]);
  const [city, setCity] = useState(null);
  const [weather, setWeather] = useState(null);
  const [weatherError, setWeatherError] = useState(null);
  const [info, setInfo] = useState(null);
  const [infoError, setInfoError] = useState(null);
  const [method, setMethod] = useState('Chronos-3');
  const [test, setTest] = useState('results');
  const [hours, setHours] = useState(48);
  const [forecast, setForecast] = useState(null);
  const [forecastState, setForecastState] = useState({ loading: true, error: null });
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);

  useEffect(() => {
    weatherAPI.getCities().then(({ cities: list }) => {
      setCities(list);
      setCity(list[0]);
    }).catch((e) => {
      setWeatherError(readable(e));
      setForecastState({ loading: false, error: readable(e) });
    });
    weatherAPI.getModelInfo().then(setInfo).catch((e) => setInfoError(readable(e)));
  }, [attempt]);

  useEffect(() => {
    if (!city) return undefined;
    let stale = false;
    setWeatherError(null);
    weatherAPI.getWeatherByCoordinates(city.latitude, city.longitude)
      .then((d) => !stale && setWeather(d.weather))
      .catch((e) => !stale && setWeatherError(readable(e)));
    return () => { stale = true; };
  }, [city]);

  useEffect(() => {
    if (!city) return undefined;
    let stale = false;
    setForecastState({ loading: true, error: null });
    weatherAPI.forecast({ latitude: city.latitude, longitude: city.longitude, hours_ahead: hours })
      .then((d) => {
        if (stale) return;
        setForecast(d);
        setActive(0);
        setForecastState({ loading: false, error: null });
      })
      .catch((e) => !stale && setForecastState({ loading: false, error: readable(e) }));
    return () => { stale = true; };
  }, [city, hours]);

  // Page to 3D world
  useEffect(() => {
    const onScroll = () => {
      const p = scrollProgress();
      world?.setProgress(p);
      setScene(Math.round(p));
      // Text fades as its scene leaves, so it never slides under the header.
      SCENES.forEach(([id], i) => {
        const gone = Math.max(0, Math.abs(p - i) - 0.06) / (p > i ? 0.24 : 0.5);
        document.getElementById(id).style.setProperty('--shown', Math.max(0, 1 - gone * gone).toFixed(3));
      });
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    return () => {
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
    };
  }, [world]);
  useEffect(() => { if (world && weather) world.wind = weather.wind_speed; }, [world, weather]);
  useEffect(() => { if (world && forecast) {
    const temps = forecast.forecast.map((p) => p.temperature);
    world.dial.setForecast(temps);
    world.station.setForecast(temps);
  } }, [world, forecast]);
  useEffect(() => { world?.dial.setActive(active); }, [world, active]);
  const score = info?.backtest?.[test][method]?.MAE;
  useEffect(() => { if (world && score != null) world.score.setScore(score.toFixed(2)); }, [world, score]);
  const onEstimate = useCallback((t) => world?.crystal.setTemperature(t), [world]);

  return (
    <div className={open ? 'page open' : 'page'}>
      <canvas ref={canvas} className={`world ${world ? 'world-ready' : ''}`} aria-hidden="true" />
      {!open && <p className="loading" role="status"><span className="sr-only">Loading</span></p>}
      <a className="skip" href="#predict">Skip to the tools</a>
      <header>
        <a href="#home" className="wordmark">Weather AI</a>
        <nav aria-label="Sections">
          {SCENES.map(([id, label], i) => (
            <a key={id} href={`#${id}`} aria-current={scene === i ? 'true' : undefined}>{label}</a>
          ))}
        </nav>
        <label className="city">
          <span className="sr-only">City</span>
          <select
            value={city?.name ?? ''}
            disabled={!cities.length}
            onChange={(e) => setCity(cities.find((c) => c.name === e.target.value))}
          >
            {!cities.length && <option value="">No cities loaded</option>}
            {cities.map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
      </header>

      <main>
        <section id="home" className="scene scene-home" key={open ? 'open' : 'closed'}>
          <div className="home-title">
            <MaskRise as="h1" lines={['Tomorrow’s', 'temperature,', 'hour by hour']} />
          </div>
          <div className="home-now callout">
            <span ref={(el) => { if (world) world.pointerLine = el; }} className="callout-line" aria-hidden="true" />
            <Scramble as="p" className="tag" text={city ? `${city.name} now` : 'Weather now'} />
            <p className="large"><Odometer value={weather?.temperature} /></p>
            {weather && <p>Wind {weather.wind_speed.toFixed(1)} m/s, humidity {Math.round(weather.humidity)}%</p>}
            {weatherError && <p role="alert" className="error">{weatherError}</p>}
          </div>
          <p className="home-about">
            A pretrained forecasting model, fed with live weather history and scored against the simplest guess there is.
          </p>
          <a className="home-scroll" href="#predict">Scroll down to explore</a>
        </section>

        <Predict
          city={city} weather={weather} weatherError={weatherError}
          typicalMiss={info?.backtest?.predict['Chronos-3'].MAE} onEstimate={onEstimate}
        />
        <Forecast
          city={city} hours={hours} onHours={setHours} data={forecast} {...forecastState}
          onRetry={() => (city ? setCity({ ...city }) : setAttempt((a) => a + 1))}
          active={Math.min(active, (forecast?.forecast.length ?? 1) - 1)} onActive={setActive}
        />
        <Compare
          info={info} error={infoError} method={method} onMethod={setMethod} test={test}
          onTest={(next) => {
            setTest(next);
            setMethod('Chronos-3');
          }}
        />
      </main>

      <footer>
        <p>Weather data by <a href="https://open-meteo.com/">Open-Meteo</a>. Forecast model: <a href="https://huggingface.co/amazon/chronos-3-small">Amazon Chronos-3</a>.</p>
      </footer>
    </div>
  );
}
