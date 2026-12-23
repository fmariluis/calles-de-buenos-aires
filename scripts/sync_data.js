#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  dataDir, publicDataDir, geometryName, historyName, replaceFiles, validateCoverage
} = require('./data_files');
const { boundaryRing, filteredFeatures } = require('./filter_to_caba');
const { articleFor } = require('./enrich_from_wikipedia');

function validateHistory(data, titles) {
  const { streets, metadata, historical_names: oldNames } = data;
  assert.equal(streets.length, 2072, 'Incomplete street history');
  assert.equal(streets.length, metadata.total_current_streets);
  assert.equal(oldNames.length, metadata.total_historical_names);
  assert.equal(new Set(Object.values(titles)).size, Object.keys(titles).length, 'Duplicate Wikipedia title');
  const names = new Set();
  for (const { current_name: name, wikipedia } of streets) {
    assert.ok(name?.trim() && !names.has(name), 'Missing or duplicate street name: ' + name);
    names.add(name);
    assert.equal(wikipedia?.title, titles[name], 'Check Wikipedia assignment for ' + name);
    if (wikipedia) {
      const page = { title: wikipedia.title, extract: wikipedia.summary };
      assert.deepEqual(wikipedia, articleFor(page.title, [page]), 'Check Wikipedia summary for ' + name);
    }
  }
  for (const name of Object.keys(titles)) assert.ok(names.has(name), 'Unknown Wikipedia assignment: ' + name);
}

function syncData({ source = dataDir, target = publicDataDir, check = false } = {}) {
  const read = file => fs.readFileSync(path.join(source, file));
  const history = read(historyName);
  const geometry = read(geometryName);
  validateHistory(JSON.parse(history), JSON.parse(read('wikipedia_titles.json')));

  // A successful Overpass download is still unfiltered until the CABA step.
  const boundary = boundaryRing(JSON.parse(read('caba_boundary.geojson')).geometry);
  const collection = JSON.parse(geometry);
  const filtered = filteredFeatures(collection, boundary);
  if (filtered.length !== collection.features.length) {
    throw new Error('Duplicate or out-of-bounds streets. Run node scripts/filter_to_caba.js first.');
  }
  validateCoverage(filtered, path.join(target, geometryName));

  const changes = [];
  for (const [name, contents] of [[historyName, history], [geometryName, geometry]]) {
    const file = path.join(target, name);
    if (!fs.existsSync(file) || !contents.equals(fs.readFileSync(file))) changes.push([file, contents]);
  }
  if (check && changes.length) {
    throw new Error('Runtime data differs from data/. Run npm run sync-data and commit both copies.');
  }
  if (changes.length) {
    fs.mkdirSync(target, { recursive: true });
    replaceFiles(changes);
  }
  console.log('Runtime data validated. Files updated: ' + changes.length);
}

if (require.main === module) {
  try {
    syncData({ check: process.argv.includes('--check') });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { syncData };
