## Why the token refresh fails

The access token expires after **1 hour**, but the refresh runs on a *fixed* timer. If the laptop sleeps, the timer is late.

### Fix

1. Read the expiry time from the token.
2. Refresh one minute before it.
3. Retry once if the server answers `401`.

```ts
export async function getToken(now = Date.now()): Promise<string> {
  const token = await store.read("access");
  // Leave a minute for slow networks.
  if (token.expiresAt - now > 60_000) return token.value;
  return refresh(token);
}
```

| Option | Good | Bad |
| --- | --- | --- |
| Timer | Simple | Breaks after sleep |
| Check on use | Always right | One more read |

> Check that the server clock is right first.

```python
def refresh(token: str) -> dict:
    response = requests.post(URL, json={"token": token}, timeout=5)
    response.raise_for_status()
    return response.json()
```

```mermaid
sequenceDiagram
  App->>Server: refresh
  Server-->>App: new token
```

See https://example.com/docs and ![the diagram](https://example.com/diagram.png).

<script>window.hacked = true</script>
<img src="https://example.com/x.png" onerror="window.hacked = true">
