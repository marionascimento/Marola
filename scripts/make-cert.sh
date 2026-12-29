#!/usr/bin/env bash
# Creates the local signing certificate "Marola Local": self-signed, valid for 10 years, only for
# signing Marola on this machine. It keeps the app's identity the same from one build to the next, so
# macOS remembers the permissions (microphone, system audio, calendar); with ad hoc signing, every
# build is a new app to macOS.
#
# It lives in its own keychain (~/Library/Keychains/marola-local.keychain-db), with a random password
# stored in your login keychain, and is added to the keychain search list (the only place codesign
# finds self-signed certificates). Running this again does nothing.
# To undo: security delete-keychain ~/Library/Keychains/marola-local.keychain-db
#          security delete-generic-password -s marola-local-keychain
set -euo pipefail
NAME="Marola Local"
KEYCHAIN="$HOME/Library/Keychains/marola-local.keychain-db"
SERVICE="marola-local-keychain"

if [ -f "$KEYCHAIN" ]; then
  echo "The certificate already exists: $KEYCHAIN"
  exit 0
fi

PASSWORD=$(/usr/bin/openssl rand -hex 24)
security add-generic-password -U -s "$SERVICE" -a "$USER" -w "$PASSWORD" -l "Marola signing keychain"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cat > "$WORK/cert.cnf" <<CNF
[ req ]
distinguished_name = dn
x509_extensions = ext
prompt = no
[ dn ]
CN = $NAME
[ ext ]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
subjectKeyIdentifier = hash
CNF
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$WORK/cert.cnf" \
  -keyout "$WORK/key.pem" -out "$WORK/cert.pem" 2>/dev/null
/usr/bin/openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -name "$NAME" \
  -out "$WORK/id.p12" -passout "pass:$PASSWORD"

security create-keychain -p "$PASSWORD" "$KEYCHAIN"
# Do not lock automatically after a while or on sleep.
security set-keychain-settings "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
security import "$WORK/id.p12" -k "$KEYCHAIN" -P "$PASSWORD" -T /usr/bin/codesign > /dev/null
# Let codesign use the key without asking.
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASSWORD" "$KEYCHAIN" > /dev/null

keychains=()
while IFS= read -r line; do
  keychains+=("$(echo "$line" | sed -E 's/^[[:space:]]*"(.*)"$/\1/')")
done < <(security list-keychains -d user)
security list-keychains -d user -s "${keychains[@]}" "$KEYCHAIN"

echo "Certificate \"$NAME\" created in $KEYCHAIN"
security find-identity -p codesigning "$KEYCHAIN" | grep "$NAME"
