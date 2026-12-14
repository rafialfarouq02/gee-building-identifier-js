/**
 * ============================================================================
 * Method 4 (Bonus): Multi-Sensor SAR + Optical + Dynamic World Vector Fusion
 * Platform : Google Earth Engine Code Editor (JavaScript)
 * Datasets :
 *   - COPERNICUS/S1_GRD (C-band SAR VV/VH Double-Bounce Backscatter)
 *   - COPERNICUS/S2_SR_HARMONIZED + Cloud Score+ (Spectral IBI)
 *   - GOOGLE/DYNAMICWORLD/V1 (Deep Learning Built Probability)
 * Output   : High-Consensus Building Polygons Attributed with SAR Intensity
 * ============================================================================
 */

// 1. Define Area of Interest (AOI): Bandung City Center
var aoi = ee.Geometry.Rectangle([107.6000, -6.9250, 107.6200, -6.9050]);
Map.centerObject(aoi, 16);
Map.setOptions('HYBRID');

// 2. Sentinel-1 SAR IW GRD Composite (cloud-penetrating structural backscatter)
var s1 = ee.ImageCollection('COPERNICUS/S1_GRD')
  .filterBounds(aoi)
  .filterDate('2024-01-01', '2024-12-31')
  .filter(ee.Filter.eq('instrumentMode', 'IW'))
  .filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VV'))
  .filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VH'))
  .select(['VV', 'VH'])
  .median()
  .clip(aoi);

// 3. Sentinel-2 Cloud Score+ Composite & IBI
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(aoi)
  .filterDate('2024-01-01', '2024-12-31')
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 25));

var csPlus = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED');
var s2Composite = s2.linkCollection(csPlus, ['cs_cdf'])
  .map(function(img) {
    return img.select(['B3', 'B4', 'B8', 'B11'])
      .multiply(0.0001)
      .updateMask(img.select('cs_cdf').gte(0.60));
  })
  .median()
  .clip(aoi);

var ndvi = s2Composite.normalizedDifference(['B8', 'B4']);
var mndwi = s2Composite.normalizedDifference(['B3', 'B11']);
var ndbi = s2Composite.normalizedDifference(['B11', 'B8']);
var savi = s2Composite.expression(
  '((NIR - RED) / (NIR + RED + 0.5)) * 1.5',
  {NIR: s2Composite.select('B8'), RED: s2Composite.select('B4')}
);
var ibi = s2Composite.expression(
  '(NDBI - (SAVI + MNDWI) / 2.0) / (NDBI + (SAVI + MNDWI) / 2.0 + 1e-6)',
  {NDBI: ndbi, SAVI: savi, MNDWI: mndwi}
);

// 4. Google Dynamic World V1 Built Probability
var dwBuilt = ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1')
  .filterBounds(aoi)
  .filterDate('2024-01-01', '2024-12-31')
  .select('built')
  .median()
  .clip(aoi);

// 5. Multi-Sensor Consensus Vote (0 to 3 signals: SAR + Optical IBI + Dynamic World)
// Gate SAR backscatter with NDVI < 0.35 to suppress vegetated hillslope false positives
var sarSignal = s1.select('VV').gt(-6.0).and(ndvi.lt(0.35));
var ibiSignal = ibi.gt(0.04);
var dwSignal = dwBuilt.gt(0.55);

var consensusScore = sarSignal.add(ibiSignal).add(dwSignal);
var consensusMask = consensusScore.gte(2)
  .focalMode({radius: 1, kernelType: 'square', units: 'pixels'})
  .selfMask()
  .toInt();

// 6. Vectorize Consensus Building Clusters & Attach SAR VV/DW Metrics
var consensusVectors = consensusMask.reduceToVectors({
  geometry: aoi,
  crs: 'EPSG:32748',
  scale: 10,
  geometryType: 'polygon',
  eightConnected: true,
  labelProperty: 'consensus_mask',
  maxPixels: 1e9,
  bestEffort: true
});

var enrichedVectors = s1.select('VV').addBands(dwBuilt.rename('dw_prob')).reduceRegions({
  collection: consensusVectors,
  reducer: ee.Reducer.mean(),
  scale: 10,
  tileScale: 2
}).map(function(feature) {
  var areaM2 = feature.geometry().area(1);
  var vv = ee.Number(feature.get('VV'));
  var densityTier = ee.Algorithms.If(vv.gte(-6.0), 'dense_or_tall', 'low_or_moderate');
  return feature
    .simplify({maxError: 2})
    .set('area_m2', areaM2)
    .set('structure_tier', densityTier);
}).filter(ee.Filter.gte('area_m2', 100));

var denseVectors = enrichedVectors.filter(ee.Filter.eq('structure_tier', 'dense_or_tall'));
var lowModerateVectors = enrichedVectors.filter(ee.Filter.eq('structure_tier', 'low_or_moderate'));

print('=== Method 4: SAR + Optical + Dynamic World Vector Fusion ===');
print('Total Consensus Polygons:', enrichedVectors.size());
print('  - Dense / Tall Structures (VV >= -6 dB):', denseVectors.size());
print('  - Low / Moderate Structures (VV < -6 dB):', lowModerateVectors.size());
print('Total Consensus Area (m2):', enrichedVectors.aggregate_sum('area_m2'));

// 7. Render crisp Vector Polygons split by structural SAR tier
Map.addLayer(lowModerateVectors, {color: '22C55E'}, 'Low/Moderate Built-up [Vector]');
Map.addLayer(denseVectors, {color: 'A855F7'}, 'Dense/Tall Structures (SAR) [Vector]');
Map.addLayer(ee.FeatureCollection([ee.Feature(aoi)]), {color: 'FFFFFF'}, 'AOI Boundary', false);

// 8. Export Multi-Sensor Consensus Polygons to Google Drive as GeoJSON
Export.table.toDrive({
  collection: enrichedVectors,
  description: 'Method4_SAR_Optical_Consensus_Bandung_Vector',
  folder: 'GEE_Building_Identifier',
  fileFormat: 'GeoJSON'
});
