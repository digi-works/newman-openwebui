#!/usr/bin/env bash
# Load the three CI images without rebuilding. Prefer a registry tag, then tarballs.
set -euo pipefail

ARTIFACT_DIR="${ARTIFACT_DIR:-/tmp/ci-images}"
CI_IMAGE_TAG="${CI_IMAGE_TAG:-}"

images=(
  digiworks-portal
  course-scheduler
  digiworks-strands
)

if [ -n "$CI_IMAGE_TAG" ]; then
  for image in "${images[@]}"; do
    src="ghcr.io/digi-works/${image}:${CI_IMAGE_TAG}"
    docker pull "$src"
    docker tag "$src" "${image}:ci"
    echo "Loaded $src as ${image}:ci"
  done
  exit 0
fi

for image in "${images[@]}"; do
  tar="${ARTIFACT_DIR}/${image}.tar"
  if [ ! -f "$tar" ]; then
    echo "Missing prebuilt image $tar" >&2
    exit 1
  fi
  docker load -i "$tar"
  echo "Loaded ${image}:ci from $tar"
done
