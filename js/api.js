// Talks to your private Apps Script web app. Requests are POSTed as plain text so the browser
// sends them without a preflight; cookies are never sent.

export class ApiError extends Error {
  constructor(code, message, extra) { super(message); this.code = code; this.extra = extra; }
}

export function validUrl(u) {
  return /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/\s]+|macros)\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(String(u).trim());
}

const MESSAGES = {
  bad_key: 'The API key was refused. Check it, or run rotateKey() and enter the new one.',
  not_setup: 'The Apps Script isn’t set up yet. Open it and run setup().',
  offline: 'Can’t reach your sheet right now.',
  timeout: 'Your sheet took too long to answer.',
  bad_response: 'That URL didn’t answer like NetWorth+. Check the web app URL, and that access is set to Anyone.'
};

export async function call(cfg, body, timeout = 45000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetch(cfg.apiUrl, {
      method: 'POST',
      body: JSON.stringify(Object.assign({}, body, { key: cfg.apiKey })),
      redirect: 'follow',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal
    });
  } catch (e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new ApiError('timeout', MESSAGES.timeout);
    throw new ApiError('offline', MESSAGES.offline);
  }
  let text;
  try { text = await res.text(); } catch { clearTimeout(timer); throw new ApiError('offline', MESSAGES.offline); }
  clearTimeout(timer);
  let json;
  try { json = JSON.parse(text); } catch { throw new ApiError('bad_response', MESSAGES.bad_response); }
  if (!json || json.ok !== true) {
    const code = (json && json.error) || 'server_error';
    throw new ApiError(code, MESSAGES[code] || (json && json.message) || 'The sheet returned an error.', json && json.extra);
  }
  return json;
}
