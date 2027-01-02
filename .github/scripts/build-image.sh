#!/usr/bin/env bash
# Build one image. Push a multi-arch tag when PUSH_IMAGES=1; otherwise save a
# linux/amd64 tarball for a later job. Uses GitHub Actions cache when present.
set -euo pipefail

IMAGE="${1:?image name}"
CONTEXT="${2:?build context}"
TAG="${3:?tag}"
PUSH_IMAGES="${PUSH_IMAGES:-0}"
CACHE_SCOPE="${CACHE_SCOPE:-$IMAGE}"
ARTIFACT_DIR="${ARTIFACT_DIR:-/tmp/ci-images}"

cache_args=(
  --cache-from "type=gha,scope=${CACHE_SCOPE}"
  --cache-to "type=gha,mode=max,scope=${CACHE_SCOPE}"
)

if [ "$PUSH_IMAGES" = "1" ]; then
  docker buildx build --push \
    --platform linux/amd64,linux/arm64 \
    "${cache_args[@]}" \
    -t "ghcr.io/digi-works/${IMAGE}:${TAG}" \
    "$CONTEXT"
  echo "Pushed ghcr.io/digi-works/${IMAGE}:${TAG}"
  exit 0
fi

docker buildx build --load \
  --platform linux/amd64 \
  "${cache_args[@]}" \
  -t "${IMAGE}:ci" \
  "$CONTEXT"
mkdir -p "$ARTIFACT_DIR"
docker save "${IMAGE}:ci" -o "${ARTIFACT_DIR}/${IMAGE}.tar"
echo "Saved ${IMAGE}:ci"
