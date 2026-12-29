# Build and verify the Windows-hosted Android prototype. Environment changes
# only affect this build and its Gradle child processes.
param([switch]$Arm64Only)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (!$env:ANDROID_HOME) {
    $env:ANDROID_HOME = if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
}
if (!$env:JAVA_HOME -and (Test-Path 'release\android-tools\jdk21\bin\javac.exe')) {
    $env:JAVA_HOME = (Resolve-Path 'release\android-tools\jdk21').Path
}
if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath "$env:JAVA_HOME\bin\javac.exe")) {
    throw 'Set JAVA_HOME to a JDK 21 directory for Capacitor.'
}
if (!(Test-Path -LiteralPath $env:ANDROID_HOME)) { throw 'Set ANDROID_HOME to the Android SDK directory.' }

$architecture = @()
$suffix = ''
if ($Arm64Only) {
    $architecture = @('-Parm64Only=true')
    $suffix = '-arm64'
}
& .\mobile\android\gradlew.bat -p mobile\android --max-workers=3 @architecture :app:assembleDebug
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$out = 'mobile\android\app\build\outputs\apk\debug'
$metadata = Get-Content -Raw -LiteralPath "$out\output-metadata.json" | ConvertFrom-Json
if ($metadata.applicationId -ne 'io.mediacuckoo.mobile' -or $metadata.elements.Count -ne 1) {
    throw 'Unexpected APK metadata.'
}
$apk = Join-Path $out $metadata.elements[0].outputFile
$tools = Join-Path $env:ANDROID_HOME 'build-tools\35.0.0'
& "$tools\zipalign.exe" -c 4 $apk
if ($LASTEXITCODE) { throw 'APK alignment check failed.' }
& "$tools\apksigner.bat" verify --verbose $apk
if ($LASTEXITCODE) { throw 'APK signature check failed.' }

$name = "MediaCuckoo-$($metadata.elements[0].versionName)$suffix-debug.apk"
$destination = Join-Path 'release' $name
Copy-Item -LiteralPath $apk -Destination $destination
$hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -ne (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash) { throw 'APK copy failed verification.' }
Set-Content -LiteralPath "$destination.sha256" -Value "$hash  $name" -Encoding ascii
Write-Output "Verified $destination"
