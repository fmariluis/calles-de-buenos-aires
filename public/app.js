// Buenos Aires street history map

// Configuration constants
const CONFIG = {
  MIN_SEARCH_LENGTH: 2,
  MAX_SEARCH_RESULTS: 10,
  MAP_CENTER: [-34.6037, -58.3816],
  MAP_DEFAULT_ZOOM: 13,
  MAP_MAX_ZOOM: 16,
  MAP_PADDING: [50, 50],
  COLORS: {
    DEFAULT: '#3182ce',
    WITH_HISTORY: '#38a169',
    HIGHLIGHT: '#e53e3e',
    LOCATION: '#e53e3e'
  },
  // Buenos Aires bounding box for geolocation validation
  BOUNDS: {
    SOUTH: -34.71,
    NORTH: -34.52,
    WEST: -58.54,
    EAST: -58.33
  }
};

let map;
const streets = new Map();
let searchIndex = [];
let selectedStreet = null;
let panelOpener = null;
const panel = document.getElementById('info-panel');
const aboutModal = document.getElementById('about-modal');
const input = document.getElementById('search-input');
const results = document.getElementById('search-results');
const searchStatus = document.getElementById('search-status');
let locationMarker = null; // For geolocation

// URL/Permalink utilities
function getStreetFromURL() {
  const params = new URLSearchParams(window.location.search);
  return params.get('street');
}

function updateURL(streetName) {
  const current = getStreetFromURL();
  if (current?.toLowerCase() === streetName.toLowerCase()) return;
  const url = new URL(window.location);
  url.searchParams.set('street', streetName);
  history.pushState({ fromMap: !current }, '', url);
}

function clearURLStreet() {
  if (!getStreetFromURL()) return;
  // Reuse the preceding map view when we created this entry from it.
  if (history.state?.fromMap) {
    history.back();
    return;
  }
  const url = new URL(window.location);
  url.searchParams.delete('street');
  history.replaceState(null, '', url);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// Validate Wikipedia URLs
function isValidWikipediaUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.host === 'es.wikipedia.org' &&
      !parsed.username && !parsed.password && parsed.pathname.startsWith('/wiki/');
  } catch {
    return false;
  }
}

// Show error message to user
function showError(message) {
  const errorEl = document.getElementById('error-message');
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  }
}

// Geolocation functions
function isWithinBuenosAires(lat, lng) {
  return lat >= CONFIG.BOUNDS.SOUTH && lat <= CONFIG.BOUNDS.NORTH &&
         lng >= CONFIG.BOUNDS.WEST && lng <= CONFIG.BOUNDS.EAST;
}

function initGeolocation() {
  if (!navigator.geolocation) {
    console.log('Geolocation not supported');
    return;
  }

  // Create custom control for geolocation button
  const GeolocationControl = L.Control.extend({
    options: { position: 'topleft' },
    onAdd: function() {
      const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
      const button = L.DomUtil.create('button', 'geolocation-button', container);
      button.type = 'button';
      button.title = 'Mi ubicación';
      button.setAttribute('aria-label', 'Centrar mapa en mi ubicación');
      button.append(document.getElementById('location-icon').content.cloneNode(true));

      L.DomEvent.on(button, 'click', function(e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        locateUser();
      });

      return container;
    }
  });

  map.addControl(new GeolocationControl());
}

function locateUser() {
  const button = document.querySelector('.geolocation-button');
  if (button) button.classList.add('loading');

  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (button) button.classList.remove('loading');
      const { latitude, longitude } = position.coords;

      if (!isWithinBuenosAires(latitude, longitude)) {
        showNotification('Tu ubicación está fuera de Buenos Aires');
        return;
      }

      // Remove existing marker
      if (locationMarker) {
        map.removeLayer(locationMarker);
      }

      // Add marker at user's location
      locationMarker = L.circleMarker([latitude, longitude], {
        radius: 8,
        fillColor: CONFIG.COLORS.LOCATION,
        color: '#fff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.8
      }).addTo(map);

      locationMarker.bindPopup('Tu ubicación').openPopup();
      map.setView([latitude, longitude], 15);
    },
    (error) => {
      if (button) button.classList.remove('loading');
      let message;
      switch (error.code) {
        case error.PERMISSION_DENIED:
          message = 'Permiso de ubicación denegado';
          break;
        case error.POSITION_UNAVAILABLE:
          message = 'Ubicación no disponible';
          break;
        case error.TIMEOUT:
          message = 'Tiempo de espera agotado';
          break;
        default:
          message = 'Error al obtener ubicación';
      }
      showNotification(message);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

function showNotification(message) {
  // Create a temporary notification
  const notification = document.createElement('div');
  notification.className = 'notification';
  notification.setAttribute('role', 'status');
  notification.textContent = message;
  document.body.appendChild(notification);

  setTimeout(() => {
    notification.classList.add('fade-out');
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

// Initialize the map centered on Buenos Aires
function initMap() {
  map = L.map('map', { preferCanvas: true }).setView(CONFIG.MAP_CENTER, CONFIG.MAP_DEFAULT_ZOOM);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  // Add geolocation control
  initGeolocation();

  // Load street data
  loadStreetData();
}

// Load the historical street data
async function loadStreetData() {
  try {
    const [data, geojson] = await Promise.all([
      loadJSON('./data/calles_buenos_aires_final.json'),
      loadJSON('./data/buenos_aires_streets.geojson')
    ]);
    if (!data.streets?.length || !geojson.features?.length) {
      throw new Error('Empty street dataset');
    }

    const match = StreetMatching.createMatcher(data.streets);
    // A multiline polyline keeps each segment disconnected while sharing
    // styling, hit testing, bounds and one tooltip across the whole street.
    const segments = new Map();
    for (const { properties, geometry } of geojson.features) {
      const name = properties.name;
      if (!name) continue;
      if (!segments.has(name)) segments.set(name, []);
      segments.get(name).push(L.GeoJSON.coordsToLatLngs(geometry.coordinates));
    }

    for (const [name, lines] of segments) {
      const historyData = match(name).street;
      const style = {
        color: historyData ? CONFIG.COLORS.WITH_HISTORY : CONFIG.COLORS.DEFAULT,
        weight: historyData ? 3 : 2,
        opacity: 0.7
      };
      const layer = L.polyline(lines, style).addTo(map);
      layer.on('click', () => selectStreet(name, map.getContainer()));
      const label = historyData ? name : name + ' (sin información histórica)';
      layer.bindTooltip(element('span', null, label), { sticky: true });
      streets.set(name, { layer, style, historyData });
    }

    searchIndex = Array.from(streets.keys()).sort().map(name => ({
      name, normalized: StreetMatching.normalize(name)
    }));
    initSearch();
    input.disabled = false;
    restoreStreetFromURL();
  } catch (error) {
    console.error('Error loading street data:', error);
    showError('Error al cargar los datos de las calles. Por favor, recarga la página.');
  } finally {
    hideLoading();
  }
}

async function loadJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' HTTP ' + response.status);
  return response.json();
}

async function shareStreet() {
  const url = window.location.href;
  try {
    if (navigator.share) {
      await navigator.share({ title: document.title, url });
    } else {
      await navigator.clipboard.writeText(url);
      showNotification('¡Enlace copiado!');
    }
  } catch (error) {
    if (error.name !== 'AbortError') showNotification('No se pudo compartir el enlace.');
  }
}

function showNaming(naming, section) {
  const book = 'https://pergamo.legislatura.gob.ar/pgmedia/biblioteca/LIBROS%20DIGITALIZADOS/022737_D.pdf';
  const archive = 'https://boletinoficialpdf.buenosaires.gob.ar/util/imagen.php?idf=1&idn=';
  const facsimile = naming.year === 1893;

  function source(block, label, url, page) {
    const link = element('a', 'source-link', label);
    link.href = url + '#page=' + page;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    block.append(link);
  }

  if (naming.origin) {
    const origin = section('Origen del nombre');
    origin.append(element('p', null, naming.origin));
    for (const page of naming.book_pages) {
      source(origin, 'Piñeiro (2008), pág. ' + page, book, page + 1);
    }
  }

  const title = naming.uncertain ? 'Referencia en revisión' : 'Traza en ' + naming.year;
  const route = section(title, 'historic-route');
  route.append(element('p', null, naming.route));
  // The 1896 reprint of the 1893 ordinance has its own pagination inside
  // Piñeiro's appendix. The 1904 scan starts on printed page 184.
  const pdf = facsimile ? book : archive + '261128';
  const edition = facsimile ? 'Facsímil de 1896' : 'Ordenanza de 1904';
  const pages = naming.ordinance_pages;
  const label = pages.length > 1 ? 'págs. ' + pages.join('–') : 'pág. ' + pages[0];
  source(route, edition + ', ' + label, pdf, pages[0] + (facsimile ? 463 : -183));
  if (naming.minutes_page) {
    source(route, 'Actas de 1893, pág. ' + naming.minutes_page, archive + '213583', naming.minutes_page - 603);
  }
  source(route, 'Art. 1 de la ordenanza de ' + naming.year, pdf, facsimile ? 464 : 1);
}

function showStreetInfo(street, name) {
  document.getElementById('street-name').textContent = street?.current_name || name;
  document.getElementById('no-history').hidden = !!street;
  const content = document.getElementById('street-history');
  content.replaceChildren();
  if (!street) return;

  function section(title, className = '') {
    const block = element('section', 'section ' + className);
    block.append(element('h3', 'section-title', title));
    content.append(block);
    return block;
  }

  if (street.naming) showNaming(street.naming, section);
  if (street.description) {
    const title = street.naming ? 'Historia · Piñeiro (2003)' : 'Historia';
    section(title).append(element('p', null, street.description));
  }
  if (street.legal_basis && !street.naming) {
    section('Base legal').append(element('p', null, street.legal_basis));
  }

  const previousNames = street.previous_names || street.old_names || [];
  if (previousNames.length) {
    const block = section('Nombres anteriores', 'previous-names');
    for (const entry of previousNames) {
      const label = typeof entry === 'string' ? entry : entry.name;
      if (!label) continue;
      block.append(element('span', 'previous-name', label));
      if (entry.description) block.append(element('p', null, entry.description));
    }
  }

  const wiki = street.wikipedia;
  if (wiki && isValidWikipediaUrl(wiki.url)) {
    const link = element('a', 'wikipedia-link', 'Leer más en Wikipedia →');
    link.href = wiki.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    section('Wikipedia', 'wikipedia-section').append(element('p', null, wiki.summary), link);
  }
}

function hideLoading() {
  document.getElementById('loading').classList.add('hidden');
}

function hideSearchResults() {
  results.classList.remove('visible');
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  searchStatus.textContent = '';
  results.replaceChildren();
}

function showSearchResults(query) {
  const normalizedQuery = StreetMatching.normalize(query).replace(/^AV /, 'AVENIDA ');
  if (normalizedQuery.length < CONFIG.MIN_SEARCH_LENGTH) {
    hideSearchResults();
    return;
  }

  const matches = [];
  for (const { name, normalized } of searchIndex) {
    if (normalized.includes(normalizedQuery)) matches.push(name);
    if (matches.length === CONFIG.MAX_SEARCH_RESULTS) break;
  }

  input.removeAttribute('aria-activedescendant');
  if (!matches.length) {
    const message = element('div', 'search-result-item', 'No se encontraron calles');
    message.setAttribute('role', 'presentation');
    results.replaceChildren(message);
    searchStatus.textContent = message.textContent;
  } else {
    results.replaceChildren(...matches.map((name, index) => {
      const option = element('div', 'search-result-item');
      option.id = 'search-option-' + index;
      option.dataset.street = name;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.append(element('span', 'street-name', name));
      if (streets.get(name).historyData) option.append(element('span', 'has-history', 'con historia'));
      return option;
    }));
    searchStatus.textContent = matches.length === 1 ? '1 sugerencia' : matches.length + ' sugerencias';
  }
  results.scrollTop = 0;
  results.classList.add('visible');
  input.setAttribute('aria-expanded', 'true');
}

function initSearch() {
  input.addEventListener('input', () => showSearchResults(input.value));
  input.addEventListener('click', () => {
    if (!results.classList.contains('visible')) showSearchResults(input.value);
  });
  input.addEventListener('blur', hideSearchResults);

  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const { key } = event;
    const open = results.classList.contains('visible');
    if (key === 'Enter' && open) {
      const item = results.querySelector('[aria-selected="true"]') || results.querySelector('[role="option"]');
      if (item) {
        event.preventDefault();
        selectStreet(item.dataset.street, input);
      }
      return;
    }
    if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
    if (!open) showSearchResults(input.value);
    const items = results.querySelectorAll('[role="option"]');
    if (!items.length) return;
    event.preventDefault();
    const current = results.querySelector('[aria-selected="true"]');
    const next = key === 'ArrowDown'
      ? current?.nextElementSibling || items[0]
      : current?.previousElementSibling || items[items.length - 1];
    current?.setAttribute('aria-selected', 'false');
    next.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', next.id);
    next.scrollIntoView({ block: 'nearest' });
  });

  // Keep focus in the combobox until the click selects its option.
  results.addEventListener('mousedown', event => event.preventDefault());
  results.addEventListener('click', event => {
    const item = event.target.closest('[role="option"]');
    if (item) selectStreet(item.dataset.street, input);
  });
}

function clearHighlightedStreet() {
  if (selectedStreet) {
    selectedStreet.layer.setStyle(selectedStreet.style);
    selectedStreet = null;
  }
}

function selectStreet(name, opener) {
  const street = streets.get(name);
  if (!street) return;
  hideSearchResults();
  clearHighlightedStreet();
  selectedStreet = street;
  panelOpener = opener || input;
  input.value = name;
  if (opener) updateURL(name);

  street.layer.setStyle({ color: CONFIG.COLORS.HIGHLIGHT, weight: 5 });
  map.fitBounds(street.layer.getBounds(), { padding: CONFIG.MAP_PADDING, maxZoom: CONFIG.MAP_MAX_ZOOM });
  showStreetInfo(street.historyData, name);
  panel.inert = false;
  panel.classList.remove('hidden');
  panel.scrollTop = 0;
  if (!aboutModal.open) panel.focus({ preventScroll: true });
}

function closePanel(updateHistory = true) {
  if (!selectedStreet) return;
  const restoreFocus = panel.contains(document.activeElement);
  panel.inert = true;
  panel.classList.add('hidden');
  clearHighlightedStreet();
  if (restoreFocus) panelOpener.focus({ preventScroll: true });
  if (updateHistory) clearURLStreet();
}

function restoreStreetFromURL() {
  const name = getStreetFromURL()?.toLowerCase();
  const match = name && searchIndex.find(entry => entry.name.toLowerCase() === name);
  if (match) selectStreet(match.name);
  else closePanel(false);
}

document.querySelector('.share-button').addEventListener('click', shareStreet);
document.getElementById('close-panel').addEventListener('click', () => closePanel());
document.getElementById('about-link').addEventListener('click', event => {
  event.preventDefault();
  aboutModal.showModal();
});
document.getElementById('close-about').addEventListener('click', () => aboutModal.close());
aboutModal.addEventListener('click', event => {
  if (event.target === aboutModal) aboutModal.close();
});

document.addEventListener('keydown', event => {
  // The browser handles Escape and focus restoration for the modal dialog.
  if (event.key !== 'Escape' || event.repeat || event.isComposing || event.defaultPrevented || aboutModal.open) return;
  if (results.classList.contains('visible')) {
    event.preventDefault();
    hideSearchResults();
  } else if (selectedStreet) {
    event.preventDefault();
    closePanel();
  }
});

window.addEventListener('popstate', restoreStreetFromURL);
initMap();
