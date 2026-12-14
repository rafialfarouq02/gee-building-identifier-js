/**
 * ============================================================================
 * Method 1: High-Resolution Building Footprint & 2.5D Height Vector Extraction
 * Platform : Google Earth Engine Code Editor (JavaScript)
 * Datasets :
 *   - GOOGLE/Research/open-buildings/v3/polygons (Vector Footprints)
 *   - GOOGLE/Research/open-buildings-temporal/v1 (2.5D Height Attribution)
 * Output   : Pure Vector Polygons (ee.FeatureCollection) + Morphology Tiers
 * ============================================================================
 */

// 1. Define Area of Interest (AOI): Bandung City Center (~2.2 x 2.2 km)
var aoi = ee.Geometry.Rectangle([107.6000, -6.9250, 107.6200, -6.9050]);
Map.centerObject(aoi, 16);
Map.setOptions('HYBRID');

// 2. Load and filter Google Open Buildings V3 polygon footprints
var rawBuildings = ee.FeatureCollection('GOOGLE/Research/open-buildings/v3/polygons')
  .filterBounds(aoi)
  .filter(ee.Filter.gte('confidence', 0.70))
  .filter(ee.Filter.gte('area_in_meters', 10));

// 3. Load Open Buildings 2.5D Temporal V1 (2023) to enrich vector attributes
var heightImage = ee.ImageCollection('GOOGLE/Research/open-buildings-temporal/v1')
  .filterBounds(aoi)
  .filterDate('2023-01-01', '2024-01-01')
  .select('building_height')
  .mosaic()
  .clip(aoi);

// 4. Attach mean building height (m) and size tier directly to each polygon
var enrichedBuildings = heightImage.reduceRegions({
  collection: rawBuildings,
  reducer: ee.Reducer.mean(),
  scale: 4,
  tileScale: 4
}).map(function(feature) {
  var area = ee.Number(feature.get('area_in_meters'));
  var sizeClass = ee.Algorithms.If(
    area.lt(50),
    'small',
    ee.Algorithms.If(area.lt(200), 'medium', 'large')
  );
  return feature
    .set('mean_height_m', feature.get('mean'))
    .set('size_class', sizeClass);
});

// 5. Split into vector layers by structural size tier (renders as crisp vectors)
var smallBuildings = enrichedBuildings.filter(ee.Filter.eq('size_class', 'small'));
var mediumBuildings = enrichedBuildings.filter(ee.Filter.eq('size_class', 'medium'));
var largeBuildings = enrichedBuildings.filter(ee.Filter.eq('size_class', 'large'));

// 6. Compute urban morphology & Building Coverage Ratio (BCR / KDB %)
var aoiAreaM2 = aoi.area(1);
var areaStats = enrichedBuildings.aggregate_stats('area_in_meters');
var totalFootprintM2 = ee.Number(areaStats.get('sum'));
var bcrPct = totalFootprintM2.divide(aoiAreaM2).multiply(100);

print('=== Method 1: Open Buildings V3 + 2.5D Vector Summary ===');
print('Total Building Polygons:', enrichedBuildings.size());
print('  - Small (< 50 m2):', smallBuildings.size());
print('  - Medium (50 - 200 m2):', mediumBuildings.size());
print('  - Large (>= 200 m2):', largeBuildings.size());
print('Total Footprint Area (m2):', totalFootprintM2);
print('AOI Area (m2):', aoiAreaM2);
print('Building Coverage Ratio / KDB (%):', bcrPct);
print('Mean Footprint Area (m2):', areaStats.get('mean'));
print('Mean Building Height (m):', enrichedBuildings.aggregate_mean('mean_height_m'));

// 7. Render directly as FeatureCollections (true vector rendering at all zoom levels)
Map.addLayer(smallBuildings, {color: '38BDF8'}, 'Small Buildings (<50 m2) [Vector]');
Map.addLayer(mediumBuildings, {color: 'FACC15'}, 'Medium Buildings (50-200 m2) [Vector]');
Map.addLayer(largeBuildings, {color: 'EF4444'}, 'Large Buildings (>=200 m2) [Vector]');
Map.addLayer(ee.FeatureCollection([ee.Feature(aoi)]), {color: 'FFFFFF'}, 'AOI Boundary', false);

// 8. Export enriched vector polygons to Google Drive as GeoJSON (Tasks tab)
Export.table.toDrive({
  collection: enrichedBuildings,
  description: 'Method1_OpenBuildings_Bandung_Vector',
  folder: 'GEE_Building_Identifier',
  fileFormat: 'GeoJSON'
});
