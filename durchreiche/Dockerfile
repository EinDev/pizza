# syntax=docker/dockerfile:1
#
# Durchreiche – interner Teilen-Dienst des pizza-Playgrounds (PROJEKTE.md §4, K-143) und Stammtisch (SPEC §19).
# Node ohne Abhängigkeiten (kein npm ci), läuft als USER node, Root-Dateisystem read_only (compose.yaml);
# beschreibbar ist nur das Volume /daten.
#
# Gleiches gepinntes Basis-Image wie der Haupt-Dockerfile (Dependabot hält beide frisch).

FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

# Sicherheits-Update: Alpine-Pakete (libcrypto3, libssl3 u. a.) im gepinnten
# Basis-Image können veraltet sein. apk upgrade hält sie auf dem aktuellen Stand.
# Paketmanager entfernen: Der Dienst braucht nur node. Ohne npm/npx/corepack/yarn entfallen auch die
# Lücken in deren mitgelieferten Abhängigkeiten (undici, brace-expansion …) – kein npm-Upgrade nötig.
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules /opt/yarn-* /root/.npm \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg

LABEL org.opencontainers.image.title="pizza-durchreiche" \
      org.opencontainers.image.description="Teilen-Dienst des pizza-Playgrounds (Blobs + Manifeste, Versionen) und Stammtisch (WebSocket-Räume)"

# /daten gehört node: Docker übernimmt Besitzer und Rechte beim ersten Einhängen eines leeren benannten Volumes.
RUN mkdir -p /daten && chown node:node /daten && chmod 700 /daten

WORKDIR /app
COPY regeln.mjs lager.mjs websocket.mjs stammtisch.mjs server.mjs ./

ENV NODE_ENV=production \
    PORT=8291 \
    TEILEN_DATEN=/daten

USER node
EXPOSE 8291

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:8291/healthz || exit 1

# Kein `node --permission`: Das Rechtemodell sperrt fsync, das lager.mjs für dauerhaftes Speichern braucht (Uploads → 400).
CMD ["node", "server.mjs"]
