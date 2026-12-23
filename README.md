# Calles de Buenos Aires - Historia

Interactive map showing the history and origin of Buenos Aires street names.

## Data Source

Street history data extracted from ["Las calles de Buenos Aires. Sus nombres desde la fundación hasta nuestros días"](https://buenosaires.gob.ar/sites/default/files/media/document/2015/02/09/3fd44fa1d07d8bba93b6e2f8879092b3a1d81f9f.pdf) (PDF) by Alberto Gabriel Piñeiro, published by Instituto Histórico de la Ciudad de Buenos Aires (2003).

- 2,072 streets documented
- 104 streets with reviewed Spanish Wikipedia articles
- 1,898 of 2,072 historical records matched to OpenStreetMap names (91.6%)

## Development

```bash
# Start local server
npm run dev

# Open http://localhost:8080
```

## Data checks and refreshes

Run `npm test` with Node.js 18 or newer for offline checks. `npm run analyze` uses the same name matching as the map and distinguishes historical records from map names. Coverage measures matches, not independently verified accuracy. Review unresolved names in `public/street-matching.js` before adding an alias. The matcher preserves titles and skips ambiguous surname-only matches.

### Street geometry

```bash
npm run fetch-streets && node scripts/filter_to_caba.js
npm run analyze
npm test
```

The first command fetches four quadrants from Overpass, deduplicates by way ID and saves the raw geometry in `data/`. The filter fetches the CABA boundary from Nominatim and updates both `data/` and `public/data/`. If filtering fails, the public file stays unchanged and the raw download remains available for another filtering attempt. Both stages reject a drop of more than 10% in segment or distinct name counts relative to the published file. Inspect the cause before publishing a smaller dataset.

### Wikipedia

Review the Spanish Wikipedia article, including the street and city, before adding its exact title under the book's `current_name` in `data/wikipedia_titles.json`. This file defines the complete set of approved articles. Removing a mapping removes its summary on the next successful refresh.

```bash
node scripts/enrich_from_wikipedia.js && cp data/calles_buenos_aires_final.json public/data/
npm test
```

The script fetches articles in batches and replaces the historical file only after all articles pass validation. Review changes to both copies before deployment.

## Deployment (Cloudflare Pages)

Use `public/` for development. For production, run `npm ci` and `npm run build`, then deploy `dist/`. The build copies the runtime files from `public/data/`.
