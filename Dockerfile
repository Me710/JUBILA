# Démo web de Jubila (régie en mode navigateur + télécommande PWA).
# La coque Tauri et le moteur Rust ne sont pas construits ici :
# dans un navigateur, la régie bascule sur son moteur JavaScript de secours.

FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/desktop/package.json apps/desktop/package.json
COPY apps/remote/package.json apps/remote/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
RUN pnpm --filter @jubila/desktop --filter @jubila/remote build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/desktop/dist /srv
COPY --from=build /app/apps/remote/dist /srv/remote
