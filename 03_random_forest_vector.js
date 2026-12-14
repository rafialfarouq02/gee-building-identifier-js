/**
 * ============================================================================
 * Method 3: Supervised Random Forest Building Classification & Vectorization
 * Platform : Google Earth Engine Code Editor (JavaScript)
 * Datasets :
 *   - COPERNICUS/S2_SR_HARMONIZED + Cloud Score+ (Predictors)
 *   - GOOGLE/Research/open-buildings/v3/polygons (Positive Class Labels = 1)
 *   - ESA/WorldCover/v200/2021 (Non-built Class Labels = 0)
 * Output   : Accuracy Metrics + Vectorized Building Polygons (ee.FeatureCollection)
 * ============================================================================
 */

// 1. Define Area of Interest (AOI): Bandung City Center
var aoi = ee.Geometry.Rectangle([107.6000, -6.9250, 107.6200, -6.9050]);
Map.centerObject(aoi, 16);
Map.setOptions('HYBRID');

// 2. Build Sentinel-2 cloud-free composite and derive feature bands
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

var ndvi = s2Composite.normalizedDifference(['B8', 'B4']).rename('NDVI');
var mndwi = s2Composite.normalizedDifference(['B3', 'B11']).rename('MNDWI');
var ndbi = s2Composite.normalizedDifference(['B11', 'B8']).rename('NDBI');
var savi = s2Composite.expression(
  '((NIR - RED) / (NIR + RED + 0.5)) * 1.5',
  {NIR: s2Composite.select('B8'), RED: s2Composite.select('B4')}
).rename('SAVI');
var ibi = s2Composite.expression(
  '(NDBI - (SAVI + MNDWI) / 2.0) / (NDBI + (SAVI + MNDWI) / 2.0 + 1e-6)',
  {NDBI: ndbi, SAVI: savi, MNDWI: mndwi}
).rename('IBI');
var bsi = s2Composite.expression(
  '((SWIR1 + RED) - (NIR + BLUE)) / ((SWIR1 + RED) + (NIR + BLUE) + 1e-6)',
  {
    SWIR1: s2Composite.select('B11'),
    RED: s2Composite.select('B4'),
    NIR: s2Composite.select('B8'),
    BLUE: s2Composite.select('B2')
  }
).rename('BSI');

var featureImage = s2Composite.addBands([ndvi, mndwi, ndbi, savi, ibi, bsi]);
var bandNames = featureImage.bandNames();

// 3. Automated Reference Labeling (1 = High-conf Open Buildings, 0 = Non-built)
var highConfBuildings = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')
  .filterBounds(aoi)
  .filter(ee.Filter.gte('confidence', 0.75))
  .filter(ee.Filter.gte('area_in_meters', 15));

var buildingRaster = ee.Image(0).byte().paint(highConfBuildings, 1).clip(aoi);
var worldCoverNonBuilt = ee.Image('ESA/WorldCover/v200/2021').select('Map').clip(aoi).neq(50);

// Exclude ambiguous transition pixels from training/validation sampling
var validMask = buildingRaster.eq(1).or(buildingRaster.eq(0).and(worldCoverNonBuilt));
var labelBand = buildingRaster.updateMask(validMask).rename('label');

// 4. Stratified Sampling & 70/30 Train-Validation Split
var samples = featureImage.addBands(labelBand).stratifiedSample({
  numPoints: 600,
  classBand: 'label',
  region: aoi,
  scale: 10,
  seed: 42,
  geometries: false
}).randomColumn('random', 42);

var trainSamples = samples.filter(ee.Filter.lt('random', 0.7));
var testSamples = samples.filter(ee.Filter.gte('random', 0.7));

// 5. Train Smile Random Forest Classifier & Evaluate Accuracy
var classifier = ee.Classifier.smileRandomForest({
  numberOfTrees: 100,
  seed: 42
}).train({
  features: trainSamples,
  classProperty: 'label',
  inputProperties: bandNames
});

var classified = featureImage.classify(classifier).rename('rf_building');
var errorMatrix = testSamples.classify(classifier).errorMatrix('label', 'classification');

print('=== Method 3: Random Forest Validation Metrics ===');
print('Training Samples:', trainSamples.size());
print('Validation Samples:', testSamples.size());
print('Confusion Matrix:', errorMatrix);
print('Overall Accuracy:', errorMatrix.accuracy());
print('Kappa Coefficient:', errorMatrix.kappa());
print('Producers Accuracy:', errorMatrix.producersAccuracy());
print('Consumers Accuracy:', errorMatrix.consumersAccuracy());

// 6. Smooth Predicted Mask & Vectorize Building Class (label == 1) into Polygons
var buildingMask = classified.eq(1)
  .focalMode({radius: 1, kernelType: 'square', units: 'pixels'})
  .selfMask()
  .toInt();

var rfVectors = buildingMask.reduceToVectors({
  geometry: aoi,
  crs: 'EPSG:32748',
  scale: 10,
  geometryType: 'polygon',
  eightConnected: true,
  labelProperty: 'rf_class',
  maxPixels: 1e9,
  bestEffort: true
}).map(function(feature) {
  return feature
    .simplify({maxError: 2})
    .set('area_m2', feature.geometry().area(1))
    .set('method', 'random_forest');
}).filter(ee.Filter.gte('area_m2', 100));

var aoiAreaM2 = aoi.area(1);
var totalRfAreaM2 = ee.Number(rfVectors.aggregate_sum('area_m2'));

print('Vectorized RF Building Polygons:', rfVectors.size());
print('RF Built-up Coverage (%):', totalRfAreaM2.divide(aoiAreaM2).multiply(100));

// 7. Render crisp Vector Polygons on Map
Map.addLayer(
  s2Composite,
  {bands: ['B4', 'B3', 'B2'], min: 0.02, max: 0.30},
  'Sentinel-2 True Color (Reference)',
  false
);
Map.addLayer(rfVectors, {color: 'DC2626'}, 'Random Forest Building Polygons [Vector]');
Map.addLayer(ee.FeatureCollection([ee.Feature(aoi)]), {color: 'FFFFFF'}, 'AOI Boundary', false);

// 8. Export Random Forest Vector Polygons to Google Drive as GeoJSON
Export.table.toDrive({
  collection: rfVectors,
  description: 'Method3_RandomForest_Bandung_Vector',
  folder: 'GEE_Building_Identifier',
  fileFormat: 'GeoJSON'
});
