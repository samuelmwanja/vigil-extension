// =============================================
// VIGIL - Background Service Worker
// Editable schedule blocking + Focus Lock engine
// =============================================

const REDDIT_RULESET  = 'ruleset_reddit';
const YOUTUBE_RULESET = 'ruleset_youtube';
const OVERRIDE_KEY    = 'vigil_overrides';
const FOCUS_KEY       = 'vigil_focus';
const FOCUS_ALARM     = 'vigil_focus_end';

// Focus Lock dynamic rule IDs (must not clash with static ruleset IDs 1-4)
const FOCUS_BLOCK_ID      = 2000;
const FOCUS_ALLOW_BASE_ID = 2001; // 2001, 2002, 2003 for up to 3 allowed domains

// ── Schedule helpers ──────────────────────────────────────

importScripts('schedule.js');

const BOUNDARY_ALARM = 'vigil_boundary';

async function getSchedule() {
  const { [VIGIL_SCHEDULE_KEY]: stored } = await chrome.storage.local.get(VIGIL_SCHEDULE_KEY);
  return VigilSchedule.normalize(stored);
}

async function saveSchedule(schedule) {
  await chrome.storage.local.set({ [VIGIL_SCHEDULE_KEY]: schedule });
  await updateRules();
}

// ── Override helpers ──────────────────────────────────────

async function hasActiveOverride(site) {
  const { [OVERRIDE_KEY]: overrides = {} } = await chrome.storage.local.get(OVERRIDE_KEY);
  const expiry = overrides[site];
  if (!expiry) return false;
  if (Date.now() > expiry) {
    delete overrides[site];
    await chrome.storage.local.set({ [OVERRIDE_KEY]: overrides });
    return false;
  }
  return true;
}

async function grantOverride(site) {
  const { [OVERRIDE_KEY]: overrides = {} } = await chrome.storage.local.get(OVERRIDE_KEY);
  overrides[site] = Date.now() + 30 * 60 * 1000;
  await chrome.storage.local.set({ [OVERRIDE_KEY]: overrides });
}

// ── Schedule rule toggling ────────────────────────────────

async function updateRules() {
  const schedule = await getSchedule();
  const now = new Date();
  const [redditOvr, youtubeOvr] = await Promise.all([
    hasActiveOverride('reddit'),
    hasActiveOverride('youtube'),
  ]);

  const blockReddit  = VigilSchedule.isBlockedAt(schedule.reddit,  now) && !redditOvr;
  const blockYoutube = VigilSchedule.isBlockedAt(schedule.youtube, now) && !youtubeOvr;

  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds:  [blockReddit  ? REDDIT_RULESET  : null, blockYoutube ? YOUTUBE_RULESET : null].filter(Boolean),
      disableRulesetIds: [blockReddit  ? null : REDDIT_RULESET,  blockYoutube ? null : YOUTUBE_RULESET].filter(Boolean),
    });
  } catch (e) { console.error('[Vigil] Rule update error:', e); }

  // Redirect already-open tabs for schedule blocks
  await redirectOpenTabs('reddit',  blockReddit);
  await redirectOpenTabs('youtube', blockYoutube);

  await scheduleNextBoundary(schedule);

  console.log(`[Vigil] Schedule — Reddit: ${blockReddit ? 'BLOCKED' : 'open'}, YouTube: ${blockYoutube ? 'BLOCKED' : 'open'}`);
}

// Fire an alarm exactly when the next block starts/ends or an override expires,
// so 8:30 means 8:30 (the 1-minute check stays as a safety net).
async function scheduleNextBoundary(schedule) {
  const now = new Date();
  const { [OVERRIDE_KEY]: overrides = {} } = await chrome.storage.local.get(OVERRIDE_KEY);
  const candidates = [
    VigilSchedule.nextChange(schedule.reddit,  now),
    VigilSchedule.nextChange(schedule.youtube, now),
    ...Object.values(overrides).map(t => new Date(t)),
  ].filter(t => t && t > now).map(t => t.getTime());
  if (candidates.length === 0) { chrome.alarms.clear(BOUNDARY_ALARM); return; }
  chrome.alarms.create(BOUNDARY_ALARM, { when: Math.min(...candidates) + 500 });
}

async function siteStatus(site, schedule, overrides) {
  const now = new Date();
  const override = await hasActiveOverride(site);
  const scheduled = VigilSchedule.isBlockedAt(schedule[site], now);
  const next = VigilSchedule.nextChange(schedule[site], now);
  return {
    blocked: scheduled && !override,
    scheduled,
    override,
    overrideExpiry: override ? overrides[site] : null,
    nextChange: next ? next.getTime() : null,
    description: VigilSchedule.describe(schedule[site]),
  };
}

// ── Open-tab redirect (schedule blocks) ──────────────────

async function redirectOpenTabs(site, shouldBlock) {
  if (!shouldBlock) return;
  const patterns = site === 'youtube'
    ? ['*://*.youtube.com/*', '*://*.youtu.be/*']
    : ['*://*.reddit.com/*', '*://*.redd.it/*'];
  const tabs = await chrome.tabs.query({ url: patterns });
  const dest = chrome.runtime.getURL(`blocked.html?site=${site}`);
  for (const tab of tabs) {
    if (tab.url?.startsWith(chrome.runtime.getURL('blocked.html'))) continue;
    chrome.tabs.update(tab.id, { url: dest });
  }
}

// ── Focus Lock engine ─────────────────────────────────────

async function startFocusLock(allowedDomains, durationMs) {
  const endTime = Date.now() + durationMs;
  await chrome.storage.local.set({ [FOCUS_KEY]: { allowedDomains, endTime, startTime: Date.now(), active: true } });

  // Remove any stale dynamic rules first
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [FOCUS_BLOCK_ID, FOCUS_ALLOW_BASE_ID, FOCUS_ALLOW_BASE_ID + 1, FOCUS_ALLOW_BASE_ID + 2],
    addRules: [],
  });

  // Build allow rules (priority 20) — one per whitelisted domain
  const allowRules = allowedDomains.map((domain, i) => ({
    id: FOCUS_ALLOW_BASE_ID + i,
    priority: 20,
    action: { type: 'allow' },
    condition: { requestDomains: [domain], resourceTypes: ['main_frame'] },
  }));

  // Block-all rule (priority 10) — loses to allow rules above
  const blockRule = {
    id: FOCUS_BLOCK_ID,
    priority: 10,
    action: {
      type: 'redirect',
      redirect: { extensionPath: `/blocked.html?site=focus&allowed=${encodeURIComponent(allowedDomains.join(','))}` },
    },
    condition: { resourceTypes: ['main_frame'] },
  };

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [],
    addRules: [...allowRules, blockRule],
  });

  // Set end alarm
  chrome.alarms.create(FOCUS_ALARM, { delayInMinutes: durationMs / 60000 });

  // Immediately redirect all non-focus tabs
  await redirectNonFocusTabs(allowedDomains);

  console.log(`[Vigil] Focus Lock started — allowed: ${allowedDomains.join(', ')} — ends in ${durationMs / 60000} min`);
}

async function endFocusLock(notify = true) {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [FOCUS_BLOCK_ID, FOCUS_ALLOW_BASE_ID, FOCUS_ALLOW_BASE_ID + 1, FOCUS_ALLOW_BASE_ID + 2],
    addRules: [],
  });
  await chrome.storage.local.remove(FOCUS_KEY);
  chrome.alarms.clear(FOCUS_ALARM);

  // Restore tabs to their original URLs (saved when we redirected them)
  try {
    const blockedBase = chrome.runtime.getURL('blocked.html');
    const { vigil_tab_origins: origins = {} } = await chrome.storage.local.get('vigil_tab_origins');
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.url && tab.url.startsWith(blockedBase) && tab.url.includes('site=focus')) {
        const original = origins[String(tab.id)];
        // Restore original URL if we have it and it's a real webpage; else new tab
        const dest = (original && original.startsWith('http')) ? original : 'chrome://newtab';
        chrome.tabs.update(tab.id, { url: dest });
      }
    }
    await chrome.storage.local.remove('vigil_tab_origins');
  } catch (e) { console.error('[Vigil] Tab restore error:', e); }

  if (notify) {
    chrome.notifications.create('vigil_focus_done', {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: '✅ Focus Session Complete',
      message: 'Well done. Your session has ended — all sites are now accessible.',
      priority: 2,
    });
  }
  console.log('[Vigil] Focus Lock ended');
}

async function getFocusStatus() {
  const { [FOCUS_KEY]: focus } = await chrome.storage.local.get(FOCUS_KEY);
  if (!focus?.active) return null;
  if (Date.now() > focus.endTime) { await endFocusLock(); return null; }
  return focus;
}

async function redirectNonFocusTabs(allowedDomains) {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  const dest = chrome.runtime.getURL(`blocked.html?site=focus&allowed=${encodeURIComponent(allowedDomains.join(','))}`);

  // Load any previously saved origins (in case of restart mid-session)
  const { vigil_tab_origins: savedOrigins = {} } = await chrome.storage.local.get('vigil_tab_origins');

  for (const tab of tabs) {
    if (!tab.url) continue;
    if (tab.url.startsWith('chrome-extension://')) continue;
    if (tab.url.startsWith(chrome.runtime.getURL('blocked.html'))) continue;
    const isAllowed = allowedDomains.some(domain => {
      try {
        const h = new URL(tab.url).hostname;
        return h === domain || h.endsWith('.' + domain);
      } catch { return false; }
    });
    if (!isAllowed) {
      // Save the original URL BEFORE redirecting so we can restore it later
      savedOrigins[String(tab.id)] = tab.url;
      chrome.tabs.update(tab.id, { url: dest });
    }
  }

  // Persist the origin map
  await chrome.storage.local.set({ vigil_tab_origins: savedOrigins });
}

// ── Alarm listener ────────────────────────────────────────

chrome.alarms.create('vigil_check', { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'vigil_check' || alarm.name === BOUNDARY_ALARM) {
    updateRules();
    // Check for expired focus session
    const focus = await getFocusStatus();
    if (!focus) {
      // getFocusStatus auto-ends if expired
    }
  }
  if (alarm.name === FOCUS_ALARM) {
    await endFocusLock(true);
  }
});

// ── Message listener ──────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {

  // --- Schedule overrides ---
  if (msg.type === 'GRANT_OVERRIDE') {
    grantOverride(msg.site).then(() => updateRules().then(() => sendResponse({ success: true })));
    return true;
  }

  if (msg.type === 'GET_STATUS') {
    (async () => {
      const schedule = await getSchedule();
      const { [OVERRIDE_KEY]: overrides = {} } = await chrome.storage.local.get(OVERRIDE_KEY);
      const { [VIGIL_PENDING_KEY]: pending = null } = await chrome.storage.local.get(VIGIL_PENDING_KEY);
      const focus = await getFocusStatus();
      sendResponse({
        reddit:  await siteStatus('reddit',  schedule, overrides),
        youtube: await siteStatus('youtube', schedule, overrides),
        schedule,
        pendingSchedule: pending,
        focus,
      });
    })();
    return true;
  }

  // --- Schedule editing ---
  // Stricter (or equal) schedules apply immediately. Anything that loosens the
  // schedule is parked as "pending" until the read-aloud challenge is completed.
  if (msg.type === 'SAVE_SCHEDULE') {
    (async () => {
      const next = VigilSchedule.normalize(msg.schedule);
      const error = VigilSchedule.validate(next);
      if (error) return sendResponse({ success: false, error });
      const current = await getSchedule();
      if (VigilSchedule.isAtLeastAsStrict(current, next)) {
        await chrome.storage.local.remove(VIGIL_PENDING_KEY);
        await saveSchedule(next);
        return sendResponse({ success: true, applied: true });
      }
      await chrome.storage.local.set({ [VIGIL_PENDING_KEY]: next });
      sendResponse({ success: true, applied: false, needsChallenge: true });
    })();
    return true;
  }

  if (msg.type === 'APPLY_PENDING_SCHEDULE') {
    (async () => {
      const { [VIGIL_PENDING_KEY]: pending } = await chrome.storage.local.get(VIGIL_PENDING_KEY);
      if (!pending) return sendResponse({ success: false, error: 'No schedule change is waiting.' });
      await chrome.storage.local.remove(VIGIL_PENDING_KEY);
      await saveSchedule(VigilSchedule.normalize(pending));
      sendResponse({ success: true });
    })();
    return true;
  }

  if (msg.type === 'CANCEL_PENDING_SCHEDULE') {
    chrome.storage.local.remove(VIGIL_PENDING_KEY).then(() => sendResponse({ success: true }));
    return true;
  }

  // --- Focus Lock ---
  if (msg.type === 'START_FOCUS') {
    startFocusLock(msg.allowedDomains, msg.durationMs)
      .then(() => sendResponse({ success: true }))
      .catch(e => sendResponse({ success: false, error: e.message }));
    return true;
  }

  if (msg.type === 'END_FOCUS') {
    endFocusLock(false).then(() => sendResponse({ success: true }));
    return true;
  }

  if (msg.type === 'GET_FOCUS_STATUS') {
    getFocusStatus().then(focus => sendResponse({ focus }));
    return true;
  }
});

// ── Init ──────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async () => {
  // Seed the default schedule on first install (keeps a user's edits on update)
  const { [VIGIL_SCHEDULE_KEY]: stored } = await chrome.storage.local.get(VIGIL_SCHEDULE_KEY);
  if (!stored) await chrome.storage.local.set({ [VIGIL_SCHEDULE_KEY]: VIGIL_DEFAULT_SCHEDULE });
  updateRules();
});
chrome.runtime.onStartup.addListener(() => { updateRules(); });
