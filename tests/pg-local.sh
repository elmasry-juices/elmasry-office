#!/bin/sh
# Run the suite against real Postgres semantics without any account or server.
# PGlite is the Postgres engine compiled to WebAssembly. A preload hook swaps
# require('pg') for a tiny Pool shim on top of it, so db.js is untouched.
set -e
cd "$(dirname "$0")/.."
[ -d node_modules/@electric-sql/pglite ] || npm install --no-audit --no-fund @electric-sql/pglite
T=$(mktemp -d)
cat > "$T/shim.js" <<JS
const { PGlite } = require('$(pwd)/node_modules/@electric-sql/pglite');
const inner = new PGlite();
class Pool {
  async query(text, params) { const r = await inner.query(text, params || []); return { rows: r.rows, rowCount: r.affectedRows }; }
  async connect() { const s = this; return { query: (t, p) => s.query(t, p), release() {} }; }
  async end() { await inner.close(); }
}
module.exports = { Pool };
JS
cat > "$T/preload.js" <<JS
const Module = require('module');
const orig = Module._load;
const shim = require('$T/shim.js');
Module._load = function (request) {
  if (request === 'pg') return shim;
  return orig.apply(this, arguments);
};
JS
DATABASE_URL="postgres://pglite/local" OWNER_PASSWORD="local-test-owner-pass" PORT=3199 \
  NODE_OPTIONS="--require $T/preload.js" node tests/suite.js
