#!/usr/bin/env node
/**
 * Filters streets to only include those within Ciudad Autónoma de Buenos Aires
 */

const fs = require('fs');
const path = require('path');
const { streetsFile, publicStreetsFile, replaceFiles, validateCoverage } = require('./data_files');

// Use Nominatim to get CABA boundary as proper GeoJSON
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search?q=Ciudad+Autonoma+de+Buenos+Aires&format=geojson&polygon_geojson=1&limit=1';

async function fetchCABABoundary(request) {
  console.log('Fetching CABA boundary from Nominatim...');

  const response = await request(NOMINATIM_URL, {
    signal: AbortSignal.timeout(30000),
    headers: { 'User-Agent': 'CallesDeBuenosAires/1.0' }
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const data = await response.json();

  if (!data.features || data.features.length === 0) {
    throw new Error('CABA boundary not found');
  }

  return boundaryRing(data.features[0].geometry);
}

function boundaryRing(geometry) {

  // Handle both Polygon and MultiPolygon
  let coordinates;
  if (geometry.type === 'Polygon') {
    coordinates = geometry.coordinates[0]; // outer ring
  } else if (geometry.type === 'MultiPolygon') {
    // Use the largest polygon (main boundary)
    let largest = geometry.coordinates[0][0];
    for (const poly of geometry.coordinates) {
      if (poly[0].length > largest.length) {
        largest = poly[0];
      }
    }
    coordinates = largest;
  } else {
    throw new Error(`Unexpected geometry type: ${geometry.type}`);
  }

  const [x, y] = coordinates[0];
  const [lastX, lastY] = coordinates.at(-1);
  if (coordinates.length < 4 || x !== lastX || y !== lastY ||
      !coordinates.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat) &&
        lon > -58.6 && lon < -58.2 && lat > -34.8 && lat < -34.4) ||
      !pointInPolygon([-58.3816, -34.6037], coordinates)) {
    throw new Error('Invalid CABA boundary');
  }
  return coordinates;
}

// Point in polygon test (ray casting algorithm)
function pointInPolygon(point, polygon) {
  const [x, y] = point;
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];

    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }

  return inside;
}

// Check if a line segment is at least partially inside the polygon
function lineIntersectsPolygon(lineCoords, polygon) {
  // Check if any point of the line is inside
  for (const point of lineCoords) {
    if (pointInPolygon(point, polygon)) {
      return true;
    }
  }
  return false;
}

function filteredFeatures(streets, boundary) {
  if (streets.type !== 'FeatureCollection' || !Array.isArray(streets.features)) {
    throw new Error('Expected a GeoJSON street collection');
  }
  const ways = new Map();
  for (const feature of streets.features) {
    const { id, name } = feature.properties;
    const { type, coordinates } = feature.geometry;
    if (feature.type !== 'Feature' || !Number.isSafeInteger(id) || id <= 0 || !name?.trim() ||
        !Array.isArray(coordinates) || type !== 'LineString' ||
        coordinates.length < 2 || !coordinates.every(([x, y]) =>
          Number.isFinite(x) && Math.abs(x) <= 180 && Number.isFinite(y) && Math.abs(y) <= 90)) {
      throw new Error('Malformed street geometry');
    }
    if (lineIntersectsPolygon(coordinates, boundary)) ways.set(id, feature);
  }

  return Array.from(ways.values());
}

async function filterStreets({
  request = fetch,
  input = streetsFile,
  output = publicStreetsFile,
  boundaryFile = path.join(__dirname, '../data/caba_boundary.geojson')
} = {}) {
  const boundary = await fetchCABABoundary(request);
  const streets = JSON.parse(fs.readFileSync(input, 'utf8'));
  const features = filteredFeatures(streets, boundary);
  validateCoverage(features, output);
  const filtered = JSON.stringify({ type: 'FeatureCollection', features });
  const boundaryGeoJSON = {
    type: 'Feature',
    properties: { name: 'Ciudad Autónoma de Buenos Aires' },
    geometry: { type: 'Polygon', coordinates: [boundary] }
  };
  replaceFiles([
    [boundaryFile, JSON.stringify(boundaryGeoJSON, null, 2)],
    [input, filtered],
    [output, filtered]
  ]);
  console.log('Saved ' + features.length + ' unique street segments inside CABA');
}

if (require.main === module) {
  filterStreets().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { boundaryRing, filteredFeatures, filterStreets };
