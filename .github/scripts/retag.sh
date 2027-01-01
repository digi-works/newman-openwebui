#!/usr/bin/env bash
# Point DEST_TAG at the same digest as SOURCE_TAG. Does not rebuild.
set -euo pipefail

SOURCE_TAG="${1:?source tag}"
DEST_TAG="${2:?destination tag}"
PREV_TAG="${3:-}"

images=(
  digiworks-portal
  course-scheduler
  digiworks-strands
)

for image in "${images[@]}"; do
  src="ghcr.io/digi-works/${image}:${SOURCE_TAG}"
  dest="ghcr.io/digi-works/${image}:${DEST_TAG}"
  if [ -n "$PREV_TAG" ]; then
    if docker buildx imagetools inspect "ghcr.io/digi-works/${image}:${DEST_TAG}" >/dev/null 2>&1; then
      docker buildx imagetools create \
        --tag "ghcr.io/digi-works/${image}:${PREV_TAG}" \
        "ghcr.io/digi-works/${image}:${DEST_TAG}"
    fi
  fi
  docker buildx imagetools create --tag "$dest" "$src"
  echo "Retagged $src -> $dest"
done
