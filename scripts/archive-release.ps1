# Copies a published release into a local archive folder, one folder per platform.
#
#   pwsh scripts/archive-release.ps1 2.3.5
#   pwsh scripts/archive-release.ps1 2.3.5 -Force   # replace a version folder that already exists
#
# Run it after tagging: it waits for the Release run on v<version> to succeed, then writes
#
#   <folder>\<version>\Windows\Cutout-<version>.exe
#   <folder>\<version>\Windows ARM\Cutout-<version>-arm64.exe
#   <folder>\<version>\Mac\Cutout-<version>.dmg
#   <folder>\<version>\Web\Cutout-<version>-web.zip        (the tag's cutout\ folder: the browser version)
#   <folder>\<version>\Source\Cutout-<version>-source.zip  (the tag's source, as GitHub zips it)
#
# Every installer is checked against the release's SHA256SUMS.txt after download and again
# after copying. The folder is read from `.release-folder` in the repo root (git-ignored,
# one line with a full path), so no local path is ever committed.

#Requires -Version 7.0
# (Windows PowerShell 5.1's Compress-Archive writes backslash paths that open wrongly on a Mac.)

param(
    [Parameter(Mandatory)][string]$Version,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$Version = $Version.TrimStart('v')
$tag = "v$Version"
$repo = 'cutout-design/cutout'

if (-not (Test-Path .release-folder)) {
    throw 'No .release-folder file in the repo root. Put the archive folder''s full path in it (one line).'
}
$root = (Get-Content .release-folder -TotalCount 1).Trim()
if (-not $root -or -not (Test-Path $root -PathType Container)) { throw "Archive folder not found: $root" }

$dest = Join-Path $root $Version
if ((Test-Path $dest) -and (Get-ChildItem $dest -Recurse -File)) {
    if (-not $Force) { throw "$dest already has files. Use -Force to replace them." }
}

# 1. Wait for the Release run on the tag.
$runId = $null
for ($i = 0; $i -lt 30 -and -not $runId; $i++) {
    $runId = gh run list -R $repo --workflow release.yml --branch $tag --event push --limit 1 --json databaseId --jq '.[0].databaseId'
    if (-not $runId) { Start-Sleep -Seconds 5 }
}
if (-not $runId) { throw "No Release run found for $tag. Was the tag pushed?" }
Write-Host "Waiting for the release job of run $runId..."
# Only the release job matters here; the store channels run on long after it.
while ($true) {
    $jobs = (gh run view $runId -R $repo --json jobs | ConvertFrom-Json).jobs
    $publish = $jobs | Where-Object name -eq 'release'
    $failedBuild = $jobs | Where-Object { $_.name -like 'build*' -and $_.status -eq 'completed' -and $_.conclusion -ne 'success' }
    if ($failedBuild) { $publish = $null; break }
    if ($publish -and $publish.status -eq 'completed') { break }
    Start-Sleep -Seconds 30
}
if (-not $publish -or $publish.conclusion -ne 'success') {
    throw "The release job of run $runId did not succeed: gh run view $runId -R $repo --log-failed"
}
# A failed store channel doesn't stop the archive: the GitHub release itself is complete.

# 2. Download into a temporary folder.
$tmp = Join-Path ([IO.Path]::GetTempPath()) "cutout-archive-$Version-$PID"
New-Item -ItemType Directory $tmp | Out-Null
try {
    $installers = [ordered]@{
        "Cutout-$Version.exe"       = 'Windows'
        "Cutout-$Version-arm64.exe" = 'Windows ARM'
        "Cutout-$Version.dmg"       = 'Mac'
    }
    $patterns = @($installers.Keys) + 'SHA256SUMS.txt' | ForEach-Object { '-p'; $_ }
    gh release download $tag -R $repo -D $tmp @patterns
    if ($LASTEXITCODE -ne 0) { throw "Could not download the files of $tag" }
    gh release download $tag -R $repo --archive=zip -O (Join-Path $tmp "Cutout-$Version-source.zip")
    if ($LASTEXITCODE -ne 0) { throw "Could not download the source of $tag" }

    $sums = @{}
    foreach ($line in Get-Content (Join-Path $tmp 'SHA256SUMS.txt')) {
        if ($line -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') { $sums[$Matches[2].Trim()] = $Matches[1].ToLower() }
    }
    function Assert-Hash([string]$file, [string]$name) {
        $expected = $sums[$name]
        if (-not $expected) { throw "$name is not listed in SHA256SUMS.txt" }
        $actual = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
        if ($actual -ne $expected) { throw "Checksum mismatch for $file (expected $expected, got $actual)" }
    }
    foreach ($name in $installers.Keys) { Assert-Hash (Join-Path $tmp $name) $name }

    # The browser version: the tag's cutout\ folder, zipped on its own.
    $src = Join-Path $tmp 'src'
    Expand-Archive (Join-Path $tmp "Cutout-$Version-source.zip") $src
    $app = Get-ChildItem $src -Directory | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName 'cutout' }
    if (-not (Test-Path (Join-Path $app 'index.html'))) { throw "No cutout\index.html in the source of $tag" }
    Compress-Archive -Path $app -DestinationPath (Join-Path $tmp "Cutout-$Version-web.zip")

    # 3. Copy into place and check the copies. -Force starts from an empty version folder.
    if ($Force -and (Test-Path $dest)) { Remove-Item $dest -Recurse -Force }
    $files = [ordered]@{}
    foreach ($name in $installers.Keys) { $files[$name] = $installers[$name] }
    $files["Cutout-$Version-web.zip"] = 'Web'
    $files["Cutout-$Version-source.zip"] = 'Source'
    foreach ($name in $files.Keys) {
        $dir = Join-Path $dest $files[$name]
        New-Item -ItemType Directory -Force $dir | Out-Null
        Copy-Item (Join-Path $tmp $name) $dir -Force
    }
    foreach ($name in $installers.Keys) { Assert-Hash (Join-Path (Join-Path $dest $installers[$name]) $name) $name }
    foreach ($name in $files.Keys) {
        $copy = Join-Path (Join-Path $dest $files[$name]) $name
        if ((Get-Item $copy).Length -ne (Get-Item (Join-Path $tmp $name)).Length) { throw "Copy of $name is incomplete" }
    }
}
finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "Archived $tag in $dest (installers match SHA256SUMS.txt):"
Get-ChildItem $dest -Recurse -File | ForEach-Object {
    '  {0}\{1}  {2:N1} MB' -f $_.Directory.Name, $_.Name, ($_.Length / 1MB)
}
