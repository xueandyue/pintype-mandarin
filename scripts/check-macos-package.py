"""Exercise the packaging script with controlled build outputs, without Xcode."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

# Shell functions stand in for external tools only in this child process.
tools = r'''
npm() {
  [[ "$*" == *"--target aarch64-apple-darwin"* || "$*" == *"--target x86_64-apple-darwin"* ]]
}
plutil() {
  case "$2" in
    CFBundleShortVersionString) echo 1.2.3 ;;
    CFBundleExecutable) echo PinTypeTest ;;
    NSMicrophoneUsageDescription) echo Microphone ;;
    *) return 1 ;;
  esac
}
lipo() {
  [[ -f "$1" && "$2" == "-verify_arch" && "$3" == "$(cat "$1")" ]]
}
hdiutil() { [[ "$1" == verify && -s "$2" ]]; }
codesign() { :; }
spctl() { :; }
xcrun() {
  if [[ "$FAIL_AT" == notarize && "$1" == notarytool && "$3" == *-x64.dmg ]]; then
    echo "injected notarize failure" >&2
    return 1
  fi
}
shasum() {
  if [[ "$FAIL_AT" == checksum && "$3" == -c && "$4" == *-x64.dmg.sha256 ]]; then
    echo "injected checksum failure" >&2
    return 1
  fi
  if command -v sha256sum >/dev/null; then
    shift 2
    sha256sum "$@"
  else
    command shasum "$@"
  fi
}
mv() {
  if [[ "$FAIL_AT" == publish && "$3" == release/*-x64.dmg.sha256 && "$2" != */previous/* ]]; then
    echo "injected publish failure" >&2
    return 1
  fi
  command mv "$@"
}
source scripts/package-macos.sh v1.2.3
'''

def snapshot(root):
    return {p.name: p.read_bytes() for p in (root / 'release').iterdir()}


def run(root, failure=''):
    before = snapshot(root)
    env = dict(os.environ, PINTYPE_SIGN='1' if failure == 'notarize' else '0', FAIL_AT=failure)
    if failure == 'notarize':
        for key in ['CERTIFICATE', 'CERTIFICATE_PASSWORD', 'SIGNING_IDENTITY', 'ID', 'PASSWORD', 'TEAM_ID']:
            env['APPLE_' + key] = 'test-only'
    result = subprocess.run(
        [os.environ.get('PINTYPE_BASH', 'bash'), '-c', tools, 'scripts/package-macos.sh'],
        cwd=root, env=env,
        capture_output=True, encoding='utf-8'
    )
    if failure:
        expected = 'Missing or empty build output' if failure == 'missing' else f'injected {failure} failure'
        assert result.returncode != 0 and expected in result.stderr, result.stderr
        assert snapshot(root) == before, f'Release changed after {failure} failure'
        return
    assert result.returncode == 0, result.stderr
    after = snapshot(root)
    for arch in ['aarch64', 'x64']:
        name = f'PinType-1.2.3-{arch}.dmg'
        before[name] = arch.encode()
        digest = hashlib.sha256(before[name]).hexdigest()
        checksum = after[name + '.sha256']
        # GNU sha256sum on Windows uses the binary marker, macOS shasum uses a space.
        assert checksum in (f'{digest}  {name}\n'.encode(), f'{digest} *{name}\n'.encode())
        before[name + '.sha256'] = checksum
    assert after == before


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    (root / 'scripts').mkdir()
    (root / 'src-tauri').mkdir()
    shutil.copy(Path(__file__).with_name('package-macos.sh'), root / 'scripts')
    (root / 'package.json').write_text('{"version":"1.2.3"}')
    (root / 'src-tauri/tauri.conf.json').write_text('{"productName":"拼练 PinType"}', encoding='utf-8')
    for target, label, arch in [('aarch64', 'aarch64', 'arm64'), ('x86_64', 'x64', 'x86_64')]:
        bundle = root / f'src-tauri/target/{target}-apple-darwin/release/bundle'
        app = bundle / 'macos/拼练 PinType.app/Contents'
        (app / 'MacOS').mkdir(parents=True)
        (app / 'MacOS/PinTypeTest').write_text(arch)
        (app / 'Info.plist').write_text('test')
        (bundle / 'macos/Old.app').mkdir()
        images = bundle / 'dmg'
        images.mkdir()
        (images / f'拼练 PinType_1.2.2_{label}.dmg').write_text('old')
        (images / 'Other_1.2.3_x64.dmg').write_text('other')
        current = images / f'拼练 PinType_1.2.3_{label}.dmg'
        if label == 'aarch64':
            current.write_text(label)
    out = root / 'release'
    out.mkdir()
    (out / 'windows.exe').write_bytes(b'unrelated')
    run(root, 'missing')  # Intel image absent on a first build
    for arch in ['aarch64', 'x64']:
        for suffix in ['dmg', 'dmg.sha256']:
            (out / f'PinType-1.2.3-{arch}.{suffix}').write_bytes(b'previous')
    run(root, 'missing')  # Existing pair must survive a rebuild
    current.touch()
    run(root, 'missing')  # Intel image empty
    current.write_text('x64')
    for failure in ['notarize', 'checksum', 'publish']:
        run(root, failure)
    run(root)
print('Both architectures, historical images, failure isolation and rollback OK')
