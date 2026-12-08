#!/bin/sh
# Lance le relais (Node) et Caddy ; si l'un s'arrête, le conteneur s'arrête et
# Railway le redémarre, plutôt que de servir une démo à moitié vivante.
node /relay/src/server.ts &
RELAY=$!
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
CADDY=$!
trap 'kill $RELAY $CADDY 2>/dev/null; exit 0' TERM INT
while kill -0 "$RELAY" 2>/dev/null && kill -0 "$CADDY" 2>/dev/null; do sleep 2; done
kill $RELAY $CADDY 2>/dev/null
exit 1
