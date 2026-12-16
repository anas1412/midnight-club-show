// The Babylon build: one measuring harness for both builds. It knows nothing about either engine.
// Loaded first by the Babylon build page; pasted into the three.js build's console before measuring it.
//   - CPU time per frame: main-thread time inside each requestAnimationFrame callback.
//   - Frame time: time between successive callbacks.
//   - Draw calls: draw commands issued from JavaScript during the frame, counted on the WebGL2
//     context and the WebGPU encoders' prototypes. Under WebGPU snapshot rendering the scene's draws
//     are replayed from recorded bundles, so those are counted separately (executeBundles calls, and
//     the draws recorded into bundles when they are recorded).
// window.__measure(seconds) resolves to the summary; window.__frameLog holds per-frame samples.
(function () {
  if (window.__measure) return;
  const counts = { draws: 0, bundleDraws: 0, executeBundles: 0 };
  const wrap = (proto, names, key) => {
    if (!proto) return;
    for (const n of names) {
      const orig = proto[n];
      if (typeof orig !== 'function') continue;
      proto[n] = function (...args) { counts[key]++; return orig.apply(this, args); };
    }
  };
  if (window.WebGL2RenderingContext) wrap(WebGL2RenderingContext.prototype, ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'], 'draws');
  if (window.WebGLRenderingContext) wrap(WebGLRenderingContext.prototype, ['drawElements', 'drawArrays'], 'draws');
  if (window.GPURenderPassEncoder) wrap(GPURenderPassEncoder.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'], 'draws');
  if (window.GPURenderBundleEncoder) wrap(GPURenderBundleEncoder.prototype, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'], 'bundleDraws');
  if (window.GPURenderPassEncoder) {
    const orig = GPURenderPassEncoder.prototype.executeBundles;
    GPURenderPassEncoder.prototype.executeBundles = function (bundles) { counts.executeBundles++; counts.bundleReplays = (counts.bundleReplays || 0) + bundles.length; return orig.call(this, bundles); };
  }

  const frames = [];
  window.__frameLog = frames;
  // One rAF loop can have several callbacks per displayed frame (the engine's render loop and the
  // audio engine's updater both animate themselves). Callbacks given the same timestamp are one
  // displayed frame: their CPU time and draws add up, and only the first starts a new interval.
  let lastT = 0, cur = null;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (!cur || cur.t !== t) {
      cur = { t, at: performance.now(), interval: lastT ? t - lastT : 0, cpu: 0, draws: 0, bundleDraws: 0, executeBundles: 0, bundleReplays: 0 };
      lastT = t;
      frames.push(cur);
      if (frames.length > 4000) frames.splice(0, 1000);
    }
    counts.draws = 0; counts.bundleDraws = 0; counts.executeBundles = 0; counts.bundleReplays = 0;
    const start = performance.now();
    cb(t);
    cur.cpu += performance.now() - start;
    cur.draws += counts.draws; cur.bundleDraws += counts.bundleDraws; cur.executeBundles += counts.executeBundles; cur.bundleReplays += counts.bundleReplays;
  });

  const stat = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
    return { mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3), p50: +at(0.5).toFixed(3), p95: +at(0.95).toFixed(3), max: +s[s.length - 1].toFixed(3) };
  };
  window.__measure = (seconds = 10) => new Promise((done) => {
    const from = performance.now();
    setTimeout(() => {
      const f = frames.filter((x) => x.at >= from && x.interval > 0);
      done({ frames: f.length, seconds, frameMs: stat(f.map((x) => x.interval)), cpuMs: stat(f.map((x) => x.cpu)), drawsPerFrame: stat(f.map((x) => x.draws)), bundleDrawsRecorded: stat(f.map((x) => x.bundleDraws)), executeBundlesPerFrame: stat(f.map((x) => x.executeBundles)), bundlesReplayedPerFrame: stat(f.map((x) => x.bundleReplays)) });
    }, seconds * 1000);
  });
})();
