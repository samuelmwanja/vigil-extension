// blocked.js — Vigil blocked page logic

const params = new URLSearchParams(window.location.search);
const site = params.get('site') || 'reddit';

const allowedParam  = params.get('allowed') || '';
const allowedDomains = allowedParam ? allowedParam.split(',') : [];

// Customize copy per site
const copy = {
  reddit: {
    label: 'Reddit',
    headline: 'Not <em>now.</em><br/>Time to focus.',
    reason: 'Reddit is blocked on weekdays — no endless scrolling on work time. The weekend opens it back up.',
  },
  youtube: {
    label: 'YouTube',
    headline: 'Be <em>present.</em><br/>Not entertained.',
    reason: 'YouTube is blocked on weekdays from 1 AM to 4 PM — your peak work hours belong to you, not the algorithm.',
  },
  focus: {
    label: 'Focus Mode',
    headline: 'Stay <em>locked in.</em><br/>You set this.',
    reason: allowedDomains.length
      ? `Only ${allowedDomains.join(', ')} is allowed during this session. You chose this — see it through.`
      : 'Focus Lock is active. Only your chosen sites are accessible right now.',
  },
};

const c = copy[site] || copy.reddit;
document.getElementById('site-label').textContent = c.label;
document.getElementById('headline').innerHTML = c.headline;
document.getElementById('reason-text').textContent = c.reason;

function tick() {
  const now = new Date();
  const h = now.getHours().toString().padStart(2, '0');
  const m = now.getMinutes().toString().padStart(2, '0');
  const s = now.getSeconds().toString().padStart(2, '0');
  document.getElementById('clock').textContent = `${h}:${m}:${s}`;

  if (site === 'reddit') {
    const day = now.getDay();
    const daysLeft = day === 0 ? 6 : 7 - day;
    document.getElementById('unlock-time').textContent = `Weekend in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`;
  } else if (site === 'focus') {
    chrome.storage.local.get('vigil_focus', (data) => {
      const focus = data.vigil_focus;
      if (!focus || !focus.active || Date.now() > focus.endTime) {
        // Focus has ended — restore this tab to its original URL
        chrome.tabs.getCurrent((tab) => {
          if (!tab) return;
          chrome.storage.local.get('vigil_tab_origins', (data) => {
            const origins = data.vigil_tab_origins || {};
            const original = origins[String(tab.id)];
            const dest = (original && original.startsWith('http')) ? original : 'chrome://newtab';
            chrome.tabs.update(tab.id, { url: dest });
          });
        });
        return;
      }
      const diff = focus.endTime - Date.now();
      const dh = Math.floor(diff / 3600000);
      const dm = Math.floor((diff % 3600000) / 60000);
      const ds = Math.floor((diff % 60000) / 1000);
      const el = document.getElementById('unlock-time');
      if (dh > 0) {
        el.textContent = `Ends in ${dh}h ${dm}m`;
      } else {
        el.textContent = `Ends in ${dm}m ${String(ds).padStart(2,'0')}s`;
      }
    });
  } else {
    const target = new Date(now);
    if (now.getHours() >= 16) {
      target.setDate(target.getDate() + 1);
    }
    target.setHours(16, 0, 0, 0);
    const diff = target - now;
    const dh = Math.floor(diff / 3600000);
    const dm = Math.floor((diff % 3600000) / 60000);
    document.getElementById('unlock-time').textContent = `Unblocks in ${dh}h ${dm}m`;
  }
}
setInterval(tick, 1000);
tick();

// Check for active override
chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (status) => {
  if (!status) return;
  const info = status[site];
  if (info && info.override) {
    document.getElementById('btn-override').style.display = 'none';
    document.querySelector('.override-hint').style.display = 'none';
    document.getElementById('unlock-bar').style.display = 'flex';
    updateCountdown(info.overrideExpiry);
  }
});

function updateCountdown(expiry) {
  const el = document.getElementById('unlock-countdown');
  const interval = setInterval(() => {
    const remaining = expiry - Date.now();
    if (remaining <= 0) {
      clearInterval(interval);
      window.location.reload();
      return;
    }
    const m = Math.floor(remaining / 60000);
    const s = Math.floor((remaining % 60000) / 1000);
    el.textContent = `${m}m ${s.toString().padStart(2, '0')}s`;
  }, 1000);
}

function goToOverride() {
  window.location.href = chrome.runtime.getURL(`override.html?site=${site}`);
}

// Wire up button — onclick removed from HTML for CSP compliance
document.getElementById('btn-override').addEventListener('click', goToOverride);

// ── Particle system ─────────────────────────────────────────
const canvas = document.getElementById('particles');
const ctx = canvas.getContext('2d');
let W, H, particles = [];

function resize() {
  W = canvas.width = window.innerWidth;
  H = canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);

class Particle {
  constructor() { this.reset(true); }
  reset(init) {
    this.x = Math.random() * W;
    this.y = init ? Math.random() * H : H + 10;
    this.size = Math.random() * 1.5 + 0.5;
    this.speed = Math.random() * 0.4 + 0.1;
    this.opacity = Math.random() * 0.3 + 0.05;
    this.drift = (Math.random() - 0.5) * 0.2;
  }
  update() {
    this.y -= this.speed;
    this.x += this.drift;
    if (this.y < -10) this.reset(false);
  }
  draw() {
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(245,166,35,${this.opacity})`;
    ctx.fill();
  }
}

for (let i = 0; i < 60; i++) particles.push(new Particle());

function animate() {
  ctx.clearRect(0, 0, W, H);
  particles.forEach(p => { p.update(); p.draw(); });
  requestAnimationFrame(animate);
}
animate();
