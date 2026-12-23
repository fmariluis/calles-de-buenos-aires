#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { createMatcher } = require('../public/street-matching');
const { streets } = require('../data/calles_buenos_aires_final.json');

const osm = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/buenos_aires_streets.geojson'), 'utf8'));
const names = new Set(osm.features.map(feature => feature.properties.name).filter(Boolean));
const match = createMatcher(streets);
const matched = new Set();
const ambiguous = [];
let mapped = 0;

for (const name of names) {
  const result = match(name);
  if (result.street) {
    matched.add(result.street);
    mapped++;
  } else if (result.ambiguous) {
    ambiguous.push(name);
  }
}

console.log(`Historical records matched: ${matched.size}/${streets.length} (${(100 * matched.size / streets.length).toFixed(1)}%)`);
console.log(`OSM names with history: ${mapped}/${names.size}`);
console.log(`Ambiguous OSM names left unmatched: ${ambiguous.length}`, ambiguous);
console.log(`Wikipedia summaries: ${streets.filter(s => s.wikipedia).length}`);
console.log('Sample unmatched records:', streets.filter(s => !matched.has(s)).slice(0, 20).map(s => s.current_name));
