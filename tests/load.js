// Loads the extension's classic scripts into one vm context, the way Chrome
// loads them into one shared global scope. Not shipped: build.sh lists the
// packaged directories explicitly.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadScripts(files, globals = {}) {
  const context = vm.createContext({ console, URL, ...globals });
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  // Top-level const/let live in the context's script scope, not on its global
  // object, so everything is reached by evaluating an expression.
  return (expression) => vm.runInContext(expression, context);
}

function readManifest() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
}

module.exports = { loadScripts, readManifest };
