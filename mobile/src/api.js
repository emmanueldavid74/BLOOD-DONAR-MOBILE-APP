const configuredApiUrl = (process.env.EXPO_PUBLIC_API_URL || '').trim();
const apiBaseUrl = configuredApiUrl.replace(/\/+$/, '');

export async function apiRequest(route, { method = 'GET', token, body, params } = {}) {
  if (!apiBaseUrl) {
    throw new Error(
      'Backend address is not configured. Set EXPO_PUBLIC_API_URL in mobile/.env.local, then restart Expo.',
    );
  }

  const query = new URLSearchParams({ route });
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        query.set(key, String(value));
      }
    });
  }

  let response;
  try {
    response = await fetch(`${apiBaseUrl}/index.php?${query.toString()}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error(
      'Could not reach the BBDMS server. Check your computer and phone are on the same Wi-Fi and the API URL is correct.',
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`The server returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok || payload.ok !== true) {
    const message = payload.error || `The request failed (HTTP ${response.status}).`;
    if (response.status === 404) {
      throw new Error(`${message} Requested endpoint: ${method} ${route}.`);
    }
    throw new Error(message);
  }

  return payload.data;
}

export function getApiBaseUrl() {
  return apiBaseUrl;
}
