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

// ── Start button wired up here (no inline onclick) ──────────────

document.getElementById('btn-start').addEventListener('click', startReading);
document.getElementById('btn-go').addEventListener('click', finishAndGo);

// ── Start reading ───────────────────────────────────────────────

function startReading() {
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
    alert('Your browser does not support the Speech Recognition API.\nPlease use Chrome or Brave.');
    return;
  }

  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('reading-screen').style.display = 'block';
  document.getElementById('live-feedback').style.display = 'block';

  activateParagraph(0);
  startRecognition();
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

function startRecognition() {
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
    if (e.error === 'no-speech') return;
    console.error('[Vigil] Speech error:', e.error);
    setMicState(false);
    if (e.error !== 'aborted' && completedParas.size < VIGIL_ARTICLE.paragraphs.length) {
      setTimeout(() => recognition.start(), 800);
    }
  };

  recognition.onend = () => {
    isListening = false;
    setMicState(false);
    if (completedParas.size < VIGIL_ARTICLE.paragraphs.length) {
      setTimeout(() => {
        try { recognition.start(); } catch(e) {}
      }, 400);
    }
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

    if (interimText) {
      document.getElementById('fb-interim').textContent = interimText;
    }

    if (finalText.trim()) {
      accumulatedTranscript += ' ' + finalText.trim();
      document.getElementById('fb-final').textContent = accumulatedTranscript.trim().slice(-120) + '…';
      evaluateParagraph(accumulatedTranscript, currentParaIndex);
    }
  };

  recognition.start();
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

function setMicState(active) {
  const dot = document.getElementById('mic-dot');
  const label = document.getElementById('mic-label');
  const wave = document.getElementById('mic-wave');
  if (active) {
    dot.classList.add('listening');
    label.textContent = 'Listening';
    wave.classList.add('active');
  } else {
    dot.classList.remove('listening');
    label.textContent = 'Reconnecting\u2026';
    wave.classList.remove('active');
  }
}

// ── Completion ──────────────────────────────────────────────────

function onArticleComplete() {
  if (recognition) {
    try { recognition.stop(); } catch(e){}
  }
  document.getElementById('live-feedback').style.display = 'none';
  document.getElementById('success-overlay').classList.add('show');
}

function finishAndGo() {
  chrome.runtime.sendMessage({ type: 'GRANT_OVERRIDE', site: SITE }, (response) => {
    if (response && response.success) {
      const destination = SITE === 'reddit'
        ? 'https://www.reddit.com'
        : 'https://www.youtube.com';
      window.location.href = destination;
    }
  });
}
