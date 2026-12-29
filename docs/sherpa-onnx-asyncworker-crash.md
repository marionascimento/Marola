# sherpa-onnx: Electron aborts (SIGABRT) on quit when `OfflineRecognizer.decodeAsync` is still running

Bug report for https://github.com/k2-fsa/sherpa-onnx/issues. It explains why Marola uses only the
synchronous API.

**Versions**

- sherpa-onnx-node 1.13.8 (sherpa-onnx-darwin-arm64 1.13.8)
- Electron 44.7.0 (Node 24.21)
- macOS 26.6.2, Apple M3

**What happens**

If the Electron app quits (`app.quit()`, Cmd+Q or SIGTERM) while a `decodeAsync()` started from the main
process has not finished, the whole app aborts with `libc++abi: terminating due to uncaught exception of type
Napi::Error`. The same happens with `createAsync()`. The synchronous `decode()` path quits cleanly.

**Steps to reproduce**

```js
// main.cjs, run with: npx electron main.cjs
const { app } = require('electron')
const sherpa = require('sherpa-onnx-node')

app.whenReady().then(() => {
  const recognizer = new sherpa.OfflineRecognizer(config) // any offline model, e.g. Parakeet TDT v3 int8
  const wave = sherpa.readWave('some-long-file.wav', false)
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples })
  recognizer.decodeAsync(stream) // not awaited
  app.quit()
})
```

Exit code 1, `Napi::Error`, SIGABRT. Awaiting `decodeAsync` before `app.quit()` exits with 0.

**Stack (main thread)**

```
__cxa_throw
Napi::Error::ThrowAsJavaScriptException() const                 sherpa-onnx.node
Napi::details::WrapCallback<Napi::AsyncWorker::OnWorkComplete...> sherpa-onnx.node
Napi::AsyncWorker::OnWorkComplete(Napi::Env, napi_status)        sherpa-onnx.node
napi_async_cleanup_hook_handle__::Hook(...)                     Electron Framework
node::ThreadPoolWork::ScheduleWork()::lambda
uv__work_done
uv_run
node::Environment::CleanupHandles()
node::Environment::RunCleanup()
node::FreeEnvironment(node::Environment*)
```

**Likely cause**

During `FreeEnvironment`, the pending `AsyncWorker` completes (probably with `napi_cancelled`) and
`OnWorkComplete` tries to resolve or reject the promise in JavaScript. The env is already being torn down,
the call fails, node-addon-api throws a C++ exception (`NAPI_CPP_EXCEPTIONS`) and nobody catches it, so
`std::terminate` aborts the process.

**Possible fix**

Override `OnWorkComplete` (or `OnOK` / `OnError`) in the async workers to return early when
`status == napi_cancelled` or when the env is shutting down, instead of calling into JavaScript.

**Workaround used in Marola**

Only the synchronous API, inside an Electron `utilityProcess`, so blocking does not freeze the UI and the
child process is killed on quit without running async completions.
