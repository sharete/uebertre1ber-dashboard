#!/bin/bash

# Use the CLI's validated, all-or-nothing import.
exec node "$(dirname -- "$0")/manage-players.js" import-links
