// schedule.js — shared schedule model for Vigil
// Loaded by the service worker (importScripts) and by extension pages (<script>).
//
// A site rule looks like:
//   { enabled: true, days: [1,2,3,4,5], start: 510, end: 1020 }
// days  — 0 = Sunday … 6 = Saturday
// start — minutes after midnight when the block begins (inclusive)
// end   — minutes after midnight when the block ends (exclusive); must be > start

const VIGIL_SCHEDULE_KEY = 'vigil_schedule';
const VIGIL_PENDING_KEY  = 'vigil_pending_schedule';

const VIGIL_SITES = {
  reddit:  { label: 'Reddit',  color: '#FF4500', glyph: 'r' },
  youtube: { label: 'YouTube', color: '#FF0033', glyph: '▶' },
};

// Weekdays, 8:30 AM – 5:00 PM. Weekends are fully open.
const VIGIL_DEFAULT_SCHEDULE = {
  reddit:  { enabled: true, days: [1, 2, 3, 4, 5], start: 8 * 60 + 30, end: 17 * 60 },
  youtube: { enabled: true, days: [1, 2, 3, 4, 5], start: 8 * 60 + 30, end: 17 * 60 },
};

const VigilSchedule = {
  DAY_SHORT: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  DAY_LONG:  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],

  /** Fill in any missing sites/fields from the defaults. */
  normalize(schedule) {
    const out = {};
    for (const site of Object.keys(VIGIL_DEFAULT_SCHEDULE)) {
      const def = VIGIL_DEFAULT_SCHEDULE[site];
      const r = (schedule && schedule[site]) || {};
      out[site] = {
        enabled: typeof r.enabled === 'boolean' ? r.enabled : def.enabled,
        days:    Array.isArray(r.days) ? [...new Set(r.days.filter(d => d >= 0 && d <= 6))].sort() : [...def.days],
        start:   Number.isInteger(r.start) ? r.start : def.start,
        end:     Number.isInteger(r.end)   ? r.end   : def.end,
      };
    }
    return out;
  },

  /** Returns an error string, or null when the schedule is valid. */
  validate(schedule) {
    for (const [site, r] of Object.entries(schedule)) {
      const name = VIGIL_SITES[site]?.label || site;
      if (!Number.isInteger(r.start) || !Number.isInteger(r.end)) return `${name}: pick a start and end time.`;
      if (r.start < 0 || r.end > 24 * 60) return `${name}: times must be within the day.`;
      if (r.end <= r.start) return `${name}: the end time must be after the start time.`;
      if (r.enabled && r.days.length === 0) return `${name}: pick at least one day, or switch the block off.`;
    }
    return null;
  },

  minutesOf(date) { return date.getHours() * 60 + date.getMinutes(); },

  isBlockedAt(rule, date = new Date()) {
    if (!rule || !rule.enabled) return false;
    if (!rule.days.includes(date.getDay())) return false;
    const m = this.minutesOf(date);
    return m >= rule.start && m < rule.end;
  },

  /** The next moment (Date) at which this rule's blocked/open state flips, or null if it never does. */
  nextChange(rule, from = new Date()) {
    if (!rule || !rule.enabled || rule.days.length === 0) return null;
    const current = this.isBlockedAt(rule, from);
    for (let offset = 0; offset <= 7; offset++) {
      const day = new Date(from);
      day.setDate(day.getDate() + offset);
      for (const mins of [rule.start, rule.end]) {
        const t = new Date(day);
        t.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
        if (t <= from) continue;
        if (this.isBlockedAt(rule, t) !== current) return t;
      }
    }
    return null;
  },

  /** True when `next` blocks at least everything `prev` blocked (so saving it needs no challenge). */
  isAtLeastAsStrict(prev, next) {
    for (const site of Object.keys(prev)) {
      const a = prev[site], b = next[site];
      if (!a.enabled) continue;
      if (!b || !b.enabled) return false;
      if (!a.days.every(d => b.days.includes(d))) return false;
      if (b.start > a.start || b.end < a.end) return false;
    }
    return true;
  },

  formatTime(mins) {
    const h24 = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    const ampm = h24 < 12 ? 'AM' : 'PM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return m === 0 ? `${h12} ${ampm}` : `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  },

  formatDays(days) {
    const s = [...days].sort();
    const key = s.join('');
    if (key === '0123456') return 'Every day';
    if (key === '12345') return 'Weekdays';
    if (key === '06') return 'Weekends';
    // Collapse consecutive runs Mon-first: Mon–Wed, Fri
    const order = [1, 2, 3, 4, 5, 6, 0].filter(d => s.includes(d));
    const parts = [];
    let runStart = null, prev = null;
    const idx = d => (d + 6) % 7; // Monday = 0
    for (const d of order) {
      if (runStart === null) { runStart = d; prev = d; continue; }
      if (idx(d) === idx(prev) + 1) { prev = d; continue; }
      parts.push(runStart === prev ? this.DAY_SHORT[runStart] : `${this.DAY_SHORT[runStart]}–${this.DAY_SHORT[prev]}`);
      runStart = d; prev = d;
    }
    if (runStart !== null) parts.push(runStart === prev ? this.DAY_SHORT[runStart] : `${this.DAY_SHORT[runStart]}–${this.DAY_SHORT[prev]}`);
    return parts.join(', ');
  },

  describe(rule) {
    if (!rule.enabled || rule.days.length === 0) return 'Never blocked';
    return `${this.formatDays(rule.days)} · ${this.formatTime(rule.start)}–${this.formatTime(rule.end)}`;
  },

  /** "5 PM", "tomorrow 8:30 AM", "Mon 8:30 AM" */
  formatWhen(date, from = new Date()) {
    const time = this.formatTime(date.getHours() * 60 + date.getMinutes());
    const d0 = new Date(from); d0.setHours(0, 0, 0, 0);
    const d1 = new Date(date); d1.setHours(0, 0, 0, 0);
    const diffDays = Math.round((d1 - d0) / 86400000);
    if (diffDays === 0) return `today at ${time}`;
    if (diffDays === 1) return `tomorrow at ${time}`;
    return `${this.DAY_LONG[date.getDay()]} at ${time}`;
  },

  formatDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  },
};

if (typeof module !== 'undefined') module.exports = { VigilSchedule, VIGIL_DEFAULT_SCHEDULE };
