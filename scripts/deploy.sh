#!/usr/bin/env bash
# Deploy CSolution on the production server.
#
# Run from the repository root on the server:
#   ./scripts/deploy.sh
# Or load images built on another machine, avoiding a build on the live server:
#   ./scripts/deploy.sh /tmp/csolution-images.tar
#
# The script pulls the latest commit, rebuilds the images, applies any new
# database migration and restarts the app. The database container keeps
# running, so an active shop is only interrupted while the app restarts.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Pulling latest changes"
git pull --ff-only

revision="$(git rev-parse HEAD)"
if [ "$#" -gt 0 ]; then
  echo "==> Loading prebuilt images"
  docker load --input "$1"
  for image in csolution:latest csolution-migrate:latest; do
    image_revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")"
    if [ "$image_revision" != "$revision" ]; then
      echo "Image $image does not match checkout $revision" >&2
      exit 1
    fi
  done
else
  echo "==> Building images"
  docker compose build --build-arg "VCS_REF=$revision" app migrate
fi

echo "==> Applying migrations"
docker compose --profile tools run --rm migrate

echo "==> Restarting app"
docker compose up -d --no-build --wait --wait-timeout 120 app

echo "==> Status"
docker compose ps
