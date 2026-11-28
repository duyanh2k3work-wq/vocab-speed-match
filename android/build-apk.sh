#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"

ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
PLATFORM_JAR="${PLATFORM_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"

AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"

KEYSTORE_PATH="${KEYSTORE_PATH:-$HOME/.android/vocab-speed-match-release.jks}"
KEY_ALIAS="${KEY_ALIAS:-vocabkey}"
KEY_PASS="${KEY_PASS:-vocabmatch2026}"
OUT_APK="$BUILD_DIR/ghep-tu-sieu-toc-v1.1.0.apk"

echo "==> Cleaning build directory..."
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"/{assets/www,gen,classes,dex}

echo "==> Staging web app assets into APK..."
cp "$REPO_ROOT/index.html" "$REPO_ROOT/manifest.json" "$BUILD_DIR/assets/www/"
cp -r "$REPO_ROOT/css" "$REPO_ROOT/js" "$REPO_ROOT/icons" "$BUILD_DIR/assets/www/"

echo "==> Compiling Android resources with aapt2..."
"$AAPT2" compile --dir "$SCRIPT_DIR/res" -o "$BUILD_DIR/res.zip"

echo "==> Linking APK base package..."
"$AAPT2" link \
  -I "$PLATFORM_JAR" \
  --manifest "$SCRIPT_DIR/AndroidManifest.xml" \
  -A "$BUILD_DIR/assets" \
  --java "$BUILD_DIR/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 35 \
  --version-code 2 \
  --version-name "1.1.0" \
  -o "$BUILD_DIR/unsigned.apk" \
  "$BUILD_DIR/res.zip"

echo "==> Compiling Java sources (Java 11 bytecode)..."
javac --release 11 \
  -cp "$PLATFORM_JAR" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/duyanh/vocabspeedmatch/R.java" \
  "$SCRIPT_DIR/src/com/duyanh/vocabspeedmatch/MainActivity.java"

echo "==> Converting bytecode to classes.dex with d8..."
CLASS_FILES=()
while IFS= read -r -d '' file; do
  CLASS_FILES+=("$file")
done < <(find "$BUILD_DIR/classes" -name '*.class' -print0)

"$D8" --min-api 24 --lib "$PLATFORM_JAR" --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

echo "==> Adding classes.dex into APK..."
(cd "$BUILD_DIR/dex" && zip -q -u "$BUILD_DIR/unsigned.apk" classes.dex)

echo "==> Aligning APK with zipalign..."
"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

if [[ ! -f "$KEYSTORE_PATH" ]]; then
  echo "==> Generating personal signing keystore at $KEYSTORE_PATH..."
  mkdir -p "$(dirname "$KEYSTORE_PATH")"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE_PATH" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KEY_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Vocab Speed Match, OU=Personal, O=DuyAnh, L=Vietnam, C=VN" >/dev/null 2>&1
fi

echo "==> Signing APK (v1 + v2 + v3 schemes)..."
"$APKSIGNER" sign \
  --ks "$KEYSTORE_PATH" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

echo "==> Verifying APK signature..."
"$APKSIGNER" verify --verbose --print-certs "$OUT_APK"

echo "==> Built successfully:"
ls -lh "$OUT_APK"
