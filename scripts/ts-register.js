/**
 * Minimaler TypeScript-Lader NUR für die Unit-Tests (node scripts/run-tests.js).
 * Nutzt das bereits vorhandene Paket "typescript" – KEINE neue Abhängigkeit.
 * Wird nicht in die App eingebaut.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2));
  return origResolve.call(this, request, parent, ...rest);
};
const exts = ['.ts', '.tsx'];
for (const ext of exts) {
  require.extensions[ext] = function (module, filename) {
    const src = fs.readFileSync(filename, 'utf8');
    const out = ts.transpileModule(src, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    module._compile(out.outputText, filename);
  };
}
// .ts-Dateien ohne Endung finden
const origFind = Module._findPath;
Module._findPath = function (request, paths, isMain) {
  const r = origFind.call(this, request, paths, isMain);
  if (r) return r;
  for (const ext of exts) {
    const f = origFind.call(this, request + ext, paths, isMain);
    if (f) return f;
  }
  return false;
};
