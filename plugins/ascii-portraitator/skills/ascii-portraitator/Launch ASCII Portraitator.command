#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH
for python in python3.13 python3.12 python3; do
    if "$python" -c 'import sys; sys.exit(sys.version_info[:2] not in {(3, 12), (3, 13)})' 2>/dev/null; then
        exec "$python" scripts/launch.py "$@"
    fi
done
printf '%s\n' 'Install Python 3.12 or 3.13, then reopen this launcher.'
if [ -t 0 ]; then read -r unused || true; fi
exit 1
