const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const root = path.join(__dirname, '..');
const streetsFile = path.join(root, 'data/buenos_aires_streets.geojson');
const publicStreetsFile = path.join(root, 'public/data/buenos_aires_streets.geojson');

// Stage beside each target so renames stay on the same filesystem. Keep the
// original files until all replacements succeed, including the public copy.
function replaceFiles(files) {
  const staged = [];
  const replaced = [];
  try {
    for (const [file, contents] of files) {
      const temp = file + '.' + randomUUID();
      const backup = fs.existsSync(file) ? temp + '.bak' : null;
      staged.push({ file, temp, backup });
      fs.writeFileSync(temp, contents, { flag: 'wx' });
      if (backup) fs.linkSync(file, backup);
    }
    for (const entry of staged) {
      fs.renameSync(entry.temp, entry.file);
      replaced.push(entry);
    }
  } catch (error) {
    const failures = [error];
    for (const entry of replaced.reverse()) {
      try {
        if (entry.backup) fs.renameSync(entry.backup, entry.file);
        else fs.unlinkSync(entry.file);
      } catch (restoreError) {
        // Leave the backup available if the filesystem cannot restore it.
        entry.keepBackup = true;
        failures.push(restoreError);
      }
    }
    if (failures.length > 1) throw new AggregateError(failures, 'Rollback failed. Check .bak files.');
    throw error;
  } finally {
    for (const { temp, backup, keepBackup } of staged) {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
      if (backup && !keepBackup && fs.existsSync(backup)) fs.unlinkSync(backup);
    }
  }
}

function validateCoverage(features, baseline = publicStreetsFile) {
  if (!features.length) throw new Error('Empty street dataset');
  if (!fs.existsSync(baseline)) return;
  const previous = JSON.parse(fs.readFileSync(baseline, 'utf8')).features;
  const names = rows => new Set(rows.map(f => f.properties.name)).size;
  // A whole quadrant can disappear even when the API returns HTTP 200.
  if (features.length < previous.length * 0.9 || names(features) < names(previous) * 0.9) {
    throw new Error('Street coverage dropped by more than 10%. Check the response before replacing data.');
  }
}

module.exports = { streetsFile, publicStreetsFile, replaceFiles, validateCoverage };
