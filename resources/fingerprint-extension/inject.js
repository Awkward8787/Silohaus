(function () {
  try {
    if (globalThis.Silohaus && globalThis.__SILOHAUS_CONFIG) {
      globalThis.Silohaus.applyFingerprint(globalThis, globalThis.__SILOHAUS_CONFIG)
    }
  } catch {
    /* A fingerprint error must not break the page. */
  }
})()
