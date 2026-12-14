/**
 * ============================================================================
 * Method 2: Spectral Built-up Extraction & Polygon Vectorization
 * Platform : Google Earth Engine Code Editor (JavaScript)
 * Datasets :
 *   - COPERNICUS/S2_SR_HARMONIZED (10 m Multispectral Surface Reflectance)
 *   - GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED (Cloud & Shadow Masking)
 * Output   : Vectorized Built-up Polygons (ee.FeatureCollection) via reduceToVectors
 * ============================================================================
 */

// 1. Define Area of Interest (AOI): Bandung City Center
var aoi = ee.Geometry.Rectangle([107.6000, -6.9250, 107.6200, -6.9050]);
Map.centerObject(aoi, 16);
Map.setOptions('HYBRID');

// 2. Build a 2024 cloud-free Sentinel-2 SR composite using Cloud Score+
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(aoi)
  .filterDate('2024-01-01', '2024-12-31')
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 25));

var csPlus = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED');

var s2Composite = s2.linkCollection(csPlus, ['cs_cdf'])
  .map(function(img) {
    var clearMask = img.select('cs_cdf').gte(0.60);
    return img.select(['B2', 'B3', 'B4', 'B8', 'B11', 'B12'])
      .multiply(0.0001)
      .updateMask(clearMask);
  })
  .median()
  .clip(aoi);

// 3. Compute Urban & Vegetation Spectral Indices (NDVI, MNDWI, NDBI, SAVI, IBI)
var ndvi = s2Composite.normalizedDifference(['B8', 'B4']).rename('NDVI');
var mndwi = s2Composite.normalizedDifference(['B3', 'B11']).rename('MNDWI');
var ndbi = s2Composite.normalizedDifference(['B11', 'B8']).rename('NDBI');

var savi = s2Composite.expression(
  '((NIR - RED) / (NIR + RED + 0.5)) * 1.5',
  {NIR: s2Composite.select('B8'), RED: s2Composite.select('B4')}
).rename('SAVI');

// Index-based Built-up Index (Xu, 2008) minimizes bare soil false positives
var ibi = s2Composite.expression(
  '(NDBI - (SAVI + MNDWI) / 2.0) / (NDBI + (SAVI + MNDWI) / 2.0 + 1e-6)',
  {NDBI: ndbi, SAVI: savi, MNDWI: mndwi}
).rename('IBI');

// 4. Create binary built-up mask & apply morphological smoothing to remove speckles
var rawMask = ibi.gt(0.05)
  .and(ndvi.lt(0.25))
  .and(mndwi.lt(0.0));

var smoothedMask = rawMask
  .focalMode({radius: 1, kernelType: 'square', units: 'pixels'})
  .selfMask()
  .toInt()
  .rename('builtup_class');

// 5. Convert binary mask to clean Vector Polygons (EPSG:32748 metric projection)
var builtupVectors = smoothedMask.reduceToVectors({
  geometry: aoi,
  crs: 'EPSG:32748',
  scale: 10,
  geometryType: 'polygon',
  eightConnected: true,
  labelProperty: 'builtup_class',
  maxPixels: 1e9,
  bestEffort: true
}).map(function(feature) {
  var areaM2 = feature.geometry().area(1);
  return feature
    .simplify({maxError: 2})
    .set('area_m2', areaM2)
    .set('method', 'spectral_ibi');
}).filter(ee.Filter.gte('area_m2', 100)); // Filter out isolated < 1-pixel noise

// 6. Compute summary statistics from the generated vector polygons
var aoiAreaM2 = aoi.area(1);
var totalBuiltAreaM2 = ee.Number(builtupVectors.aggregate_sum('area_m2'));
var builtRatioPct = totalBuiltAreaM2.divide(aoiAreaM2).multiply(100);

print('=== Method 2: Spectral IBI Vector Extraction Summary ===');
print('Extracted Built-up Polygons:', builtupVectors.size());
print('Total Built-up Polygon Area (m2):', totalBuiltAreaM2);
print('AOI Area (m2):', aoiAreaM2);
print('Spectral Built-up Coverage (%):', builtRatioPct);

// 7. Display Sentinel-2 reference (optional) and crisp Vector Polygons
Map.addLayer(
  s2Composite,
  {bands: ['B4', 'B3', 'B2'], min: 0.02, max: 0.30},
  'Sentinel-2 True Color (Reference)',
  false
);
Map.addLayer(builtupVectors, {color: 'F97316'}, 'Spectral Built-up Polygons [Vector]');
Map.addLayer(ee.FeatureCollection([ee.Feature(aoi)]), {color: 'FFFFFF'}, 'AOI Boundary', false);

// 8. Export vectorized built-up polygons to Google Drive as GeoJSON
Export.table.toDrive({
  collection: builtupVectors,
  description: 'Method2_Spectral_IBI_Bandung_Vector',
  folder: 'GEE_Building_Identifier',
  fileFormat: 'GeoJSON'
});
