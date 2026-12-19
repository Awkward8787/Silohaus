(function (root) {
  var PRIVATE_IP = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|0\.0\.0\.0|169\.254\.\d{1,3}\.\d{1,3})$/

  function candidateAddress(candidate) {
    var text = String(candidate)
    var v4 = text.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/)
    if (v4) return v4[1]
    var v6 = text.match(/\b((?:[0-9a-f]{1,4}:){2,7}[0-9a-f:]*)\b/i)
    return v6 ? v6[1] : ''
  }

  function localAddress(ip) {
    if (PRIVATE_IP.test(ip)) return true
    return /^(?:fe80:|f[cd][0-9a-f]{2}:|::1$|::$)/i.test(ip)
  }

  function judgeWebrtc(candidates, expected, origin) {
    var list = candidates || []
    var blocked = expected.webrtc === 'disable-udp' || expected.webrtc === 'disabled' || expected.blockUnproxiedUdp === true
    var extensionOrigin = String(origin || '').indexOf('chrome-extension://') === 0
    var ignoreLocal = blocked && extensionOrigin
    if (!list.length) {
      if (ignoreLocal) return { status: 'pass', detail: 'Protected on web origins (disable_non_proxied_udp active; no public IP leak). Extension-origin local candidates are ignored.' }
      if (blocked) return { status: 'pass', detail: 'Blocked (no UDP candidates)' }
      return { status: 'fail', detail: 'No ICE candidates were gathered, and unproxied UDP is not blocked. This is not a pass.' }
    }
    var leaked = []
    for (var i = 0; i < list.length; i++) {
      var candidate = String(list[i])
      var ip = candidateAddress(candidate)
      if (!ip) continue
      if (localAddress(ip)) {
        if (ignoreLocal) continue
        leaked.push(ip)
        continue
      }
      if (expected.exitIp && ip === expected.exitIp) continue
      leaked.push(ip)
    }
    if (leaked.length) return { status: 'fail', detail: 'WebRTC exposed ' + leaked.join(', ') + ', which is not the proxy exit.' }
    if (ignoreLocal) return { status: 'pass', detail: 'Protected on web origins (disable_non_proxied_udp active; no public IP leak). Extension-origin local candidates are ignored.' }
    return { status: 'pass', detail: 'ICE addresses match the proxy exit.' }
  }

  function normalizeCountry(value) {
    if (!value) return ''
    var text = String(value).trim().toLowerCase()
    var names = { us: 'us', usa: 'us', 'united states': 'us', de: 'de', germany: 'de', gb: 'gb', uk: 'gb', 'united kingdom': 'gb', fr: 'fr', france: 'fr', jp: 'jp', japan: 'jp', nl: 'nl', netherlands: 'nl', ca: 'ca', canada: 'ca', au: 'au', australia: 'au', sg: 'sg', singapore: 'sg', cn: 'cn', china: 'cn' }
    if (names[text]) return names[text]
    var first = text.split(/[\s,/-]/)[0] || ''
    return names[first] || first
  }

  function providerConfirmed(reading, expected) {
    var left = String(reading.resolverAsn || '').toLowerCase()
    var isp = String(expected.exitIsp || '').toLowerCase()
    var asn = String(expected.exitAsn || '').toLowerCase()
    if (!left || (!isp && !asn)) return false
    if (isp && left.indexOf(isp) !== -1) return true
    if (asn && left.indexOf(asn) !== -1) return true
    return false
  }

  function userAgentOk(actual, expected) {
    if (!actual || !expected.userAgent) return false
    var majorMatch = String(expected.userAgent).match(/Chrome\/(\d+)/)
    var major = majorMatch ? majorMatch[1] : ''
    if (!major || actual.indexOf('Chrome/' + major + '.') === -1) return false
    if (expected.userAgent.indexOf('Windows NT') !== -1 && actual.indexOf('Windows NT') === -1) return false
    if (expected.userAgent.indexOf('Macintosh') !== -1 && actual.indexOf('Macintosh') === -1) return false
    if (expected.brand === 'Edge' && !/Edg\/\d/.test(actual)) return false
    return true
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
      if (!providerConfirmed(reading, expected)) {
        return { verdict: 'warning', detail: 'Resolver ' + reading.resolverIp + ' is in the proxy country, but the provider is not confirmed. This is not a pass.' }
      }
      return { verdict: 'pass', detail: 'Resolver ' + reading.resolverIp + ' (' + reading.resolverCountry + ') matches the proxy country and provider.' }
    }
    if (resolverCountry && exitCountry) {
      return { verdict: 'warning', detail: 'Resolver ' + reading.resolverIp + ' is in ' + reading.resolverCountry + ', while the proxy exit is ' + expected.exitCountry + '.' }
    }
    return { verdict: 'warning', detail: 'Resolver ' + reading.resolverIp + (reading.resolverAsn ? ' (' + reading.resolverAsn + ')' : '') + '.' }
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
    var rtc = judgeWebrtc(readings.candidates, expected, readings.origin)
    add({ id: 'webrtc', title: 'WebRTC', status: rtc.status, required: Boolean(expected.proxy), detail: rtc.detail })
    if (expected.timezone) {
      add({
        id: 'timezone',
        title: 'Timezone',
        status: readings.timezone === expected.timezone ? 'pass' : 'fail',
        required: true,
        detail: 'Browser ' + (readings.timezone || 'unknown') + '. Expected ' + expected.timezone + '.'
      })
    }
    add({ id: 'ua', title: 'User agent', status: userAgentOk(readings.userAgent, expected) ? 'pass' : 'fail', required: true, detail: readings.userAgent || 'Missing' })
    add({ id: 'hints', title: 'Client hints', status: readings.platform === expected.platform ? 'pass' : 'fail', required: true, detail: readings.platform || 'Missing platform' })
    add({
      id: 'webgl',
      title: 'WebGL',
      status: expected.spoofGpu === false ? 'info' : readings.webglRenderer ? 'pass' : 'fail',
      required: expected.spoofGpu !== false,
      detail: readings.webglRenderer || 'No WebGL renderer was reported. The engine derives it from the seed.'
    })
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
    else if (checks.some(function (check) { return check.status === 'warning' })) verdict = 'warning'
    else if (required.some(function (check) { return check.status === 'not_run' || check.status === 'unreachable' })) verdict = 'incomplete'
    return { verdict: verdict, checks: checks }
  }

  function renderAudit(doc, result) {
    var summary = doc.getElementById('summary')
    var list = doc.getElementById('checks')
    if (!summary || !list) return
    var title = result.verdict === 'pass' ? 'Pass' : result.verdict === 'fail' ? 'Fail' : result.verdict === 'warning' ? 'Warning' : 'Incomplete'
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

  root.Silohaus = { evaluateAudit: evaluateAudit, renderAudit: renderAudit, judgeDnsLeak: judgeDnsLeak }
})(globalThis)
