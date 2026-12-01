// override.js — Vigil read-aloud evaluation engine
// ═══════════════════════════════════════════════════════════════

const params = new URLSearchParams(window.location.search);
const SITE = params.get('site') || 'reddit';

let recognition = null;
let currentParaIndex = 0;
let completedParas = new Set();
let isListening = false;
let accumulatedTranscript = '';

// ── Build article body ──────────────────────────────────────────

function buildArticle() {
  const body = document.getElementById('article-body');
  document.getElementById('article-title').textContent = VIGIL_ARTICLE.title;
  document.getElementById('para-total').textContent = VIGIL_ARTICLE.paragraphs.length;

  VIGIL_ARTICLE.paragraphs.forEach((text, i) => {
    const block = document.createElement('div');
    block.className = 'para-block';
    block.id = `para-${i}`;

    const num = document.createElement('p');
    num.className = 'para-num';
    num.textContent = `Paragraph ${i + 1}`;

    const p = document.createElement('p');
    p.className = 'para-text';
    p.textContent = text;

    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'para-check');
    check.setAttribute('width', '18');
    check.setAttribute('height', '18');
    check.setAttribute('viewBox', '0 0 24 24');
    check.setAttribute('fill', 'none');
    check.setAttribute('stroke', 'currentColor');
    check.setAttribute('stroke-width', '2.5');
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', '20 6 9 17 4 12');
    check.appendChild(poly);

    block.appendChild(num);
    block.appendChild(p);
    block.appendChild(check);
    body.appendChild(block);
  });
}

buildArticle();

// ── Mode-specific copy ──────────────────────────────────────────
// site=reddit|youtube → earn 30 minutes of access
// site=schedule       → earn the right to apply a looser schedule

const IS_SCHEDULE = SITE === 'schedule';
const SITE_LABELS = { reddit: 'Reddit', youtube: 'YouTube' };

document.getElementById('article-author').textContent = VIGIL_ARTICLE.author;
document.getElementById('article-source').textContent = VIGIL_ARTICLE.source;

if (IS_SCHEDULE) {
  document.title = 'Vigil · Confirm schedule change';
  document.getElementById('intro-eyebrow').textContent = 'Confirm your schedule change';
  document.getElementById('intro-sub').innerHTML =
    'You asked for more free time. Read this article out loud from start to finish, ' +
    'and Vigil will apply your new schedule when you finish.';
  document.getElementById('rule-reward').innerHTML =
    'When you finish, your <strong>new schedule</strong> is applied. Close this tab to keep your current hours.';
  document.getElementById('success-sub').textContent =
    'You read the whole article. Your new schedule is ready to apply.';
  document.getElementById('btn-go-label').textContent = 'Apply new schedule';

  // Nothing to confirm? Say so instead of letting someone read for no reason.
  chrome.storage.local.get('vigil_pending_schedule', ({ vigil_pending_schedule: pending }) => {
    if (pending) return;
    showStartError('No schedule change is waiting. Open the Vigil popup, edit your hours and save. Vigil will bring you back here if the change needs the read-aloud.');
    document.getElementById('btn-start').disabled = true;
  });
} else if (SITE_LABELS[SITE]) {
  document.getElementById('btn-go-label').textContent = `Go to ${SITE_LABELS[SITE]}: 30 minutes`;
}

function showStartError(text) {
  const el = document.getElementById('mic-error');
  el.textContent = text;
  el.style.display = 'block';
}

// ── Start button wired up here (no inline onclick) ──────────────

document.getElementById('btn-start').addEventListener('click', startReading);
document.getElementById('btn-go').addEventListener('click', finishAndGo);

// ── Start reading ───────────────────────────────────────────────

// Brave exposes webkitSpeechRecognition but strips the Google speech service
// behind it, so it never returns words — only 'network' errors.
let isBrave = false;
if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
  navigator.brave.isBrave().then(v => { isBrave = !!v; }).catch(() => {});
}

// Which speech engine is running:
//   'web'     — the browser's Web Speech API (Chrome: Google's servers, most accurate)
//   'offline' — Vigil's bundled Vosk engine (on-device; used in Brave or as a fallback)
let engine = null;

function hasWebSpeech() {
  return ('webkitSpeechRecognition' in window) || ('SpeechRecognition' in window);
}

function startReading() {
  fatalError = null;
  networkErrors = 0;
  document.getElementById('mic-error').style.display = 'none';
  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('reading-screen').style.display = 'block';
  document.getElementById('live-feedback').style.display = 'block';

  // Resume where you left off if a previous attempt stopped with an error.
  activateParagraph(currentParaIndex);

  if (isBrave || !hasWebSpeech()) startOffline();
  else startRecognition();
}

// ── Offline engine ──────────────────────────────────────────────

function startOffline(note) {
  engine = 'offline';
  clearTimeout(restartTimer);
  restartTimer = null;
  if (recognition) {
    recognition.onend = recognition.onerror = recognition.onresult = recognition.onstart = null;
    try { recognition.abort(); } catch (e) {}
    recognition = null;
  }
  document.getElementById('fb-interim').textContent = note || 'Getting the offline speech engine ready…';

  OfflineSpeech.start({
    onStatus: (state) => {
      if (state === 'loading') {
        setMicState(false);
        document.getElementById('mic-label').textContent = 'Loading speech model…';
      } else {
        isListening = true;
        setMicState(true);
        document.getElementById('fb-interim').textContent = 'Go ahead, start reading the highlighted paragraph.';
      }
    },
    onPartial: handleInterim,
    onResult: handleFinal,
  }).catch((e) => {
    if (fatalError) return;
    fatalError = 'offline';
    showFatal(e.message || String(e));
  });
}

// Stop listening and send the reader back to the start screen with an explanation.
function showFatal(message) {
  clearTimeout(restartTimer);
  restartTimer = null;
  try { recognition && recognition.abort(); } catch (e) {}
  OfflineSpeech.stop();
  setMicState(false, true);
  document.getElementById('live-feedback').style.display = 'none';
  document.getElementById('reading-screen').style.display = 'none';
  document.getElementById('start-screen').style.display = 'flex';
  showStartError(message);
  const label = document.querySelector('#btn-start');
  label.lastChild.textContent = completedParas.size ? ' Try again (keeps your progress)' : ' Try again';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function activateParagraph(index) {
  document.querySelectorAll('.para-block').forEach(b => b.classList.remove('active'));
  const block = document.getElementById(`para-${index}`);
  if (block) {
    block.classList.add('active');
    block.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  currentParaIndex = index;
  accumulatedTranscript = '';
}

// ── Speech recognition ──────────────────────────────────────────

const FATAL_ERRORS = {
  'not-allowed':         'Microphone access was blocked. Allow the microphone for this page (click the icon in the address bar), then reload.',
  'service-not-allowed': 'Speech recognition is turned off in this browser. Open this page in Google Chrome to do the read-aloud.',
  'audio-capture':       'No microphone was found. Plug one in or check your system sound settings, then reload.',
  'language-not-supported': 'Speech recognition for English (US) isn\'t available in this browser.',
};

let fatalError = null;
let restartTimer = null;
let networkErrors = 0;   // consecutive 'network' errors with no words heard
let heardAnything = false;


function isFinished() {
  return completedParas.size >= VIGIL_ARTICLE.paragraphs.length;
}

// Restart from exactly one place (onend) so we never call start() twice.
function scheduleRestart(delay) {
  if (fatalError || isFinished() || restartTimer) return;
  restartTimer = setTimeout(() => {
    restartTimer = null;
    try { recognition.start(); } catch (e) { /* already running */ }
  }, delay);
}

function startRecognition() {
  engine = 'web';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';
  recognition.maxAlternatives = 3;

  recognition.onstart = () => {
    isListening = true;
    setMicState(true);
  };

  recognition.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    console.warn('[Vigil] Speech error:', e.error);
    if (FATAL_ERRORS[e.error]) {
      fatalError = e.error;
      showFatal(FATAL_ERRORS[e.error]);
      return;
    }
    if (e.error === 'network') {
      networkErrors++;
      // In Brave this fails on every attempt; elsewhere give a flaky connection a few tries.
      const limit = (isBrave || !heardAnything) ? 2 : 5;
      if (networkErrors >= limit) {
        // The browser's speech service is unreachable (or missing, as in Brave):
        // carry on with Vigil's own on-device engine instead of giving up.
        startOffline('The browser\'s speech service isn\'t responding. Switching to Vigil\'s offline engine…');
        return;
      }
      document.getElementById('fb-interim').textContent = 'Connection to the speech service dropped. Retrying…';
    }
    // Other recoverable errors are retried by onend.
  };

  recognition.onend = () => {
    isListening = false;
    if (!fatalError) setMicState(false);
    scheduleRestart(400);
  };

  recognition.onresult = (event) => {
    let interimText = '';
    let finalText = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) {
        finalText += result[0].transcript + ' ';
      } else {
        interimText += result[0].transcript;
      }
    }

    if (interimText) handleInterim(interimText);
    if (finalText.trim()) handleFinal(finalText);
  };

  try { recognition.start(); } catch (e) { scheduleRestart(400); }
}

// ── Shared transcript handling (both engines) ───────────────────

function handleInterim(text) {
  heardAnything = true;
  networkErrors = 0;
  document.getElementById('fb-interim').textContent = text;
}

function handleFinal(text) {
  heardAnything = true;
  networkErrors = 0;
  if (isFinished() || !text.trim()) return;
  accumulatedTranscript += ' ' + text.trim();
  document.getElementById('fb-final').textContent = '…' + accumulatedTranscript.trim().slice(-120);
  evaluateParagraph(accumulatedTranscript, currentParaIndex);
}

// ── Evaluation engine ───────────────────────────────────────────

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordMatchScore(spoken, target) {
  const spokenWords = normalize(spoken).split(' ');
  const targetWords = normalize(target).split(' ');

  if (targetWords.length === 0) return 0;

  let matchCount = 0;
  const spokenSet = new Set(spokenWords);

  for (const word of targetWords) {
    if (word.length < 3) { matchCount++; continue; }
    if (spokenSet.has(word)) matchCount++;
  }

  return matchCount / targetWords.length;
}

function evaluateParagraph(spokenText, paraIndex) {
  const target = VIGIL_ARTICLE.paragraphs[paraIndex];
  if (!target) return;

  const score = wordMatchScore(spokenText, target);
  const threshold = 0.72;

  updateEvalBadge(score, threshold);

  if (score >= threshold) {
    markParagraphDone(paraIndex);
  }
}

function updateEvalBadge(score, threshold) {
  const badge = document.getElementById('eval-badge');
  const pct = Math.round(score * 100);

  if (score >= threshold) {
    badge.className = 'eval-badge ok';
    badge.textContent = `\u2713 ${pct}% match`;
  } else if (score >= 0.35) {
    badge.className = 'eval-badge warn';
    badge.textContent = `${pct}% \u2014 keep going`;
  } else {
    badge.className = 'eval-badge idle';
    badge.textContent = 'Listening\u2026';
  }
}

function markParagraphDone(index) {
  if (completedParas.has(index)) return;
  completedParas.add(index);

  const block = document.getElementById(`para-${index}`);
  if (block) {
    block.classList.remove('active');
    block.classList.add('done');
  }

  updateProgress();

  const next = index + 1;
  if (next < VIGIL_ARTICLE.paragraphs.length) {
    activateParagraph(next);
    document.getElementById('fb-interim').textContent = '\u2014';
    document.getElementById('fb-final').textContent = '\u2014';
    document.getElementById('eval-badge').className = 'eval-badge idle';
    document.getElementById('eval-badge').textContent = 'Listening\u2026';
  } else {
    onArticleComplete();
  }
}

function updateProgress() {
  const done = completedParas.size;
  const total = VIGIL_ARTICLE.paragraphs.length;
  const pct = Math.round((done / total) * 100);

  const circumference = 2 * Math.PI * 18;
  const offset = circumference - (pct / 100) * circumference;
  document.getElementById('ring-fill').style.strokeDashoffset = offset;
  document.getElementById('ring-pct').textContent = `${pct}%`;
  document.getElementById('para-done').textContent = done;
}

function setMicState(active, error = false) {
  const dot = document.getElementById('mic-dot');
  const label = document.getElementById('mic-label');
  const wave = document.getElementById('mic-wave');
  dot.classList.toggle('listening', active);
  dot.classList.toggle('error', error);
  wave.classList.toggle('active', active);
  label.textContent = error ? 'Mic unavailable'
    : active ? (engine === 'offline' ? 'Listening (offline)' : 'Listening')
    : 'Reconnecting\u2026';
}

// ── Completion ──────────────────────────────────────────────────

function onArticleComplete() {
  clearTimeout(restartTimer);
  OfflineSpeech.stop();
  if (recognition) {
    try { recognition.stop(); } catch(e){}
  }
  document.getElementById('live-feedback').style.display = 'none';
  setMicState(false);
  document.getElementById('mic-label').textContent = 'Done';
  document.getElementById('success-overlay').classList.add('show');
}

function finishAndGo() {
  const btn = document.getElementById('btn-go');
  btn.disabled = true;

  if (IS_SCHEDULE) {
    chrome.runtime.sendMessage({ type: 'APPLY_PENDING_SCHEDULE' }, (response) => {
      if (response && response.success) {
        document.querySelector('.success-title').textContent = 'Schedule updated.';
        document.getElementById('success-sub').textContent = 'Your new hours are live. You can close this tab.';
        btn.style.display = 'none';
        setTimeout(() => chrome.tabs.getCurrent(tab => tab && chrome.tabs.remove(tab.id)), 2500);
      } else {
        document.getElementById('success-sub').textContent = (response && response.error) || 'Something went wrong applying the schedule.';
        btn.disabled = false;
      }
    });
    return;
  }

  chrome.runtime.sendMessage({ type: 'GRANT_OVERRIDE', site: SITE }, (response) => {
    if (response && response.success) {
      window.location.href = SITE === 'youtube' ? 'https://www.youtube.com' : 'https://www.reddit.com';
    } else {
      btn.disabled = false;
    }
  });
}
