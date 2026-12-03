#!/bin/bash
# Crea (una sola volta) la chiave di firma Android e la carica nei Secrets del repository GitHub.
# La chiave resta in ~/.scontrini-keys (fuori dal repo): CONSERVALA, senza di essa
# non si possono installare aggiornamenti sopra l'app già installata.
set -euo pipefail
cd "$(dirname "$0")"  # gh ricava il repository GitHub dalla cartella corrente
K="$HOME/.scontrini-keys"
mkdir -p "$K" && chmod 700 "$K"
if [ ! -f "$K/scontrini-release.keystore" ]; then
  PW=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)
  printf '%s' "$PW" > "$K/password.txt" && chmod 600 "$K/password.txt"
  keytool -genkeypair -storetype PKCS12 -keystore "$K/scontrini-release.keystore" -alias scontrini \
    -keyalg RSA -keysize 2048 -validity 10000 -storepass "$PW" -keypass "$PW" \
    -dname "CN=Scontrini, O=Personale, C=IT" >/dev/null 2>&1
  chmod 600 "$K/scontrini-release.keystore"
  echo "Chiave creata in $K"
fi
base64 -i "$K/scontrini-release.keystore" | gh secret set ANDROID_KEYSTORE_B64
gh secret set ANDROID_KEYSTORE_PASSWORD < "$K/password.txt"
gh secret set ANDROID_KEY_PASSWORD < "$K/password.txt"
printf 'scontrini' | gh secret set ANDROID_KEY_ALIAS
echo "Secrets caricati su GitHub."
