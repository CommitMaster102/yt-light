<# :
@echo off
title YT Light setup
set "YTL_SELF=%~f0"
set "YTL_OPTION=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-Expression (Get-Content -Raw -LiteralPath $env:YTL_SELF)"
exit /b %errorlevel%
#>
# Double click to install YT Light. Run it again to update, repair or remove.
# For automatic checks: "YT Light.cmd" --install, --remove or --status. These ask nothing.

$ErrorActionPreference = 'Stop'
$option = $env:YTL_OPTION
$menu = -not $option

function Step($text) { Write-Host "  $text" -ForegroundColor Cyan }
function Done($code) {
    if ($menu) { $null = Read-Host "`n  Press Enter to close" }
    exit $code
}
function Fail($text) { Write-Host "`n  $text" -ForegroundColor Red; Done 1 }

# True when the folder holds a manifest.json that names YT Light.
function Test-YTLight($folder) {
    $file = Join-Path $folder 'manifest.json'
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
    try { return ([IO.File]::ReadAllText($file) | ConvertFrom-Json).name -eq 'YT Light' } catch { return $false }
}

# The files of these types in a folder and below it, as paths that start with that folder's name.
function Get-Below($folder, $name, $types) {
    foreach ($item in Get-ChildItem -LiteralPath $folder -Force) {
        if ($item.PSIsContainer) { Get-Below $item.FullName "$name\$($item.Name)" $types }
        elseif ($types -contains $item.Extension) { "$name\$($item.Name)" }
    }
}

# The files in a folder that can belong to the extension.
function Get-ExtensionFiles($folder) {
    if (Test-Path -LiteralPath (Join-Path $folder 'manifest.json')) { 'manifest.json' }
    Get-ChildItem -LiteralPath $folder -Force | Where-Object { -not $_.PSIsContainer -and '.js', '.css', '.html' -contains $_.Extension } | ForEach-Object { $_.Name }
    $icons = Join-Path $folder 'icons'
    if (Test-Path -LiteralPath $icons -PathType Container) { Get-Below $icons 'icons' @('.png', '.svg') }
    $texts = Join-Path $folder '_locales'
    if (Test-Path -LiteralPath $texts -PathType Container) { Get-Below $texts '_locales' @('.json') }
}

# The setup keeps a list of the files it put in the folder. An update or a remove deletes only those,
# so your own files stay. The files next to this setup count too, in case the list is missing.
function Get-OwnFiles {
    $known = @(Get-ExtensionFiles $Source)
    if (Test-Path -LiteralPath $List -PathType Leaf) { $known += Retry { [IO.File]::ReadAllLines($List) } }
    Get-ExtensionFiles $Dir | Where-Object { $known -contains $_ }
}

# True for a folder that this setup made, also when the first copy stopped before the manifest.
function Test-MadeHere { (Test-YTLight $Dir) -or (Test-Path -LiteralPath $List -PathType Leaf) }

function Test-Empty($folder) { -not (Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1) }

# Deletes a folder, and the ones in it first. Each goes only when it is empty.
function Remove-Empty($folder) {
    if (-not (Test-Path -LiteralPath $folder -PathType Container)) { return }
    foreach ($item in @(Get-ChildItem -LiteralPath $folder -Force)) { if ($item.PSIsContainer) { Remove-Empty $item.FullName } }
    if (Test-Empty $folder) { [IO.Directory]::Delete($folder) }
}

# True when the installed files are the same as the ones next to this setup.
function Test-Current {
    $new = @(Get-ExtensionFiles $Source)
    $old = @(Get-OwnFiles)
    if ($new.Count -ne $old.Count) { return $false }
    foreach ($name in $new) {
        if ($old -notcontains $name) { return $false }
        $a = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $Source $name)))
        $b = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $Dir $name)))
        if ($a -cne $b) { return $false }
    }
    return $true
}

# Looks where each browser installs itself, for all users and for this user only.
function Find-Browsers {
    $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramW6432, $env:LOCALAPPDATA, (Join-Path $env:LOCALAPPDATA 'Programs')) | Where-Object { $_ } | Select-Object -Unique
    $known = @(
        @('Brave', 'BraveSoftware\Brave-Browser\Application\brave.exe', 'brave://extensions'),
        @('Brave Beta', 'BraveSoftware\Brave-Browser-Beta\Application\brave.exe', 'brave://extensions'),
        @('Brave Nightly', 'BraveSoftware\Brave-Browser-Nightly\Application\brave.exe', 'brave://extensions'),
        @('Chrome', 'Google\Chrome\Application\chrome.exe', 'chrome://extensions'),
        @('Edge', 'Microsoft\Edge\Application\msedge.exe', 'edge://extensions'),
        @('Chromium', 'Chromium\Application\chrome.exe', 'chrome://extensions'),
        @('Vivaldi', 'Vivaldi\Application\vivaldi.exe', 'vivaldi://extensions'),
        @('Opera', 'Opera\opera.exe', 'opera://extensions'),
        @('Opera GX', 'Opera GX\opera.exe', 'opera://extensions'),
        @('Arc', 'Microsoft\WindowsApps\Arc.exe', 'arc://extensions')
    )
    foreach ($browser in $known) {
        foreach ($root in $roots) {
            $exe = Join-Path $root $browser[1]
            if (Test-Path -LiteralPath $exe -PathType Leaf) {
                New-Object psobject -Property @{ Name = $browser[0]; Exe = $exe; Page = $browser[2] }
                break
            }
        }
    }
}

# The browser or an antivirus can hold a file for a moment.
function Retry($work) {
    for ($i = 1; ; $i++) {
        try { & $work; return } catch { if ($i -ge 5) { throw } }
        Start-Sleep -Milliseconds 200
    }
}

function Install {
    if (-not (Test-YTLight $Source)) {
        Fail "The extension files were not found next to this setup.`n  If you downloaded a ZIP, extract all of it first, then run setup\YT Light.cmd from the extracted folder."
    }
    # Never write over a folder that holds something else.
    if ((Test-Path -LiteralPath $Dir) -and -not (Test-MadeHere) -and -not (Test-Empty $Dir)) {
        Fail "This folder holds other files, so nothing was changed:`n  $Dir`n  Move them away and run this again."
    }
    Step 'Copying the extension'
    $new = @(Get-ExtensionFiles $Source)
    # The new names join the list before the first file is copied, and the old ones leave it at the end.
    $null = [IO.Directory]::CreateDirectory($Dir)
    Retry { [IO.File]::AppendAllLines($List, [string[]]$new) }
    # What a run left here that was stopped by force.
    Get-ChildItem -LiteralPath $Dir -Force -Filter '.yt-light-new.*' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddHours(-1) } | ForEach-Object { [IO.Directory]::Delete($_.FullName, $true) }
    # All files are first copied to a folder beside the old ones, and then moved into their places. So a full disk or a stop
    # while they are copied leaves the old version as it was. Each run has a folder of its own, because 2 can run at once.
    $temp = Join-Path $Dir ('.yt-light-new.' + [IO.Path]::GetRandomFileName())
    try {
        foreach ($name in $new) {
            $to = Join-Path $temp $name
            $null = [IO.Directory]::CreateDirectory((Split-Path -Parent $to))
            Retry { [IO.File]::Copy((Join-Path $Source $name), $to) }
        }
        # The manifest goes last. Its version tells the settings page that every other file is there, and an update that stops
        # halfway keeps the old version, so it can be done again.
        foreach ($name in @($new -ne 'manifest.json') + 'manifest.json') {
            $from = Join-Path $temp $name
            $to = Join-Path $Dir $name
            $null = [IO.Directory]::CreateDirectory((Split-Path -Parent $to))
            Retry {
                if ([IO.File]::Exists($to)) {
                    [IO.File]::SetAttributes($to, 'Normal')
                    [IO.File]::Replace($from, $to, [NullString]::Value)
                }
                else { [IO.File]::Move($from, $to) }
            }
        }
    }
    finally { if ([IO.Directory]::Exists($temp)) { [IO.Directory]::Delete($temp, $true) } }
    # Files that this version no longer has.
    foreach ($name in @(Get-OwnFiles)) {
        if ($new -contains $name) { continue }
        $old = Join-Path $Dir $name
        # A second setup at the same moment can be faster.
        Retry { if ([IO.File]::Exists($old)) { [IO.File]::SetAttributes($old, 'Normal'); [IO.File]::Delete($old) } }
    }
    # The browser refuses an extension with an empty folder for a language.
    Remove-Empty (Join-Path $Dir '_locales')
    Retry { [IO.File]::WriteAllLines($List, [string[]]$new) }
}

# No browser opens its extensions page from a command line: it shows a new tab instead.
# So the address is for you to type, and this only offers to start the browser.
function Show-Steps($updated) {
    $copied = $true
    try { Set-Clipboard -Value $Dir } catch { $copied = $false }
    $browsers = @(Find-Browsers)
    Write-Host "`n  YT Light is in this folder:" -ForegroundColor Green
    Write-Host "    $Dir"
    if ($copied) { Write-Host '  The folder path is on your clipboard.' }
    if ($updated) { Write-Host "`n  If the settings page of YT Light shows the new version, you are done." }
    Write-Host "`n  Type this in the address bar of your browser:"
    foreach ($b in $browsers) { Write-Host ('    {0,-15}{1}' -f $b.Name, $b.Page) }
    if (-not $browsers) {
        Write-Host '    chrome://extensions'
        Write-Host '  No known browser was found. Other Chromium browsers may work. Firefox needs yt-light-firefox.zip instead.'
    }
    if ($updated) {
        Write-Host "`n  Then click the reload arrow on YT Light and reload your YouTube tabs."
        Write-Host "`n  If YT Light is not in the list, add it:"
    }
    else { Write-Host "`n  Then, one time only:" }
    Write-Host '    1  Turn on Developer mode.'
    Write-Host '    2  Click Load unpacked.'
    Write-Host '    3  Press Ctrl+V in the Folder box, press Enter, then click Select Folder.'
    if (-not $updated) { Write-Host '  Reload the YouTube tabs that are already open.' }

    if (-not $browsers) { return }
    Write-Host "`n  Open a browser now?"
    for ($i = 0; $i -lt $browsers.Count; $i++) { Write-Host "    $($i + 1)  $($browsers[$i].Name)" }
    $pick = 0
    if ([int]::TryParse((Read-Host '  Number, or Enter for none'), [ref]$pick) -and $pick -ge 1 -and $pick -le $browsers.Count) {
        Start-Process -FilePath $browsers[$pick - 1].Exe
    }
}

function Remove-YTLight {
    if (-not (Test-Path -LiteralPath $Dir)) { Write-Host '  YT Light is not installed. Nothing to remove.'; return }
    if (-not (Test-MadeHere) -and -not (Test-Empty $Dir)) { Fail "This folder does not hold YT Light's manifest, so it was not deleted:`n  $Dir" }
    # A link to another folder is left alone, because deleting through it could remove files elsewhere.
    if ((Get-Item -LiteralPath $Dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { Fail "This folder is a link, so it was not deleted:`n  $Dir" }
    # The manifest and the list go last, so that a remove that stops halfway can be run again.
    foreach ($name in @(@(Get-OwnFiles) -ne 'manifest.json') + 'manifest.json' + (Split-Path -Leaf $List)) {
        $file = Join-Path $Dir $name
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
    }
    Get-ChildItem -LiteralPath $Dir -Force -Filter '.yt-light-new.*' | ForEach-Object { [IO.Directory]::Delete($_.FullName, $true) }
    foreach ($folder in 'icons', '_locales') { Remove-Empty (Join-Path $Dir $folder) }
    if (Test-Empty $Dir) { [IO.Directory]::Delete($Dir) }
    Write-Host '  Removed.' -ForegroundColor Green
    if (Test-Path -LiteralPath $Dir) { Write-Host "  Files that are not part of YT Light were left in:`n  $Dir" }
    Write-Host '  Now click Remove on YT Light in the extensions page of your browser.'
}

try {
    if ($option -and '--install', '--remove', '--status' -notcontains $option) {
        Write-Host '  Options: --install, --remove, --status'
        exit 2
    }
    if (-not $env:LOCALAPPDATA) { Fail 'Windows did not say where your app folder is.' }
    # The folder must never change: the browser loads YT Light from it.
    $Dir = Join-Path $env:LOCALAPPDATA 'YT Light'
    $List = Join-Path $Dir '.yt-light-files'
    # This file is in the setup folder, and the extension is one level up.
    $Source = Split-Path -Parent (Split-Path -Parent $env:YTL_SELF)
    if (($Source.TrimEnd('\') + '\').StartsWith($Dir + '\', [StringComparison]::OrdinalIgnoreCase)) {
        Fail "This copy of the setup is inside the install folder. Move it somewhere else first:`n  $Dir"
    }

    if ($option -eq '--status') {
        if (-not (Test-YTLight $Dir)) { Write-Host '  Not installed.'; exit 1 }
        $version = ([IO.File]::ReadAllText((Join-Path $Dir 'manifest.json')) | ConvertFrom-Json).version
        Write-Host "  Installed, version ${version}: $Dir"
        if (Test-YTLight $Source) {
            if (Test-Current) { Write-Host '  It matches this setup.' } else { Write-Host '  It differs from this setup.' }
        }
        exit 0
    }
    if ($option -eq '--remove') { Remove-YTLight; exit 0 }
    if ($option -eq '--install') {
        Install
        Write-Host "  Installed: $Dir" -ForegroundColor Green
        exit 0
    }

    Write-Host "`n  YT Light setup`n"
    $installed = Test-YTLight $Dir
    if ($installed) {
        Write-Host '  It is already installed.'
        Write-Host '    1  Update or repair'
        Write-Host '    2  Remove'
        $pick = Read-Host '  Choose 1 or 2'
        if ($pick -eq '2') { Remove-YTLight; Done 0 }
        if ($pick -ne '1') { exit 0 }
    }
    Install
    Show-Steps $installed
    Done 0
}
catch {
    Fail "It did not work: $($_.Exception.Message)"
}
