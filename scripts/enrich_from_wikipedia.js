#!/usr/bin/env node
// Refresh only reviewed street/article pairs. Search rankings are not proof
// that a similarly named street, station or person is the same subject.
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { dataDir, publicDataDir, historyName, replaceFiles } = require('./data_files');
const reviewedTitles = require('../data/wikipedia_titles.json');

async function fetchArticles(titles, request) {
  const params = new URLSearchParams({
    action: 'query', titles: titles.join('|'), format: 'json', formatversion: 2,
    prop: 'extracts|pageprops', exintro: 1, explaintext: 1, exlimit: titles.length,
    ppprop: 'disambiguation'
  });
  const response = await request('https://es.wikipedia.org/w/api.php?' + params, {
    headers: { 'User-Agent': 'CallesBuenosAires/1.0 (https://github.com/fmariluis/calles-de-buenos-aires)' },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  if (data.error || !Array.isArray(data.query?.pages)) {
    throw new Error(data.error?.info || 'Invalid Wikipedia response');
  }
  return data.query.pages;
}

function articleFor(title, pages) {
  const page = pages.find(page => page.title === title);
  const city = /\b(?:ciudad (?:autónoma )?|barrio norte |arteria vial |avenidas )de Buenos Aires\b/i;
  if (!page || page.missing || page.redirect || page.pageprops?.disambiguation !== undefined ||
      typeof page.extract !== 'string' || !city.test(page.extract) ||
      /puede referirse a/i.test(page.extract)) {
    throw new Error('Review Wikipedia article: ' + title);
  }
  const text = page.extract.trim();
  const summary = text.slice(0, 500) + (text.length > 500 ? '...' : '');
  const url = 'https://es.wikipedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ', '_'));
  return { title, summary, url };
}

async function enrichStreets({
  input = path.join(dataDir, historyName),
  output,
  titles = reviewedTitles, request = fetch, delay = 1000
} = {}) {
  const data = JSON.parse(fs.readFileSync(input, 'utf8'));
  const records = new Map(data.streets.map(street => [street.current_name, street]));
  const entries = Object.entries(titles);
  if (!entries.length || new Set(Object.values(titles)).size !== entries.length ||
      entries.some(([name]) => !records.has(name))) {
    throw new Error('Invalid or duplicated Wikipedia assignments');
  }

  for (const street of data.streets) delete street.wikipedia;
  for (let i = 0; i < entries.length; i += 10) {
    if (i) await sleep(delay);
    const batch = entries.slice(i, i + 10);
    const batchTitles = batch.map(([, title]) => title);
    let pages;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        pages = await fetchArticles(batchTitles, request);
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        await sleep(delay * 2 ** attempt);
      }
    }
    for (const [name, title] of batch) {
      records.get(name).wikipedia = articleFor(title, pages);
    }
  }

  const contents = JSON.stringify(data, null, 2);
  const files = [[input, contents]];
  if (output) files.push([output, contents]);
  replaceFiles(files);
  console.log('Updated ' + entries.length + ' reviewed Wikipedia summaries');
}

if (require.main === module) {
  enrichStreets({ output: path.join(publicDataDir, historyName) }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { enrichStreets, articleFor };
