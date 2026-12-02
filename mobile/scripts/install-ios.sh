#!/bin/bash
# Compila l'app (Release, JS incluso) e la installa su tutti gli iPhone/iPad collegati.
# Prerequisiti: dispositivi collegati via cavo e sbloccati, "Autorizza questo computer",
# Impostazioni → Privacy e sicurezza → Modalità sviluppatore attiva,
# account Apple del team 668967U5LQ aggiunto in Xcode → Settings → Accounts.
set -euo pipefail
cd "$(dirname "$0")/.."
npx expo prebuild --platform ios
xcodebuild -workspace ios/Scontrini.xcworkspace -scheme Scontrini -configuration Release \
  -destination generic/platform=iOS -derivedDataPath ios/build -allowProvisioningUpdates \
  DEVELOPMENT_TEAM=668967U5LQ CODE_SIGN_STYLE=Automatic | tail -3
APP=ios/build/Build/Products/Release-iphoneos/Scontrini.app
xcrun devicectl list devices --json-output /tmp/scontrini-devices.json >/dev/null
IDS=$(python3 -c "import json;d=json.load(open('/tmp/scontrini-devices.json'));print(' '.join(x['identifier'] for x in d['result']['devices'] if x.get('connectionProperties',{}).get('tunnelState')!='unavailable' and x.get('hardwareProperties',{}).get('platform')=='iOS'))")
[ -z "$IDS" ] && { echo "Nessun iPhone/iPad collegato."; exit 1; }
for id in $IDS; do
  echo "Installo su $id…"
  xcrun devicectl device install app --device "$id" "$APP"
done
