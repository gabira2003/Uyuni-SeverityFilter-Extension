// Uyuni Severity Filter — show only Critical & Important patch rows

const ROW_FALLBACK = 'tr, [role="row"]';

/** Tokens from class errata-<name> (without prefix). */
const HIGH = new Set(['critical', 'important']);
const LOW = new Set([
  'moderate',
  'low',
  'informational',
  'unknown',
  'none',
  'minimal',
  'enhancement',
]);

let enabled = true;
let observer = null;
/** Latest stats for this tab (top frame only); popup reads via sendMessage — no shared storage races. */
let lastStats = null;

function errataTokensFromClass(classStr) {
  const c = (classStr || '').toLowerCase();
  const out = [];
  const re = /\berrata-([a-z0-9-]+)\b/g;
  let m;
  while ((m = re.exec(c))) out.push(m[1]);
  return out;
}

function addTitleHints(el, tokens) {
  const hint =
    (el.getAttribute('title') ||
      el.getAttribute('data-original-title') ||
      el.getAttribute('aria-label') ||
      '') + '';
  const h = hint.toLowerCase();
  if (/\bcritical\b/.test(h)) tokens.add('critical');
  if (/\bimportant\b/.test(h)) tokens.add('important');
  if (/\bmoderate\b/.test(h)) tokens.add('moderate');
  if (/\blow\b/.test(h) || /severity[^a-z]*low/.test(h)) tokens.add('low');
  if (/\binformational\b/.test(h)) tokens.add('informational');
  if (/\bunknown\b/.test(h)) tokens.add('unknown');
}

/** Uyuni / Patternfly / alternate templates (class attribute only). */
function addSeverityFromClassString(classStr, tokens) {
  const c = (classStr || '').toLowerCase();
  if (!c) return;
  const rules = [
    [/\berrata-critical\b|\bseverity[_-]?critical\b|\bpatch[_-]severity[_-]?critical\b|\bcritical[_-]?severity\b/i, 'critical'],
    [/\berrata-important\b|\bseverity[_-]?(important|high)\b|\bpatch[_-]severity[_-]?(important|high)\b|\bimportant[_-]?severity\b/i, 'important'],
    [/\berrata-moderate\b|\bseverity[_-]?(moderate|medium)\b|\bpatch[_-]severity[_-]?(moderate|medium)\b/i, 'moderate'],
    [/\berrata-low\b|\bseverity[_-]?(low|minimal)\b|\bpatch[_-]severity[_-]?(low|minimal)\b/i, 'low'],
    [/\berrata-informational\b|\bseverity[_-]?info(rmational)?\b/i, 'informational'],
    [/\berrata-unknown\b|\bseverity[_-]?unknown\b/i, 'unknown'],
  ];
  for (const [re, t] of rules) {
    if (re.test(c)) tokens.add(t);
  }
  errataTokensFromClass(classStr).forEach((t) => {
    if (HIGH.has(t) || LOW.has(t) || t === 'informational' || t === 'unknown') tokens.add(t);
  });
}

function addDataSeverityFromElement(el, tokens) {
  if (!el || !el.getAttribute) return;
  const attrs = [
    'data-severity',
    'data-errata-severity',
    'data-patch-severity',
    'data-priority',
    'data-advisory-severity',
  ];
  for (const a of attrs) {
    const v = (el.getAttribute(a) || '').toLowerCase().trim();
    if (!v) continue;
    if (/\bcritical\b|\bcrit\b/.test(v)) tokens.add('critical');
    if (/\bimportant\b|\bhigh\b/.test(v)) tokens.add('important');
    if (/\bmoderate\b|\bmedium\b/.test(v)) tokens.add('moderate');
    if (/\blow\b|\bminimal\b/.test(v)) tokens.add('low');
    if (/\binformational\b|\binfo\b/.test(v)) tokens.add('informational');
    if (/\bunknown\b/.test(v)) tokens.add('unknown');
  }
}

/** “Type” column: first cells only (avoid synopsis text). */
/**
 * Uyuni sometimes omits errata-* on <i class="fa fa-shield fa-1-1-5x">; severity is only CSS color.
 * Measured on Uyuni 2023.10 default theme (see rgb values below).
 */
function parseRgbCss(colorStr) {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(colorStr || '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function rgbDist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const SHIELD_COLOR_REFS = [
  { token: 'critical', rgb: [220, 53, 69] },
  { token: 'important', rgb: [248, 116, 41] },
  { token: 'moderate', rgb: [255, 193, 7] },
  { token: 'low', rgb: [167, 169, 172] },
  { token: 'low', rgb: [95, 95, 95] },
];

function inferTokenFromComputedShieldColor(el) {
  const rgb = parseRgbCss(getComputedStyle(el).color);
  if (!rgb) return null;
  let best = null;
  let bestD = 88;
  for (const { token, rgb: ref } of SHIELD_COLOR_REFS) {
    const d = rgbDist(rgb, ref);
    if (d < bestD) {
      bestD = d;
      best = token;
    }
  }
  return best;
}

/** Shields without errata-* in early columns — infer from getComputedStyle color. */
function addShieldColorTokens(row, tokens) {
  const tds = row.querySelectorAll(':scope > td');
  const lim = Math.min(4, tds.length);
  for (let i = 0; i < lim; i++) {
    tds[i].querySelectorAll('i.fa-shield, i[class*="fa-shield"]').forEach((el) => {
      const c = (el.getAttribute('class') || '').toLowerCase();
      if (/\berrata-(critical|important|moderate|low)\b/.test(c)) return;
      const t = inferTokenFromComputedShieldColor(el);
      if (t) tokens.add(t);
    });
  }
}

function scanTypeColumns(row, tokens) {
  const tds = row.querySelectorAll(':scope > td');
  const n = Math.min(4, tds.length);
  for (let i = 0; i < n; i++) {
    const td = tds[i];
    addSeverityFromClassString(td.getAttribute('class') || '', tokens);
    addDataSeverityFromElement(td, tokens);
    addTitleHints(td, tokens);

    td.querySelectorAll('i, span, svg, div, img, use').forEach((el) => {
      addSeverityFromClassString(el.getAttribute('class') || '', tokens);
      addDataSeverityFromElement(el, tokens);
      addTitleHints(el, tokens);
      const href = (el.getAttribute('href') || el.getAttribute('xlink:href') || '') + '';
      const h = href.toLowerCase();
      if (h.includes('critical')) tokens.add('critical');
      if (h.includes('important') || h.includes('high')) tokens.add('important');
      if (h.includes('moderate') || h.includes('medium')) tokens.add('moderate');
      if (/\blow\b/.test(h) || h.includes('minimal')) tokens.add('low');
    });
  }
}

function collectSeverityTokens(row) {
  const tokens = new Set();

  row
    .querySelectorAll(
      '[class*="errata-critical"], [class*="errata-important"],' +
        '[class*="errata-moderate"], [class*="errata-low"],' +
        '[class*="errata-informational"], [class*="errata-unknown"]'
    )
    .forEach((el) => {
      errataTokensFromClass(el.getAttribute('class') || '').forEach((t) =>
        tokens.add(t)
      );
      addTitleHints(el, tokens);
    });

  row.querySelectorAll('i[class], svg[class], span[class], div[class], td[class]').forEach((el) => {
    const c = el.getAttribute('class') || '';
    if (!c) return;
    const cl = c.toLowerCase();
    const looksLikeShield =
      cl.includes('errata-') ||
      (cl.includes('fa') && (cl.includes('shield') || cl.includes('fa-shield'))) ||
      cl.includes('pficon') ||
      cl.includes('glyphicon');
    if (!looksLikeShield) return;
    errataTokensFromClass(c).forEach((t) => tokens.add(t));
    addSeverityFromClassString(c, tokens);
    addTitleHints(el, tokens);
  });

  scanTypeColumns(row, tokens);

  const tds = row.querySelectorAll(':scope > td');
  const lim = Math.min(4, tds.length);
  for (let i = 0; i < lim; i++) {
    tds[i].querySelectorAll('[class]').forEach((el) => {
      addSeverityFromClassString(el.getAttribute('class') || '', tokens);
    });
  }

  addDataSeverityFromElement(row, tokens);
  addTitleHints(row, tokens);

  addShieldColorTokens(row, tokens);

  return tokens;
}

function rowHasSeverityMarkers(row) {
  return collectSeverityTokens(row).size > 0;
}

function rowPassesFilter(row) {
  const tok = collectSeverityTokens(row);
  if (!tok.size) return false;

  const hasHigh = [...tok].some((t) => HIGH.has(t));
  const hasLow = [...tok].some((t) => LOW.has(t));
  if (!hasHigh) return false;
  if (hasLow) return false;
  return true;
}

/** Table that actually holds the patch list (most rows with errata icons). */
function findPatchTable() {
  let best = null;
  let bestScore = 0;
  document.querySelectorAll('table.table, table').forEach((table) => {
    const n = table.querySelectorAll(
      'tbody tr [class*="errata-critical"], tbody tr [class*="errata-important"],' +
        'tbody tr [class*="errata-moderate"], tbody tr [class*="errata-low"]'
    ).length;
    if (n > bestScore) {
      bestScore = n;
      best = table;
    }
  });
  return bestScore > 0 ? best : null;
}

/** Same rows Uyuni counts in “1 – N of N” — data rows only, no thead. */
function getPatchTableBodyRows() {
  const table = findPatchTable();
  if (!table) return null;
  const out = [];
  for (let i = 0; i < table.tBodies.length; i++) {
    const tb = table.tBodies[i];
    for (let j = 0; j < tb.rows.length; j++) out.push(tb.rows[j]);
  }
  return out.length ? out : null;
}

function setRowHidden(row, hide) {
  if (hide) {
    row.style.setProperty('display', 'none', 'important');
    row.style.setProperty('visibility', 'collapse', 'important');
    row.setAttribute('data-uf', '1');
  } else {
    row.style.removeProperty('display');
    row.style.removeProperty('visibility');
    row.removeAttribute('data-uf');
  }
}

function applyFilter() {
  const patchRows = getPatchTableBodyRows();
  const rows =
    patchRows ?? [...document.querySelectorAll(ROW_FALLBACK)];

  rows.forEach((row) => {
    if (!rowHasSeverityMarkers(row)) return;
    const show = !enabled || rowPassesFilter(row);
    setRowHidden(row, !show);
  });
  updateStats();
}

function updateStats() {
  if (window !== window.top) return;

  const patchRows = getPatchTableBodyRows();
  const foundClasses = new Set();

  let shown = 0;
  let hidden = 0;
  let unparsed = 0;
  let totalPatchRows = 0;

  const countRows =
    patchRows ?? [...document.querySelectorAll(ROW_FALLBACK)];

  totalPatchRows = countRows.length;
  countRows.forEach((row) => {
    const tok = collectSeverityTokens(row);
    if (!tok.size) {
      unparsed++;
      return;
    }
    tok.forEach((t) => foundClasses.add(`errata-${t}`));
    if (!enabled || rowPassesFilter(row)) shown++;
    else hidden++;
  });

  const inlineHide = document.querySelectorAll(
    'tr[data-uf="1"], [role="row"][data-uf="1"]'
  ).length;
  const hiddenRows = document.querySelectorAll('[data-uf="1"]');
  const computedHide = [...hiddenRows].filter(
    (r) =>
      getComputedStyle(r).display === 'none' ||
      getComputedStyle(r).visibility === 'collapse'
  ).length;

  const firstLow = document.querySelector(
    '[class*="errata-moderate"], [class*="errata-low"]'
  );
  let chain = 'not found';
  if (firstLow) {
    let el = firstLow;
    const parts = [];
    while (el && parts.length < 6) {
      const cn = el.className
        ? String(el.className).trim().replace(/\s+/g, '.')
        : '';
      parts.push(`${el.tagName}${cn ? '.' + cn : ''}`);
      el = el.parentElement;
    }
    chain = parts.join(' > ');
  }

  const payload = {
    shown,
    hidden,
    totalRows: totalPatchRows,
    unparsed,
    foundClasses: [...foundClasses].join(', ') || 'NONE',
    chain,
    inlineHide,
    computedHide,
  };

  try {
    if (window === window.top) lastStats = payload;
  } catch (e) {
    if (observer) observer.disconnect();
  }
}

function startObserver() {
  if (observer) observer.disconnect();
  observer = new MutationObserver((mutations) => {
    if (mutations.some((m) => m.addedNodes.length > 0 || m.type === 'attributes')) {
      applyFilter();
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'class',
      'title',
      'aria-label',
      'data-severity',
      'data-patch-severity',
      'data-errata-severity',
    ],
  });
}

chrome.storage.local.get(['enabled'], (data) => {
  if (chrome.runtime.lastError) return;
  enabled = data.enabled !== false;
  applyFilter();
  startObserver();
  setInterval(() => {
    try {
      applyFilter();
    } catch (e) {}
  }, 1200);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'toggle') {
    enabled = msg.enabled;
    applyFilter();
    return false;
  }
  if (msg.action === 'getStats') {
    if (window !== window.top) return false;
    sendResponse(lastStats);
    return true;
  }
  return false;
});
