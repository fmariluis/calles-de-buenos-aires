# Calles de Buenos Aires - Historia

Interactive map showing the history and origin of Buenos Aires street names.

## Data Source

Street history data extracted from ["Las calles de Buenos Aires. Sus nombres desde la fundación hasta nuestros días"](https://buenosaires.gob.ar/sites/default/files/media/document/2015/02/09/3fd44fa1d07d8bba93b6e2f8879092b3a1d81f9f.pdf) (PDF) by Alberto Gabriel Piñeiro, published by Instituto Histórico de la Ciudad de Buenos Aires (2003).

- 2,072 streets documented
- 104 streets with reviewed Spanish Wikipedia articles
- 202 records with references to the 1893 and 1904 ordinances, including one unresolved reading for Yeruá
- 1,898 of 2,072 historical records matched to OpenStreetMap names (91.6%)

## Development

```bash
# Install the build tool and start the development server
npm ci
npm run dev

# Open http://localhost:8080
```

## Data checks and refreshes

The site reads street history and geometry from `public/data/`. Both refresh commands below update the corresponding canonical and public files together after validation. For manual changes, edit `data/` and run `npm run sync-data`. This offline command checks the reviewed article assignments and the saved city boundary before copying changed runtime files. Run `npm run check-data` to validate without writing. Commit both copies together.

Run `npm test` with Node.js 18 or newer for offline checks. `npm run analyze` uses the same name matching as the map and distinguishes historical records from map names. Coverage measures matches, not independently verified accuracy. Review unresolved names in `public/street-matching.js` before adding an alias. The matcher preserves titles and skips ambiguous surname-only matches.

### Historical street names

The optional `naming` object in the canonical history file stores Spanish summaries alongside the original 2003 description. The first 202 records were selected from mapped entries under 88 characters with no Wikipedia or structured previous names, starting with the exact citation for 27 November 1893 or 28 October 1904.

- `route` describes the street at the time of the ordinance. `ordinance_pages` uses the printed page numbers in the municipal list attached to article 1. The [1893 council minutes](https://boletinoficial.buenosaires.gob.ar/normativaba/norma/213583) differ from the [1896 municipal reprint](https://pergamo.legislatura.gob.ar/pgmedia/biblioteca/LIBROS%20DIGITALIZADOS/022737_D.pdf#page=464). Use the reprint for 1893 and the [municipal scan](https://boletinoficial.buenosaires.gob.ar/normativaba/norma/261128) for 1904. Aguirre cites both 1893 versions via `minutes_page`. Yeruá is marked `uncertain` because the two references on pages 234–235 disagree.
- `origin` and `book_pages` refer to Alberto Gabriel Piñeiro, [*Barrios, calles y plazas de la Ciudad de Buenos Aires* (2008)](https://pergamo.legislatura.gob.ar/pgmedia/biblioteca/LIBROS%20DIGITALIZADOS/022737_D.pdf). Pages 56–57 explain the choice of edition. Huemul has a municipal entry only. Keep historical interpretations separate from the ordinance.
- Before adding an entry, check the name, date and row against the scan. OCR can detach names from the route column. Record printed pages, including both pages of a split row. The panel converts these to PDF positions. Run `npm run sync-data` and `npm test` after editing. The build does not require the PDFs.

### Street geometry

```bash
npm run refresh-streets
npm run analyze
npm test
```

The refresh runs `npm run fetch-streets` followed by `node scripts/filter_to_caba.js`. The download fetches four quadrants from Overpass, deduplicates by way ID and saves the raw geometry in `data/`. The filter fetches the CABA boundary from Nominatim and updates both `data/` and `public/data/`. If filtering fails, the public file stays unchanged and the raw download remains available for another filtering attempt. Both stages reject a drop of more than 10% in segment or distinct name counts relative to the published file. Inspect the cause before publishing a smaller dataset.

### Wikipedia

Review the Spanish Wikipedia article, including the street and city, before adding its exact title under the book's `current_name` in `data/wikipedia_titles.json`. This file defines the complete set of approved articles. Removing a mapping removes its summary on the next successful refresh.

```bash
npm run refresh-wikipedia
npm test
```

The script fetches articles in batches and replaces the historical file only after all articles pass validation. Review changes to both copies before deployment.

## Continuous integration

GitHub Actions checks pull requests and pushes to `main` with Node.js 24. It installs the locked dependencies, checks the data, runs the tests and builds the production site. The workflow also supports manual runs. It uses the committed datasets and makes no requests to the street data providers.

Dependabot checks npm and GitHub Actions weekly. Leaflet is pinned separately in `public/index.html`. When upgrading it, update the JavaScript and CSS URLs and both integrity hashes together.

## Deployment (Cloudflare Pages)

Use `public/` for development. For production, run `npm ci` and `npm run build`, then deploy `dist/`. The build copies only `buenos_aires_streets.geojson` and `calles_buenos_aires_final.json` from `public/data/`. Lookup tables remain available in the repository.
