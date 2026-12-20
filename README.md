<div align="center">

<img src="docs/demo.webp" width="100%" alt="An igloo is drawn in lines, turns to stone and glows from inside. Then a crystal, a stone ring and a cloud of particles appear as the page scrolls.">

# Weather AI

**Tomorrow's temperature, hour by hour, from a pretrained model you can explore in 3D.**

[![Model: Chronos-3](https://img.shields.io/badge/model-Chronos--3-9ea3af?style=flat-square&labelColor=12151c)](https://huggingface.co/amazon/chronos-3-small)
[![Python 3.11+](https://img.shields.io/badge/python-3.11+-9ea3af?style=flat-square&labelColor=12151c)](backend/requirements.txt)
[![Three.js](https://img.shields.io/badge/3D-Three.js-9ea3af?style=flat-square&labelColor=12151c)](frontend/src/world)
[![MIT license](https://img.shields.io/badge/license-MIT-9ea3af?style=flat-square&labelColor=12151c)](LICENSE)

[Features](#features) · [Quick start](#quick-start) · [Tour](#tour) · [Accuracy](#accuracy) · [How it works](#how-it-works) · [API](#api) · [Troubleshooting](#troubleshooting) · [Limits](#limits)

</div>

Weather AI reads the last 90 days of weather for a place and continues the pattern up to 7 days ahead, with a likely range for every hour.
It scores itself in the open against three classic models and against the simplest guess there is: the same as yesterday.

## Features

| | |
|---|---|
| **Hourly forecasts** | 1 hour to 7 days ahead, each hour with an 80% range |
| **What-if predictions** | Set humidity, pressure and wind for an hour in the next day and see the temperature change |
| **244 cities built in** | In 91 countries, and the API takes any coordinates on Earth |
| **Honest scores** | Measured on days the classic models never saw, with the script included |
| **A 3D page** | Igloo, crystal, stone ring and particle stage, all drawn from the live numbers |
| **No key needed** | Weather from Open-Meteo, model from Hugging Face, all run on your computer |

## Quick start

You need Python 3.11 or newer and Node 20 or newer. No API key.

```bash
git clone https://github.com/jackstealer/weather-forecasting-ml
cd weather-forecasting-ml
python -m venv .venv
.venv\Scripts\activate            # macOS and Linux: source .venv/bin/activate
pip install -r backend/requirements.txt

python -m ml.train                # once: downloads two years of weather, trains the classic models
python backend/app.py             # http://127.0.0.1:5000
```

In a second terminal, from the same folder:

```bash
cd frontend
npm install
npm run dev                       # http://localhost:3000
```

> [!NOTE]
> Chronos-3 downloads on the first start and then loads in the background, so the first forecast can take a minute.

<details>
<summary><b>Use an NVIDIA GPU</b></summary>
<br>

On Windows, `pip` installs a CPU-only PyTorch by default. Install the CUDA build from [pytorch.org](https://pytorch.org) **before** `pip install -r backend/requirements.txt`. The server picks the GPU by itself and logs which one it used:

```
Loading amazon/chronos-3-small on GPU
```

</details>

<details>
<summary><b>Build the page for hosting</b></summary>
<br>

```bash
cd frontend
npm run build                     # writes frontend/dist
```

The page calls `/api` on its own address. If the API runs elsewhere, copy `frontend/.env.example` to `frontend/.env` and set `VITE_API_URL` before you build. `python backend/app.py` starts Flask's development server, so use a production WSGI server for real traffic.

</details>

## Tour

One page, four scenes. Scroll to travel between them. **Click a scene to open it.**

<details open>
<summary><b>Home</b>: an igloo that knows the forecast</summary>
<br>

The blocks float apart and push away from your pointer. The numbers on them are temperatures for the coming hours.

<img src="docs/home.jpeg" width="100%" alt="Home: a glowing stone igloo in a snowy valley, with temperatures marked on its blocks">

</details>

<details>
<summary><b>Predict</b>: change the air, read the heat</summary>
<br>

Move the sliders for humidity, pressure and wind. The answer appears frozen inside the crystal.

<img src="docs/predict.jpeg" width="100%" alt="Predict: sliders beside a tall crystal with the predicted temperature inside">

</details>

<details>
<summary><b>Forecast</b>: every block is an hour</summary>
<br>

Look 24 hours to 7 days ahead. Taller, brighter blocks are warmer, and the chart shows the likely range.

<img src="docs/forecast.jpeg" width="100%" alt="Forecast: a stone ring of hour blocks above a temperature chart">

</details>

<details>
<summary><b>Compare</b>: how far off is each model?</summary>
<br>

Pick a model, and thousands of particles rearrange themselves into its average miss.

<img src="docs/compare.jpeg" width="100%" alt="Compare: the number 1.57 built from particles above a stone stage">

</details>

The page follows your system's reduced-motion setting and still works without WebGL.

## Accuracy

Measured on weather from 21 November to 19 December 2026 in 41 cities, days the classic models never saw.
Shorter bars are better.

### Forecast: 48 hours ahead, knowing only the past

| Method | | Average miss | RMSE | Within 2 °C |
|---|---|---|---|---|
| **Chronos-3** | `██████████░░░░░░░░░░` | **1.57 °C** | **2.26** | **73%** |
| Same as yesterday | `██████████████░░░░░░` | 2.23 °C | 3.19 | 61% |
| Classic ensemble | `████████████████████` | 3.29 °C | 4.21 | 37% |

This covers 345 forecasts. The 80% range contained the real temperature 80% of the time.

### Predict: 3, 12 and 24 hours ahead, with that hour's conditions known

| Model | | Average miss | RMSE | Within 2 °C |
|---|---|---|---|---|
| **Chronos-3** | `████░░░░░░░░░░░░░░░░` | **1.08 °C** | **1.55** | **85%** |
| XGBoost | `██████████░░░░░░░░░░` | 2.72 °C | 3.55 | 47% |
| Classic ensemble | `██████████░░░░░░░░░░` | 2.72 °C | 3.45 | 44% |
| Random Forest | `████████████░░░░░░░░` | 3.09 °C | 4.10 | 43% |
| Linear Regression | `████████████████████` | 5.26 °C | 6.36 | 21% |

Every model is told the hour's real humidity, pressure and wind. Chronos-3 also reads the city's last 90 days, which the classic models cannot use.

### How it was measured

The data is split by time, so no score uses days a model was trained on.

| Period | Used for |
|---|---|
| 17 Dec 2024 to 27 May 2026 | Training the classic models |
| 27 May to 5 Oct 2026 | Testing the classic models |
| 9 to 21 Nov 2026 | Choosing the Chronos-3 size and settings |
| 21 Nov to 19 Dec 2026 | The scores above |

Forecasts start every 77 hours, so the starting hour moves around the clock.

<details>
<summary><b>Which Chronos-3 settings won?</b></summary>
<br>

Average miss on the selection period. The smaller model with the longer history was best.

| Model | History | Temperature only | With humidity, pressure, wind |
|---|---|---|---|
| **small** | 30 days | 1.55 °C | 1.54 °C |
| **small** | 90 days | 1.53 °C | **1.49 °C** |
| base | 30 days | 1.55 °C | 1.56 °C |
| base | 90 days | 1.52 °C | 1.52 °C |

</details>

<details>
<summary><b>Do the classic models overfit?</b></summary>
<br>

Only a little. The miss on new days is close to the miss on training days.

| Model | Miss in training | Miss in testing | R² in testing |
|---|---|---|---|
| XGBoost | 1.55 °C | 1.71 °C | 0.904 |
| Random Forest | 2.02 °C | 2.17 °C | 0.851 |
| Linear Regression | 5.12 °C | 4.87 °C | 0.254 |

They were trained on 122 cities with 21 features: the conditions, the location, and the hour and season.
These scores differ from the ones above because they cover other months and more cities.

</details>

Run `python -m ml.backtest` to measure again. It compares two model sizes, so use a GPU if you have one.

## How it works

```mermaid
flowchart TD
    A[Open-Meteo<br>last 90 days] --> B[Flask API]
    B --> C[Chronos-3<br>with 80% range]
    B --> D[Classic models<br>to compare]
    C & D --> E[3D page]
```

### A forecast, step by step

1. The page sends a latitude, a longitude and how many hours you want.
2. The server fetches the last 90 days of hourly temperature, humidity, pressure and wind from [Open-Meteo](https://open-meteo.com/). It keeps the answer for ten minutes.
3. [Chronos-3](https://huggingface.co/amazon/chronos-3-small) reads that history and continues it. It is used as published, with no training on this data.
4. It returns three values per hour: the middle estimate, plus a low and a high that should hold the real temperature 80% of the time.
5. The page turns them into blocks, a chart and the numbers on the igloo.

### A what-if prediction

You choose the conditions for one hour in the next day. The server moves humidity, pressure and wind in a straight line from now to your values, and Chronos-3 works out the temperature along the way.
The classic models answer too, for comparison. If Chronos-3 fails, their weighted average is used: XGBoost 50%, Random Forest 35%, Linear Regression 15%.

### The 3D page

- **Everything is made in code.** There are no model or texture files: the stone, the crystal, the snow and the sky are all generated.
- **Scroll is the timeline.** Each scene has its own camera. Moving on wipes one scene into the next through fog, or dives through a ring of light.
- **It adapts to your computer.** The page times its heaviest view while loading and lowers the 3D resolution if needed, down to 60%. Text stays sharp.
- **It is usable without the 3D.** Reduced motion skips the opening. Without WebGL, the same tools sit on a plain background. The forecast is also a table.

<details>
<summary><b>Where things are</b></summary>

```
backend/
  app.py                    the API
ml/
  chronos_forecaster.py     Chronos-3: forecasts and what-if predictions
  open_meteo.py             downloads weather, keeps it for ten minutes
  features.py               the 21 inputs of the classic models
  train.py                  trains the classic models
  backtest.py               measures every model
  world_cities.py           the built-in cities
models/
  backtest.json             the scores shown on the page
  metadata.json             how the classic models were trained
frontend/src/
  App.jsx                   the page, and what connects it to the 3D scenes
  sections/                 Predict, Forecast, Compare
  components/               the chart and the animated text
  world/
    World.js                cameras, transitions and drawing
    station.js              Home: the igloo and its valley
    crystal.js              Predict
    dial.js                 Forecast
    score.js                Compare: 16,000 particles
    stone.js, air.js        rock, sky, fog and snow
    lens.js                 fog wipe, ring of light and final picture
tests/
  test_api.py
```

Trained models (`models/*.pkl`) and downloaded weather (`data/`) stay on your computer.

</details>

<details>
<summary><b>Settings</b></summary>
<br>

| Variable | Purpose |
|---|---|
| `CHRONOS_MODEL` | Use another Chronos-3 model, such as `amazon/chronos-3-base` |
| `HOST`, `PORT` | Server address. Default `127.0.0.1:5000` |
| `FLASK_DEBUG=1` | Debug mode. Never use it on a public address |
| `OPENWEATHER_API_KEY` | Only for `/api/weather/city/<name>` |
| `LOG_LEVEL` | How much the server logs. Default `INFO` |
| `VITE_API_URL` | For the page: where the API is. Default `/api` |

By default the server uses `chronos-3-small` on an NVIDIA GPU and the smaller `chronos-3-mini` on a CPU. The scores above are for `small`.

</details>

## API

Try it with the server running.

**Forecast the next hours**

```bash
curl -X POST http://127.0.0.1:5000/api/forecast \
  -H "Content-Type: application/json" \
  -d '{"latitude": 51.5, "longitude": -0.12, "hours_ahead": 2}'
```

<details>
<summary><b>The same in PowerShell</b></summary>

```powershell
$body = @{ latitude = 51.5; longitude = -0.12; hours_ahead = 2 } | ConvertTo-Json
(Invoke-RestMethod http://127.0.0.1:5000/api/forecast -Method Post -ContentType application/json -Body $body).forecast
```

</details>

<details>
<summary><b>See the answer</b></summary>

```jsonc
{
  "model": "amazon/chronos-3-small",
  "hours_ahead": 2,
  "forecast": [
    { "time": "2026-12-20T09:00:00", "hours_ahead": 1, "temperature": 7.4, "low": 7.0, "high": 7.8 },
    { "time": "2026-12-20T10:00:00", "hours_ahead": 2, "temperature": 7.7, "low": 7.0, "high": 8.3 }
  ]
  // also: history (last 24 hours), statistics, timestamp
}
```

Times are local to the place you asked about.

</details>

**Ask "what if?"**

```bash
curl -X POST http://127.0.0.1:5000/api/predict \
  -H "Content-Type: application/json" \
  -d '{"latitude": 51.5, "longitude": -0.12, "hours_from_now": 6,
       "humidity": 70, "pressure": 1015, "wind_speed": 3, "wind_direction": 200}'
```

<details>
<summary><b>See the answer</b></summary>

```jsonc
{
  "prediction": 7.36,
  "low": 5.01,
  "high": 9.58,
  "predictions": {
    "Chronos-3": 7.36,
    "XGBoost": 10.0,
    "Random Forest": 7.09,
    "Linear Regression": 12.17,
    "Ensemble": 9.31
  },
  "time": "2026-12-20T14:00:00"
  // also: input, timestamp. Numbers are shortened here.
}
```

</details>

<details>
<summary><b>All endpoints</b></summary>
<br>

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/health` | | Server and model status |
| `GET /api/cities` | | Cities with coordinates |
| `GET /api/models/info` | | Training and backtest scores |
| `GET /api/weather/city/<name>` | | Current conditions. Needs `OPENWEATHER_API_KEY` |
| `POST /api/weather/coordinates` | `latitude`, `longitude` | Current conditions |
| `POST /api/forecast` | `latitude`, `longitude`, `hours_ahead` (up to 168) | Hourly temperature with an 80% range |
| `POST /api/predict` | `latitude`, `longitude`, `hours_from_now` (1 to 24), `humidity`, `pressure`, `wind_speed`, `wind_direction` | Temperature under those conditions, from every model |

Units: °C, % humidity, hPa, m/s, and degrees for wind direction.

| Status | Meaning |
|---|---|
| 400 | A value is missing or out of range. Example: `{"error": "latitude must be between -90 and 90"}` |
| 502 | Open-Meteo is down or busy |
| 503 | The models are not ready, or the endpoint needs a key that is not set |

</details>

## Troubleshooting

<details>
<summary><b>"Models not loaded. Run: python -m ml.train"</b></summary>
<br>

The classic models are not part of the repository. Run `python -m ml.train` once from the repository root, then start the server again.

</details>

<details>
<summary><b>The first forecast is slow</b></summary>
<br>

Chronos-3 is still downloading or loading. `http://127.0.0.1:5000/api/health` shows `"forecaster_loaded": true` when it is ready.

</details>

<details>
<summary><b>"Open-Meteo is busy" or "unavailable"</b></summary>
<br>

The free service limits how many calls you can make. Wait a minute and try again. Training waits and retries by itself.

</details>

<details>
<summary><b>The 3D picture looks soft</b></summary>
<br>

The page lowered its resolution to stay smooth. Check that your browser uses hardware acceleration and, on a laptop, the faster graphics card.

</details>

<details>
<summary><b>The page opens on another port</b></summary>
<br>

Port 3000 was taken, so Vite chose the next free one. Use the address it prints.

</details>

## Tests

```bash
pip install pytest
python -m pytest
```

They cover the endpoints, wrong input, local times, an Open-Meteo outage and the fallback when Chronos-3 fails. They use stand-ins for the models and the weather service, so they need no training, GPU or internet.

## Limits

> [!IMPORTANT]
> Chronos-3 only continues patterns in past readings. Weather services run physical models of the atmosphere and are usually more accurate. Use them for decisions that matter.

- The scores cover one month. Other seasons may differ.
- Open-Meteo's history is a gridded weather analysis, not readings from a thermometer in each city.
- The Chronos-3 model size and settings were chosen on an earlier period than the one reported.

## Credits

- **Model:** [Chronos-3](https://huggingface.co/amazon/chronos-3-small) by Amazon, Apache 2.0
- **Weather:** [Open-Meteo](https://open-meteo.com/). Its free service has [its own terms](https://open-meteo.com/en/terms)
- **3D:** [Three.js](https://threejs.org/), with smooth scrolling by [Lenis](https://github.com/darkroomengineering/lenis)
- **Type:** Martian Mono

## License

[MIT](LICENSE)
