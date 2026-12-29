#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
product=$(node -p "require('./src-tauri/tauri.conf.json').productName")
[[ "$1" == "v$version" ]]
if [[ ${PINTYPE_SIGN:-0} == 1 ]]; then
  : "${APPLE_CERTIFICATE:?Missing APPLE_CERTIFICATE}"
  : "${APPLE_CERTIFICATE_PASSWORD:?Missing APPLE_CERTIFICATE_PASSWORD}"
  : "${APPLE_SIGNING_IDENTITY:?Missing APPLE_SIGNING_IDENTITY}"
  : "${APPLE_ID:?Missing APPLE_ID}"
  : "${APPLE_PASSWORD:?Missing APPLE_PASSWORD}"
  : "${APPLE_TEAM_ID:?Missing APPLE_TEAM_ID}"
fi
mkdir -p release
# Stage on the destination filesystem so each final rename stays on one volume.
stage=$(mktemp -d release/.macos.XXXXXXXX)
files=()
publishing=0
cleanup() {
  local status=$? file
  trap - EXIT INT TERM
  if [[ $publishing == 1 ]]; then
    for file in "${files[@]}"; do
      # A missing staged file has already been moved into release/.
      [[ ! -e "$stage/$file" ]] || continue
      if [[ -f "$stage/previous/$file" ]]; then
        mv -f "$stage/previous/$file" "release/$file" || {
          echo "Rollback failed. Previous files retained in $stage/previous" >&2
          exit 1
        }
      else
        rm -f "release/$file"
      fi
    done
  fi
  rm -rf "$stage"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for arch in aarch64 x86_64; do
  target="$arch-apple-darwin"
  label=$arch
  if [[ $arch == x86_64 ]]; then label=x64; fi
  npm run tauri -- build --target "$target" --bundles app,dmg -- --locked
  bundle="src-tauri/target/$target/release/bundle"
  app="$bundle/macos/$product.app"
  image="$bundle/dmg/${product}_${version}_$label.dmg"
  info="$app/Contents/Info.plist"
  for file in "$info" "$image"; do
    [[ -s "$file" ]] || { echo "Missing or empty build output: $file" >&2; exit 1; }
  done
  plutil -extract NSMicrophoneUsageDescription raw "$info"
  [[ $(plutil -extract CFBundleShortVersionString raw "$info") == "$version" ]]
  executable=$(plutil -extract CFBundleExecutable raw "$info")
  binary="$app/Contents/MacOS/$executable"
  [[ -f "$binary" ]] || { echo "Missing executable: $binary" >&2; exit 1; }
  lipo "$binary" -verify_arch "${arch/aarch64/arm64}"
  name="PinType-$version-$label.dmg"
  hdiutil verify "$image"
  cp "$image" "$stage/$name"
  if [[ ${PINTYPE_SIGN:-0} == 1 ]]; then
    # Tauri signs and notarizes the app using the Apple environment variables.
    codesign --verify --deep --strict "$app"
    xcrun stapler validate "$app"
    spctl --assess --type execute "$app"
    # The outer disk image requires its own ticket.
    xcrun notarytool submit "$stage/$name" --wait \
      --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_PASSWORD"
    xcrun stapler staple "$stage/$name"
    xcrun stapler validate "$stage/$name"
    hdiutil verify "$stage/$name"
  fi
  (cd "$stage" && shasum -a 256 "$name" > "$name.sha256" && shasum -a 256 -c "$name.sha256")
  files+=("$name" "$name.sha256")
done

# Preserve the previous set until both images and their checksums are installed.
mkdir "$stage/previous"
for file in "${files[@]}"; do
  if [[ -e "release/$file" || -L "release/$file" ]]; then
    [[ -f "release/$file" && ! -L "release/$file" ]] || exit 1
    cp -p "release/$file" "$stage/previous/$file"
  fi
done
publishing=1
for file in "${files[@]}"; do
  mv -f "$stage/$file" "release/$file"
done
publishing=0
