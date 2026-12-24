#!/bin/sh
# Run on the server: builds the code that is here and restarts one instance at a time, so the match never stops.
set -eu
cd "$(dirname "$0")"
docker compose build app1
docker compose up -d --wait postgres redis
docker compose up -d --no-deps --wait app1
docker compose up -d --no-deps --wait app2
docker compose up -d --wait
docker compose ps --format "table {{.Service}}\t{{.Status}}"
