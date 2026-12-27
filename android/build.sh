#!/bin/sh
# Builds android/build/budget.apk with nothing but the Android SDK (ANDROID_HOME), Java 17+ and Python.
#   sh android/build.sh 1.2.3    release, signed with KEYSTORE and KEYSTORE_PASSWORD
#   sh android/build.sh          debug version for tests
set -eu
version=${1:-0.0.0}
cd "$(dirname "$0")"
sdk=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-[0-9]*/android.jar | sort -V | tail -n 1)
code=$(echo "$version" | awk -F. '{ print $1 * 10000 + $2 * 100 + $3 }')

rm -rf build
mkdir -p build/classes build/res/drawable-nodpi
cp -r res/. build/res
cp ../app/icon.png build/res/drawable-nodpi/icon.png
python3 ../phone/build.py --android build/assets

debug=""
if [ $# -eq 0 ]; then
  debug="--debug-mode"
  KEYSTORE=build/debug.p12
  KEYSTORE_PASSWORD=android
  export KEYSTORE_PASSWORD
  keytool -genkeypair -keystore $KEYSTORE -storepass $KEYSTORE_PASSWORD -alias budget -dname CN=Debug -keyalg RSA -validity 30
fi

"$sdk/aapt2" compile --dir build/res -o build/res.zip
"$sdk/aapt2" link $debug -I "$platform" --manifest AndroidManifest.xml -A build/assets \
  --min-sdk-version 29 --target-sdk-version 35 --version-code "$code" --version-name "$version" \
  -o build/unsigned.apk build/res.zip
javac -Xlint:all,-options,-deprecation,-serial --release 17 -cp "$platform" -d build/classes src/*.java
"$sdk/d8" --release --lib "$platform" --min-api 29 --output build build/classes/io/github/maxmel29/budget/*.class
(cd build && zip -q unsigned.apk classes.dex)
"$sdk/zipalign" -f 4 build/unsigned.apk build/budget.apk
"$sdk/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASSWORD build/budget.apk
"$sdk/apksigner" verify build/budget.apk
echo "android/build/budget.apk, version $version ($code)"
