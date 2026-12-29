param([Parameter(Mandatory)][string]$Tag, [switch]$UseExistingBuild)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version
$tauri = Get-Content -Raw -Encoding UTF8 -LiteralPath 'src-tauri/tauri.conf.json' | ConvertFrom-Json
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath 'src-tauri/Cargo.toml'
if ($Tag -cnotmatch '^v[0-9]+\.[0-9]+\.[0-9]+$' -or $Tag -cne "v$version" -or
    $version -cne $tauri.version -or $manifest -notmatch '(?m)^version\s*=\s*"([^"]+)"' -or
    $Matches[1] -cne $version) { throw 'Tag and application versions must match.' }
if (!$UseExistingBuild) {
    # Keep developer-specific directories out of Rust diagnostics in public binaries.
    $savedFlags = $env:CARGO_ENCODED_RUSTFLAGS
    $savedPlain = $env:RUSTFLAGS
    try {
        $flags = @()
        if ($savedFlags) { $flags += $savedFlags }
        elseif ($savedPlain) { $flags += ($savedPlain -split ' ' | Where-Object { $_ }) }
        $flags += "--remap-path-prefix=$HOME=/home/build"
        if ($env:CARGO_HOME) { $flags += "--remap-path-prefix=$env:CARGO_HOME=/cargo" }
        $flags += "--remap-path-prefix=$PWD=/pintype"
        $env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]31
        npm.cmd run tauri -- build --bundles nsis -- --locked
        if ($LASTEXITCODE -ne 0) { throw 'Tauri build failed.' }
    } finally {
        $env:CARGO_ENCODED_RUSTFLAGS = $savedFlags
    }
}
$source = Join-Path 'src-tauri/target/release/bundle/nsis' "$($tauri.productName)_${version}_x64-setup.exe"
$app = Join-Path $PWD 'src-tauri/target/release/pintype.exe'
$bytes = [IO.File]::ReadAllBytes($app)
foreach ($encoding in @([Text.Encoding]::UTF8, [Text.Encoding]::Unicode)) {
    $text = $encoding.GetString($bytes)
    foreach ($prefix in @($HOME, $PWD.Path)) {
        if ($text.IndexOf($prefix, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
            $text.IndexOf($prefix.Replace('\','/'), [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            throw 'Local path embedded in program. Rebuild before publishing.'
        }
    }
}
$name = "PinType-$version-x64-setup.exe"
$notes = "docs/releases/$version.md"
if (!(Test-Path -LiteralPath $notes -PathType Leaf)) { throw "Missing $notes" }
New-Item -ItemType Directory -Force -Path 'release' | Out-Null
Copy-Item -LiteralPath $source -Destination "release/$name" -Force
$hash = (Get-FileHash -LiteralPath "release/$name" -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "release/$name.sha256" -Value "$hash  $name" -Encoding ascii
Copy-Item -LiteralPath $notes -Destination 'release/notes.md' -Force
Write-Output "$hash  $name"
