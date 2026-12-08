# Site web de Jubila : page d'accueil (jubila.org), régie en mode navigateur (app.jubila.org), télécommande PWA et relais
# WebSocket qui relie les téléphones à la régie par Internet.
# La coque Tauri et le moteur Rust ne sont pas construits ici :
# dans un navigateur, la régie bascule sur son moteur JavaScript de secours.

FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/desktop/package.json apps/desktop/package.json
COPY apps/remote/package.json apps/remote/package.json
COPY apps/relay/package.json apps/relay/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
RUN pnpm --filter @jubila/desktop --filter @jubila/remote build \
 && pnpm --filter @jubila/relay deploy --prod --legacy /out/relay

FROM node:22-alpine
COPY --from=caddy:2-alpine /usr/bin/caddy /usr/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/start.sh /start.sh
COPY --from=build /out/relay /relay
COPY --from=build /app/apps/desktop/dist /srv
COPY --from=build /app/apps/remote/dist /srv/remote
COPY site /site
ENV NODE_ENV=production RELAY_PORT=8787
CMD ["/bin/sh", "/start.sh"]
