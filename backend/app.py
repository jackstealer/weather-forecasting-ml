"""
Flask Backend API for Weather Forecasting Application
"""
from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime, timedelta
import json
import math
import os
import sys
import threading

# Add parent directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ml.chronos_forecaster import CONTEXT_DAYS, MAX_HOURS, forecaster
from ml.config import MODELS_DIR
from ml.features import build_features, validate_inputs
from ml.model_manager import model_manager
from ml.open_meteo import WeatherDataError, fetch_recent
from ml.weather_api import weather_api

app = Flask(__name__)
CORS(app)  # Enable CORS for React frontend


class BadRequest(ValueError):
    """The request is missing a value or has one out of range."""


def read_number(data, name, low=-math.inf, high=math.inf, default=None):
    try:
        value = float(data.get(name, default))
    except (TypeError, ValueError):
        raise BadRequest(f"{name} must be a number")
    if not (math.isfinite(value) and low <= value <= high):
        raise BadRequest(f"{name} must be between {low:g} and {high:g}")
    return value


def read_body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise BadRequest("Send a JSON object")
    return data


def read_location(data):
    return read_number(data, 'latitude', -90, 90), read_number(data, 'longitude', -180, 180)


@app.before_request
def initialize():
    """Initialize models before first request"""
    if not model_manager.is_loaded():
        if not model_manager.load_models():
            app.logger.error("Classic models not found. Run: python -m ml.train")


# Health check endpoint
@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    return jsonify({
        'status': 'healthy',
        'models_loaded': model_manager.is_loaded(),
        'forecaster_loaded': forecaster.is_loaded(),
        'api_available': weather_api.is_available(),
        'timestamp': datetime.now().isoformat()
    })


# Model info endpoint
@app.route('/api/models/info', methods=['GET'])
def get_model_info():
    """Get information about loaded models and the forecast backtest"""
    if not model_manager.is_loaded():
        return jsonify({'error': 'Models not loaded. Run: python -m ml.train'}), 503

    info = model_manager.get_model_info()
    backtest_file = MODELS_DIR / 'backtest.json'
    return jsonify({
        'models': info['model_names'],
        'num_features': info['num_features'],
        'performance': model_manager.get_model_performance(),
        'backtest': json.loads(backtest_file.read_text()) if backtest_file.exists() else None,
        'metadata': info.get('metadata', {})
    })


# Prediction endpoint
@app.route('/api/predict', methods=['POST'])
def predict():
    """
    Temperature at an hour in the next day, if the weather moves to the given conditions.

    Chronos-3 gives the answer; the classic models are returned for comparison.
    """
    data = read_body()
    latitude, longitude = read_location(data)
    conditions = {name: read_number(data, name) for name in ('humidity', 'pressure', 'wind_speed')}
    wind_direction = read_number(data, 'wind_direction')
    hours = int(read_number(data, 'hours_from_now', 1, 24, default=1))

    errors = validate_inputs(**conditions, wind_direction=wind_direction, latitude=latitude, longitude=longitude)
    if errors:
        return jsonify({'error': '. '.join(errors), 'details': errors}), 400

    recent = fetch_recent(latitude, longitude, CONTEXT_DAYS)
    when = recent['local_time'].iloc[-1] + timedelta(hours=hours)
    predictions, band = {}, {}
    try:
        result = forecaster.predict_under(recent, hours, conditions)
        predictions['Chronos-3'] = float(result['temperature'])
        band = {'low': float(result['low']), 'high': float(result['high'])}
    except Exception:
        # The model may still be downloading, or the GPU may be full: the classic models can answer
        app.logger.exception('Chronos-3 prediction failed')
    if model_manager.is_loaded():
        X = build_features(
            **conditions, wind_direction=wind_direction, latitude=latitude, longitude=longitude,
            hour=when.hour, month=when.month, day_of_year=when.day_of_year, day_of_week=when.day_of_week,
        )
        predictions.update(model_manager.predict_all(X))
    if not predictions:
        return jsonify({'error': 'No model is available. Check the server log.'}), 503

    return jsonify({
        'prediction': predictions.get('Chronos-3', predictions.get('Ensemble')),
        **band,
        'predictions': predictions,
        'time': when.isoformat(),
        'input': data,
        'timestamp': datetime.now().isoformat()
    })


# Forecast endpoint
@app.route('/api/forecast', methods=['POST'])
def forecast():
    """Forecast hourly temperature with Chronos-3 from the location's recent history"""
    data = read_body()
    latitude, longitude = read_location(data)
    hours_ahead = int(read_number(data, 'hours_ahead', 1, MAX_HOURS, default=48))

    recent = fetch_recent(latitude, longitude, CONTEXT_DAYS)
    offset = recent['local_time'].iloc[-1] - recent['time'].iloc[-1]
    result = forecaster.forecast(recent, hours_ahead)

    points = [
        {
            'hours_ahead': i,
            'time': (row.time + offset).isoformat(),
            'temperature': round(float(row.temperature), 1),
            'low': round(float(row.low), 1),
            'high': round(float(row.high), 1),
        }
        for i, row in enumerate(result.itertuples(), 1)
    ]
    past = recent.dropna(subset=['temperature']).tail(24)
    temps = [p['temperature'] for p in points]
    return jsonify({
        'forecast': points,
        'history': [
            {'time': t.isoformat(), 'temperature': float(v)}
            for t, v in zip(past['local_time'], past['temperature'])
        ],
        'statistics': {
            'mean': sum(temps) / len(temps),
            'min': min(temps),
            'max': max(temps),
            'range': max(temps) - min(temps)
        },
        'model': forecaster.model_id,
        'hours_ahead': hours_ahead,
        'timestamp': datetime.now().isoformat()
    })


# Weather API endpoint
@app.route('/api/weather/city/<city>', methods=['GET'])
def get_weather_by_city(city):
    """Fetch real-time weather data by city name (needs an OpenWeatherMap key)"""
    if not weather_api.is_available():
        return jsonify({'error': 'Weather API not configured'}), 503

    weather_data = weather_api.fetch_by_city(city)
    if not weather_data:
        return jsonify({'error': f'Could not fetch weather data for {city}'}), 404

    weather_data['datetime'] = weather_data['datetime'].isoformat()
    return jsonify({'weather': weather_data, 'timestamp': datetime.now().isoformat()})


# Weather by coordinates
@app.route('/api/weather/coordinates', methods=['POST'])
def get_weather_by_coordinates():
    """Latest observed conditions from Open-Meteo, with the local time they apply to"""
    latitude, longitude = read_location(read_body())
    now = fetch_recent(latitude, longitude, CONTEXT_DAYS).dropna().iloc[-1]
    local = now['local_time']
    return jsonify({
        'weather': {
            **{k: float(now[k]) for k in ('temperature', 'humidity', 'pressure', 'wind_speed', 'wind_direction')},
            'latitude': latitude,
            'longitude': longitude,
            'datetime': local.isoformat(),
        },
        'timestamp': datetime.now().isoformat()
    })


# Default cities endpoint
@app.route('/api/cities', methods=['GET'])
def get_cities():
    """Get list of default cities"""
    from ml.config import DEFAULT_CITIES

    cities = [
        {'name': name, 'latitude': coords['lat'], 'longitude': coords['lon']}
        for name, coords in DEFAULT_CITIES.items()
    ]

    return jsonify({'cities': cities})


# Error handlers
@app.errorhandler(BadRequest)
def bad_request(error):
    return jsonify({'error': str(error)}), 400


@app.errorhandler(WeatherDataError)
def weather_data_error(error):
    return jsonify({'error': str(error)}), 502


@app.errorhandler(404)
def not_found(error):
    return jsonify({'error': 'Endpoint not found'}), 404


@app.errorhandler(500)
def internal_error(error):
    return jsonify({'error': 'Internal server error'}), 500


if __name__ == '__main__':
    # Load Chronos-3 while the page opens, so the first forecast is not slow
    threading.Thread(target=forecaster.load, daemon=True).start()
    print("API: http://localhost:5000/api/health")
    # Flask's debugger runs code from the browser, so it stays off and off the network by default
    app.run(
        debug=os.getenv('FLASK_DEBUG') == '1',
        host=os.getenv('HOST', '127.0.0.1'),
        port=int(os.getenv('PORT', '5000')),
    )
