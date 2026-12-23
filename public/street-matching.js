// Shared by the browser and the offline coverage report.
const StreetMatching = (() => {
  function normalize(name) {
    return name.toUpperCase().normalize('NFD')
      .replace(/[\u0300-\u036f,.]/g, '')
      .replace(/\s+/g, ' ').trim()
      .replace(/^DR /, 'DOCTOR ').replace(/^ING /, 'INGENIERO ');
  }

  // Specific OSM names that differ from Piñeiro's index. Keep titles and
  // initials significant everywhere else, even for a currently unique surname.
  const aliases = new Map([
    ['Avenida Presidente Sarmiento', 'SARMIENTO, AVENIDA'],
    ['Avenida Presidente Manuel Quintana', 'QUINTANA, PRESIDENTE'],
    ['Avenida Teniente General Luís Dellepiane', 'DELLEPIANE, TENIENTE GENERAL LUIS J.'],
    ['Avenida Costanera Doctor Tristán Achával Rodríguez', 'ACHÁVAL RODRÍGUEZ, TRISTÁN'],
    ['Avenida Manuel Augusto Montes de Oca', 'MONTES DE OCA, MANUEL A.'],
    ['Avenida Juan Bautista Justo', 'JUSTO, JUAN B.'],
    ['Avenida Franklin Delano Roosevelt', 'ROOSEVELT, FRANKLIN D.'],
    ['Avenida San Isidro Labrador', 'SAN ISIDRO'],
    ['Avenida Crucero Belgrano', 'CRUCERO GENERAL BELGRANO'],
    ['Avenida Tomás Edison', 'EDISON, TOMÁS A.'],
    ['Coronel Ramón Lorenzo Falcón', 'FALCÓN, CORONEL RAMÓN L.'],
    ['General Juan G. Lemos', 'LEMOS, GENERAL JUAN GREGORIO'],
    ['Doctor Rómulo Naón', 'NAÓN, DOCTOR RÓMULO S.'],
    ['Doctor Ángel Honorio Roffo', 'ROFFO, DOCTOR ÁNGEL H.'],
    ['Coronel Pedro A. García', 'GARCÍA, CORONEL PEDRO ANDRÉS'],
    ['Fragata Sarmiento', 'FRAGATA PRESIDENTE SARMIENTO'],
    ['General Las Heras', 'LAS HERAS'],
    ['General Iriarte', 'IRIARTE'],
    ['Doctor Eduardo Madero', 'MADERO, EDUARDO'],
    ['Ortega y Gasset', 'ORTEGA Y GASSET, JOSÉ'],
    ['Quirno Costa', 'QUIRNO COSTA, DOCTOR NORBERTO'],
    ['Constituyentes', 'CONSTITUYENTES, DE LOS'],
    ['Profeta de la Pampa', 'PROFETA DE LA PAMPA, EL'],
    // The book entry describes the downtown street, not the avenue.
    ['Avenida San Martín', null]
  ].map(([name, target]) => [normalize(name), target]));

  function createMatcher(streets) {
    const byName = new Map();
    const index = new Map();
    const surnames = new Map();

    function add(map, key, street) {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(street);
    }

    for (const street of streets) {
      const name = street.current_name;
      byName.set(name, street);
      add(index, normalize(name), street);
      const parts = name.split(', ');
      if (parts.length === 2) {
        const full = normalize(parts[1] + ' ' + parts[0]);
        add(index, full, street);
        add(surnames, normalize(parts[0]), street);
      }
    }

    // Only use a title-free form for a full personal name, and only when
    // the book has no exact entry for that form.
    const untitled = new Map();
    for (const [key, records] of index) {
      const short = key.replace(/^(TENIENTE GENERAL|DOCTOR|GENERAL|CORONEL|INGENIERO|PRESIDENTE) /, '');
      if (short !== key && short.includes(' ')) {
        for (const record of records) add(untitled, short, record);
      }
    }

    return function match(name) {
      const full = normalize(name).replace(/^AV /, 'AVENIDA ');
      const bare = full.replace(/^(AVENIDA|CALLE|PASAJE) /, '');
      for (const key of new Set([full, bare])) {
        if (aliases.has(key)) return { street: byName.get(aliases.get(key)) };
        const candidates = index.get(key);
        if (!candidates) continue;
        if (candidates.size === 1) return { street: candidates.values().next().value };
        // Prefer the literal entry over punctuation variants like ACONCAGUA.
        if (byName.has(key)) return { street: byName.get(key) };
        return { ambiguous: true };
      }
      const candidates = untitled.get(bare);
      if (candidates?.size === 1) return { street: candidates.values().next().value };
      return { ambiguous: !!candidates || surnames.get(bare)?.size > 1 };
    };
  }

  return { normalize, createMatcher };
})();

if (typeof module !== 'undefined') module.exports = StreetMatching;
