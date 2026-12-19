(function (root) {
  function hash(seed) {
    var value = 2166136261
    var text = String(seed)
    for (var i = 0; i < text.length; i++) {
      value ^= text.charCodeAt(i)
      value = Math.imul(value, 16777619)
    }
    return value >>> 0
  }

  function mulberry(seed) {
    var state = seed >>> 0
    return function () {
      state = (state + 0x6d2b79f5) | 0
      var t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function define(object, property, getter) {
    try {
      Object.defineProperty(object, property, { get: getter, configurable: true })
    } catch {
      /* Some hosts lock these properties. */
    }
  }

  var PRIVATE_IP = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|169\.254\.\d{1,3}\.\d{1,3})\b/
  var LOCAL_V6 = /\b(?:fe80:|fd[0-9a-f]{2}:|fc[0-9a-f]{2}:)/i

  function rewriteCandidate(candidate, config) {
    if (!candidate || config.webrtc === 'real') return candidate
    if (config.webrtc === 'disable-udp' && /\btyp host\b/.test(candidate)) return ''
    if (PRIVATE_IP.test(candidate) || LOCAL_V6.test(candidate)) {
      if (!config.exitIp) return ''
      return candidate.replace(PRIVATE_IP, config.exitIp).replace(LOCAL_V6, config.exitIp)
    }
    return candidate
  }

  function applyFingerprint(scope, config) {
    if (!scope || scope.__SILOHAUS_APPLIED || !config) return
    scope.__SILOHAUS_APPLIED = true
    var nav = scope.Navigator && scope.Navigator.prototype
    if (nav) {
      define(nav, 'platform', function () { return config.platform })
      define(nav, 'hardwareConcurrency', function () { return config.cores })
      define(nav, 'deviceMemory', function () { return config.deviceMemory })
      define(nav, 'language', function () { return config.languages[0] })
      define(nav, 'languages', function () { return Object.freeze(config.languages.slice()) })
      define(nav, 'webdriver', function () { return false })
      define(nav, 'maxTouchPoints', function () { return config.maxTouchPoints })
      define(nav, 'userAgent', function () { return config.userAgent })
      if (config.clientHints) {
        var hints = config.clientHints
        define(nav, 'userAgentData', function () {
          return {
            brands: hints.brands,
            mobile: false,
            platform: hints.platform,
            toJSON: function () { return { brands: hints.brands, mobile: false, platform: hints.platform } },
            getHighEntropyValues: function (keys) {
              var full = {
                architecture: hints.architecture,
                bitness: hints.bitness,
                model: hints.model || '',
                platform: hints.platform,
                platformVersion: hints.platformVersion,
                uaFullVersion: hints.fullVersion,
                fullVersionList: hints.fullVersionList,
                wow64: false,
                mobile: false,
                brands: hints.brands
              }
              var out = {}
              for (var i = 0; i < keys.length; i++) if (keys[i] in full) out[keys[i]] = full[keys[i]]
              return Promise.resolve(out)
            }
          }
        })
      }
    }
    var screen = scope.Screen && scope.Screen.prototype
    if (screen && config.screen) {
      define(screen, 'width', function () { return config.screen.width })
      define(screen, 'height', function () { return config.screen.height })
      define(screen, 'availWidth', function () { return config.screen.width })
      define(screen, 'availHeight', function () { return config.screen.availHeight })
      define(screen, 'colorDepth', function () { return config.screen.colorDepth })
      define(screen, 'pixelDepth', function () { return config.screen.colorDepth })
      define(scope, 'devicePixelRatio', function () { return config.screen.scale })
    }
    patchWebGl(scope, config)
    patchMedia(scope, config)
    patchFonts(scope, config)
    if (config.canvasNoise) patchCanvas(scope, config.seed)
    if (config.audioNoise) patchAudio(scope, config.seed)
    if (config.clientRectsNoise) patchRects(scope, config.seed)
    if (config.webrtc && config.webrtc !== 'real') patchWebrtc(scope, config)
  }

  function patchWebGl(scope, config) {
    ;[scope.WebGLRenderingContext, scope.WebGL2RenderingContext].forEach(function (ctor) {
      if (!ctor || !ctor.prototype) return
      var original = ctor.prototype.getParameter
      ctor.prototype.getParameter = function (parameter) {
        if (parameter === 37445) return config.webglVendor
        if (parameter === 37446) return config.webglRenderer
        return original.apply(this, arguments)
      }
    })
  }

  function patchMedia(scope, config) {
    var devices = scope.navigator && scope.navigator.mediaDevices
    if (!devices || !config.media) return
    var random = mulberry(hash(String(config.seed) + ':media'))
    function id() {
      return Math.floor(random() * 1e12).toString(16)
    }
    var list = []
    for (var v = 0; v < config.media.videoIn; v++) list.push({ deviceId: id(), kind: 'videoinput', label: '', groupId: id() })
    for (var a = 0; a < config.media.audioIn; a++) list.push({ deviceId: id(), kind: 'audioinput', label: '', groupId: id() })
    for (var o = 0; o < config.media.audioOut; o++) list.push({ deviceId: id(), kind: 'audiooutput', label: '', groupId: id() })
    devices.enumerateDevices = function () { return Promise.resolve(list.map(function (item) { return Object.assign({}, item) })) }
  }

  function patchFonts(scope, config) {
    var fonts = scope.document && scope.document.fonts
    if (!fonts) return
    var allowed = {}
    ;(config.fonts || []).forEach(function (font) { allowed[String(font).toLowerCase()] = true })
    var generic = { serif: true, 'sans-serif': true, monospace: true, cursive: true, fantasy: true, 'system-ui': true }
    fonts.check = function (font) {
      var family = String(font)
      var quoted = family.match(/["']([^"']+)["']/)
      var name = quoted ? quoted[1] : family.split(/\s+/).slice(1).join(' ') || family
      name = name.replace(/["']/g, '').trim().toLowerCase()
      if (generic[name]) return true
      return Boolean(allowed[name])
    }
  }

  function patchCanvas(scope, seed) {
    var proto = scope.CanvasRenderingContext2D && scope.CanvasRenderingContext2D.prototype
    if (!proto || !proto.getImageData) return
    var original = proto.getImageData
    proto.getImageData = function () {
      var image = original.apply(this, arguments)
      var data = image && image.data
      if (!data) return image
      var random = mulberry(hash(String(seed) + ':canvas'))
      for (var i = 0; i < data.length; i += 16) {
        data[i] = Math.max(0, Math.min(255, data[i] + (random() < 0.5 ? -1 : 1)))
      }
      return image
    }
  }

  function patchAudio(scope, seed) {
    var proto = scope.AudioBuffer && scope.AudioBuffer.prototype
    if (!proto || !proto.getChannelData) return
    var original = proto.getChannelData
    proto.getChannelData = function () {
      var data = original.apply(this, arguments)
      if (data && data.length) data[0] = data[0] + (mulberry(hash(String(seed) + ':audio'))() - 0.5) * 1e-7
      return data
    }
  }

  function patchRects(scope, seed) {
    var proto = scope.Element && scope.Element.prototype
    if (!proto || !proto.getBoundingClientRect) return
    var original = proto.getBoundingClientRect
    var delta = (hash(String(seed) + ':rect') % 100) / 100000
    proto.getBoundingClientRect = function () {
      var rect = original.apply(this, arguments)
      return {
        x: rect.x + delta,
        y: rect.y + delta,
        width: rect.width,
        height: rect.height,
        top: rect.top + delta,
        left: rect.left + delta,
        right: rect.right + delta,
        bottom: rect.bottom + delta,
        toJSON: function () { return this }
      }
    }
  }

  function patchWebrtc(scope, config) {
    var Original = scope.RTCPeerConnection
    if (!Original) return
    function Wrapped(options) {
      var pc = new Original(options)
      var listen = pc.addEventListener
      pc.addEventListener = function (type, listener, extra) {
        if (type !== 'icecandidate') return listen.call(pc, type, listener, extra)
        return listen.call(pc, type, function (event) {
          if (!event || !event.candidate) {
            listener(event)
            return
          }
          var rewritten = rewriteCandidate(event.candidate.candidate, config)
          if (!rewritten) return
          listener({ candidate: { candidate: rewritten, sdpMid: event.candidate.sdpMid, sdpMLineIndex: event.candidate.sdpMLineIndex } })
        }, extra)
      }
      return pc
    }
    scope.RTCPeerConnection = Wrapped
  }

  function evaluateAudit(readings, expected) {
    var checks = []
    function add(check) { checks.push(check) }
    if (expected.proxy) {
      if (!readings.ip) add({ id: 'ip', title: 'Public IP', status: 'fail', required: true, detail: 'No public IP was returned.' })
      else if (!expected.exitIp) add({ id: 'ip', title: 'Public IP', status: 'not_run', required: true, detail: 'No exit IP was recorded when this window opened.' })
      else if (readings.ip === expected.exitIp) add({ id: 'ip', title: 'Public IP', status: 'pass', required: true, detail: readings.ip })
      else add({ id: 'ip', title: 'Public IP', status: 'fail', required: true, detail: 'Saw ' + readings.ip + '. The recorded exit IP is ' + expected.exitIp + '.' })
    } else {
      add({ id: 'ip', title: 'Public IP', status: 'info', required: false, detail: readings.ip ? readings.ip + ' on a direct connection.' : 'No public IP was returned.' })
    }
    if (expected.webrtc === 'real') {
      add({ id: 'webrtc', title: 'WebRTC', status: 'info', required: false, detail: 'WebRTC is set to the real network.' })
    } else {
      var leaked = (readings.candidates || []).some(function (candidate) {
        return PRIVATE_IP.test(candidate) || LOCAL_V6.test(candidate)
      })
      add({
        id: 'webrtc',
        title: 'WebRTC',
        status: leaked ? 'fail' : 'pass',
        required: true,
        detail: leaked ? 'A candidate still contains a local IP.' : 'No local IP in the ICE candidates.'
      })
    }
    if (expected.timezone) {
      add({
        id: 'timezone',
        title: 'Timezone',
        status: readings.timezone === expected.timezone ? 'pass' : 'fail',
        required: true,
        detail: 'Browser ' + (readings.timezone || 'unknown') + '. Expected ' + expected.timezone + '.'
      })
    }
    add({ id: 'ua', title: 'User agent', status: readings.userAgent === expected.userAgent ? 'pass' : 'fail', required: true, detail: readings.userAgent || 'Missing' })
    add({ id: 'hints', title: 'Client hints', status: readings.platform === expected.platform ? 'pass' : 'fail', required: true, detail: readings.platform || 'Missing platform' })
    add({ id: 'webgl', title: 'WebGL', status: readings.webglRenderer === expected.webglRenderer ? 'pass' : 'fail', required: true, detail: readings.webglRenderer || 'Missing renderer' })
    var dns = judgeDnsLeak(readings.dns || null, expected)
    add({
      id: 'dns',
      title: 'DNS resolver',
      status: dns.verdict === 'leak' ? 'fail' : dns.verdict === 'pass' ? 'pass' : dns.verdict === 'warning' ? 'warning' : 'unreachable',
      required: Boolean(expected.proxy),
      detail: dns.detail
    })
    var required = checks.filter(function (check) { return check.required })
    var verdict = 'pass'
    if (required.some(function (check) { return check.status === 'fail' })) verdict = 'fail'
    else if (required.some(function (check) { return check.status === 'not_run' || check.status === 'unreachable' })) verdict = 'incomplete'
    return { verdict: verdict, checks: checks }
  }

  function renderAudit(doc, result) {
    var summary = doc.getElementById('summary')
    var list = doc.getElementById('checks')
    if (!summary || !list) return
    var title = result.verdict === 'pass' ? 'Pass' : result.verdict === 'fail' ? 'Fail' : 'Incomplete'
    summary.className = 'summary ' + result.verdict
    summary.textContent = title
    list.textContent = ''
    result.checks.forEach(function (check) {
      var row = doc.createElement('article')
      row.className = 'check ' + check.status
      var heading = doc.createElement('h2')
      heading.textContent = check.title
      var state = doc.createElement('p')
      state.className = 'state'
      state.textContent = check.status === 'pass' ? 'Pass' : check.status === 'fail' ? 'Fail' : check.status === 'warning' ? 'Warning' : check.status === 'unreachable' ? 'Unreachable' : check.status === 'not_run' ? 'Not run' : 'Info'
      var detail = doc.createElement('p')
      detail.textContent = check.detail
      row.appendChild(heading)
      row.appendChild(state)
      row.appendChild(detail)
      list.appendChild(row)
    })
  }

  function normalizeCountry(value) {
    if (!value) return ''
    var text = String(value).trim().toLowerCase()
    var names = { us: 'us', usa: 'us', 'united states': 'us', de: 'de', germany: 'de', gb: 'gb', uk: 'gb', 'united kingdom': 'gb', fr: 'fr', france: 'fr', jp: 'jp', japan: 'jp', nl: 'nl', netherlands: 'nl', ca: 'ca', canada: 'ca', au: 'au', australia: 'au', sg: 'sg', singapore: 'sg', cn: 'cn', china: 'cn' }
    if (names[text]) return names[text]
    var first = text.split(/[\s,/-]/)[0] || ''
    return names[first] || first
  }

  function judgeDnsLeak(reading, expected) {
    if (!reading || reading.error || !reading.resolverIp) {
      return {
        verdict: 'unreachable',
        detail: (reading && reading.error) || 'The DNS leak endpoint did not return a resolver. This is not a pass.'
      }
    }
    if (expected.directIp && reading.resolverIp === expected.directIp) {
      return { verdict: 'leak', detail: 'Resolver ' + reading.resolverIp + ' is this computer’s direct IP.' }
    }
    if (expected.exitIp && reading.resolverIp === expected.exitIp) {
      return { verdict: 'pass', detail: 'Resolver ' + reading.resolverIp + ' matches the proxy exit.' }
    }
    var resolverCountry = normalizeCountry(reading.resolverCountry)
    var exitCountry = normalizeCountry(expected.exitCountry)
    if (resolverCountry && exitCountry && resolverCountry === exitCountry) {
      return { verdict: 'pass', detail: 'Resolver ' + reading.resolverIp + ' (' + reading.resolverCountry + ') matches the proxy country.' }
    }
    if (resolverCountry && exitCountry) {
      return { verdict: 'warning', detail: 'Resolver ' + reading.resolverIp + ' is in ' + reading.resolverCountry + ', while the proxy exit is ' + expected.exitCountry + '.' }
    }
    return { verdict: 'warning', detail: 'Resolver ' + reading.resolverIp + (reading.resolverAsn ? ' (' + reading.resolverAsn + ')' : '') + '.' }
  }

  root.Silohaus = { applyFingerprint: applyFingerprint, evaluateAudit: evaluateAudit, renderAudit: renderAudit, rewriteCandidate: rewriteCandidate, judgeDnsLeak: judgeDnsLeak }
})(globalThis)
