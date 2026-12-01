// popup.js — Vigil popup (schedule status, schedule editor, Focus Lock)

const S = VigilSchedule;
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');

let lastStatus = null;

// ── Clock ──────────────────────────────────────────────────
function tick() {
  const now = new Date();
  $('clock').textContent = S.formatTime(S.minutesOf(now));
  $('clock-day').textContent = S.DAY_LONG[now.getDay()];
}
setInterval(tick, 1000);
tick();

// ── Status ─────────────────────────────────────────────────
function refreshStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (status) => {
    if (!status) return;
    lastStatus = status;
    renderHero(status);
    renderSites(status);
    syncFocusUI(status.focus);
    $('pending-note').style.display = status.pendingSchedule ? 'flex' : 'none';
  });
}

function renderHero(status) {
  const now = Date.now();
  const sites = Object.keys(VIGIL_SITES);
  const locked = sites.filter(s => status[s].blocked);

  if (status.focus?.active) {
    $('hero-title').innerHTML = 'Locked <span class="grad-text">in.</span>';
    $('hero-sub').textContent = `Focus session ends ${S.formatWhen(new Date(status.focus.endTime))}.`;
    return;
  }

  if (locked.length) {
    const names = locked.map(s => VIGIL_SITES[s].label).join(' & ');
    const ends = locked.map(s => status[s].nextChange).filter(Boolean);
    $('hero-title').innerHTML = `Focus <span class="grad-text">hours.</span>`;
    $('hero-sub').textContent = ends.length
      ? `${names} ${locked.length > 1 ? 'are' : 'is'} locked until ${S.formatWhen(new Date(Math.max(...ends)))}.`
      : `${names} ${locked.length > 1 ? 'are' : 'is'} locked.`;
    return;
  }

  const upcoming = sites.map(s => status[s].nextChange).filter(t => t && t > now);
  $('hero-title').innerHTML = `You're <span class="grad-text">free.</span>`;
  $('hero-sub').textContent = upcoming.length
    ? `Next lock starts ${S.formatWhen(new Date(Math.min(...upcoming)))}.`
    : 'No locks are scheduled.';
}

function renderSites(status) {
  const list = $('site-list');
  list.innerHTML = '';
  for (const [site, meta] of Object.entries(VIGIL_SITES)) {
    const info = status[site];
    const row = document.createElement('div');
    row.className = 'site';

    const glyph = document.createElement('div');
    glyph.className = 'site-glyph';
    glyph.style.background = meta.color;
    glyph.textContent = meta.glyph;

    const text = document.createElement('div');
    text.className = 'site-info';
    text.innerHTML = `<div class="site-name"></div><div class="site-desc"></div>`;
    text.children[0].textContent = meta.label;
    text.children[1].textContent = info.description;

    const right = document.createElement('div');
    right.className = 'site-right';
    const pill = document.createElement('span');
    const next = document.createElement('span');
    next.className = 'site-next';

    if (info.override) {
      pill.className = 'pill pill-override';
      pill.textContent = 'Unlocked';
      next.textContent = `${S.formatDuration(info.overrideExpiry - Date.now()).replace(/ \d+s$/, '')} left`;
    } else if (info.blocked) {
      pill.className = 'pill pill-locked';
      pill.textContent = 'Locked';
      if (info.nextChange) next.textContent = `Opens ${shortWhen(info.nextChange)}`;
    } else {
      pill.className = 'pill pill-open';
      pill.textContent = 'Open';
      if (info.nextChange) next.textContent = `Locks ${shortWhen(info.nextChange)}`;
    }
    right.append(pill, next);
    row.append(glyph, text, right);
    list.appendChild(row);
  }
}

function shortWhen(ts) {
  return S.formatWhen(new Date(ts)).replace(/^today at /, '').replace(/ at /, ' ');
}

// ── Focus Lock ─────────────────────────────────────────────
let focusInterval = null;
const RING_CIRC = 2 * Math.PI * 54;

function syncFocusUI(focus) {
  const badge = $('focus-status-badge');
  if (focus && focus.active) {
    $('focus-setup').style.display = 'none';
    $('focus-active').style.display = 'block';
    badge.textContent = 'ACTIVE';
    badge.classList.add('live');
    startCountdown(focus);
  } else {
    $('focus-setup').style.display = 'block';
    $('focus-active').style.display = 'none';
    badge.textContent = 'OFF';
    badge.classList.remove('live');
    if (focusInterval) { clearInterval(focusInterval); focusInterval = null; }
  }
}

function startCountdown(focus) {
  const chips = $('focus-allowed-chips');
  chips.innerHTML = '';
  (focus.allowedDomains || []).forEach(d => {
    const span = document.createElement('span');
    span.className = 'chip';
    span.textContent = d;
    chips.appendChild(span);
  });

  const total = focus.endTime - (focus.startTime || focus.endTime - 3600000);
  const draw = () => {
    const remaining = focus.endTime - Date.now();
    if (remaining <= 0) {
      clearInterval(focusInterval);
      $('focus-countdown').textContent = '0:00';
      refreshStatus();
      return;
    }
    const h = Math.floor(remaining / 3600000);
    const m = Math.floor((remaining % 3600000) / 60000);
    const s = Math.floor((remaining % 60000) / 1000);
    $('focus-countdown').textContent = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    const frac = Math.max(0, Math.min(1, remaining / total));
    $('ring-progress').style.strokeDasharray = RING_CIRC;
    $('ring-progress').style.strokeDashoffset = RING_CIRC * (1 - frac);
  };
  if (focusInterval) clearInterval(focusInterval);
  draw();
  focusInterval = setInterval(draw, 1000);
}

// URL inputs
function urlRows() { return $('url-list').querySelectorAll('.url-row'); }
function syncAddButton() { $('btn-add-site').disabled = urlRows().length >= 3; }

$('btn-add-site').addEventListener('click', () => {
  if (urlRows().length >= 3) return;
  const row = document.createElement('div');
  row.className = 'url-row';
  row.innerHTML = `
    <input class="field" type="text" placeholder="another-site.com" autocomplete="off" spellcheck="false"/>
    <button class="url-remove" title="Remove" aria-label="Remove site">✕</button>`;
  $('url-list').appendChild(row);
  row.querySelector('input').focus();
  syncAddButton();
});

$('url-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.url-remove');
  if (!btn) return;
  btn.closest('.url-row').remove();
  syncAddButton();
});

// Duration
let selectedMinutes = 60;
document.querySelectorAll('.dur-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.dur-preset').forEach(b => b.classList.remove('sel'));
    btn.classList.add('sel');
    selectedMinutes = parseInt(btn.dataset.min, 10);
    $('custom-dur').value = '';
  });
});
$('custom-dur').addEventListener('input', (e) => {
  const val = parseInt(e.target.value, 10);
  if (val > 0) {
    document.querySelectorAll('.dur-preset').forEach(b => b.classList.remove('sel'));
    selectedMinutes = Math.min(val, 600);
  }
});

$('btn-focus-start').addEventListener('click', () => {
  const domains = [...$('url-list').querySelectorAll('input')]
    .map(i => i.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, ''))
    .filter(Boolean);
  if (domains.length === 0) {
    const first = $('url-list').querySelector('input');
    first.focus();
    first.placeholder = 'Add at least one site';
    return;
  }
  const btn = $('btn-focus-start');
  btn.disabled = true;
  btn.lastChild.textContent = ' Starting…';
  chrome.runtime.sendMessage(
    { type: 'START_FOCUS', allowedDomains: domains, durationMs: selectedMinutes * 60000 },
    (res) => {
      btn.disabled = false;
      btn.lastChild.textContent = ' Start focus session';
      if (res && res.success) refreshStatus();
      else alert('Could not start Focus Lock. Try reloading the extension.');
    }
  );
});

$('btn-focus-end').addEventListener('click', () => {
  if (!confirm('End your focus session early?')) return;
  chrome.runtime.sendMessage({ type: 'END_FOCUS' }, refreshStatus);
});

// ── Schedule editor ────────────────────────────────────────
let draft = null;
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const toHHMM = (mins) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
const fromHHMM = (str) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(str || '');
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : NaN;
};

function openEditor() {
  draft = structuredClone(lastStatus?.schedule || VIGIL_DEFAULT_SCHEDULE);
  renderEditor();
  setMsg('');
  $('view-home').classList.remove('on');
  $('view-schedule').classList.add('on');
}

function closeEditor() {
  $('view-schedule').classList.remove('on');
  $('view-home').classList.add('on');
  refreshStatus();
}

function renderEditor() {
  const list = $('editor-list');
  list.innerHTML = '';
  for (const [site, meta] of Object.entries(VIGIL_SITES)) {
    const rule = draft[site];
    const card = document.createElement('section');
    card.className = 'card ed' + (rule.enabled ? '' : ' off');
    card.innerHTML = `
      <div class="ed-top">
        <div class="site-glyph" style="background:${meta.color}">${meta.glyph}</div>
        <div class="site-name">${meta.label}</div>
        <label class="switch" title="Block ${meta.label} on a schedule">
          <input type="checkbox" ${rule.enabled ? 'checked' : ''} aria-label="Block ${meta.label}"/>
          <span></span>
        </label>
      </div>
      <div class="days">
        ${DAY_ORDER.map(d => `<button class="day ${rule.days.includes(d) ? 'on' : ''}" data-day="${d}" title="${S.DAY_LONG[d]}" aria-pressed="${rule.days.includes(d)}">${DAY_LETTER[d]}</button>`).join('')}
      </div>
      <div class="times">
        <label><div class="lbl">From</div><input class="field" type="time" step="300" data-k="start" value="${toHHMM(rule.start)}"/></label>
        <span class="dash">→</span>
        <label><div class="lbl">Until</div><input class="field" type="time" step="300" data-k="end" value="${toHHMM(rule.end)}"/></label>
      </div>`;

    card.querySelector('.switch input').addEventListener('change', (e) => {
      rule.enabled = e.target.checked;
      card.classList.toggle('off', !rule.enabled);
      setMsg('');
    });
    card.querySelectorAll('.day').forEach(btn => btn.addEventListener('click', () => {
      const d = parseInt(btn.dataset.day, 10);
      rule.days = rule.days.includes(d) ? rule.days.filter(x => x !== d) : [...rule.days, d].sort();
      btn.classList.toggle('on', rule.days.includes(d));
      btn.setAttribute('aria-pressed', rule.days.includes(d));
      setMsg('');
    }));
    card.querySelectorAll('input[type=time]').forEach(inp => inp.addEventListener('change', () => {
      rule[inp.dataset.k] = fromHHMM(inp.value);
      setMsg('');
    }));
    list.appendChild(card);
  }
}

function setMsg(text, kind = '') {
  $('schedule-msg').textContent = text;
  $('schedule-msg').className = 'msg' + (kind ? ' ' + kind : '');
}

$('btn-edit-schedule').addEventListener('click', openEditor);
$('btn-back').addEventListener('click', closeEditor);

$('btn-reset-schedule').addEventListener('click', () => {
  draft = structuredClone(VIGIL_DEFAULT_SCHEDULE);
  renderEditor();
  setMsg('Defaults loaded. Save to apply.');
});

$('btn-save-schedule').addEventListener('click', () => {
  const error = S.validate(S.normalize(draft));
  if (error) { setMsg(error, 'err'); return; }
  chrome.runtime.sendMessage({ type: 'SAVE_SCHEDULE', schedule: draft }, (res) => {
    if (!res || !res.success) { setMsg(res?.error || 'Could not save the schedule.', 'err'); return; }
    if (res.applied) {
      setMsg('Saved. Your new hours are live.', 'ok');
      refreshStatus();
      return;
    }
    // Loosening change: earn it first.
    setMsg('This frees up time, so read the article aloud to apply it…');
    setTimeout(openChallenge, 700);
  });
});

function openChallenge() {
  chrome.tabs.create({ url: chrome.runtime.getURL('override.html?site=schedule') });
  window.close();
}

$('btn-pending-continue').addEventListener('click', openChallenge);
$('btn-pending-discard').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CANCEL_PENDING_SCHEDULE' }, refreshStatus);
});

// ── Init ───────────────────────────────────────────────────
refreshStatus();
setInterval(refreshStatus, 15000);
