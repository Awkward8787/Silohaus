(function () {
  var config = globalThis.__SILOHAUS_CHECK__ || globalThis.__SILOHAUS_CONFIG || { expected: {} }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise(function (_resolve, reject) {
        setTimeout(function () { reject(new Error('timeout')) }, ms)
      })
    ])
  }

  async function publicIp() {
    var urls = ['https://ipinfo.io/json', 'https://ipapi.co/json/', 'http://ip-api.com/json']
    for (var i = 0; i < urls.length; i++) {
      try {
        var response = await withTimeout(fetch(urls[i], { cache: 'no-store' }), 5000)
        if (!response.ok) continue
        var data = await response.json()
        var ip = data.ip || data.query
        if (ip) return { ip: ip, timezone: data.timezone || null }
      } catch {
        /* Try the next lookup. */
      }
    }
    return { ip: null, timezone: null }
  }

  function webrtcCandidates() {
    return new Promise(function (resolve) {
      if (!globalThis.RTCPeerConnection) {
        resolve([])
        return
      }
      var found = []
      var pc
      try {
        pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
      } catch {
        resolve([])
        return
      }
      var timer = setTimeout(finish, 4000)
      function finish() {
        clearTimeout(timer)
        try { pc.close() } catch { /* already closed */ }
        resolve(found)
      }
      pc.addEventListener('icecandidate', function (event) {
        if (!event.candidate) finish()
        else found.push(event.candidate.candidate)
      })
      pc.createDataChannel('silohaus')
      pc.createOffer().then(function (offer) { return pc.setLocalDescription(offer) }).catch(finish)
    })
  }

  async function dnsLeak() {
    var errors = []
    try {
      var response = await withTimeout(fetch('https://edns.ip-api.com/json', { cache: 'no-store' }), 8000)
      if (response.ok) {
        var data = await response.json()
        var dns = data && data.dns
        if (dns && dns.ip) {
          var geo = dns.geo || ''
          return { resolverIp: dns.ip, resolverCountry: geo.split(' - ')[0] || '', resolverAsn: geo }
        }
        errors.push('edns.ip-api.com returned no resolver IP')
      } else {
        errors.push('edns.ip-api.com returned HTTP ' + response.status)
      }
    } catch (error) {
      errors.push(error && error.message ? error.message : 'edns.ip-api.com could not be reached')
    }
    var id = String(Date.now())
    for (var probe = 1; probe <= 3; probe++) {
      try {
        await withTimeout(fetch('https://' + probe + '.' + id + '.bash.ws', { cache: 'no-store' }), 4000)
      } catch {
        /* The hostname lookup is the measurement. */
      }
    }
    try {
      var bash = await withTimeout(fetch('https://bash.ws/dnsleak/test/' + id + '?json', { cache: 'no-store' }), 8000)
      if (!bash.ok) return { error: errors.concat(['bash.ws returned HTTP ' + bash.status]).join(' ') }
      var rows = await bash.json()
      var resolvers = []
      if (rows && rows.length) {
        for (var index = 0; index < rows.length; index++) {
          if (rows[index] && rows[index].type === 'dns' && rows[index].ip) {
            resolvers.push({ ip: rows[index].ip, country: rows[index].country_name || rows[index].country || '', asn: rows[index].asn || '' })
          }
        }
      }
      if (!resolvers.length) return { error: errors.concat(['bash.ws returned no DNS resolver']).join(' ') }
      return { resolverIp: resolvers[0].ip, resolverCountry: resolvers[0].country, resolverAsn: resolvers[0].asn, resolvers: resolvers }
    } catch (error) {
      errors.push(error && error.message ? error.message : 'bash.ws could not be reached')
      return { error: errors.join(' ') }
    }
  }

  async function main() {
    var network = await publicIp()
    var candidates = await webrtcCandidates()
    var gl
    var renderer = ''
    try {
      var canvas = document.createElement('canvas')
      gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
      if (gl) {
        var debug = gl.getExtension('WEBGL_debug_renderer_info')
        renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : ''
      }
    } catch {
      renderer = ''
    }
    var hints = navigator.userAgentData
    var dns = await dnsLeak()
    var lede = document.getElementById('lede')
    if (lede) {
      lede.textContent = 'These readings come from this browser window. Engine ' + (config.engineLabel || 'unknown') + '. Seed ' + (config.fingerprintSeed || '') + '.'
    }
    var readings = {
      ip: network.ip,
      origin: globalThis.location ? globalThis.location.origin : '',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      userAgent: navigator.userAgent,
      platform: hints ? hints.platform : '',
      webglRenderer: renderer,
      candidates: candidates,
      dns: dns
    }
    var result = globalThis.Silohaus.evaluateAudit(readings, config.expected || {})
    if (network.timezone && config.expected && config.expected.timezone && network.timezone !== config.expected.timezone) {
      result.checks.push({
        id: 'geo-timezone',
        title: 'IP timezone',
        status: 'fail',
        required: false,
        detail: 'The lookup reported ' + network.timezone + ', which does not match this window.'
      })
      result.verdict = 'fail'
    }
    globalThis.Silohaus.renderAudit(document, result)
  }

  main().catch(function () {
    var summary = document.getElementById('summary')
    if (summary) {
      summary.className = 'summary fail'
      summary.textContent = 'Fail: the check did not finish'
    }
  })
})()
