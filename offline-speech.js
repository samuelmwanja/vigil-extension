// offline-speech.js — on-device speech recognition for the read-aloud challenge.
//
// Uses Vosk (Kaldi compiled to WebAssembly, vendor/vosk) with a small US-English
// model bundled in models/. Audio never leaves the computer. This is what makes
// the read-aloud work in Brave, which ships the Web Speech API without the
// Google service behind it.

const OfflineSpeech = (() => {
  const LIB_URL   = chrome.runtime.getURL('vendor/vosk/vosk.js');
  const MODEL_URL = chrome.runtime.getURL('models/vosk-model-small-en-us-0.15.tar.gz');
  const LOAD_TIMEOUT_MS = 120000;

  let modelPromise = null;
  let ctx = null, stream = null, source = null, processor = null, recognizer = null;

  function loadLibrary() {
    if (window.Vosk) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = LIB_URL;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Vigil could not load its offline speech engine. Try reloading the extension.'));
      document.head.appendChild(s);
    });
  }

  // Load the model once per page; later calls reuse it.
  function loadModel() {
    if (modelPromise) return modelPromise;
    modelPromise = loadLibrary().then(() => new Promise((resolve, reject) => {
      const model = new window.Vosk.Model(MODEL_URL);
      const timer = setTimeout(() => reject(new Error('The offline speech model took too long to load. Reload the page and try again.')), LOAD_TIMEOUT_MS);
      model.on('load', (msg) => {
        clearTimeout(timer);
        msg.result ? resolve(model) : reject(new Error('The offline speech model failed to load. Try reloading the extension.'));
      });
      model.on('error', (msg) => {
        clearTimeout(timer);
        reject(new Error('Offline speech engine error: ' + (msg.error || 'unknown')));
      });
    }));
    modelPromise.catch(() => { modelPromise = null; });
    return modelPromise;
  }

  /**
   * Start listening.
   * Call synchronously from a click handler so the AudioContext is allowed to start.
   * handlers: { onPartial(text), onResult(text), onStatus('loading'|'listening') }
   * Rejects with an Error whose message is ready to show the user.
   */
  async function start(handlers) {
    stop();
    ctx = new AudioContext();
    handlers.onStatus && handlers.onStatus('loading');

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      stop();
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) {
        throw new Error('Microphone access was blocked. Allow the microphone for this page (click the icon in the address bar), then try again.');
      }
      if (e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) {
        throw new Error('No microphone was found. Plug one in or check your system sound settings, then try again.');
      }
      throw new Error('Could not open the microphone: ' + (e && e.message ? e.message : e));
    }

    let model;
    try {
      model = await loadModel();
    } catch (e) {
      stop();
      throw e;
    }
    if (!ctx) throw new Error('Stopped.');      // stop() was called while loading
    if (ctx.state === 'suspended') await ctx.resume();

    recognizer = new model.KaldiRecognizer(ctx.sampleRate);
    recognizer.on('partialresult', (m) => {
      const t = m.result && m.result.partial;
      if (t) handlers.onPartial && handlers.onPartial(t);
    });
    recognizer.on('result', (m) => {
      const t = m.result && m.result.text;
      if (t) handlers.onResult && handlers.onResult(t);
    });

    source = ctx.createMediaStreamSource(stream);
    // ScriptProcessor is deprecated but needs no extra module file, which keeps the
    // MV3 CSP simple. 4096 frames ≈ 85 ms at 48 kHz.
    processor = ctx.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (e) => {
      if (!recognizer) return;
      try { recognizer.acceptWaveform(e.inputBuffer); } catch (err) { console.warn('[Vigil] offline audio chunk dropped', err); }
    };
    source.connect(processor);
    processor.connect(ctx.destination); // must be connected to run; we never write output, so it's silent

    handlers.onStatus && handlers.onStatus('listening');
  }

  function stop() {
    try { processor && processor.disconnect(); } catch (e) {}
    try { source && source.disconnect(); } catch (e) {}
    try { stream && stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { recognizer && recognizer.remove(); } catch (e) {}
    try { ctx && ctx.state !== 'closed' && ctx.close(); } catch (e) {}
    processor = source = stream = recognizer = ctx = null;
  }

  return { start, stop, preload: loadModel };
})();
