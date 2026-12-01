// blocked.js — Vigil blocked page

const S = VigilSchedule;
const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(window.location.search);
const site = params.get('site') || 'reddit';
const allowedParam = params.get('allowed') || '';
const allowedDomains = allowedParam ? allowedParam.split(',') : [];

const HEADLINES = {
  reddit:  'Not <span class="grad-text">now.</span><br/>Back to work.',
  youtube: 'Be <span class="grad-text">present.</span><br/>Not entertained.',
  focus:   'Stay <span class="grad-text">locked in.</span><br/>You chose this.',
};

let status = null;

// ── Static copy ─────────────────────────────────────────────
if (site === 'focus') {
  $('site-label').textContent = 'Focus Lock';
  $('site-glyph').textContent = '◎';
  $('site-glyph').style.background = 'var(--orange)';
  $('reason-text').textContent = allowedDomains.length
    ? `Only ${allowedDomains.join(', ')} ${allowedDomains.length > 1 ? 'are' : 'is'} allowed during this session. See it through.`
    : 'A focus session is running. Only your chosen sites are open.';
  $('cd-label-1').textContent = 'Session ends';
  // Focus sessions are self-imposed; end them from the popup instead.
  $('btn-override').style.display = 'none';
  $('override-hint').style.display = 'none';
} else {
  const meta = VIGIL_SITES[site] || VIGIL_SITES.reddit;
  $('site-label').textContent = meta.label;
  $('site-glyph').textContent = meta.glyph;
  $('site-glyph').style.background = meta.color;
}
$('headline').innerHTML = HEADLINES[site] || HEADLINES.reddit;

// ── Live status ─────────────────────────────────────────────
function loadStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (res) => {
    if (!res) return;
    status = res;

    if (site !== 'focus') {
      const info = res[site];
      if (!info) return;
      const meta = VIGIL_SITES[site];
      $('reason-text').textContent =
        `${meta.label} is locked ${lockPhrase(res.schedule[site])}. Those hours belong to your work, not the algorithm.`;

      if (info.override) {
        $('btn-override').style.display = 'none';
        $('override-hint').style.display = 'none';
        $('unlock-bar').style.display = 'flex';
      }

      // Schedule no longer blocks (e.g. the hour passed, or override granted): go back.
      if (!info.blocked) {
        location.href = site === 'youtube' ? 'https://www.youtube.com' : 'https://www.reddit.com';
      }
    }
    tick();
  });
}

function lockPhrase(rule) {
  const days = S.formatDays(rule.days);
  const dayWords = days === 'Every day' ? 'every day' : days === 'Weekdays' ? 'on weekdays' : `on ${days}`;
  return `${dayWords} from ${S.formatTime(rule.start)} to ${S.formatTime(rule.end)}`;
}

// ── Clock + countdown ───────────────────────────────────────
function tick() {
  const now = new Date();
  $('clock').textContent = `${S.DAY_SHORT[now.getDay()]} · ${S.formatTime(S.minutesOf(now))}`;

  if (site === 'focus') {
    chrome.storage.local.get('vigil_focus', ({ vigil_focus: focus }) => {
      if (!focus || !focus.active || Date.now() > focus.endTime) return restoreFocusTab();
      $('unlock-at').textContent = capitalize(S.formatWhen(new Date(focus.endTime)));
      $('unlock-time').textContent = S.formatDuration(focus.endTime - Date.now());
    });
    return;
  }

  const info = status?.[site];
  if (!info) return;

  if (info.override && info.overrideExpiry) {
    $('unlock-countdown').textContent = S.formatDuration(info.overrideExpiry - Date.now());
  }
  if (info.nextChange) {
    $('unlock-at').textContent = capitalize(S.formatWhen(new Date(info.nextChange)));
    const left = info.nextChange - Date.now();
    $('unlock-time').textContent = S.formatDuration(left);
    if (left <= 0) loadStatus();
  } else {
    $('unlock-at').textContent = 'Not scheduled';
    $('unlock-time').textContent = '—';
  }
}

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function restoreFocusTab() {
  chrome.tabs.getCurrent((tab) => {
    if (!tab) return;
    chrome.storage.local.get('vigil_tab_origins', ({ vigil_tab_origins: origins = {} }) => {
      const original = origins[String(tab.id)];
      chrome.tabs.update(tab.id, { url: (original && original.startsWith('http')) ? original : 'chrome://newtab' });
    });
  });
}

$('btn-override').addEventListener('click', () => {
  location.href = chrome.runtime.getURL(`override.html?site=${site}`);
});

loadStatus();
setInterval(tick, 1000);
setInterval(loadStatus, 30000);
