// popup.js — Vigil popup logic (Schedule Guard + Focus Lock)

const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

// ── Clock ──────────────────────────────────────────────────
function tick() {
  const now = new Date();
  document.getElementById('clock').textContent =
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  document.getElementById('clock-day').textContent = DAYS[now.getDay()];
}
function pad(n) { return String(n).padStart(2,'0'); }
setInterval(tick, 1000);
tick();

// ── Schedule Guard status ──────────────────────────────────
function refreshScheduleStatus() {
  chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (status) => {
    if (!status) return;
    setPill('reddit-pill',  status.reddit);
    setPill('youtube-pill', status.youtube);
    syncFocusUI(status.focus);
  });
}

function setPill(id, info) {
  const el = document.getElementById(id);
  if (!el) return;
  if (info.override) {
    el.className = 'pill pill-override';
    el.textContent = 'Override';
  } else if (info.blocked) {
    el.className = 'pill pill-blocked';
    el.textContent = 'Blocked';
  } else {
    el.className = 'pill pill-open';
    el.textContent = 'Open';
  }
}

// ── Focus Lock UI ──────────────────────────────────────────
let focusInterval = null;

function syncFocusUI(focus) {
  const setup  = document.getElementById('focus-setup');
  const active = document.getElementById('focus-active');
  const badge  = document.getElementById('focus-status-badge');

  if (focus && focus.active) {
    setup.style.display  = 'none';
    active.style.display = 'block';
    badge.textContent = 'ACTIVE';
    badge.style.background = 'rgba(52,211,153,.12)';
    badge.style.color      = '#34d399';
    badge.style.borderColor= 'rgba(52,211,153,.3)';
    startCountdownRing(focus.endTime, focus.allowedDomains);
  } else {
    setup.style.display  = 'block';
    active.style.display = 'none';
    badge.textContent = 'OFF';
    badge.style.background = '';
    badge.style.color      = '';
    badge.style.borderColor= '';
    if (focusInterval) { clearInterval(focusInterval); focusInterval = null; }
  }
}

function startCountdownRing(endTime, allowedDomains) {
  // Render allowed site chips
  const chips = document.getElementById('focus-allowed-chips');
  chips.innerHTML = '';
  (allowedDomains || []).forEach(d => {
    const span = document.createElement('span');
    span.className = 'allowed-chip';
    span.textContent = d;
    chips.appendChild(span);
  });

  // Circumference for r=50: 2π×50 ≈ 314
  const CIRC = 314;
  const totalMs = endTime - Date.now(); // approx total (we don't store it, use remaining)

  if (focusInterval) clearInterval(focusInterval);
  focusInterval = setInterval(() => {
    const remaining = endTime - Date.now();
    if (remaining <= 0) {
      clearInterval(focusInterval);
      document.getElementById('focus-countdown').textContent = '0:00';
      refreshScheduleStatus();
      return;
    }
    const totalMin = Math.ceil(remaining / 60000);
    const h = Math.floor(remaining / 3600000);
    const m = Math.floor((remaining % 3600000) / 60000);
    const s = Math.floor((remaining % 60000) / 1000);
    document.getElementById('focus-countdown').textContent =
      h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;

    // Ring progress — we can't know total without storing it, approximate from storage
    chrome.storage.local.get('vigil_focus', (res) => {
      const f = res.vigil_focus;
      if (!f) return;
      const total = f.endTime - (f.startTime || (f.endTime - totalMin * 60000));
      const frac  = Math.max(0, Math.min(1, remaining / (f.endTime - (f.startTime || f.endTime - 3600000))));
      const offset = CIRC * (1 - frac);
      const ring = document.getElementById('ring-progress');
      if (ring) ring.style.strokeDashoffset = offset;
    });
  }, 1000);
}

// ── URL input management ───────────────────────────────────
let urlCount = 1;

document.getElementById('btn-add-site').addEventListener('click', () => {
  if (urlCount >= 3) return;
  const list = document.getElementById('url-list');
  const row  = document.createElement('div');
  row.className = 'url-row';
  row.id = `url-row-${urlCount}`;
  row.innerHTML = `
    <span class="url-icon">🔒</span>
    <input class="url-input" type="text" placeholder="another-site.com" id="url-${urlCount}"/>
    <button class="url-remove" data-idx="${urlCount}" title="Remove">✕</button>
  `;
  list.appendChild(row);
  urlCount++;
  if (urlCount >= 3) {
    document.getElementById('btn-add-site').style.opacity = '0.35';
    document.getElementById('btn-add-site').style.pointerEvents = 'none';
  }
});

document.getElementById('url-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.url-remove');
  if (!btn) return;
  const idx = btn.dataset.idx;
  const row = document.getElementById(`url-row-${idx}`);
  if (row) {
    row.remove();
    urlCount--;
    document.getElementById('btn-add-site').style.opacity = '';
    document.getElementById('btn-add-site').style.pointerEvents = '';
  }
});

// ── Duration picker ────────────────────────────────────────
let selectedMinutes = 60;

document.querySelectorAll('.dur-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.dur-preset').forEach(b => b.classList.remove('sel'));
    btn.classList.add('sel');
    selectedMinutes = parseInt(btn.dataset.min);
    document.getElementById('custom-dur').value = '';
  });
});

document.getElementById('custom-dur').addEventListener('input', (e) => {
  const val = parseInt(e.target.value);
  if (val > 0) {
    document.querySelectorAll('.dur-preset').forEach(b => b.classList.remove('sel'));
    selectedMinutes = val;
  }
});

// ── Start Focus ────────────────────────────────────────────
document.getElementById('btn-focus-start').addEventListener('click', () => {
  const domains = [];
  for (let i = 0; i < 3; i++) {
    const input = document.getElementById(`url-${i}`);
    if (!input) continue;
    const val = input.value.trim().replace(/^https?:\/\//,'').replace(/\/.*$/,'');
    if (val) domains.push(val);
  }
  if (domains.length === 0) {
    alert('Add at least one allowed site before starting Focus Lock.');
    return;
  }
  const durationMs = selectedMinutes * 60 * 1000;
  const btn = document.getElementById('btn-focus-start');
  btn.disabled = true;
  btn.textContent = 'Starting…';

  chrome.runtime.sendMessage(
    { type: 'START_FOCUS', allowedDomains: domains, durationMs },
    (res) => {
      if (res && res.success) {
        refreshScheduleStatus();
      } else {
        btn.disabled = false;
        btn.textContent = 'Start Focus Session';
        alert('Failed to start Focus Lock. Try reloading the extension.');
      }
    }
  );
});

// ── End Focus ──────────────────────────────────────────────
document.getElementById('btn-focus-end').addEventListener('click', () => {
  if (!confirm('End your focus session early?')) return;
  chrome.runtime.sendMessage({ type: 'END_FOCUS' }, () => {
    refreshScheduleStatus();
  });
});

// ── Init ───────────────────────────────────────────────────
refreshScheduleStatus();
setInterval(refreshScheduleStatus, 15000);
