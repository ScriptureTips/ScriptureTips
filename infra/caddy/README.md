# The development stack's reverse proxy

Caddy serves the development stack as `https://dev.scripturetips.com` (the web app) and `https://dev.scripture.tips` (the data server). See the [Caddyfile](Caddyfile) and `./dev`. Both names have public DNS records pointing at the development machine's private address, so Let's Encrypt can't reach them to check them over HTTP. Instead, certificates are issued by the **DNS check**, through an **acme-dns** server:

1. Each site's `_acme-challenge` name is a CNAME into `acme.scripture.tips`, a zone delegated to acme-dns.
2. Dev Caddy (built with the `acmedns` plugin, [infra/docker/caddy](../docker/caddy/Dockerfile)) sets the TXT record there through acme-dns's API, and Let's Encrypt reads it.
3. Caddy renews the certificates itself and keeps them in the `caddy-data` volume.

The development machine's own address is never published. Until the setup below is done, `./dev` uses a self-signed certificate instead ([tls-self-signed.caddy](tls-self-signed.caddy)).

## One-off setup

The acme-dns server is not part of this repository: any acme-dns instance you control will do (its zone delegated to it, its API reachable over HTTPS). With one running:

1. **DNS:** delegate a zone to it (`acme.scripture.tips` is the one used for the project's own names), and add a CNAME for each site's challenge name:

   | Name | Type | Value |
   |---|---|---|
   | `_acme-challenge.dev` (in each of the two domains) | CNAME | `{subdomain}.acme.scripture.tips.` |

2. **The account, once:** register with the acme-dns API (`POST /register`). Put `{subdomain}` from the answer into both CNAMEs. One account serves both names. Then save the credentials as `.dev-certs/acme-dns.json`, which is never committed:

```json
{
  "username": "…",
  "password": "…",
  "subdomain": "…",
  "server_url": "https://<your acme-dns API>"
}
```

3. **Then** run `./dev up --lan`. When `.dev-certs/acme-dns.json` exists, `./dev` switches Caddy to [tls-acme-dns.caddy](tls-acme-dns.caddy), and `./dev logs caddy` shows the certificates being obtained.

**Checking:** `dig +short TXT _acme-challenge.dev.scripturetips.com` follows the CNAME to acme-dns (empty until a check is running).

## The extension's demo pages

`https://dev.scripture.tips/demo/` serves `apps/extension/demo` (mounted read-only at `/srv/demo`, answered before the site's pages, never cached). They are for trying the browser extension, so they carry no ScriptureTips script. Only this development Caddyfile has the route: production's data server has no `/demo`.
