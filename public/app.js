let indexData = null;
let flat = []; // module + table + field entries
let state = { module: null, table: null, field: null };
const tableCache = new Map();

let renderedItems = [];
let activeIndex = -1;
let searchActive = false; // true once the search box has been engaged with, at the top level

const searchInput = document.getElementById('searchInput');
const breadcrumbEl = document.getElementById('breadcrumb');
const contentEl = document.getElementById('content');
const statsEl = document.getElementById('stats');

init();

async function init() {
  const res = await fetch('index.json');
  indexData = await res.json();
  buildFlatIndex();
  renderStats();
  bindEvents();
  await restoreFromHash();
  render();
  window.addEventListener('hashchange', onHashChange);
}

function buildFlatIndex() {
  flat = [];
  for (const mod of Object.keys(indexData.modules)) {
    flat.push({ type: 'module', module: mod, name: mod, nameUpper: mod.toUpperCase() });
    const tables = indexData.modules[mod].tables;
    for (const tableKey of Object.keys(tables)) {
      flat.push({ type: 'table', module: mod, table: tableKey, name: tableKey, nameUpper: tableKey.toUpperCase() });
      for (const field of tables[tableKey].fields) {
        flat.push({ type: 'field', module: mod, table: tableKey, field, name: field, nameUpper: field.toUpperCase() });
      }
    }
  }
}

function renderStats() {
  const moduleCount = Object.keys(indexData.modules).length;
  const tableCount = flat.filter(e => e.type === 'table').length;
  const fieldCount = flat.filter(e => e.type === 'field').length;
  const stats = [
    { label: 'Modules', value: moduleCount },
    { label: 'Tables', value: tableCount },
    { label: 'Fields', value: fieldCount },
  ];
  statsEl.innerHTML = '';
  for (const s of stats) {
    const card = document.createElement('div');
    card.className = 'stat-card';
    const val = document.createElement('div');
    val.className = 'stat-value';
    val.textContent = s.value.toLocaleString();
    const lbl = document.createElement('div');
    lbl.className = 'stat-label';
    lbl.textContent = s.label;
    card.append(val, lbl);
    statsEl.appendChild(card);
  }
}

function renderModuleBrowser(container) {
  const wrap = document.createElement('div');
  wrap.className = 'module-browser';

  const header = document.createElement('div');
  header.className = 'module-browser-header';
  const title = document.createElement('h3');
  title.className = 'module-browser-title';
  title.textContent = 'Browse modules';
  const badge = document.createElement('span');
  badge.className = 'module-count-badge';
  const totalModules = Object.keys(indexData.modules).length;
  badge.textContent = `${totalModules} total`;
  header.append(title, badge);
  wrap.appendChild(header);

  const recentModules = new Set(loadRecent().map(r => r.module));
  const modules = Object.keys(indexData.modules).sort();
  const groups = {};
  for (const m of modules) {
    const letter = m[0].toUpperCase();
    (groups[letter] = groups[letter] || []).push(m);
  }

  for (const letter of Object.keys(groups).sort()) {
    const letterLabel = document.createElement('div');
    letterLabel.className = 'module-letter';
    letterLabel.textContent = letter;
    wrap.appendChild(letterLabel);

    const grid = document.createElement('div');
    grid.className = 'module-grid';
    for (const m of groups[letter]) {
      const card = document.createElement('div');
      card.className = 'module-card';
      if (recentModules.has(m)) card.classList.add('recent');

      const code = document.createElement('div');
      code.className = 'module-card-code';
      code.textContent = m;

      const tblCount = Object.keys(indexData.modules[m].tables).length;
      const count = document.createElement('div');
      count.className = 'module-card-count';
      count.textContent = `${tblCount} tbl${tblCount === 1 ? '' : 's'}`;

      card.append(code, count);
      card.addEventListener('click', () => activateItem({ type: 'module', module: m }));
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  }

  container.appendChild(wrap);
}

function updateSearchPlaceholder() {
  if (state.table) searchInput.placeholder = `Search fields in ${state.table}...`;
  else if (state.module) searchInput.placeholder = `Search tables in ${state.module}...`;
  else searchInput.placeholder = 'Search modules...';
}

function bindEvents() {
  let debounceTimer = null;
  searchInput.addEventListener('focus', () => {
    searchActive = true;
    renderContent();
  });
  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(renderContent, 150);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (renderedItems.length) setActive((activeIndex + 1) % renderedItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (renderedItems.length) setActive((activeIndex - 1 + renderedItems.length) % renderedItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && renderedItems[activeIndex]) {
        activateItem(renderedItems[activeIndex].item);
      } else if (renderedItems.length === 1) {
        activateItem(renderedItems[0].item);
      }
    } else if (e.key === 'Backspace' && searchInput.value === '') {
      popLevel();
    } else if (e.key === 'Escape') {
      if (searchInput.value === '') {
        searchActive = false;
        searchInput.blur();
      }
      searchInput.value = '';
      renderContent();
    }
  });
}

function popLevel() {
  if (state.field) state.field = null;
  else if (state.table) state.table = null;
  else if (state.module) state.module = null;
  updateHash();
  render();
}

function goToLevel(level) {
  if (level === 'home') { state.module = null; state.table = null; state.field = null; searchActive = false; }
  if (level === 'module') { state.table = null; state.field = null; }
  if (level === 'table') { state.field = null; }
  searchInput.value = '';
  updateHash();
  render();
}

function rank(item, q) {
  if (item.nameUpper === q) return 0;
  if (item.nameUpper.startsWith(q)) return 1;
  return 2;
}

const TYPE_BADGE = { module: 'MOD', table: 'TBL', field: 'FLD' };

function highlightMatch(text, q) {
  const frag = document.createDocumentFragment();
  if (!q) {
    frag.appendChild(document.createTextNode(text));
    return frag;
  }
  const idx = text.toUpperCase().indexOf(q);
  if (idx === -1) {
    frag.appendChild(document.createTextNode(text));
    return frag;
  }
  frag.appendChild(document.createTextNode(text.slice(0, idx)));
  const mark = document.createElement('mark');
  mark.textContent = text.slice(idx, idx + q.length);
  frag.appendChild(mark);
  frag.appendChild(document.createTextNode(text.slice(idx + q.length)));
  return frag;
}

function buildItemRow(item, q) {
  const row = document.createElement('div');
  row.className = `item item-${item.type}`;
  row.setAttribute('role', 'option');

  const badge = document.createElement('span');
  badge.className = `badge badge-${item.type}`;
  badge.textContent = TYPE_BADGE[item.type];
  row.appendChild(badge);

  const nameSpan = document.createElement('span');
  nameSpan.className = 'item-name';
  nameSpan.appendChild(highlightMatch(item.name, q));
  row.appendChild(nameSpan);

  if (item.type === 'field') {
    const suffix = document.createElement('span');
    suffix.className = 'item-suffix';
    suffix.textContent = item.table;
    row.appendChild(suffix);
  }

  row.addEventListener('click', () => activateItem(item));
  return row;
}

function setActive(index) {
  if (renderedItems[activeIndex]) renderedItems[activeIndex].el.classList.remove('active-row');
  activeIndex = index;
  if (renderedItems[activeIndex]) {
    const el = renderedItems[activeIndex].el;
    el.classList.add('active-row');
    el.scrollIntoView({ block: 'nearest' });
  }
}

async function activateItem(item) {
  searchInput.value = '';

  if (item.type === 'module') {
    state.module = item.module;
    state.table = null;
    state.field = null;
    updateHash();
    render();
    return;
  }

  await ensureTableLoaded(item.module, item.table);
  state.module = item.module;
  state.table = item.table;
  state.field = item.type === 'field' ? item.field : null;
  updateHash();
  render();
}

async function ensureTableLoaded(module, table) {
  const key = `${module}/${table}`;
  if (tableCache.has(key)) return tableCache.get(key);

  const url = `/data/${encodeURIComponent(module)}/${encodeURIComponent(table)}.xml`;
  const res = await fetch(url);
  const text = await res.text();
  const doc = new DOMParser().parseFromString(text, 'application/xml');

  const overviewEl = doc.querySelector('overview ovdesc');
  const overview = overviewEl ? cleanText(overviewEl.textContent) : '';

  const fieldDesc = new Map();
  doc.querySelectorAll('menu > t').forEach(t => {
    const fieldEl = t.querySelector('field');
    if (!fieldEl) return;
    const descEl = t.querySelector('desc');
    const desc = descEl ? cleanText(descEl.textContent) : 'No description available.';
    fieldDesc.set(fieldEl.textContent.trim(), desc);
  });

  const data = { overview, fieldDesc, rawXml: text };
  tableCache.set(key, data);
  return data;
}

function cleanText(raw) {
  return raw.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlToHtml(raw) {
  return escapeHtml(raw).replace(/&lt;[\s\S]*?&gt;/g, m => `<span class="xml-tag">${m}</span>`);
}

const RECENT_KEY = 't24-help-recent';
const RECENT_MAX = 8;

function loadRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; }
  catch { return []; }
}

function saveRecent(entry) {
  let list = loadRecent().filter(e => !(e.module === entry.module && e.table === entry.table));
  list.unshift(entry);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
}

function recordVisit() {
  if (!state.module || !state.table) return;
  saveRecent({ module: state.module, table: state.table, field: state.field || null });
}

function encodeState() {
  const parts = [];
  if (state.module) parts.push(encodeURIComponent(state.module));
  if (state.table) parts.push(encodeURIComponent(state.table));
  if (state.field) parts.push(encodeURIComponent(state.field));
  return parts.join('/');
}

function updateHash() {
  const h = encodeState();
  const newHash = h ? `#${h}` : '#';
  if (location.hash !== newHash) location.hash = newHash;
}

async function restoreFromHash() {
  const raw = location.hash.slice(1);
  if (!raw) {
    state = { module: null, table: null, field: null };
    return;
  }
  const [m, t, f] = decodeURIComponent(raw).split('/');

  state.module = (m && indexData.modules[m]) ? m : null;
  state.table = (state.module && t && indexData.modules[state.module].tables[t]) ? t : null;
  state.field = (state.table && f) ? f : null;

  if (state.module && state.table) {
    await ensureTableLoaded(state.module, state.table);
  }
}

async function onHashChange() {
  await restoreFromHash();
  render();
}

function render() {
  renderBreadcrumb();
  updateSearchPlaceholder();
  renderContent();
}

function renderBreadcrumb() {
  breadcrumbEl.innerHTML = '';
  const parts = [];
  if (state.module) parts.push({ label: state.module, level: 'module' });
  if (state.table) parts.push({ label: state.table, level: 'table' });
  if (state.field) parts.push({ label: state.field, level: 'field' });

  const home = document.createElement('span');
  home.className = 'crumb crumb-home';
  home.textContent = 'Home';
  home.addEventListener('click', () => goToLevel('home'));
  breadcrumbEl.appendChild(home);

  parts.forEach((p) => {
    const sep = document.createElement('span');
    sep.className = 'crumb-sep';
    sep.textContent = ' › ';
    breadcrumbEl.appendChild(sep);

    const span = document.createElement('span');
    span.className = `crumb crumb-${p.level}`;
    span.textContent = p.label;
    span.addEventListener('click', () => goToLevel(p.level));
    breadcrumbEl.appendChild(span);
  });
}

function renderContent() {
  const q = searchInput.value.trim().toUpperCase();

  if (state.table) {
    renderTableDetail(q);
    return;
  }

  contentEl.innerHTML = '';
  renderedItems = [];
  activeIndex = -1;

  if (state.module) {
    appendResultsList(contentEl, flat.filter(e => e.type === 'table' && e.module === state.module), q);
    return;
  }

  if (searchActive || q) {
    appendResultsList(contentEl, flat.filter(e => e.type === 'module'), q);
    return;
  }
  appendHomeExtras(contentEl);
}

function appendResultsList(container, pool, q) {
  const filtered = q ? pool.filter(e => e.nameUpper.includes(q)) : pool;
  const groups = { module: [], table: [], field: [] };
  for (const e of filtered) groups[e.type].push(e);

  for (const k of Object.keys(groups)) {
    groups[k].sort(q ? (a, b) => rank(a, q) - rank(b, q) : (a, b) => a.name.localeCompare(b.name));
  }

  const MAX_PER_GROUP = 40;
  const labels = { module: 'MODULES', table: 'TABLES', field: 'FIELDS' };
  let any = false;

  for (const type of ['module', 'table', 'field']) {
    const items = groups[type];
    if (!items.length) continue;
    any = true;

    const label = document.createElement('div');
    label.className = `group-label group-${type}`;
    label.textContent = items.length > MAX_PER_GROUP
      ? `${labels[type]} (showing ${MAX_PER_GROUP} of ${items.length} — keep typing to narrow)`
      : `${labels[type]} (${items.length})`;
    container.appendChild(label);

    for (const item of items.slice(0, MAX_PER_GROUP)) {
      const row = buildItemRow(item, q);
      container.appendChild(row);
      renderedItems.push({ item, el: row });
    }
  }

  if (!any) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No matches';
    container.appendChild(empty);
  } else {
    setActive(0);
  }
}

function renderTableDetail(q) {
  const key = `${state.module}/${state.table}`;
  const data = tableCache.get(key);

  contentEl.innerHTML = '';
  renderedItems = [];
  activeIndex = -1;

  if (!data) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Loading...';
    contentEl.appendChild(hint);
    return;
  }

  recordVisit();

  const h2 = document.createElement('h2');
  h2.className = 'table-heading';
  h2.textContent = state.table;
  contentEl.appendChild(h2);

  if (data.overview) {
    const pre = document.createElement('pre');
    pre.className = 'overview';
    pre.textContent = data.overview;
    contentEl.appendChild(pre);
  }

  if (state.field) {
    const desc = data.fieldDesc.get(state.field) || 'No description available.';
    const panel = document.createElement('div');
    panel.className = 'field-panel';
    const h3f = document.createElement('h3');
    h3f.className = 'field-heading';
    h3f.textContent = state.field;
    const pre = document.createElement('pre');
    pre.className = 'desc';
    pre.textContent = desc;
    panel.append(h3f, pre);
    contentEl.appendChild(panel);
  }

  const allNames = [...data.fieldDesc.keys()];
  const visibleNames = q ? allNames.filter(n => n.toUpperCase().includes(q)) : allNames;

  const h3 = document.createElement('h3');
  h3.className = 'section-label';
  h3.textContent = q ? `Fields (${visibleNames.length} of ${allNames.length})` : `Fields (${allNames.length})`;
  contentEl.appendChild(h3);

  const ul = document.createElement('ul');
  ul.className = 'field-list';
  for (const name of visibleNames) {
    const item = { type: 'field', module: state.module, table: state.table, field: name };
    const li = document.createElement('li');
    li.appendChild(highlightMatch(name, q));
    if (name === state.field) li.classList.add('active');
    li.addEventListener('click', () => activateItem(item));
    ul.appendChild(li);
    renderedItems.push({ item, el: li });
  }
  contentEl.appendChild(ul);
  if (q && renderedItems.length) setActive(0);

  const xmlBlock = document.createElement('details');
  xmlBlock.className = 'xml-source';
  const summary = document.createElement('summary');
  summary.textContent = 'View raw XML';
  const pre = document.createElement('pre');
  pre.className = 'xml-pre';
  pre.innerHTML = xmlToHtml(data.rawXml);
  xmlBlock.append(summary, pre);
  contentEl.appendChild(xmlBlock);
}

function appendHomeExtras(container) {
  const recents = loadRecent().filter(r => indexData.modules[r.module]?.tables[r.table]);
  if (recents.length) {
    const h3 = document.createElement('h3');
    h3.className = 'section-label';
    h3.textContent = 'Recently viewed';
    container.appendChild(h3);

    const list = document.createElement('div');
    list.className = 'recent-list';
    recents.forEach(r => {
      const card = document.createElement('div');
      card.className = 'recent-card';
      const title = document.createElement('div');
      title.className = 'recent-title';
      title.textContent = r.table;
      card.appendChild(title);
      if (r.field) {
        const sub = document.createElement('div');
        sub.className = 'recent-sub';
        sub.textContent = r.field;
        card.appendChild(sub);
      }
      card.addEventListener('click', () => activateItem({
        type: r.field ? 'field' : 'table',
        module: r.module,
        table: r.table,
        field: r.field,
      }));
      list.appendChild(card);
    });
    container.appendChild(list);
  }

  renderModuleBrowser(container);
}
