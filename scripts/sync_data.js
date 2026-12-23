#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  dataDir, publicDataDir, geometryName, historyName, replaceFiles, validateCoverage
} = require('./data_files');
const { boundaryRing, filteredFeatures } = require('./filter_to_caba');
const { articleFor } = require('./enrich_from_wikipedia');

function validateNaming(street) {
  const { current_name: name, description, legal_basis: basis, naming } = street;
  const number = description?.match(/^Ordenanza N[°º] \d{1,2}\.\d{3}/)?.[0];
  if (number) assert.ok(basis?.startsWith(number), 'Incomplete ordinance number for ' + name);
  if (!naming) return;

  const { year, route, ordinance_pages: pages, minutes_page: minutes, origin, book_pages: book } = naming;
  const check = condition => assert.ok(condition, 'Check naming sources for ' + name);
  const validPages = (values, first, last) => Array.isArray(values) && values.length > 0 &&
    values.every(page => Number.isInteger(page) && page >= first && page <= last);
  const dates = { 1893: '27/11/1893', 1904: '28/10/1904' };
  check(year === 1893 || year === 1904);
  check(basis === 'Ordenanza del ' + dates[year] + '.' && description.startsWith(basis));
  check(typeof route === 'string' && route.trim());
  check(year === 1893 ? validPages(pages, 1, 30) : validPages(pages, 184, 238));
  check(pages.length === 1 || (pages.length === 2 && pages[1] === pages[0] + 1));
  if (minutes !== undefined) check(year === 1893 && validPages([minutes], 609, 639));
  if (origin !== undefined || book !== undefined) {
    check(typeof origin === 'string' && origin.trim() && validPages(book, 29, 447));
  }
}

function validateHistory(data, titles) {
  const { streets, metadata, historical_names: oldNames } = data;
  assert.equal(streets.length, 2072, 'Incomplete street history');
  assert.equal(streets.length, metadata.total_current_streets);
  assert.equal(oldNames.length, metadata.total_historical_names);
  assert.equal(new Set(Object.values(titles)).size, Object.keys(titles).length, 'Duplicate Wikipedia title');
  const names = new Set();
  for (const street of streets) {
    const { current_name: name, wikipedia } = street;
    assert.ok(name?.trim() && !names.has(name), 'Missing or duplicate street name: ' + name);
    names.add(name);
    validateNaming(street);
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

module.exports = { syncData, validateNaming };
