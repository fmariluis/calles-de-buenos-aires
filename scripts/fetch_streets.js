#!/usr/bin/env node
const { setTimeout: sleep } = require('node:timers/promises');
const { streetsFile, publicStreetsFile, replaceFiles, validateCoverage } = require('./data_files');

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];

const QUADRANTS = [
  { name: 'NE', bbox: '-34.616,-58.433,-34.527,-58.335' },
  { name: 'NW', bbox: '-34.616,-58.531,-34.527,-58.433' },
  { name: 'SE', bbox: '-34.705,-58.433,-34.616,-58.335' },
  { name: 'SW', bbox: '-34.705,-58.531,-34.616,-58.433' }
];

function toFeature(way) {
  if (way?.type !== 'way' || !Number.isSafeInteger(way.id) || way.id <= 0 ||
      !way.tags?.name?.trim() || !way.tags.highway ||
      !Array.isArray(way.geometry) || way.geometry.length < 2) {
    throw new Error('Malformed Overpass way');
  }
  const coordinates = way.geometry.map(({ lon, lat }) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      throw new Error('Invalid coordinates for way ' + way.id);
    }
    return [lon, lat];
  });
  return {
    type: 'Feature',
    properties: { id: way.id, name: way.tags.name, highway: way.tags.highway },
    geometry: { type: 'LineString', coordinates }
  };
}

async function fetchQuadrant({ name, bbox }, request) {
  const query = `[out:json][timeout:120];
way["highway"~"^(primary|secondary|tertiary|residential|living_street|pedestrian|unclassified)$"]["name"](${bbox});
out geom;`;
  const failures = [];
  for (const url of OVERPASS_URLS) {
    try {
      const response = await request(url, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(135000)
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.remark || !Array.isArray(data.elements) || !data.elements.length) {
        throw new Error(data.remark || 'Missing or empty response');
      }
      const features = data.elements.map(toFeature);
      const [south, west, north, east] = bbox.split(',').map(Number);
      if (!features.every(f => f.geometry.coordinates.some(([x, y]) =>
        x >= west && x <= east && y >= south && y <= north))) {
        throw new Error('Way outside requested quadrant');
      }
      return features;
    } catch (error) {
      failures.push(url + ': ' + error.message);
    }
  }
  throw new Error('Failed quadrant ' + name + ': ' + failures.join(', '));
}

async function fetchStreets({ request = fetch, output = streetsFile, baseline = publicStreetsFile, delay = 2000 } = {}) {
  const ways = new Map();
  for (const quadrant of QUADRANTS) {
    if (ways.size && delay) await sleep(delay);
    const features = await fetchQuadrant(quadrant, request);
    for (const feature of features) ways.set(feature.properties.id, feature);
  }
  const features = Array.from(ways.values());
  validateCoverage(features, baseline);
  replaceFiles([[output, JSON.stringify({ type: 'FeatureCollection', features })]]);
  console.log('Saved ' + features.length + ' unique street segments to ' + output);
}

if (require.main === module) {
  fetchStreets().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { fetchStreets };
