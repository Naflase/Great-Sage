#!/bin/sh
# Creates the local code-signing identity "Grand Sage (local)" in the login keychain (once per Mac).
# Signed with it, Grand Sage.app keeps its microphone / Desktop permissions from one update to the next.
# It is not an Apple certificate: it never leaves this Mac and does not make the app shareable.
set -eu
NAME="Grand Sage (local)"
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
if security find-certificate -c "$NAME" "$KEYCHAIN" >/dev/null 2>&1; then echo "« $NAME » existe déjà."; exit 0; fi
DIR=$(mktemp -d); trap 'rm -rf "$DIR"' EXIT; chmod 700 "$DIR"
cat > "$DIR/cert.cnf" <<CNF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
CNF
PASS=$(/usr/bin/openssl rand -hex 16)
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -keyout "$DIR/key.pem" -out "$DIR/cert.pem" -days 3650 -config "$DIR/cert.cnf" 2>/dev/null
/usr/bin/openssl pkcs12 -export -inkey "$DIR/key.pem" -in "$DIR/cert.pem" -out "$DIR/id.p12" -passout "pass:$PASS" -name "$NAME"
security import "$DIR/id.p12" -k "$KEYCHAIN" -P "$PASS" -T /usr/bin/codesign
echo "« $NAME » créé dans le trousseau de session."
