/**
 * ============================================================================
 * Universal GEE Building Cover & Footprint Vector Identifier (JavaScript)
 * Platform : Google Earth Engine Code Editor (https://code.earthengine.google.com/)
 * Purpose  : Adaptable single-script template for ANY custom city, shapefile
 *            GEE Asset, drawn polygon, or WGS84 bounding box worldwide.
 * Outputs  : Pure Vector Polygons (ee.FeatureCollection), Console Statistics,
 *            Accuracy Metrics (OA / Kappa), and Google Drive GeoJSON Exports.
 * ============================================================================
 */

// ============================================================================
// 1. USER CONFIGURATION — EDIT ONLY THIS SECTION FOR YOUR STUDY AREA
// ============================================================================
var USER_CONFIG = {
  // AOI source: 'BBOX' | 'ASSET' | 'DRAWN_GEOMETRY'
  //   - 'BBOX'           : Uses bbox [west, south, east, north] below
  //   - 'ASSET'          : Uses your uploaded Shapefile/GeoJSON GEE Table Asset
  //   - 'DRAWN_GEOMETRY' : Uses the polygon named `geometry` drawn on the map
  aoiSource: 'BBOX',
  regionLabel: 'Custom_Study_Area',

  // If aoiSource === 'BBOX' (example: Surabaya Center, East Java)
  bbox: [112.7320, -7.2680, 112.7520, -7.2480],

  // If aoiSource === 'ASSET' (upload SHP via Assets tab -> New -> Shape files)
  assetId: 'users/your_username/your_boundary_asset',
  assetFilterField: '',  // Optional: e.g., 'WADMKC' or 'NAME_2' (leave '' for full asset)
  assetFilterValue: '',  // Optional: e.g., 'Gedebage'

  // Metric UTM CRS for accurate vectorization & polygon area calculations:
  //   Indonesia UTM Quick Reference:
  //   - Sumatra (North/West): EPSG:32647 / EPSG:32747
  //   - West Java / DKI / West Kalimantan: EPSG:32748
  //   - Central/East Java / Bali / East Kalimantan: EPSG:32749
  //   - Sulawesi / Maluku: EPSG:32750 - EPSG:32752 | Papua: EPSG:32753 - EPSG:32754
  utmCrs: 'EPSG:32749',

  // Choose which method(s) to run: 'ALL' | 'M1' | 'M2' | 'M3' | 'M4'
  methodMode: 'ALL',

  // Satellite observation window & model parameters
  startDate: '2024-01-01',
  endDate: '2024-12-31',
  temporalYear: 2023,       // Open Buildings 2.5D Temporal V1 (2016-2023)
  minConfidence: 0.70,      // Open Buildings V3 confidence threshold
  minFootprintAreaM2: 10,   // Minimum rooftop polygon area (m2)
  ibiThreshold: 0.05,       // Spectral IBI threshold for Method 2
  rfTrees: 100,             // Number of trees for Method 3 Random Forest
  minBlockAreaM2: 100,      // Minimum vectorized 10m block polygon area (m2)

  // Google Drive Export (appears in Tasks tab when true)
  exportToDrive: false,
  driveFolder: 'GEE_Building_Identifier'
};

// ============================================================================
// 2. RESOLVE AREA OF INTEREST (AOI)
// ============================================================================
var resolveAOI = function(cfg) {
  if (cfg.aoiSource === 'ASSET') {
    var fc = ee.FeatureCollection(cfg.assetId);
    if (cfg.assetFilterField && cfg.assetFilterValue) {
      fc = fc.filter(ee.Filter.eq(cfg.assetFilterField, cfg.assetFilterValue));
    }
    return fc.geometry();
  }
  if (cfg.aoiSource === 'DRAWN_GEOMETRY') {
    if (typeof geometry === 'undefined') {
      throw new Error('Draw a polygon using the Geometry tool first, or switch aoiSource.');
    }
    return geometry;
  }
  return ee.Geometry.Rectangle(cfg.bbox, 'EPSG:4326', false);
};

var aoi = resolveAOI(USER_CONFIG);
var aoiAreaM2 = aoi.area(1);
Map.centerObject(aoi, 14);
Map.setOptions('HYBRID');

print('=== Universal GEE Building Identifier ===');
print('Region Label:', USER_CONFIG.regionLabel);
print('AOI Area (km2):', aoiAreaM2.divide(1e6));
print('Metric UTM CRS:', USER_CONFIG.utmCrs);

// ============================================================================
// 3. SHARED HELPER FUNCTIONS (SENTINEL COMPOSITES & VECTORIZATION)
// ============================================================================
var buildS2Composite = function(region, startDate, endDate) {
  var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
    .filterBounds(region)
    .filterDate(startDate, endDate)
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 25));
  var csPlus = ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED');
  var composite = s2.linkCollection(csPlus, ['cs_cdf'])
    .map(function(img) {
      return img.select(['B2', 'B3', 'B4', 'B8', 'B11', 'B12'])
        .multiply(0.0001)
        .updateMask(img.select('cs_cdf').gte(0.60));
    })
    .median()
    .clip(region);

  var ndvi = composite.normalizedDifference(['B8', 'B4']).rename('NDVI');
  var mndwi = composite.normalizedDifference(['B3', 'B11']).rename('MNDWI');
  var ndbi = composite.normalizedDifference(['B11', 'B8']).rename('NDBI');
  var savi = composite.expression(
    '((NIR - RED) / (NIR + RED + 0.5)) * 1.5',
    {NIR: composite.select('B8'), RED: composite.select('B4')}
  ).rename('SAVI');
  var ibi = composite.expression(
    '(NDBI - (SAVI + MNDWI) / 2.0) / (NDBI + (SAVI + MNDWI) / 2.0 + 1e-6)',
    {NDBI: ndbi, SAVI: savi, MNDWI: mndwi}
  ).rename('IBI');
  var bsi = composite.expression(
    '((SWIR1 + RED) - (NIR + BLUE)) / ((SWIR1 + RED) + (NIR + BLUE) + 1e-6)',
    {
      SWIR1: composite.select('B11'),
      RED: composite.select('B4'),
      NIR: composite.select('B8'),
      BLUE: composite.select('B2')
    }
  ).rename('BSI');

  return composite.addBands([ndvi, mndwi, ndbi, savi, ibi, bsi]);
};

var vectorizeBinaryMask = function(binaryMask, region, utmCrs, methodName, minAreaM2) {
  var smoothed = binaryMask
    .focalMode({radius: 1, kernelType: 'square', units: 'pixels'})
    .selfMask()
    .toInt();

  return smoothed.reduceToVectors({
    geometry: region,
    crs: utmCrs,
    scale: 10,
    geometryType: 'polygon',
    eightConnected: true,
    labelProperty: 'building_class',
    maxPixels: 1e9,
    bestEffort: true
  }).map(function(f) {
    return f.simplify({maxError: 2})
      .set('area_m2', f.geometry().area(1))
      .set('method', methodName);
  }).filter(ee.Filter.gte('area_m2', minAreaM2));
};

var queueDriveExport = function(fc, suffix) {
  if (USER_CONFIG.exportToDrive) {
    Export.table.toDrive({
      collection: fc,
      description: USER_CONFIG.regionLabel + '_' + suffix,
      folder: USER_CONFIG.driveFolder,
      fileFormat: 'GeoJSON'
    });
  }
};

var runAll = USER_CONFIG.methodMode === 'ALL';

// ============================================================================
// 4. METHOD 1: OPEN BUILDINGS V3 + 2.5D TEMPORAL HEIGHT
// ============================================================================
if (runAll || USER_CONFIG.methodMode === 'M1') {
  var obPolygons = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')
    .filterBounds(aoi)
    .filter(ee.Filter.gte('confidence', USER_CONFIG.minConfidence))
    .filter(ee.Filter.gte('area_in_meters', USER_CONFIG.minFootprintAreaM2));

  var heightImg = ee.ImageCollection('GOOGLE/Research/open-buildings-temporal/v1')
    .filterBounds(aoi)
    .filterDate(USER_CONFIG.temporalYear + '-01-01', (USER_CONFIG.temporalYear + 1) + '-01-01')
    .select('building_height')
    .mosaic()
    .clip(aoi);

  var m1Count = obPolygons.size();
  var m1Stats = obPolygons.aggregate_stats('area_in_meters');
  var m1TotalArea = ee.Number(m1Stats.get('sum'));
  var m1MeanHeight = heightImg.selfMask().reduceRegion({
    reducer: ee.Reducer.mean(),
    geometry: aoi,
    scale: 4,
    maxPixels: 1e9,
    tileScale: 4
  }).get('building_height');

  print('--- Method 1: Open Buildings V3 + 2.5D ---');
  print('Building Footprint Polygons:', m1Count);
  print('Building Coverage Ratio / KDB (%):', m1TotalArea.divide(aoiAreaM2).multiply(100));
  print('Mean Height (m):', m1MeanHeight);

  Map.addLayer(obPolygons, {color: '00E5FF'}, 'M1: Open Buildings V3 [Vector]');
  queueDriveExport(obPolygons, 'M1_OpenBuildings_Vector');
}

// Lazy-build Sentinel-2 composite only if M2, M3, or M4 is enabled
var s2Features = (runAll || USER_CONFIG.methodMode === 'M2' || USER_CONFIG.methodMode === 'M3' || USER_CONFIG.methodMode === 'M4')
  ? buildS2Composite(aoi, USER_CONFIG.startDate, USER_CONFIG.endDate)
  : null;

// ============================================================================
// 5. METHOD 2: SENTINEL-2 SPECTRAL (IBI) VECTORIZATION
// ============================================================================
if (runAll || USER_CONFIG.methodMode === 'M2') {
  var ibiMask = s2Features.select('IBI').gt(USER_CONFIG.ibiThreshold)
    .and(s2Features.select('NDVI').lt(0.25))
    .and(s2Features.select('MNDWI').lt(0.0));

  var m2Vectors = vectorizeBinaryMask(
    ibiMask, aoi, USER_CONFIG.utmCrs, 'spectral_ibi', USER_CONFIG.minBlockAreaM2
  );
  var m2AreaM2 = ee.Number(m2Vectors.aggregate_sum('area_m2'));

  print('--- Method 2: Spectral IBI Vectors ---');
  print('Vectorized Block Polygons:', m2Vectors.size());
  print('Built-up Coverage (%):', m2AreaM2.divide(aoiAreaM2).multiply(100));

  Map.addLayer(m2Vectors, {color: 'F97316'}, 'M2: Spectral IBI [Vector]', false);
  queueDriveExport(m2Vectors, 'M2_Spectral_IBI_Vector');
}

// ============================================================================
// 6. METHOD 3: SUPERVISED RANDOM FOREST VECTORIZATION
// ============================================================================
if (runAll || USER_CONFIG.methodMode === 'M3') {
  var refBuildings = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')
    .filterBounds(aoi)
    .filter(ee.Filter.gte('confidence', 0.75))
    .filter(ee.Filter.gte('area_in_meters', 15));

  var bldgRaster = ee.Image(0).byte().paint(refBuildings, 1).clip(aoi);
  var wcNonBuilt = ee.Image('ESA/WorldCover/v200/2021').select('Map').clip(aoi).neq(50);
  var labelBand = bldgRaster.updateMask(bldgRaster.eq(1).or(bldgRaster.eq(0).and(wcNonBuilt))).rename('label');

  var samples = s2Features.addBands(labelBand).stratifiedSample({
    numPoints: 600,
    classBand: 'label',
    region: aoi,
    scale: 10,
    seed: 42,
    geometries: false
  }).randomColumn('random', 42);

  var trainFc = samples.filter(ee.Filter.lt('random', 0.7));
  var testFc = samples.filter(ee.Filter.gte('random', 0.7));

  var rfModel = ee.Classifier.smileRandomForest({
    numberOfTrees: USER_CONFIG.rfTrees,
    seed: 42
  }).train({
    features: trainFc,
    classProperty: 'label',
    inputProperties: s2Features.bandNames()
  });

  var rfClassified = s2Features.classify(rfModel);
  var rfMatrix = testFc.classify(rfModel).errorMatrix('label', 'classification');
  var m3Vectors = vectorizeBinaryMask(
    rfClassified.eq(1), aoi, USER_CONFIG.utmCrs, 'random_forest', USER_CONFIG.minBlockAreaM2
  );
  var m3AreaM2 = ee.Number(m3Vectors.aggregate_sum('area_m2'));

  print('--- Method 3: Random Forest Vectors ---');
  print('Holdout Overall Accuracy:', rfMatrix.accuracy());
  print('Holdout Kappa:', rfMatrix.kappa());
  print('Vectorized Block Polygons:', m3Vectors.size());
  print('Built-up Coverage (%):', m3AreaM2.divide(aoiAreaM2).multiply(100));

  Map.addLayer(m3Vectors, {color: 'EF4444'}, 'M3: Random Forest [Vector]', false);
  queueDriveExport(m3Vectors, 'M3_RandomForest_Vector');
}

// ============================================================================
// 7. METHOD 4: MULTI-SENSOR SAR + OPTICAL + DYNAMIC WORLD CONSENSUS
// ============================================================================
if (runAll || USER_CONFIG.methodMode === 'M4') {
  var s1 = ee.ImageCollection('COPERNICUS/S1_GRD')
    .filterBounds(aoi)
    .filterDate(USER_CONFIG.startDate, USER_CONFIG.endDate)
    .filter(ee.Filter.eq('instrumentMode', 'IW'))
    .filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VV'))
    .select('VV')
    .median()
    .clip(aoi);

  var dwBuilt = ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1')
    .filterBounds(aoi)
    .filterDate(USER_CONFIG.startDate, USER_CONFIG.endDate)
    .select('built')
    .median()
    .clip(aoi);

  var sarVote = s1.gt(-6.0).and(s2Features.select('NDVI').lt(0.35));
  var ibiVote = s2Features.select('IBI').gt(0.04);
  var dwVote = dwBuilt.gt(0.55);
  var consensusMask = sarVote.add(ibiVote).add(dwVote).gte(2);

  var m4Vectors = vectorizeBinaryMask(
    consensusMask, aoi, USER_CONFIG.utmCrs, 'sar_optical_consensus', USER_CONFIG.minBlockAreaM2
  );
  var m4AreaM2 = ee.Number(m4Vectors.aggregate_sum('area_m2'));

  print('--- Method 4: SAR + Optical Consensus ---');
  print('Vectorized Block Polygons:', m4Vectors.size());
  print('Built-up Coverage (%):', m4AreaM2.divide(aoiAreaM2).multiply(100));

  Map.addLayer(m4Vectors, {color: 'A855F7'}, 'M4: SAR + Optical Consensus [Vector]', false);
  queueDriveExport(m4Vectors, 'M4_Consensus_Vector');
}

Map.addLayer(ee.FeatureCollection([ee.Feature(aoi)]), {color: 'FFFFFF'}, 'AOI Boundary');
