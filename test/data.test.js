const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMatcher } = require('../public/street-matching');
const { streets } = require('../data/calles_buenos_aires_final.json');
const titles = require('../data/wikipedia_titles.json');
const { fetchStreets } = require('../scripts/fetch_streets');
const { filterStreets } = require('../scripts/filter_to_caba');
const { enrichStreets } = require('../scripts/enrich_from_wikipedia');
const { syncData, validateNaming } = require('../scripts/sync_data');
const { build } = require('../scripts/build');
const { replaceFiles, streetsFile, dataDir, geometryName, historyName } = require('../scripts/data_files');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function response(data) {
  return { ok: true, json: async () => data };
}

// A way with a node on the common boundary can occur in all four quadrants.
function way(id) {
  return {
    type: 'way', id, tags: { name: 'Calle ' + id, highway: 'residential' },
    geometry: [{ lon: -58.433, lat: -34.616 }, { lon: -58.432, lat: -34.615 }]
  };
}

test('full names, titles and street types resolve independently of data order', () => {
  const cases = [
    ['Av. Coronel Diaz', 'DÍAZ, CORONEL'],
    ['Ana Díaz', 'DÍAZ, ANA'],
    ['Avenida Díaz Vélez', 'DÍAZ VÉLEZ'],
    ['Avenida Ingeniero Huergo', 'HUERGO, INGENIERO'],
    ['Huergo', 'HUERGO'],
    ['Avenida Presidente Sarmiento', 'SARMIENTO, AVENIDA'],
    ['Sarmiento', 'SARMIENTO'],
    ['Avenida Paseo Colón', 'COLÓN, PASEO'],
    ['Avenida de Mayo', 'MAYO, AVENIDA DE'],
    ['Nicolás Granada', 'GRANADA, NICOLÁS'],
    ['Coronel Nicolás Granada', 'GRANADA, CORONEL NICOLÁS'],
    ['Avenida San Martín', undefined],
    ['San Martín', 'SAN MARTÍN'],
    ['Díaz', undefined],
    ['Melo', undefined]
  ];
  for (const records of [streets, [...streets].reverse()]) {
    const match = createMatcher(records);
    for (const [name, expected] of cases) assert.equal(match(name).street?.current_name, expected, name);
    assert.ok(match('Melo').ambiguous);
  }
});

test('published runtime data matches the validated canonical files', () => {
  syncData({ check: true });
});

test('ordinance numbers retain thousands separators and follow the current name', () => {
  const byName = name => streets.find(street => street.current_name === name);
  const eyle = byName('EYLE, PETRONA');
  assert.equal(eyle.legal_basis, 'Ordenanza N° 52.180/1997, B.O. N° 422.');
  assert.throws(() => validateNaming({ ...eyle, legal_basis: 'Ordenanza N° 52.' }), /Incomplete ordinance/);
  assert.match(byName('COSSETTINI, OLGA').legal_basis, /^Ley N° 702\/2001/);
  assert.equal(byName('BEADE').legal_basis, undefined);
  assert.ok(!streets.some(s => /^Ordenanza N[°º] \d{1,2}\.$/.test(s.legal_basis)));
});

test('historical routes and name origins have distinct, verifiable sources', () => {
  const records = streets.filter(s => s.naming);
  assert.ok(records.filter(s => s.naming.year === 1893).length >= 90);
  assert.ok(records.filter(s => s.naming.year === 1904).length >= 112);
  const match = createMatcher(records);
  const aguirre = match('Aguirre').street.naming;
  assert.equal(aguirre.minutes_page, 615);
  assert.deepEqual(aguirre.ordinance_pages, [6]);
  assert.deepEqual(aguirre.book_pages, [35, 58]);
  assert.equal(match('Yerúa').street.naming.uncertain, true);
  assert.equal(match('Huemul').street.naming.origin, undefined);
  const street = match('Barrientos').street;
  assert.deepEqual(street.naming.ordinance_pages, [189]);
  assert.deepEqual(street.naming.book_pages, [68, 88]);
  for (const bad of [
    { year: 1893 }, { ordinance_pages: [6] }, { ordinance_pages: [189, 191] },
    { book_pages: [] }, { origin: undefined }, { minutes_page: 615 }
  ]) {
    assert.throws(() => validateNaming({ ...street, naming: { ...street.naming, ...bad } }), /Barrientos/i);
  }
});

test('Wikipedia assignments distinguish streets with similar names', () => {
  assert.equal(titles['DÍAZ, CORONEL'], 'Avenida Coronel Díaz');
  assert.equal(titles['ALCORTA, AMANCIO'], 'Avenida Amancio Alcorta');
  assert.equal(titles['SAN JUAN'], 'Avenida San Juan (Buenos Aires)');
  assert.notEqual(titles['BAHÍA BLANCA'], 'Avenida Leandro N. Alem (Bahía Blanca)');
  assert.notEqual(titles['BILBAO, FRANCISCO'], 'Calle Buenos Aires (Bilbao)');
  assert.notEqual(titles['ARENAL, CONCEPCIÓN'], 'Calle Arenales');
});

test('Overpass retries transport errors and deduplicates across quadrants', async t => {
  const output = path.join(tempDir(t), 'streets.json');
  let calls = 0;
  const request = async () => {
    if (++calls === 1) throw new Error('offline');
    return response({ elements: [way(1), way(calls)] });
  };
  await fetchStreets({ request, output, baseline: output, delay: 0 });
  assert.equal(calls, 5);
  assert.deepEqual(JSON.parse(fs.readFileSync(output)).features.map(f => f.properties.id), [1, 2, 3, 4, 5]);
});

test('a failed or incomplete last quadrant never replaces the previous file', async t => {
  const output = path.join(tempDir(t), 'streets.json');
  fs.writeFileSync(output, 'original');
  for (const bad of [
    { ok: false, status: 503 },
    response({ elements: [] }),
    response({ elements: [way(1)], remark: 'timeout' }),
    response({ elements: [{ ...way(1), geometry: [{ lon: 1 }] }] }),
    response({ elements: [{ ...way(1), geometry: [{ lon: 0, lat: 0 }, { lon: 1, lat: 1 }] }] }),
    { ok: true, json: async () => { throw new Error('bad JSON'); } }
  ]) {
    let calls = 0;
    const request = async () => ++calls <= 3 ? response({ elements: [way(1)] }) : bad;
    await assert.rejects(fetchStreets({ request, output, delay: 0 }), /Failed quadrant SW/);
    assert.equal(fs.readFileSync(output, 'utf8'), 'original');
  }
});

test('coverage loss and invalid boundaries preserve both copies and the saved boundary', async t => {
  const dir = tempDir(t);
  const input = path.join(dir, 'data');
  const output = path.join(dir, 'public');
  const boundaryFile = path.join(dir, 'boundary');
  fs.writeFileSync(boundaryFile, 'original');
  const request = async () => response({ elements: [way(1)] });
  await fetchStreets({ request, output: input, baseline: input, delay: 0 });
  const original = fs.readFileSync(input, 'utf8');
  const boundary = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/caba_boundary.geojson')));
  const filter = feature => filterStreets({
    input, output, boundaryFile, request: async () => response({ features: [feature] })
  });
  fs.copyFileSync(streetsFile, output);
  await assert.rejects(filter(boundary), /coverage dropped/);
  await assert.rejects(filter({ geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 1], [0, 0]]] } }), /Invalid CABA/);
  assert.equal(fs.readFileSync(input, 'utf8'), original);
  assert.ok(fs.readFileSync(output).equals(fs.readFileSync(streetsFile)));
  assert.equal(fs.readFileSync(boundaryFile, 'utf8'), 'original');
  fs.copyFileSync(input, output);
  await filter(boundary);
  assert.ok(fs.readFileSync(input).equals(fs.readFileSync(output)));
});

test('staging failure leaves earlier files untouched', t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'first');
  fs.writeFileSync(file, 'original');
  assert.throws(() => replaceFiles([[file, 'new'], [path.join(dir, 'missing/second'), 'new']]));
  assert.equal(fs.readFileSync(file, 'utf8'), 'original');
  assert.deepEqual(fs.readdirSync(dir), ['first']);
});

test('Wikipedia requires the reviewed title and rejects partial or ambiguous updates', async t => {
  const input = path.join(tempDir(t), 'history.json');
  const original = JSON.stringify({ streets: [{ current_name: 'DÍAZ, CORONEL' }, { current_name: 'DÍAZ, ANA' }] });
  fs.writeFileSync(input, original);
  const title = 'Avenida Coronel Díaz';
  const page = { title, extract: 'Una avenida de la ciudad de Buenos Aires.' };
  const output = input + '.public';
  fs.writeFileSync(output, original);
  const refresh = pages => enrichStreets({
    input, output, titles: { 'DÍAZ, CORONEL': title }, request: async () => response({ query: { pages } })
  });
  for (const pages of [
    [],
    [{ ...page, title: 'Avenida Díaz Vélez' }],
    [{ ...page, extract: 'Una avenida en la provincia de Buenos Aires.' }],
    [{ ...page, pageprops: { disambiguation: '' } }]
  ]) {
    await assert.rejects(refresh(pages), /Review Wikipedia/);
    assert.equal(fs.readFileSync(input, 'utf8'), original);
  }
  assert.equal(fs.readFileSync(output, 'utf8'), original);
  await refresh([page]);
  assert.ok(fs.readFileSync(input).equals(fs.readFileSync(output)));
  const { streets } = JSON.parse(fs.readFileSync(input));
  assert.equal(streets[0].wikipedia.title, title);
  assert.equal(streets[1].wikipedia, undefined);
});

test('a failed second rename rolls back an already replaced file', t => {
  const dir = tempDir(t);
  const first = path.join(dir, 'first');
  const second = path.join(dir, 'second');
  fs.writeFileSync(first, 'old first');
  fs.writeFileSync(second, 'old second');
  const rename = fs.renameSync;
  try {
    fs.renameSync = (source, target) => {
      if (target === second) throw new Error('rename failed');
      rename(source, target);
    };
    assert.throws(() => replaceFiles([[first, 'new'], [second, 'new']]), /rename failed/);
  } finally {
    fs.renameSync = rename;
  }
  assert.equal(fs.readFileSync(first, 'utf8'), 'old first');
  assert.equal(fs.readFileSync(second, 'utf8'), 'old second');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['first', 'second']);
});

test('a failed Wikipedia batch preserves earlier summaries even after a successful batch', async t => {
  const input = path.join(tempDir(t), 'history.json');
  const original = JSON.stringify({ streets });
  fs.writeFileSync(input, original);
  let calls = 0;
  const request = async url => {
    if (++calls > 1) throw new Error('offline');
    const pages = new URL(url).searchParams.get('titles').split('|').map(title => ({
      title, extract: 'Una avenida en la ciudad de Buenos Aires.'
    }));
    return response({ query: { pages } });
  };
  await assert.rejects(enrichStreets({ input, request, delay: 0 }), /offline/);
  assert.equal(calls, 4);
  assert.equal(fs.readFileSync(input, 'utf8'), original);
});

test('sync detects drift without writing and repairs just the runtime copies', t => {
  const target = tempDir(t);
  const history = path.join(target, historyName);
  fs.writeFileSync(history, 'stale');
  assert.throws(() => syncData({ target, check: true }), /sync-data/);
  assert.equal(fs.readFileSync(history, 'utf8'), 'stale');
  syncData({ target });
  assert.deepEqual(fs.readdirSync(target).sort(), [geometryName, historyName]);
  for (const file of [geometryName, historyName]) {
    assert.ok(fs.readFileSync(path.join(target, file)).equals(fs.readFileSync(path.join(dataDir, file))));
  }
});

test('sync rejects unfiltered, duplicate or malformed ways before copying history', t => {
  const source = tempDir(t);
  const target = tempDir(t);
  for (const file of [historyName, 'wikipedia_titles.json', 'caba_boundary.geojson']) {
    fs.copyFileSync(path.join(dataDir, file), path.join(source, file));
  }
  const { features } = JSON.parse(fs.readFileSync(streetsFile));
  const feature = features[0];
  for (const invalid of [
    [feature, feature],
    [{ ...feature, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }],
    [{ ...feature, geometry: { type: 'LineString', coordinates: [[0, 0]] } }]
  ]) {
    fs.writeFileSync(path.join(source, geometryName), JSON.stringify({ type: 'FeatureCollection', features: invalid }));
    assert.throws(() => syncData({ source, target }), /Duplicate or out-of-bounds|Malformed street/);
    assert.deepEqual(fs.readdirSync(target), []);
  }
});

test('production build drops old lookup copies and includes both runtime files', async t => {
  const dist = tempDir(t);
  const data = path.join(dist, 'data');
  fs.mkdirSync(data);
  for (const file of ['calles_lookup.json', 'calles_map_data.json']) {
    fs.writeFileSync(path.join(data, file), 'old build');
  }
  await build(dist);
  assert.deepEqual(fs.readdirSync(data).sort(), [geometryName, historyName]);
  for (const file of [geometryName, historyName]) {
    assert.ok(fs.readFileSync(path.join(data, file)).equals(fs.readFileSync(path.join(dataDir, file))));
  }
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  for (const asset of ['app.min.js', 'street-matching.js', 'style.min.css', 'favicon.svg']) {
    assert.ok(html.includes('"' + asset + '"'), asset);
    assert.ok(fs.statSync(path.join(dist, asset)).size > 0);
  }
});
