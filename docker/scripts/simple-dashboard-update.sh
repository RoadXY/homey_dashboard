#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="/opt/simple-dashboard"
# The branch is required: pass it as the first argument, for example:
#   simple-dashboard-update.sh feature/image-popup
if [[ $# -ne 1 || -z "$1" ]]; then
    echo "Gebruik: $(basename "$0") <git-branch>" >&2
    echo "Voorbeeld: $(basename "$0") main" >&2
    exit 2
fi
BRANCH="$1"
SERVICE="dashboard"
COMPOSE_FILE="docker/compose.prod.yaml"

HEALTH_URL="http://localhost:5173/api/health"
STATUS_URL="http://localhost:5173/api/homey/status"

GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

STEP="Initialisatie"
HTTP_CODE=""
HOMEY_STATE="unknown"

ok()      { echo -e "${GREEN}[OK]${NC} $1"; }
warning() { echo -e "${YELLOW}[WARNING]${NC} $1"; }
error()   { echo -e "${RED}[ERROR]${NC} $1" >&2; }
info()    { echo -e "${CYAN}[INFO]${NC} $1"; }

trap 'rc=$?; echo; echo "================================"; error "RESULTAAT: FAILED"; error "Fout tijdens: $STEP"; error "Exitcode: $rc"; echo "Bekijk eventueel de logs met:"; echo "cd $APP_DIR && docker compose -f $COMPOSE_FILE logs --tail=100 $SERVICE"; echo "================================"; exit "$rc"' ERR

echo
echo "================================"
echo " SIMPLE DASHBOARD UPDATE"
echo "================================"

STEP="Benodigdheden controleren"
for cmd in git docker curl python3; do
    command -v "$cmd" >/dev/null 2>&1 || {
        error "Benodigd commando ontbreekt: $cmd"
        exit 1
    }
done
ok "Benodigde commando's beschikbaar"

STEP="Projectmap controleren"
cd "$APP_DIR"
ok "Projectmap: $APP_DIR"

STEP="Git branch ophalen en uitchecken"
git fetch origin "$BRANCH"
if ! git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    git branch --track "$BRANCH" "origin/$BRANCH"
fi
git checkout -q "$BRANCH"
ok "Git branch uitgecheckt: $BRANCH"

STEP="Git branch controleren"
CURRENT_BRANCH=$(git branch --show-current)
if [[ "$CURRENT_BRANCH" != "$BRANCH" ]]; then
    error "Verkeerde Git-branch: $CURRENT_BRANCH"
    error "Verwacht: $BRANCH"
    exit 1
fi
ok "Git branch: $CURRENT_BRANCH"

STEP="Lokale wijzigingen controleren"
if [[ -n "$(git status --porcelain)" ]]; then
    error "Lokale Git-wijzigingen gevonden."
    echo "Eerst controleren en eventueel committen of veiligstellen:"
    git status --short
    exit 1
fi
ok "Git-werkkopie is schoon"

STEP="Git updates ophalen"
git pull --ff-only origin "$BRANCH"
ok "Git repository bijgewerkt"

STEP="Docker Compose configuratie controleren"
docker compose -f "$COMPOSE_FILE" config -q
ok "Docker Compose configuratie"

STEP="Docker image bouwen en container starten"
docker compose -f "$COMPOSE_FILE" up -d --build "$SERVICE"
ok "Docker build en containerstart"

STEP="Containerstatus controleren"
CONTAINER_ID=$(docker compose -f "$COMPOSE_FILE" ps -q "$SERVICE")
if [[ -z "$CONTAINER_ID" ]]; then
    error "Container niet gevonden"
    exit 1
fi

CONTAINER_STATUS="unknown"
for attempt in {1..60}; do
    CONTAINER_STATUS=$(docker inspect \
        --format '{{.State.Status}}' "$CONTAINER_ID")

    if [[ "$CONTAINER_STATUS" == "running" ]]; then
        break
    fi

    if [[ "$CONTAINER_STATUS" == "exited" || "$CONTAINER_STATUS" == "dead" ]]; then
        error "Containerstatus is $CONTAINER_STATUS"
        exit 1
    fi

    sleep 2
done

if [[ "$CONTAINER_STATUS" != "running" ]]; then
    error "Container is niet tijdig gestart (status: $CONTAINER_STATUS)"
    exit 1
fi
ok "Container draait"

STEP="API healthcheck uitvoeren"
HTTP_CODE=""
for attempt in {1..30}; do
    HTTP_CODE=$(curl --connect-timeout 3 --max-time 5 -sS \
        -o /dev/null -w '%{http_code}' "$HEALTH_URL" 2>/dev/null || true)

    if [[ "$HTTP_CODE" == "200" ]]; then
        break
    fi
    sleep 2
done

if [[ "$HTTP_CODE" != "200" ]]; then
    error "API healthcheck gaf HTTP ${HTTP_CODE:-geen antwoord}"
    exit 1
fi
ok "API healthcheck: HTTP $HTTP_CODE"

STEP="Swagger UI controleren"
SWAGGER_CODE=$(curl --connect-timeout 3 --max-time 5 -sS -o /dev/null -w "%{http_code}" http://localhost:5173/api-docs/ 2>/dev/null || true)
if [[ "$SWAGGER_CODE" != "200" ]]; then
    error "Swagger UI gaf HTTP ${SWAGGER_CODE:-geen antwoord}"
    exit 1
fi
ok "Swagger UI: HTTP $SWAGGER_CODE"

STEP="OpenAPI-specificatie controleren"
OPENAPI_CODE=$(curl --connect-timeout 3 --max-time 5 -sS -o /dev/null -w "%{http_code}" http://localhost:5173/api-docs/openapi.yaml 2>/dev/null || true)
if [[ "$OPENAPI_CODE" != "200" ]]; then
    error "OpenAPI-specificatie gaf HTTP ${OPENAPI_CODE:-geen antwoord}"
    exit 1
fi
ok "OpenAPI-specificatie: HTTP $OPENAPI_CODE"

STEP="Homey-status controleren"
STATUS_RESPONSE=$(curl --connect-timeout 5 --max-time 10 -fsS "$STATUS_URL")

HOMEY_STATE=$(printf '%s' "$STATUS_RESPONSE" | python3 -c \
    'import json,sys; print(json.load(sys.stdin).get("state", "unknown"))')

case "$HOMEY_STATE" in
    online)
        ok "Homey is online"
        ;;
    not-connected)
        warning "Homey is nog niet verbonden (not-connected)"
        ;;
    connecting)
        warning "Homey is bezig met verbinden"
        ;;
    offline)
        warning "Homey is offline"
        ;;
    *)
        warning "Onbekende Homey-status: $HOMEY_STATE"
        ;;
esac

STEP="Containerstatus definitief controleren"
docker compose -f "$COMPOSE_FILE" ps --status running "$SERVICE" | grep -q "$SERVICE"
ok "Container draait volgens Docker Compose"

echo
echo "================================"
echo -e " ${GREEN}RESULTAAT: UPDATE VOLTOOID${NC}"
echo "================================"
echo "Branch:     $BRANCH"
echo "Container:  $CONTAINER_STATUS"
echo "API:        HTTP $HTTP_CODE"
echo "Homey:      $HOMEY_STATE"
echo "Dashboard:  http://localhost:5173"
echo "Swagger UI: http://localhost:5173/api-docs/"
echo "================================"
