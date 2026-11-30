# syntax=docker/dockerfile:1
#
# Durchreiche – interner Teilen-Dienst des pizza-Playgrounds (PROJEKTE.md §4, K-143).
# Node ohne Abhängigkeiten (kein npm ci), läuft als USER node, Root-Dateisystem read_only (compose.yaml);
# beschreibbar ist nur das Volume /daten.
#
# Gleiches gepinntes Basis-Image wie der Haupt-Dockerfile (Dependabot hält beide frisch).

ARG NODE_IMAGE=node:24.22.3-alpine3.24
FROM ${NODE_IMAGE}

# Sicherheits-Update: Alpine-Pakete (libcrypto3, libssl3 u. a.) im gepinnten
# Basis-Image können veraltet sein. apk upgrade hält sie auf dem aktuellen
# Stand der Alpine-3.24-Paketquellen.
RUN apk upgrade --no-cache

# npm-Bundle-Update: Das gepinnte Node.js-Image enthält ein älteres npm, dessen
# eigene Abhängigkeiten (undici, brace-expansion) verwundbar sind
# (undici 6.28.0 → 6.29.1, brace-expansion 5.0.9 → 5.0.12).
# Ein explizites npm-Upgrade schreibt /usr/local/lib/node_modules/npm mit der
# gepatchten Version; root führt den Schritt aus.
RUN npm install -g npm@12.2.3 --no-fund --no-audit

LABEL org.opencontainers.image.title="pizza-durchreiche" \
      org.opencontainers.image.description="Teilen-Dienst des pizza-Playgrounds (Blobs + Manifeste, Versionen)"

# /daten gehört node: Docker übernimmt Besitzer und Rechte beim ersten Einhängen eines leeren benannten Volumes.
RUN mkdir -p /daten && chown node:node /daten && chmod 700 /daten

WORKDIR /app
COPY regeln.mjs lager.mjs server.mjs ./

ENV NODE_ENV=production \
    PORT=8291 \
    TEILEN_DATEN=/daten

USER node
EXPOSE 8291

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:8291/healthz || exit 1

CMD ["node", "server.mjs"]
