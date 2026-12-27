#!/bin/sh
# Starts an Android emulator without a window and runs tests/android.cjs in it. Made for the CI machine.
set -eu
image="system-images;android-${API:-35};google_apis;x86_64"
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
yes | "$sdk/sdkmanager" --install emulator platform-tools "$image" >/dev/null
echo no | "$sdk/avdmanager" create avd --force --name test --package "$image" --device pixel_6
"$ANDROID_HOME/emulator/emulator" -avd test -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >emulator.log 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
timeout 240 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done' || {
  tail -n 40 emulator.log
  exit 1
}
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
status=0
timeout 600 node tests/android.cjs || status=$?
adb emu kill || true
exit $status
