"""
Model management utilities for loading and using trained ML models
"""
import joblib
import json
from pathlib import Path
from typing import Dict, Any, Optional, Tuple
import pandas as pd
import numpy as np
from ml.config.config import (
    MODELS_DIR, MODEL_FILES, SCALER_FILE, FEATURE_NAMES_FILE,
    METADATA_FILE, ENSEMBLE_WEIGHTS
)
from ml.utils.logger import setup_logger

logger = setup_logger(__name__)

class ModelManager:
    """Manages ML models for weather prediction"""
    
    def __init__(self):
        self.models: Dict[str, Any] = {}
        self.scaler: Optional[Any] = None
        self.feature_names: list = []
        self.metadata: Dict = {}
        self.loaded: bool = False
    
    def load_models(self) -> bool:
        """
        Load all trained models from disk
        
        Returns:
            True if successful, False otherwise
        """
        try:
            logger.info("Loading ML models...")
            
            # Check if models directory exists
            if not MODELS_DIR.exists():
                logger.error(f"Models directory not found: {MODELS_DIR}")
                return False
            
            # Load each traditional ML model
            for model_name, filename in MODEL_FILES.items():
                model_path = MODELS_DIR / filename
                if not model_path.exists():
                    logger.error(f"Model file not found: {model_path}")
                    return False
                
                self.models[model_name] = joblib.load(model_path)
                logger.info(f"Loaded {model_name}")
            
            # Load scaler
            scaler_path = MODELS_DIR / SCALER_FILE
            if not scaler_path.exists():
                logger.error(f"Scaler file not found: {scaler_path}")
                return False
            self.scaler = joblib.load(scaler_path)
            logger.info("Loaded scaler")
            
            # Load feature names
            feature_path = MODELS_DIR / FEATURE_NAMES_FILE
            if not feature_path.exists():
                logger.error(f"Feature names file not found: {feature_path}")
                return False
            self.feature_names = joblib.load(feature_path)
            logger.info(f"Loaded {len(self.feature_names)} feature names")
            
            # Load metadata if available
            metadata_path = MODELS_DIR / METADATA_FILE
            if metadata_path.exists():
                with open(metadata_path, 'r') as f:
                    self.metadata = json.load(f)
                logger.info("Loaded model metadata")
            
            self.loaded = True
            logger.info(f"Successfully loaded {len(self.models)} models")
            return True
            
        except Exception as e:
            logger.error(f"Error loading models: {e}")
            self.loaded = False
            return False
    
    def is_loaded(self) -> bool:
        """Check if models are loaded"""
        return self.loaded
    
    def predict(self, X: pd.DataFrame, model_name: str = "XGBoost") -> float:
        """
        Make a prediction using a specific model
        
        Args:
            X: Feature DataFrame (single row)
            model_name: Name of the model to use
        
        Returns:
            Predicted temperature in Celsius
        """
        if not self.loaded:
            raise RuntimeError("Models not loaded. Call load_models() first.")
        
        if model_name not in self.models:
            raise ValueError(f"Unknown model: {model_name}")
        
        # Scale features
        X_scaled = self.scaler.transform(X)
        
        # Make prediction
        prediction = self.models[model_name].predict(X_scaled)[0]
        return float(prediction)
    
    def predict_all(self, X: pd.DataFrame) -> Dict[str, float]:
        """
        Make predictions using all models and compute ensemble
        
        Args:
            X: Feature DataFrame (single row)
        
        Returns:
            Dictionary with predictions from each model and ensemble
        """
        if not self.loaded:
            raise RuntimeError("Models not loaded. Call load_models() first.")
        
        predictions = {}
        
        # Get prediction from each traditional ML model
        for model_name in self.models.keys():
            predictions[model_name] = self.predict(X, model_name)
        
        ensemble = sum(predictions[m] * w for m, w in ENSEMBLE_WEIGHTS.items())
        
        predictions["Ensemble"] = round(ensemble, 2)
        
        return predictions
    
    def get_model_info(self) -> Dict[str, Any]:
        """
        Get information about loaded models
        
        Returns:
            Dictionary with model information
        """
        info = {
            "loaded": self.loaded,
            "num_models": len(self.models),
            "model_names": list(self.models.keys()),
            "num_features": len(self.feature_names),
            "feature_names": self.feature_names,
            "metadata": self.metadata,
        }
        return info
    
    def get_model_performance(self) -> Optional[Dict[str, Dict]]:
        """
        Get model performance metrics from metadata
        
        Returns:
            Dictionary with performance metrics for each model
        """
        if not self.metadata or "results" not in self.metadata:
            return None
        
        return self.metadata["results"]

# Global instance
model_manager = ModelManager()
