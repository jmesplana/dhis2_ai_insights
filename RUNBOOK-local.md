# Local Stack Runbook — DHIS2 + Ollama + AI Insights

Three processes run together. Use three terminals. Start order: **DHIS2 → Ollama → App**.

---

## Prerequisites (one time)

```bash
docker info >/dev/null && echo "Docker OK"   # Docker Desktop must be running
yarn global add @dhis2/cli                     # provides the `d2` command
ollama --version                               # Ollama installed
```

---

## Terminal 1 — DHIS2 (Docker, seeded with Sierra Leone demo data)

```bash
# First run: create cluster AND load Sierra Leone demo DB
d2 cluster up 2.41 --seed
# If seeding fails (no matching dump), pin the DB version:
# d2 cluster up 2.41 --db-version 2.41 --seed
```

- URL: http://localhost:8080
- Login: **admin** / **district**
- First run pulls images + imports DB — takes several minutes.

Subsequent runs (no re-seed):
```bash
d2 cluster up 2.41       # start
d2 cluster down 2.41     # stop
d2 cluster logs 2.41     # tail logs if it misbehaves
```

The Sierra Leone demo DB is rich in EPI/immunisation and disease-surveillance
data — good for both candidate domains, and needs no data-sharing agreement.

---

## Terminal 2 — Ollama (with browser access enabled)

The app (browser, :3000) calls Ollama (:11434) cross-origin, which Ollama blocks
by default. Enable it once, then restart Ollama. This replaces the `ollama-proxy`
folder — you don't need the proxy.

```bash
launchctl setenv OLLAMA_ORIGINS "*"     # dev only; restrict in production
pkill Ollama; open -a Ollama            # restart to pick up the setting

ollama pull llama3                      # default model the app uses
ollama list                             # verify
```

Note: `launchctl setenv` does NOT persist across a Mac reboot. To make permanent,
add `launchctl setenv OLLAMA_ORIGINS "*"` to `~/.zshrc`.

---

## Terminal 3 — AI Insights app

```bash
cd /Users/nsarob/Developer/forks/set0/dhis2_ai_insights-v0
yarn install     # one time
yarn start       # opens http://localhost:3000
```

When prompted for the DHIS2 server, enter **http://localhost:8080**.
The dev server proxies to DHIS2, so there is no DHIS2-side CORS issue.

---

## In the app

1. **Settings** → provider **Ollama**, URL `http://localhost:11434`, Connect,
   select **llama3**, Save.
2. Open the **Ask** tab.
3. Try: *"how many children were vaccinated last month?"*
   → confirmation card → answer.

---

## Health checks

```bash
curl -s http://localhost:8080/api/system/info.json | head -c 120   # DHIS2
curl -s http://localhost:11434/api/tags                            # Ollama
```

## Common issues

| Symptom | Fix |
|---|---|
| `d2` not found | `yarn global add @dhis2/cli`; ensure yarn global bin is on PATH |
| Cluster won't start / port 8080 busy | `d2 cluster down 2.41`; check nothing else on :8080 |
| Seeding fails | add `--db-version <ver>` matching an available demo dump |
| App: "Cannot connect to Ollama" | OLLAMA_ORIGINS not set, or Ollama not restarted after setting it |
| App: model list empty in Settings | `ollama pull llama3`, then reconnect |
| Ask tab: "could not load instance metadata" | DHIS2 not up yet, or wrong server URL in `yarn start` |
