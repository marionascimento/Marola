#!/usr/bin/env bash
# Signs an .app with the local certificate "Marola Local" (scripts/make-cert.sh). Without it, signs
# ad hoc and prints a warning. The standalone executables in Contents/Resources (the Swift helpers)
# are signed first; then the app, with everything inside it.
# No hardened runtime: with a certificate that is not Apple's, it would keep the app from opening.
# Usage: scripts/sign.sh <App.app>
set -euo pipefail
APP=$1
KEYCHAIN="$HOME/Library/Keychains/marola-local.keychain-db"
identity="-"
if [ -f "$KEYCHAIN" ] && password=$(security find-generic-password -s marola-local-keychain -a "$USER" -w 2> /dev/null); then
  security unlock-keychain -p "$password" "$KEYCHAIN"
  identity=$(security find-identity -p codesigning "$KEYCHAIN" | awk '/"Marola Local"/ { print $2; exit }')
  # codesign only finds the self-signed certificate if the keychain is in the search list.
  if ! security list-keychains -d user | grep -q "marola-local.keychain-db"; then
    keychains=()
    while IFS= read -r line; do
      keychains+=("$(echo "$line" | sed -E 's/^[[:space:]]*"(.*)"$/\1/')")
    done < <(security list-keychains -d user)
    security list-keychains -d user -s "${keychains[@]}" "$KEYCHAIN"
  fi
fi
if [ "$identity" = "-" ]; then
  echo "No \"Marola Local\" certificate: signing ad hoc, so macOS will ask for the permissions again after every build. To create it: scripts/make-cert.sh" >&2
fi

for tool in "$APP"/Contents/Resources/marola-*; do
  if [ -f "$tool" ]; then
    codesign --force --sign "$identity" --identifier "local.marola.$(basename "$tool")" "$tool"
  fi
done
codesign --force --deep --sign "$identity" "$APP"
codesign --verify --deep --strict "$APP"
echo "Signed ($([ "$identity" = "-" ] && echo ad-hoc || echo "Marola Local")): $APP"
