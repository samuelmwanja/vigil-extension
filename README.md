# 🛡️ Vigil — Browser Extension

> **Keep watch over your time. Block distractions on your schedule.**

Vigil is a tamper-resistant Chrome/Brave productivity extension that enforces strict browsing schedules, locks you into a focus session with a single allowed site, and makes you *earn* temporary access by reading an article aloud — evaluated in real time by your browser.

---

## Table of Contents

1. [Overview](#overview)
2. [Features](#features)
3. [Installation](#installation)
4. [Usage Guide](#usage-guide)
   - [Schedule Guard](#schedule-guard)
   - [Focus Lock](#focus-lock)
   - [Override Challenge](#override-challenge)
   - [Popup Dashboard](#popup-dashboard)
5. [How It Works — Technical Architecture](#how-it-works--technical-architecture)
   - [File Structure](#file-structure)
   - [Blocking Engine](#blocking-engine)
   - [Focus Lock Engine](#focus-lock-engine)
   - [Override System](#override-system)
   - [Background Service Worker](#background-service-worker)
6. [Permissions Explained](#permissions-explained)
7. [Blocking Schedules Reference](#blocking-schedules-reference)
8. [Security & Tamper-Resistance](#security--tamper-resistance)
9. [Customisation Guide](#customisation-guide)
10. [Known Limitations](#known-limitations)
11. [Publishing to Chrome Web Store](#publishing-to-chrome-web-store)
12. [Test Suite](#test-suite)
13. [Changelog](#changelog)

---

## Overview

Most productivity blockers can be bypassed in seconds — disable the extension, open incognito, or just click "ignore for now." Vigil is designed differently. It uses Chrome's native **declarativeNetRequest** API to block at the browser level, not the JavaScript layer, making it much harder to accidentally bypass.

When you're blocked, access isn't just *denied* — it's gated behind a real cognitive cost: reading a 1,500-word article aloud from start to finish while Vigil evaluates your reading in real time using the Web Speech API. No skipping, no mumbling, no shortcuts.

**Vigil has two independent blocking systems:**

| System | What it does | When it's active |
|---|---|---|
| **Schedule Guard** | Blocks Reddit and YouTube on a fixed time schedule | Automatically, based on day & time |
| **Focus Lock** | Blocks everything except 1–3 sites you choose | Manually, for a set duration you pick |

---

## Features

- **Browser-level blocking** via `declarativeNetRequest` — survives page refreshes and tab restores
- **Reddit schedule** — blocked Monday–Friday, fully open weekends
- **YouTube schedule** — blocked Monday–Friday 1:00 AM to 4:00 PM
- **Focus Lock** — lock down all browsing to 1, 2, or 3 allowed sites for a custom duration
- **Already-open tab enforcement** — tabs already open on blocked sites get redirected within 60 seconds
- **Read-aloud override** — unlock 30 minutes of access by reading an article aloud; evaluated paragraph by paragraph at a 72% word-match threshold
- **Real-time speech evaluation** — uses the browser's native Web Speech API (local only, nothing sent externally)
- **End-of-session notification** — browser notification fires when a Focus Lock session expires
- **Premium popup UI** — live status dashboard with countdown ring and schedule status indicators

---

## Installation

### Requirements
- Google Chrome 120+ or Brave Browser
- No build step required — pure HTML/CSS/JS

### Load as Unpacked Extension (Recommended for Personal Use)

1. Clone or download the repository:
   ```
   /Users/your-name/Documents/lock_web/
   ```

2. Open Chrome and navigate to:
   ```
   chrome://extensions
   ```
   Or in Brave:
   ```
   brave://extensions
   ```

3. Enable **Developer mode** (toggle in the top-right corner)

4. Click **Load unpacked**

5. Select the `lock_web` folder

6. The Vigil icon (grumpy monk guard) will appear in your toolbar. Pin it by clicking the puzzle piece 🧩 icon.

> ⚠️ **After any code change**, go to `chrome://extensions` and click the **🔄 refresh icon** on the Vigil card to apply updates. If you change `manifest.json` permissions, you must **Remove and re-add** the extension instead.

---

## Usage Guide

### Schedule Guard

Schedule Guard runs automatically — no setup needed. It enforces two fixed schedules:

**Reddit**
- Blocked: Monday through Friday (all hours)
- Open: Saturday and Sunday

**YouTube**
- Blocked: Monday through Friday, 1:00 AM — 4:00 PM
- Open: After 4:00 PM on weekdays, and all weekend

The blocked page tells you exactly how long until the site unlocks. During blocked hours, the only way in is the [Override Challenge](#override-challenge).

---

### Focus Lock

Focus Lock is a manual, on-demand feature. You activate it from the extension popup.

**How to start a Focus Lock session:**

1. Click the Vigil icon in your toolbar to open the popup
2. In the **Focus Lock** section, type the domain of your allowed site (e.g. `kodekloud.com`)
3. Optionally add a second or third allowed site (max 3)
4. Choose a duration using the presets (30m, 1h, 2h, 4h) or type a custom number of minutes
5. Click **Start Focus Session**

**What happens immediately:**
- All open browser tabs that aren't on your allowed sites are redirected to the Vigil blocked page
- All new navigations to any site except your allowed list are blocked
- A countdown ring appears in the popup showing remaining time
- Focus Lock **extends** the existing Schedule Guard — even if YouTube would normally be open, it stays blocked during Focus Lock

**When the session ends:**
- A browser notification fires: *"✅ Focus Session Complete — Well done. Your session has ended."*
- All sites become accessible again
- The popup returns to the setup view

**Ending early:**
- Open the popup → click **End Session Early** → confirm

---

### Override Challenge

The Override Challenge is the only way to access a blocked site before its scheduled unlock time. It is available for both Schedule Guard blocks and Focus Lock blocks.

**How it works:**

1. On any Vigil blocked page, click **"Earn access — read the article"**
2. You are taken to the override page featuring Brett McCracken's article: *"How to Fight Your Phone Idolatry"* (The Gospel Coalition)
3. Click **Begin reading aloud** and grant microphone permission when prompted
4. Read each paragraph aloud, clearly and at a normal pace
5. Vigil evaluates each paragraph in real time using the Web Speech API:
   - A live "Hearing" bar shows what Vigil is transcribing
   - A match percentage badge updates as you read
   - A paragraph is marked complete ✅ when you hit the 72% word-match threshold
   - A ring in the top bar tracks overall progress
6. Once all paragraphs are complete, a success overlay appears
7. Click **"Go — 30 min unlocked"** to navigate to the site

**Override rules:**
- You must read the full article — skipping paragraphs is not possible
- Mumbling or reading only fragments will not pass the 72% threshold
- The microphone is used **locally only** — no audio is recorded or sent anywhere
- The override grants **30 minutes** of access, then the block re-activates
- The countdown is visible in the popup during the override window

---

### Popup Dashboard

The popup (click the Vigil toolbar icon) shows:

| Element | Description |
|---|---|
| **Live clock** | Current time + day of week |
| **Reddit pill** | `Blocked` / `Open` / `Override` |
| **YouTube pill** | `Blocked` / `Open` / `Override` |
| **Focus Lock section** | Setup form (when inactive) or countdown ring (when active) |
| **Live dot** | Pulsing green dot confirms the extension is active |

---

## How It Works — Technical Architecture

### File Structure

```
lock_web/
├── manifest.json          # Extension config (MV3)
├── background.js          # Service worker: scheduling, Focus Lock, overrides
├── article.js             # Article text data store (for override challenge)
│
├── blocked.html           # Blocked page UI
├── blocked.js             # Blocked page logic (clock, countdown, redirect)
│
├── override.html          # Override challenge page UI
├── override.js            # Speech recognition engine + paragraph evaluator
│
├── popup.html             # Popup dashboard UI
├── popup.js               # Popup logic (status, Focus Lock controls, ring)
│
├── rules_reddit.json      # declarativeNetRequest rules for Reddit
├── rules_youtube.json     # declarativeNetRequest rules for YouTube
│
└── icons/
    ├── logo.png           # Source logo (monk guard mascot)
    ├── icon16.png         # 16×16 toolbar icon
    ├── icon48.png         # 48×48 extension card icon
    └── icon128.png        # 128×128 store/install icon
```

---

### Blocking Engine

Vigil uses Chrome's **`declarativeNetRequest`** API — a browser-native, declarative rule system that intercepts and redirects network requests **before** they reach the renderer. This is significantly more robust than content script injection or `webRequest` listeners.

**Static rulesets** (defined in JSON, loaded at install time):

| Ruleset | File | IDs |
|---|---|---|
| `ruleset_reddit` | `rules_reddit.json` | 1–10 |
| `ruleset_youtube` | `rules_youtube.json` | 11–20 |

These rulesets are **enabled and disabled dynamically** by the service worker based on the current day/time. When a ruleset is enabled, matching navigations are redirected to `blocked.html?site=reddit` or `blocked.html?site=youtube`.

**Dynamic rules** (created at runtime via `updateDynamicRules`):

| Rule | ID | Priority | Purpose |
|---|---|---|---|
| Focus block-all | 2000 | 10 | Redirects all navigations to `blocked.html?site=focus` |
| Focus allow site 1 | 2001 | 20 | Allows the first whitelisted domain |
| Focus allow site 2 | 2002 | 20 | Allows the second whitelisted domain |
| Focus allow site 3 | 2003 | 20 | Allows the third whitelisted domain |

> Higher priority wins. Allow rules (priority 20) always beat the block-all rule (priority 10), which beats the Reddit/YouTube static rules (priority 1). This means Focus Lock extends and subsumes all existing schedule blocks.

---

### Focus Lock Engine

**Start sequence** (`startFocusLock` in `background.js`):
1. Save `{ allowedDomains, startTime, endTime, active: true }` to `chrome.storage.local`
2. Remove any stale dynamic rules
3. Add allow rules (priority 20) for each whitelisted domain
4. Add block-all rule (priority 10)
5. Set a `vigil_focus_end` alarm for the session duration
6. Scan all open tabs and redirect any non-whitelisted HTTP/HTTPS tabs immediately

**End sequence** (`endFocusLock` in `background.js`):
1. Remove all dynamic rules (IDs 2000–2003)
2. Clear `vigil_focus` from storage
3. Cancel the `vigil_focus_end` alarm
4. Fire a browser notification

**Session persistence:** Focus Lock state is stored in `chrome.storage.local`. If the browser is closed and reopened during an active session, the alarm fires on startup and the session ends cleanly.

---

### Override System

The override engine (`override.js`) uses the browser's native **Web Speech API** — specifically `SpeechRecognition` (or `webkitSpeechRecognition` in Chromium).

**Evaluation pipeline per paragraph:**

```
User speaks → SpeechRecognition (continuous, interim results)
           → onresult callback accumulates finalText
           → evaluateParagraph() called
           → normalize(spokenText) + normalize(targetText)
           → wordMatchScore(): count matching words ≥ 3 chars
           → score >= 0.72 → markParagraphDone()
           → next paragraph activated
           → all done → onArticleComplete() → success overlay
```

**`normalize(text)`**: lowercases, strips punctuation, collapses whitespace.

**`wordMatchScore(spoken, target)`**: counts how many target words (≥ 3 characters) appear in the spoken set. Words under 3 characters are automatically counted as matched (articles, prepositions, etc.). Returns a 0–1 score.

**Recognition recovery**: If recognition drops (no-speech, network), it auto-restarts within 400–800ms. The session is stateful — progress is never lost on a restart.

---

### Background Service Worker

The service worker (`background.js`) is the brain of Vigil. It:

- Runs `updateRules()` on install, browser startup, and every 60 seconds via `vigil_check` alarm
- Manages static ruleset enable/disable based on `shouldBlockReddit()` / `shouldBlockYouTube()`
- Manages dynamic rules for Focus Lock
- Handles all `chrome.runtime.onMessage` calls from the popup and override page
- Redirects already-open tabs when blocking activates

**Message API** (all async, return `true` to keep message channel open):

| Message type | Sender | Handler |
|---|---|---|
| `GET_STATUS` | popup.js | Returns Reddit/YouTube block state + active Focus session |
| `START_FOCUS` | popup.js | Calls `startFocusLock(allowedDomains, durationMs)` |
| `END_FOCUS` | popup.js | Calls `endFocusLock(false)` (no notification on manual end) |
| `GRANT_OVERRIDE` | override.js | Calls `grantOverride(site)` then `updateRules()` |

**Storage schema:**

```js
// vigil_overrides
{
  reddit:  1234567890123,  // expiry timestamp (Date.now() + 30min)
  youtube: 1234567890123,
}

// vigil_focus
{
  allowedDomains: ['kodekloud.com'],
  startTime: 1234567890123,
  endTime:   1234567890123,
  active: true,
}
```

---

## Permissions Explained

Vigil requires these permissions. Here's exactly why each is needed:

| Permission | Why it's needed |
|---|---|
| `declarativeNetRequest` | Core blocking engine — intercepts and redirects URLs |
| `declarativeNetRequestWithHostAccess` | Allows dynamic rules to work across all URLs |
| `storage` | Persists override windows and Focus Lock session state |
| `tabs` | Reads open tab URLs to redirect already-open tabs |
| `alarms` | Runs the 60-second schedule check and Focus Lock end timer |
| `scripting` | Reserved for potential future use |
| `notifications` | Fires the end-of-session notification when Focus Lock ends |
| `host_permissions` | Needed for reddit.com, redd.it, youtube.com, youtu.be URLs |

> **Privacy note:** Vigil does not make any external network requests. The speech recognition API runs locally in the browser. No audio, browsing history, or personal data is ever transmitted anywhere.

---

## Blocking Schedules Reference

### Reddit

| Day | Status |
|---|---|
| Monday | 🔴 Blocked (all hours) |
| Tuesday | 🔴 Blocked (all hours) |
| Wednesday | 🔴 Blocked (all hours) |
| Thursday | 🔴 Blocked (all hours) |
| Friday | 🔴 Blocked (all hours) |
| Saturday | 🟢 Open |
| Sunday | 🟢 Open |

### YouTube

| Time window | Status |
|---|---|
| Mon–Fri, 12:00 AM | 🟢 Open |
| Mon–Fri, 1:00 AM | 🔴 Blocked |
| Mon–Fri, 2:00 AM – 3:59 PM | 🔴 Blocked |
| Mon–Fri, 4:00 PM | 🟢 Open |
| Sat–Sun, any hour | 🟢 Open |

---

## Security & Tamper-Resistance

Vigil uses several layers to make accidental bypassing difficult:

1. **`declarativeNetRequest` (not content scripts)** — rules operate at the browser network layer, not the page layer. You can't bypass them by disabling JavaScript.

2. **Manifest V3 Content Security Policy** — all HTML files use external `.js` files only. No inline scripts. CSP header is explicitly declared in `manifest.json`.

3. **Already-open tab enforcement** — the service worker actively scans open tabs every 60 seconds and redirects any that should be blocked.

4. **Override requires real cognitive work** — the 72% word-match threshold across the full article (~1,500 words) takes 8–12 minutes of actual reading. Fast-talking gibberish won't pass.

5. **Override expires automatically** — the 30-minute window is tracked server-side (in the service worker), not in page state. Closing and reopening the tab doesn't reset it.

> **What Vigil cannot do:** It cannot prevent you from disabling the extension entirely from `chrome://extensions`. It is a commitment device for people who *want* to be blocked — not a parental control system.

---

## Customisation Guide

### Change the blocking schedule

Edit `background.js`:

```js
// Reddit: change which days are blocked
function shouldBlockReddit() {
  // Currently: all weekdays (1-5)
  // To block only Mon/Tue/Wed: return [1,2,3].includes(getLocalTime().dayOfWeek);
  return isWeekday(getLocalTime().dayOfWeek);
}

// YouTube: change the blocked hours
function shouldBlockYouTube() {
  const { dayOfWeek, hour } = getLocalTime();
  // Currently: 1am (hour 1) to 4pm (hour 16, exclusive)
  // To block 9am-6pm: return isWeekday(dayOfWeek) && hour >= 9 && hour < 18;
  return isWeekday(dayOfWeek) && hour >= 1 && hour < 16;
}
```

### Change the override article

Replace the content in `article.js`:

```js
const VIGIL_ARTICLE = {
  title: 'Your Article Title',
  paragraphs: [
    'First paragraph text...',
    'Second paragraph text...',
    // ... more paragraphs
  ]
};
```

### Change the override duration

In `background.js`, find:

```js
overrides[site] = Date.now() + 30 * 60 * 1000; // 30 minutes
```

Change `30` to any number of minutes.

### Change the word-match threshold

In `override.js`:

```js
const threshold = 0.72; // 72% — lower = easier, higher = harder
```

### Add more blocked sites to Schedule Guard

1. Create a new rules file e.g. `rules_twitter.json` (follow the pattern in `rules_reddit.json`)
2. Add the ruleset to `manifest.json` under `declarative_net_request.rule_resources`
3. Add a `shouldBlockTwitter()` function in `background.js`
4. Call `updateRules()` to include it

---

## Known Limitations

| Limitation | Detail |
|---|---|
| **Up to 60-second delay on schedule change** | The service worker checks rules every 60 seconds. Sites may remain blocked for up to 59 seconds after their unlock time, or unblocked for up to 59 seconds after their block time. |
| **Pre-opened tabs take up to 60s to catch** | Tabs opened just before blocking starts are caught on the next alarm cycle, not instantly. |
| **Focus Lock allows up to 3 sites maximum** | Dynamic rule IDs 2001–2003 are reserved for 3 allow rules. Increasing to 4+ requires adding more IDs. |
| **Speech recognition requires Chrome/Brave** | The Web Speech API (`SpeechRecognition`) is not available in Firefox. |
| **Extension can be disabled by the user** | Vigil is a commitment device, not a lock. A determined user can always go to `chrome://extensions` and disable it. |
| **No cross-device sync** | Override state and Focus Lock sessions are stored in `chrome.storage.local` — device-only, not synced across machines. |
| **Microphone required for override** | If no microphone is available or permission is denied, the override challenge cannot be completed. |

---

## Publishing to Chrome Web Store

To make Vigil available publicly or install it on multiple devices:

**Step 1 — One-time account setup:**
- Visit [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
- Pay the one-time **$5 USD** registration fee

**Step 2 — Package the extension:**
```bash
cd /Users/samuel/Documents/lock_web
zip -r vigil.zip . \
  --exclude "*.DS_Store" \
  --exclude "_metadata/*" \
  --exclude "*.git*"
```

**Step 3 — Upload and fill in store listing:**
- Click **New Item** → upload `vigil.zip`
- Add screenshots (min 1280×800)
- Write a privacy policy (can be a simple page stating no data collection)
- Set category: **Productivity**

**Step 4 — Review:**
- Google reviews new extensions within **1–3 business days**
- Extensions with broad host permissions (`<all_urls>`) receive extra scrutiny — the README-style privacy explanation helps

**Step 5 — Updates:**
- Bump `"version"` in `manifest.json`
- Re-zip
- Upload on dashboard → Publish update
- Functional updates don't require re-review; new permission requests do

---

## Test Suite

Vigil ships with a Node.js test suite covering 111 assertions across all pure logic, file integrity, manifest validity, CSP compliance, and wiring checks.

**Run the tests:**
```bash
node /path/to/vigil-tests.js
```

**What is tested:**
- Reddit schedule (7 cases, all weekday/weekend boundaries)
- YouTube schedule (14 cases including all hour boundaries)
- `normalize()` function (6 cases)
- `wordMatchScore()` (8 cases including threshold and edge cases)
- Domain matching for Focus Lock (8 cases including subdomain and fake-prefix attacks)
- URL cleaning from popup input (6 cases)
- Duration math (5 cases)
- All 15 required files exist
- Manifest permissions and structure (12 checks)
- Zero inline scripts in all 3 HTML files (6 checks)
- All 4 message types wired correctly (8 checks)
- Storage key consistency (2 checks)
- Rule ID non-collision (7 checks)
- Alarm name consistency (2 checks)
- All 4 button event listeners wired (4 checks)
- Article data structure (3 checks)

**Last run result: 111/111 ✅**

---

## Changelog

### v1.0.0 — Initial Release
- Reddit weekday blocking (all day)
- YouTube weekday blocking (1 AM – 4 PM)
- Read-aloud override challenge with real-time speech evaluation
- Custom mascot icon (grumpy medieval monk guard)
- Midnight Vigil UI theme (deep navy + amber)
- Manifest V3 with declarativeNetRequest

### v1.1.0 — Focus Lock + Redesign
- **New:** Focus Lock feature — lock all browsing to 1–3 allowed sites for a custom duration
- **New:** End-of-session browser notification
- **New:** Already-open tab enforcement on Focus Lock start
- **New:** Popup redesign — 380px, dual-accent (amber + indigo), countdown ring
- **Fix:** Moved all inline scripts to external files (CSP compliance)
- **Fix:** Icon files regenerated as proper PNG format
- **Fix:** "Earn access" button event listener wiring
- **Fix:** Pre-opened tab bypass via 60-second active redirect scan
- **Added:** Explicit `content_security_policy` in manifest

---

*Vigil is a personal productivity tool built to help you stay disciplined, not to control you. The lock is only as strong as your commitment to keep it.*
