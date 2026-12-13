#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
exec './plugins/ascii-portraitator/skills/ascii-portraitator/Launch ASCII Portraitator.command' "$@"
