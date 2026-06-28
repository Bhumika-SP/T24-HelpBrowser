const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'HelpText', 'HelpText');
const OUT_FILE = path.join(__dirname, 'public', 'index.json');

const TABLE_RE = /<table>([^<]*)<\/table>/;
const FIELD_RE = /<field>([^<]*)<\/field>/g;

function parseFile(filePath) {
  const xml = fs.readFileSync(filePath, 'utf8');
  const tableMatch = TABLE_RE.exec(xml);
  const table = tableMatch ? tableMatch[1].trim() : null;

  const fields = [];
  FIELD_RE.lastIndex = 0;
  let m;
  while ((m = FIELD_RE.exec(xml)) !== null) {
    fields.push(m[1].trim());
  }
  return { table, fields };
}

function buildIndex() {
  const modules = {};
  const entries = fs.readdirSync(DATA_DIR, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const moduleName = entry.name;
      const moduleDir = path.join(DATA_DIR, moduleName);
      const files = fs.readdirSync(moduleDir).filter(f => f.toLowerCase().endsWith('.xml'));
      if (!files.length) continue; // skip non-help folders (e.g. HelpImages screenshots)
      const tables = {};
      for (const file of files) {
        const stem = file.slice(0, -4);
        const { table, fields } = parseFile(path.join(moduleDir, file));
        tables[stem] = { table: table || stem, fields };
      }
      modules[moduleName] = { tables };
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.xml')) {
      const stem = entry.name.slice(0, -4);
      const { table, fields } = parseFile(path.join(DATA_DIR, entry.name));
      if (!modules.COMMON) modules.COMMON = { tables: {} };
      modules.COMMON.tables[stem] = { table: table || stem, fields };
    }
  }

  return { modules };
}

const index = buildIndex();
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(index));

const moduleCount = Object.keys(index.modules).length;
let tableCount = 0;
let fieldCount = 0;
for (const mod of Object.values(index.modules)) {
  const tables = Object.values(mod.tables);
  tableCount += tables.length;
  for (const t of tables) fieldCount += t.fields.length;
}
console.log(`Indexed ${moduleCount} modules, ${tableCount} tables, ${fieldCount} field entries -> ${OUT_FILE}`);
