# Weather AI

Hour-by-hour temperature forecasts for cities around the world, from
[Chronos-3](https://huggingface.co/amazon/chronos-3-small), a pretrained time-series model on Hugging Face.
Weather data comes from [Open-Meteo](https://open-meteo.com/), which needs no key.

## How accurate is it?

Average miss on weather from 21 November to 19 December 2026 in 41 cities, days the classic models never saw.
Lower is better.

**Forecast**: 48 hours ahead, knowing only the past (345 forecasts).

| Method | Average miss | Within 2 °C |
|---|---|---|
| **Chronos-3** | **1.57 °C** | **73%** |
| Same as yesterday | 2.23 °C | 61% |
| Classic ensemble (the earlier method) | 3.29 °C | 37% |

The 80% range contained the real temperature 80% of the time.

**Predict**: 3, 12 and 24 hours ahead. Every model is told that hour's real humidity, pressure and wind.
Chronos-3 also reads the city's last 90 days.

| Model | Average miss | Within 2 °C |
|---|---|---|
| **Chronos-3** | **1.08 °C** | **85%** |
| XGBoost | 2.72 °C | 47% |
| Classic ensemble | 2.72 °C | 44% |
| Random Forest | 3.09 °C | 43% |
| Linear Regression | 5.26 °C | 21% |

Things to know when reading these numbers:

- They cover one month. Other seasons may differ.
- Open-Meteo's history is a gridded weather analysis, not readings from a thermometer in each city.
- Chronos-3 is used as published, with no training on this data. Its model size and settings were chosen on an earlier period than the one reported.
- Chronos-3 only continues patterns in past readings. Weather services run physical models of the atmosphere and are usually more accurate. Use them for decisions that matter.

Run `python -m ml.backtest` to measure again.

## Run it

You need Python 3.11 or newer and Node 20 or newer. Run everything from the repository root.

```bash
python -m venv .venv
.venv\Scripts\activate            # macOS and Linux: source .venv/bin/activate
pip install -r backend/requirements.txt

python -m ml.train                # once: downloads two years of weather, trains the classic models
python backend/app.py             # http://127.0.0.1:5000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev                       # http://localhost:3000
```

Chronos-3 downloads on the first start and then loads in the background, so the first forecast can take a minute.
It uses `chronos-3-small` on an NVIDIA GPU and the smaller `chronos-3-mini` on a CPU. The results above are for `small`.

| Variable | Purpose |
|---|---|
| `CHRONOS_MODEL` | Use another Chronos-3 model, such as `amazon/chronos-3-base` |
| `HOST`, `PORT` | Server address. Default `127.0.0.1:5000` |
| `FLASK_DEBUG=1` | Debug mode. Never use it on a public address |
| `OPENWEATHER_API_KEY` | Only for `/api/weather/city/<name>` |

## API

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/health` | | Server and model status |
| `GET /api/cities` | | Cities with coordinates |
| `POST /api/weather/coordinates` | `latitude`, `longitude` | Current conditions |
| `POST /api/forecast` | `latitude`, `longitude`, `hours_ahead` (up to 168) | Hourly temperature with an 80% range |
| `POST /api/predict` | `latitude`, `longitude`, `hours_from_now` (1 to 24), `humidity`, `pressure`, `wind_speed`, `wind_direction` | Temperature under those conditions, from every model |
| `GET /api/models/info` | | Training and backtest scores |

Wrong values return 400 with the reason. If Open-Meteo is down, the answer is 502.

## Where things are

```
backend/app.py              API
ml/chronos_forecaster.py    Chronos-3
ml/open_meteo.py            weather data
ml/train.py, ml/backtest.py training and scoring
frontend/src/world/         the 3D scenes (Three.js, all generated in code)
frontend/src/sections/      Predict, Forecast, Compare
tests/                      python -m pytest
```

The interface follows the system's reduced-motion setting and works without WebGL.

Licensed under [MIT](LICENSE).
