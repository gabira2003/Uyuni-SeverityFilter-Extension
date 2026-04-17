const toggle = document.getElementById('toggle');
const shownEl = document.getElementById('shown');
const hiddenEl = document.getElementById('hidden');
const totalEl = document.getElementById('total');
const unparsedEl = document.getElementById('unparsed');
const classesEl = document.getElementById('classes');
const chainEl = document.getElementById('chain');
const inlineHideEl = document.getElementById('inlineHide');
const computedHideEl = document.getElementById('computedHide');

function showDashes() {
  shownEl.textContent = '—';
  hiddenEl.textContent = '—';
  totalEl.textContent = '—';
  unparsedEl.textContent = '—';
  classesEl.textContent = 'NONE';
  chainEl.textContent = '—';
  inlineHideEl.textContent = '—';
  computedHideEl.textContent = '—';
  inlineHideEl.className = '';
  computedHideEl.className = '';
}

function fillFromStats(s) {
  shownEl.textContent = s.shown ?? '—';
  hiddenEl.textContent = s.hidden ?? '—';
  totalEl.textContent = s.totalRows ?? '—';
  const unp = s.unparsed;
  unparsedEl.textContent = typeof unp === 'number' ? unp : '—';
  classesEl.textContent = s.foundClasses || 'NONE';
  chainEl.textContent = s.chain || '—';

  const ih = s.inlineHide;
  const ch = s.computedHide;
  const ihOk = typeof ih === 'number';
  const chOk = typeof ch === 'number';
  inlineHideEl.textContent = ihOk ? ih : '—';
  computedHideEl.textContent = chOk ? ch : '—';

  const hidden = s.hidden ?? 0;
  inlineHideEl.className = ihOk ? (ih === hidden ? 'ok' : 'bad') : '';
  computedHideEl.className = chOk ? (ch === hidden ? 'ok' : 'bad') : '';
}

function refresh() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    chrome.storage.local.get(['enabled'], (data) => {
      if (chrome.runtime.lastError) {
        showDashes();
        return;
      }
      toggle.checked = data.enabled !== false;

      if (!tab?.id) {
        showDashes();
        return;
      }

      chrome.tabs.sendMessage(tab.id, { action: 'getStats' }, (r) => {
        if (chrome.runtime.lastError || !r) {
          showDashes();
          return;
        }
        fillFromStats(r);
      });
    });
  });
}

refresh();
setInterval(refresh, 1000);

toggle.addEventListener('change', () => {
  const enabled = toggle.checked;
  chrome.storage.local.set({ enabled });
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab?.id) return;
    chrome.tabs.sendMessage(tab.id, { action: 'toggle', enabled }, () => {
      void chrome.runtime.lastError;
    });
  });
});
