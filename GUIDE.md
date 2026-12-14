# Step-by-Step Guide: Universal GEE Code Editor Script

Use [`universal_building_identifier.js`](universal_building_identifier.js) to extract building vector polygons, coverage ratios (KDB %), building heights, and accuracy metrics for **your own study area anywhere in the world** inside Google Earth Engine Code Editor.

---

## Step 1: Prepare Your Area of Interest (Choose One Option)

### Option A — Upload Your Own Shapefile (`.shp`) or GeoJSON
1. Open [Google Earth Engine Code Editor](https://code.earthengine.google.com/).
2. In the left panel, click the **Assets** tab → **NEW** → **Shape files** (`.shp`, `.shx`, `.dbf`, `.prj`).
3. Upload your boundary file and wait until the **Tasks** tab shows the ingestion completed.
4. Copy the generated Asset ID (e.g., `projects/your-project/assets/my_city` or `users/yourname/my_city`).
5. In `USER_CONFIG`:
   - Set `aoiSource: 'ASSET'`
   - Paste your Asset ID into `assetId`
   - *(Optional)* If your Shapefile has multiple districts, set `assetFilterField` (e.g. `'WADMKC'`) and `assetFilterValue` (e.g. `'Gedebage'`).

### Option B — Draw Directly on the Map
1. Click the **Draw a shape / rectangle** tool in the top-left corner of the GEE map canvas.
2. Draw your polygon (GEE automatically creates a variable named `geometry`).
3. Set `aoiSource: 'DRAWN_GEOMETRY'`.

### Option C — Enter a Bounding Box (`BBOX`)
1. Keep `aoiSource: 'BBOX'`.
2. Edit `bbox: [west, south, east, north]` in decimal degrees (WGS84).

---

## Step 2: Configure Local UTM CRS & Parameters
1. Update `utmCrs` in `USER_CONFIG` to match your region's UTM zone so `reduceToVectors()` measures accurate metric areas:
   - **Sumatra (North/West):** `EPSG:32647` / `EPSG:32747`
   - **West Java / Jakarta / West Kalimantan:** `EPSG:32748`
   - **Central & East Java / Bali / East Kalimantan:** `EPSG:32749`
   - **Sulawesi / Maluku:** `EPSG:32750`–`EPSG:32752`
   - **Papua:** `EPSG:32753`–`EPSG:32754`
2. Set `methodMode`: `'ALL'` to run Methods 1–4 together, or `'M1'`, `'M2'`, `'M3'`, or `'M4'` individually.
3. Adjust `startDate` / `endDate` (use a 12-month window for tropical cloud-prone areas).

---

## Step 3: Run & Inspect Vector Results
1. Select your registered Google Cloud Project in the top-right corner of GEE Code Editor.
2. Paste the contents of [`universal_building_identifier.js`](universal_building_identifier.js) into the Code Editor and click **Run**.
3. **Inspect Statistics:** Check the **Console** tab on the right for:
   - AOI Area (`km²`)
   - Method 1 building count, Building Coverage Ratio (**KDB %**), and mean height (`m`)
   - Method 2, 3, and 4 vectorized block polygon counts and built-up coverage (`%`)
   - Method 3 **Holdout Overall Accuracy** and **Kappa Coefficient**
4. **Inspect Vector Polygons:** Open the **Layers** menu (top-right of the map) to toggle `M1`, `M2`, `M3`, and `M4` pure vector layers (`ee.FeatureCollection`), and use the **Inspector** tab to click any polygon and read its attributes (`area_in_meters`, `area_m2`, `confidence`).

---

## Step 4: Export Vector Polygons & Generate Static Maps
1. To download polygons for **QGIS**, **PostGIS**, or **WebGIS**, set `exportToDrive: true` in `USER_CONFIG` and click **Run**.
2. Open the **Tasks** tab (top-right) and click **Run** next to each queued `GeoJSON` export task to save files to your Google Drive folder (`GEE_Building_Identifier`).
3. *(Optional)* To export publication-grade `.jpg` / `.png` / `.svg` maps automatically from your Python environment without manual screenshots, use [`rafialfarouq02/gee-building-identifier`](https://github.com/rafialfarouq02/gee-building-identifier).
