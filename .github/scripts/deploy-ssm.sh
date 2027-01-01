#!/usr/bin/env bash
# Deploy an already published tag through SSM. Skips when the environment is not wired yet.
set -euo pipefail

TAG="${1:?image tag}"

if [ -z "${EC2_INSTANCE_ID:-}" ] || [ -z "${DEPLOY_PATH:-}" ]; then
  echo "No EC2_INSTANCE_ID or DEPLOY_PATH for this environment; retag only."
  exit 0
fi

PARAMS_FILE="$(mktemp)"
python3 - "$TAG" "$DEPLOY_PATH" "$PARAMS_FILE" <<'PY'
import json, sys
tag, deploy_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
script = f"""set -euo pipefail
cd {deploy_path}
if [ -f .env ]; then
  grep -q '^PORTAL_IMAGE=' .env && sed -i 's|^PORTAL_IMAGE=.*|PORTAL_IMAGE=ghcr.io/digi-works/digiworks-portal:{tag}|' .env || echo 'PORTAL_IMAGE=ghcr.io/digi-works/digiworks-portal:{tag}' >> .env
  grep -q '^SCHEDULER_IMAGE=' .env && sed -i 's|^SCHEDULER_IMAGE=.*|SCHEDULER_IMAGE=ghcr.io/digi-works/course-scheduler:{tag}|' .env || echo 'SCHEDULER_IMAGE=ghcr.io/digi-works/course-scheduler:{tag}' >> .env
  grep -q '^STRANDS_IMAGE=' .env && sed -i 's|^STRANDS_IMAGE=.*|STRANDS_IMAGE=ghcr.io/digi-works/digiworks-strands:{tag}|' .env || echo 'STRANDS_IMAGE=ghcr.io/digi-works/digiworks-strands:{tag}' >> .env
fi
export PORTAL_IMAGE=ghcr.io/digi-works/digiworks-portal:{tag}
export SCHEDULER_IMAGE=ghcr.io/digi-works/course-scheduler:{tag}
export STRANDS_IMAGE=ghcr.io/digi-works/digiworks-strands:{tag}
docker compose pull
docker compose up -d
"""
with open(out, "w", encoding="utf8") as f:
    json.dump({"commands": [script]}, f)
PY

command_id="$(aws ssm send-command \
  --instance-ids "$EC2_INSTANCE_ID" \
  --document-name AWS-RunShellScript \
  --comment "Ask Digi deploy ${TAG}" \
  --parameters "file://${PARAMS_FILE}" \
  --query 'Command.CommandId' \
  --output text)"
rm -f "$PARAMS_FILE"

aws ssm wait command-executed --command-id "$command_id" --instance-id "$EC2_INSTANCE_ID"
status="$(aws ssm get-command-invocation --command-id "$command_id" --instance-id "$EC2_INSTANCE_ID" --query Status --output text)"
if [ "$status" != "Success" ]; then
  aws ssm get-command-invocation --command-id "$command_id" --instance-id "$EC2_INSTANCE_ID" --query StandardErrorContent --output text >&2
  exit 1
fi
echo "Deployed ${TAG} to ${EC2_INSTANCE_ID}"
