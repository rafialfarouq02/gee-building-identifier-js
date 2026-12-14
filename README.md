# `gee-building-identifier-js`

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Platform: Google Earth Engine](https://img.shields.io/badge/Platform-Google%20Earth%20Engine-4285F4?logo=google-earth&logoColor=white)](https://code.earthengine.google.com/)

Standalone **Google Earth Engine (GEE) Code Editor (JavaScript)** scripts for vector-based building footprint and built-up cover identification.

> **Python / Jupyter / GeoPandas Toolkit & Bandung Benchmark Gallery:** [`rafialfarouq02/gee-building-identifier`](https://github.com/rafialfarouq02/gee-building-identifier)

---

## Scripts Included

> **Adapting to your own city, Shapefile, or bounding box?** Start with [`universal_building_identifier.js`](universal_building_identifier.js) and follow the **[Step-by-Step Guide](GUIDE.md)**.

| Script | Method | Core Datasets | Vector Output |
| :--- | :--- | :--- | :--- |
| **[universal_building_identifier.js](universal_building_identifier.js)** | **Universal All-in-One Template (M1–M4)** | Configurable Asset / Drawn Polygon / BBox + local UTM CRS | Pure vectors + Console metrics + Drive GeoJSON export |
| [01_open_buildings_vector.js](01_open_buildings_vector.js) | High-Resolution Footprints + 2.5D Height | `GOOGLE/Research/open-buildings/v3/polygons`, `open-buildings-temporal/v1` | Enriched building polygons by size tier (`small`, `medium`, `large`) + KDB % |
| [02_sentinel2_spectral_vector.js](02_sentinel2_spectral_vector.js) | Spectral Built-up (`IBI`) Extraction | `COPERNICUS/S2_SR_HARMONIZED`, `GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED` | Vectorized built-up blocks (`reduceToVectors`, `EPSG:32748`) |
| [03_random_forest_vector.js](03_random_forest_vector.js) | Supervised Random Forest (`smileRandomForest`) | Sentinel-2 + automated `Open Buildings V3` & `ESA WorldCover` labels | Validated building cover polygons + Confusion Matrix & Kappa |
| [04_sar_optical_consensus_vector.js](04_sar_optical_consensus_vector.js) | Multi-Sensor SAR + Optical + Dynamic World Fusion | `COPERNICUS/S1_GRD`, Sentinel-2 (`IBI`, `NDVI`), `GOOGLE/DYNAMICWORLD/V1` | High-consensus building polygons attributed with SAR structural density tiers |

---

## Quick Usage in GEE Code Editor
1. Open [Google Earth Engine Code Editor](https://code.earthengine.google.com/).
2. Select your registered Google Cloud Project in the top-right corner.
3. Copy and paste any `.js` file from this repository into the Code Editor and click **Run**.
4. Inspect crisp `ee.FeatureCollection` vector polygons on the map, review metrics in the **Console** tab, or run the `GeoJSON` export from the **Tasks** tab.
