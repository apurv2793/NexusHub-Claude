// NexusHub prototype data layer (docs/FRONTEND-API.md).
// One prototype, two places:
//  - in Claude Design: set window.NX_FIXTURES (sample data from scripts/ui-fixtures.ts) before this
//    script; reads come from it and writes are answered as practice, so nothing real changes;
//  - at /proto/<name>/ on the NexusHub server: the same calls hit the real /api/v1 with your sign-in.
(function () {
  var sample = function () { return window.NX_FIXTURES; };

  async function req(method, path, body) {
    var fx = sample();
    if (fx) {
      if (method !== 'GET') return { ok: true, practice: true, note: 'Sample mode: nothing was changed.' };
      var key = path.split('?')[0];
      if (!(key in fx)) throw Object.assign(new Error('No sample data for ' + key), { status: 404 });
      return JSON.parse(JSON.stringify(fx[key]));
    }
    var res = await fetch('/api/v1' + path, {
      method: method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    var data = await res.json().catch(function () { return null; });
    if (!res.ok) {
      var msg = (data && (data.error && (data.error.message || data.error))) || res.statusText;
      throw Object.assign(new Error(res.status === 401 ? 'Sign in needed' : String(msg)), { status: res.status, data: data });
    }
    return data;
  }

  // Live debate updates. Returns a function that stops listening. Sample mode: no events.
  var EVENTS = ['initial_state', 'round_started', 'turn_started', 'turn_completed', 'round_completed',
    'clarification_requested', 'clarification_answered', 'workflow_completed', 'workflow_error'];
  function stream(workflowId, onEvent) {
    if (sample()) return function () {};
    var es = new EventSource('/api/v1/workflows/' + encodeURIComponent(workflowId) + '/stream');
    EVENTS.forEach(function (type) {
      es.addEventListener(type, function (e) {
        var data = null;
        try { data = JSON.parse(e.data); } catch (_) { /* keep null */ }
        onEvent(type, data);
      });
    });
    return function () { es.close(); };
  }

  window.nx = {
    mode: function () { return sample() ? 'sample' : 'live'; },
    get: function (p) { return req('GET', p); },
    post: function (p, b) { return req('POST', p, b === undefined ? {} : b); },
    put: function (p, b) { return req('PUT', p, b === undefined ? {} : b); },
    del: function (p) { return req('DELETE', p); },
    signIn: function (token) { return req('POST', '/auth/login', { token: token }); },
    stream: stream,
  };
})();
