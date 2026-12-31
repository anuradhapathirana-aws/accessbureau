#!/bin/bash
# Deploys one tested commit to the QA server. Installed as /usr/local/bin/accessbureau-deploy.
# GitHub's SSH key can run only this script: the commit id arrives as the SSH command, the code (tar.gz) on stdin.
# Changing this file in git does not change the server: install it again by hand.
set -Eeuo pipefail
umask 077
trap '' HUP

main() {
  local sha="${SSH_ORIGINAL_COMMAND:-${1:-}}"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Expected a full commit id"; exit 2; }

  local root="${QA_ROOT:-/opt/accessbureau/qa}" url="http://127.0.0.1:18082"
  XDG_RUNTIME_DIR="/run/user/$(id -u)"
  export XDG_RUNTIME_DIR DOCKER_HOST="unix://$XDG_RUNTIME_DIR/docker.sock"
  cd "$root"
  exec 9>.deploy.lock
  flock -w 900 9 || { echo "Another deployment is still running"; exit 3; }

  dc() { docker compose -p accessbureau-qa "$@" </dev/null; }
  healthy() {
    local i page code ok
    for i in $(seq 1 30); do
      ok=1
      for page in /head-office/login /rates; do
        code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$url$page" </dev/null) || code=000
        [[ "$code" == 200 ]] || ok=0
      done
      if [[ $ok == 1 && -n "$(dc ps --status running -q worker)" ]]; then return 0; fi
      sleep 3
    done
    return 1
  }

  echo "== 1. Receive $sha"
  rm -rf build-next
  mkdir build-next
  tar -xzf - -C build-next
  cp build-context/Dockerfile.qa build-context/qa-smtp-sink.mjs build-next/

  echo "== 2. Build image"
  docker build -t "accessbureau-qa:$sha" -f build-next/Dockerfile.qa build-next </dev/null

  echo "== 3. Back up database"
  mkdir -p backups
  local backup
  backup="backups/$(date +%Y%m%d-%H%M%S)-before-${sha:0:7}.dump"
  dc exec -T db sh -c 'pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-accessbureau}" -Fc' > "$backup.part"
  [[ -s "$backup.part" ]] || { echo "Backup is empty"; exit 4; }
  mv "$backup.part" "$backup"
  echo "Saved $root/$backup"

  echo "== 4. Run migrations"
  sed -E "s#(image: accessbureau-qa:)[^[:space:]]+#\1$sha#" compose.yaml > compose.next.yaml
  grep -q "accessbureau-qa:$sha" compose.next.yaml || { echo "Image line not found in compose.yaml"; exit 5; }
  dc -f compose.next.yaml run --rm -T setup

  echo "== 5. Start new version"
  cp compose.yaml compose.previous.yaml
  mv compose.next.yaml compose.yaml
  if dc up -d --no-deps web worker mail && healthy; then
    rm -rf build-next
    # Keep the 10 newest backups.
    ls -1t backups/*.dump | tail -n +11 | xargs -r rm -f --
    echo "DEPLOYED $sha"
    return 0
  fi

  echo "== FAILED: logs of the new version"
  dc logs --tail 40 web worker || true
  echo "== Going back to the previous version (database changes are not undone; backup: $root/$backup)"
  cp compose.previous.yaml compose.yaml
  if dc up -d --no-deps web worker mail && healthy; then echo "Previous version is running again"
  else echo "THE PREVIOUS VERSION IS NOT HEALTHY EITHER: check the server"; fi
  exit 1
}
main "$@"
