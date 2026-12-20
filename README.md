<div align="center">

<img src="docs/demo.webp" width="100%" alt="An igloo is drawn in lines, turns to stone and glows from inside. Then a crystal, a stone ring and a cloud of particles appear as the page scrolls.">

# Weather AI

**Tomorrow's temperature, hour by hour, from a pretrained model you can explore in 3D.**

[![Model: Chronos-3](https://img.shields.io/badge/model-Chronos--3-9ea3af?style=flat-square&labelColor=12151c)](https://huggingface.co/amazon/chronos-3-small)
[![Python 3.11+](https://img.shields.io/badge/python-3.11+-9ea3af?style=flat-square&labelColor=12151c)](backend/requirements.txt)
[![Three.js](https://img.shields.io/badge/3D-Three.js-9ea3af?style=flat-square&labelColor=12151c)](frontend/src/world)
[![MIT license](https://img.shields.io/badge/license-MIT-9ea3af?style=flat-square&labelColor=12151c)](LICENSE)

[Quick start](#quick-start) · [Tour](#tour) · [Accuracy](#accuracy) · [How it works](#how-it-works) · [API](#api) · [Limits](#limits)

</div>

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

**Forecast**: 48 hours ahead, knowing only the past (345 forecasts).

| Method | | Average miss | Within 2 °C |
|---|---|---|---|
| **Chronos-3** | `██████████░░░░░░░░░░` | **1.57 °C** | **73%** |
| Same as yesterday | `██████████████░░░░░░` | 2.23 °C | 61% |
| Classic ensemble | `████████████████████` | 3.29 °C | 37% |

The 80% range contained the real temperature 80% of the time.

<details>
<summary><b>Predict scores</b>: 3, 12 and 24 hours ahead, with that hour's conditions known</summary>
<br>

Every model is told the hour's real humidity, pressure and wind. Chronos-3 also reads the city's last 90 days.

| Model | | Average miss | Within 2 °C |
|---|---|---|---|
| **Chronos-3** | `████░░░░░░░░░░░░░░░░` | **1.08 °C** | **85%** |
| XGBoost | `██████████░░░░░░░░░░` | 2.72 °C | 47% |
| Classic ensemble | `██████████░░░░░░░░░░` | 2.72 °C | 44% |
| Random Forest | `████████████░░░░░░░░` | 3.09 °C | 43% |
| Linear Regression | `████████████████████` | 5.26 °C | 21% |

</details>

Run `python -m ml.backtest` to measure again.

## How it works

```mermaid
flowchart LR
    A[Open-Meteo<br>last 90 days] --> B[Flask API]
    B --> C[Chronos-3]
    B --> D[Classic models]
    C --> E[Forecast with<br>80% range]
    D --> F[Comparison]
    E & F --> G[3D page]
```

[Chronos-3](https://huggingface.co/amazon/chronos-3-small) is a time-series model from Hugging Face. It is used as published, with no training on this data. Weather comes from [Open-Meteo](https://open-meteo.com/).

<details>
<summary><b>Where things are</b></summary>

```
backend/app.py              API
ml/chronos_forecaster.py    Chronos-3
ml/open_meteo.py            weather data
ml/train.py, ml/backtest.py training and scoring
frontend/src/world/         the 3D scenes (Three.js, all generated in code)
frontend/src/sections/      Predict, Forecast, Compare
tests/                      python -m pytest
```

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

By default the server uses `chronos-3-small` on an NVIDIA GPU and the smaller `chronos-3-mini` on a CPU. The scores above are for `small`.

</details>

## API

Try it with the server running:

```bash
curl -X POST http://127.0.0.1:5000/api/forecast \
  -H "Content-Type: application/json" \
  -d '{"latitude": 51.5, "longitude": -0.12, "hours_ahead": 2}'
```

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

Wrong values return 400 with the reason. If Open-Meteo is down, the answer is 502.

</details>

## Limits

> [!IMPORTANT]
> Chronos-3 only continues patterns in past readings. Weather services run physical models of the atmosphere and are usually more accurate. Use them for decisions that matter.

- The scores cover one month. Other seasons may differ.
- Open-Meteo's history is a gridded weather analysis, not readings from a thermometer in each city.
- The Chronos-3 model size and settings were chosen on an earlier period than the one reported.

## License

[MIT](LICENSE)
