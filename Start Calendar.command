#!/bin/zsh
cd "${0:A:h}" || exit 1
calendar_node='/Users/attilaerdei/Library/Application Support/Herd/config/nvm/versions/node/v24.14.0/bin/node'
if [[ ! -x "$calendar_node" ]]; then
  calendar_node="$(command -v node)"
fi
if [[ -z "$calendar_node" ]]; then
  print 'Install Node.js 24 or newer, then try again.'
  read '?Press Return to close.'
  exit 1
fi
"$calendar_node" scripts/dev.mjs
read '?Press Return to close.'
