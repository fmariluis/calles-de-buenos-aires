#!/usr/bin/env node
/**
 * Build script for minifying JS and CSS for production
 */

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const { geometryName, historyName } = require('./data_files');
const publicDir = path.join(__dirname, '..', 'public');

async function build(distDir = path.join(__dirname, '..', 'dist')) {
  console.log('Building for production...\n');

  const distDataDir = path.join(distDir, 'data');
  fs.mkdirSync(distDataDir, { recursive: true });

  // Minify JavaScript
  console.log('Minifying JavaScript...');
  await esbuild.build({
    entryPoints: [path.join(publicDir, 'app.js')],
    outfile: path.join(distDir, 'app.min.js'),
    minify: true,
    sourcemap: true,
    target: ['es2018'],
  });

  // Minify CSS
  console.log('Minifying CSS...');
  await esbuild.build({
    entryPoints: [path.join(publicDir, 'style.css')],
    outfile: path.join(distDir, 'style.min.css'),
    minify: true,
    sourcemap: true,
  });

  // Copy and modify HTML to use minified files
  console.log('Processing HTML...');
  let html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  html = html.replace('app.js', 'app.min.js');
  html = html.replace('style.css', 'style.min.css');
  fs.writeFileSync(path.join(distDir, 'index.html'), html);

  for (const file of ['street-matching.js', 'favicon.svg', 'robots.txt', 'sitemap.xml']) {
    const source = path.join(publicDir, file);
    if (['robots.txt', 'sitemap.xml'].includes(file) && !fs.existsSync(source)) continue;
    fs.copyFileSync(source, path.join(distDir, file));
  }

  // Only the two files requested by the map belong in the production build.
  for (const file of [geometryName, historyName]) {
    fs.copyFileSync(path.join(publicDir, 'data', file), path.join(distDataDir, file));
  }
  // Drop generated copies left by older builds without touching source data.
  for (const file of ['calles_lookup.json', 'calles_map_data.json']) {
    fs.rmSync(path.join(distDataDir, file), { force: true });
  }

  // Get file sizes
  const jsOriginal = fs.statSync(path.join(publicDir, 'app.js')).size;
  const jsMinified = fs.statSync(path.join(distDir, 'app.min.js')).size;
  const cssOriginal = fs.statSync(path.join(publicDir, 'style.css')).size;
  const cssMinified = fs.statSync(path.join(distDir, 'style.min.css')).size;

  console.log('\nBuild complete!\n');
  console.log('File sizes:');
  console.log(`  app.js:    ${(jsOriginal / 1024).toFixed(1)} KB → ${(jsMinified / 1024).toFixed(1)} KB (${Math.round((1 - jsMinified / jsOriginal) * 100)}% smaller)`);
  console.log(`  style.css: ${(cssOriginal / 1024).toFixed(1)} KB → ${(cssMinified / 1024).toFixed(1)} KB (${Math.round((1 - cssMinified / cssOriginal) * 100)}% smaller)`);
  console.log(`\nOutput directory: ${distDir}`);
}

if (require.main === module) {
  build().catch(error => {
    console.error('Build failed:', error);
    process.exitCode = 1;
  });
}

module.exports = { build };
