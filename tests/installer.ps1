# Run from the project root on a Windows account without an existing installation.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$installer = (Resolve-Path -LiteralPath "release\MediaCuckoo-Setup-$version-x64.exe").Path
$expected = (Get-Content -LiteralPath "$installer.sha256" -Raw).Split(' ')[0]
if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -ne $expected) {
    throw 'Installer checksum mismatch'
}

# electron-builder derives this registry key from io.mediacuckoo.desktop.
$id = 'd39209c3-261f-5962-ba67-db2c84713bfb'
$registration = "HKCU:\Software\$id"
$uninstall = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id"
$links = @(
    (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'MediaCuckoo.lnk')
    (Join-Path ([Environment]::GetFolderPath('Programs')) 'MediaCuckoo.lnk')
)
$install = Join-Path ([IO.Path]::GetTempPath()) ("MediaCuckoo-test-" + [guid]::NewGuid().ToString('N'))
$protected = @($registration, $uninstall, "HKLM:\Software\$id",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id",
    "$env:LOCALAPPDATA\Programs\MediaCuckoo", "$env:LOCALAPPDATA\Programs\media-cuckoo", $install) + $links
foreach ($item in $protected) {
    if (Test-Path -LiteralPath $item) { throw "Refusing to replace $item" }
}
if (Get-Process -Name MediaCuckoo -ErrorAction SilentlyContinue) { throw 'MediaCuckoo is running' }
$database = Join-Path $env:APPDATA 'MediaCuckoo\history.sqlite'
# A source session may hold SQLite open. Check metadata without reading user records.
function Get-HistoryMetadata {
    if (Test-Path -LiteralPath $database) {
        $file = Get-Item -LiteralPath $database
        return "$($file.CreationTimeUtc.Ticks) $($file.LastWriteTimeUtc.Ticks) $($file.Length)"
    }
}
$before = Get-HistoryMetadata

function Invoke-SetupCheck([string]$File, [string[]]$Options) {
    $process = Start-Process -FilePath $File -ArgumentList $Options -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode -ne 0) { throw "$File exited with code $($process.ExitCode)" }
}

$exe = Join-Path $install 'MediaCuckoo.exe'
$remove = Join-Path $install 'Uninstall MediaCuckoo.exe'
try {
    foreach ($step in @('Install', 'Reinstall')) {
        Invoke-SetupCheck $installer @('/S', '/currentuser', "/D=$install")
        if ((Get-ItemProperty -LiteralPath $registration).InstallLocation -ne $install) { throw 'Unexpected install path' }
        if ((Get-ItemProperty -LiteralPath $uninstall).DisplayVersion -ne $version) { throw 'Incorrect registered version' }
        $shell = New-Object -ComObject WScript.Shell
        foreach ($link in $links) {
            if (!(Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
                throw "Missing or incorrect shortcut $link"
            }
        }
        node tests/packaged.cjs $exe
        if ($LASTEXITCODE) { throw "$step failed packaged checks" }
        Write-Output "$step and shortcuts passed"
    }
} finally {
    # Only run the uninstaller registered in the freshly generated directory.
    if ((Test-Path -LiteralPath $remove -PathType Leaf) -and
        (Resolve-Path -LiteralPath $install).Path -eq $install -and
        (Get-ItemProperty -LiteralPath $registration).InstallLocation -eq $install) {
        Invoke-SetupCheck $remove @('/S', '/currentuser')
    }
}
foreach ($item in @($install, $registration, $uninstall) + $links) {
    if (Test-Path -LiteralPath $item) { throw "Uninstall left $item" }
}
if ((Get-HistoryMetadata) -ne $before) { throw 'Original History metadata changed' }
Write-Output 'Uninstall and profile checks passed'
