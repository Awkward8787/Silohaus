(function () {
  var config = globalThis.__SILOHAUS_CONFIG || { expected: {} }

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
    try {
      var response = await withTimeout(fetch('https://edns.ip-api.com/json', { cache: 'no-store' }), 8000)
      if (!response.ok) return { error: 'edns.ip-api.com returned HTTP ' + response.status }
      var data = await response.json()
      var dns = data && data.dns
      if (!dns || !dns.ip) return { error: 'edns.ip-api.com returned no resolver IP' }
      var geo = dns.geo || ''
      return { resolverIp: dns.ip, resolverCountry: geo.split(' - ')[0] || '', resolverAsn: geo }
    } catch (error) {
      return { error: error && error.message ? error.message : 'The DNS leak endpoint could not be reached' }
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
    var readings = {
      ip: network.ip,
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
      summary.textContent = 'Fail'
    }
  })
})()
