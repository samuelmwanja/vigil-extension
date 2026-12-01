# Vosk (offline speech recognition)

Used by `offline-speech.js` so the read-aloud challenge works without the
browser's Web Speech API (Brave ships that API without the Google service
behind it). Everything runs on-device; no audio leaves the computer.

| Piece | Source | Licence |
|---|---|---|
| `vosk.js`, `vosk-worker.js` | [`vosk-browser`](https://github.com/ccoreilly/vosk-browser) 0.0.8 from npm, `sha512-df9MuChirUGKxP/+4k8tBV6hJOic8IRdJXv64+ET0Ue5CddOzLZINiHOWCka765gBzHJWNtQKgaYakS0FXZIJA==` | Apache-2.0 |
| `../../models/vosk-model-small-en-us-0.15.tar.gz` | [alphacephei.com/vosk/models](https://alphacephei.com/vosk/models), tar.gz repack hosted by vosk-browser | Apache-2.0 |

## Patches for Manifest V3

MV3 extension pages only allow `script-src 'self' 'wasm-unsafe-eval'`, so the
stock build fails. `build/patch.js` applies these changes:

1. **Worker:** `vosk.js` inlines its worker as base64 and starts it from a
   `blob:` URL. The worker is extracted to `vosk-worker.js` (`build/extract.js`)
   and loaded from the extension instead.
2. **Embind code generation:** the Emscripten glue builds three functions from
   strings (`new Function`): `createNamedFunction`, `craftInvokerFunction` and
   `__emval_get_method_caller`. Each is replaced by an equivalent closure (the
   same approach as Emscripten's `DYNAMIC_EXECUTION=0` mode).

Rebuild from a fresh npm tarball:

```bash
node build/extract.js package/dist/vosk.js /tmp/vosk-worker.raw.js
node build/patch.js package/dist/vosk.js /tmp/vosk-worker.raw.js vendor/vosk
```
