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

// Escape HTML to prevent XSS
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML.replace(/"/g, '&quot;');
}

// Validate Wikipedia URLs
function isValidWikipediaUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://es.wikipedia.org' && parsed.pathname.startsWith('/wiki/');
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
      button.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/></svg>';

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
        showLocationMessage('Tu ubicación está fuera de Buenos Aires');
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
      showLocationMessage(message);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

function showLocationMessage(message) {
  // Create a temporary notification
  const notification = document.createElement('div');
  notification.className = 'location-notification';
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
      layer.bindTooltip(escapeHtml(label), { sticky: true });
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

// Show message for streets without historical data
function showNoHistoryMessage(streetName) {
  const nameEl = document.getElementById('street-name');
  const historyEl = document.getElementById('street-history');

  nameEl.textContent = streetName;
  historyEl.innerHTML = `
    <div class="section">
      <p class="no-history-message">No hay información histórica disponible para esta calle en nuestra base de datos.</p>
      <p style="margin-top: 10px; font-size: 0.9rem; color: #666;">
        Las calles en <span style="color: ${CONFIG.COLORS.WITH_HISTORY}; font-weight: bold;">verde</span> tienen información histórica.
      </p>
    </div>
    ${createShareButton(streetName)}
  `;
}

// Create share button HTML
function createShareButton(streetName) {
  return `
    <div class="share-section">
      <button class="share-button" data-street="${escapeHtml(streetName)}" aria-label="Copiar enlace para compartir">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
          <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/>
        </svg>
        Compartir
      </button>
    </div>
  `;
}

// Attach share button click handler
function attachShareHandler() {
  const shareBtn = document.querySelector('.share-button');
  if (shareBtn) {
    shareBtn.addEventListener('click', async () => {
      const url = window.location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: document.title, url });
        } else {
          await navigator.clipboard.writeText(url);
          shareBtn.textContent = '¡Enlace copiado!';
          setTimeout(() => {
            shareBtn.innerHTML = `
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/>
              </svg>
              Compartir
            `;
          }, 2000);
        }
      } catch (err) {
        console.error('Error sharing:', err);
      }
    });
  }
}

// Show street information in the panel
function showStreetInfo(street, streetName) {
  const nameEl = document.getElementById('street-name');
  const historyEl = document.getElementById('street-history');

  nameEl.textContent = street.current_name;

  let html = '';

  // Description
  if (street.description) {
    html += `<div class="section">
      <div class="section-title">Historia</div>
      <p>${escapeHtml(street.description)}</p>
    </div>`;
  }

  // Legal basis
  if (street.legal_basis) {
    html += `<div class="section">
      <div class="section-title">Base legal</div>
      <p>${escapeHtml(street.legal_basis)}</p>
    </div>`;
  }

  // Previous names
  const previousNames = street.previous_names || street.old_names || [];
  if (previousNames.length > 0) {
    html += `<div class="section previous-names">
      <div class="section-title">Nombres anteriores</div>`;

    previousNames.forEach(name => {
      if (typeof name === 'string') {
        html += `<span class="previous-name">${escapeHtml(name)}</span>`;
      } else if (name.name) {
        html += `<span class="previous-name">${escapeHtml(name.name)}</span>`;
        if (name.description) {
          html += `<p style="margin-top: 8px; font-size: 0.9rem;">${escapeHtml(name.description)}</p>`;
        }
      }
    });

    html += '</div>';
  }

  // Wikipedia info
  if (street.wikipedia && isValidWikipediaUrl(street.wikipedia.url)) {
    html += `<div class="section wikipedia-section">
      <div class="section-title">Wikipedia</div>
      <p>${escapeHtml(street.wikipedia.summary)}</p>
      <a href="${escapeHtml(street.wikipedia.url)}" target="_blank" rel="noopener noreferrer" class="wikipedia-link">Leer más en Wikipedia →</a>
    </div>`;
  }

  // Share button
  html += createShareButton(streetName || street.current_name);

  historyEl.innerHTML = html;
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
    results.innerHTML = '<div class="search-result-item" role="presentation">No se encontraron calles</div>';
    searchStatus.textContent = 'No se encontraron calles';
  } else {
    results.innerHTML = matches.map((name, index) => {
      const hasHistory = !!streets.get(name).historyData;
      return `
        <div class="search-result-item" data-street="${escapeHtml(name)}" role="option" aria-selected="false" id="search-option-${index}">
          <span class="street-name">${escapeHtml(name)}</span>
          ${hasHistory ? '<span class="has-history">con historia</span>' : ''}
        </div>
      `;
    }).join('');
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
  if (street.historyData) showStreetInfo(street.historyData, name);
  else showNoHistoryMessage(name);
  attachShareHandler();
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
