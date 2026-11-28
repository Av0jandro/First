#!/usr/bin/env node
/*
 * Builds the claude.ai artifact version of Script Breakdown into a folder:
 *   node breakdown/tools/build-artifact.js <out-dir>
 * The page is the same app; the artifact viewer wraps the page in its own
 * <html>/<head>/<body>, so those tags are removed, the stylesheet is inlined
 * and the vendor libraries are published next to the page.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const out = process.argv[2];
if (!out) { console.error('usage: build-artifact.js <out-dir>'); process.exit(1); }
const root = path.join(__dirname, '..');
const vendor = path.join(root, '..', 'vendor');

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css', 'styles.css'), 'utf8');
const title = (html.match(/<title>[^<]*<\/title>/) || ['<title>Script Breakdown</title>'])[0];
const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'));

const page = [
  title,
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<style>\n' + css + '</style>',
  body.replace(/\.\.\/vendor\//g, 'vendor/').trim(),
  ''
].join('\n');

fs.mkdirSync(path.join(out, 'js'), { recursive: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), page);
for (const f of fs.readdirSync(path.join(root, 'js'))) fs.copyFileSync(path.join(root, 'js', f), path.join(out, 'js', f));
// The publisher refuses raw control characters and U+FFFD. In these libraries
// they only occur inside string literals (never after a backslash), so writing
// them as \xNN / \uFFFD escapes gives the same strings.
for (const f of ['xlsx.full.min.js', 'pdf.min.js', 'pdf.worker.min.js']) {
  const src = fs.readFileSync(path.join(vendor, f), 'utf8');
  const fixed = src.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/g, (c, i) => {
    let n = 0;
    while (src[i - 1 - n] === '\\') n++;
    if (n % 2) throw new Error(f + ': escaped special character at ' + i);
    return c === '\ufffd' ? '\\uFFFD' : '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0');
  });
  fs.writeFileSync(path.join(out, 'vendor', f), fixed, 'utf8');
}
console.log('Built artifact in ' + out);
