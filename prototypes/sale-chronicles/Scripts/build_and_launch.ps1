<#
.SYNOPSIS
    Build the georeferenced Rabat-Salé & Maâmora Cesium level in UE 5.8 and optionally launch Unreal Editor.

.EXAMPLE
    .\Scripts\build_and_launch.ps1 -BuildOnly
.EXAMPLE
    .\Scripts\build_and_launch.ps1
#>
param(
    [string]$UeBin = "C:\Program Files\Epic Games\UE_5.8\Engine\Binaries\Win64",
    [switch]$BuildOnly,
    [switch]$LaunchOnly
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $PSScriptRoot
$UProject = Join-Path $ProjectDir "SaleChronicles.uproject"
$BuildScript = Join-Path $PSScriptRoot "build_sale_world.py"
$ContentDir = Join-Path $ProjectDir "Content\SaleChronicles"
$LevelFile = Join-Path $ContentDir "Lvl_SaleRabatWorld.umap"
$LogFile = Join-Path $PSScriptRoot "ue_build_stdout.log"

if (-not $LaunchOnly) {
    if (Test-Path $ContentDir) {
        Remove-Item -Path $ContentDir -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $ContentDir | Out-Null

    Write-Host "[SaleChronicles] Building Rabat-Salé & Maâmora Cesium level in UE 5.8..." -ForegroundColor Cyan
    & (Join-Path $UeBin "UnrealEditor-Cmd.exe") $UProject `
        "-ExecutePythonScript=$BuildScript" `
        -unattended -nopause -nosplash -nullrhi -stdout -AutoDeclinePackageRecovery *> $LogFile

    if (Test-Path (Join-Path $PSScriptRoot "build_sale.log")) {
        $buildLog = Get-Content (Join-Path $PSScriptRoot "build_sale.log") -Raw
        Write-Host $buildLog
        if ($buildLog -match "FATAL ERROR") {
            throw "Python build script reported a FATAL ERROR. See build_sale.log above."
        }
    }

    if (-not (Test-Path $LevelFile)) {
        throw "Level was not created at $LevelFile. Check $LogFile for details."
    }
    Write-Host "[SaleChronicles] Level built: $LevelFile ($((Get-Item $LevelFile).Length) bytes)" -ForegroundColor Green
}

if (-not $BuildOnly) {
    Write-Host "[SaleChronicles] Launching Unreal Editor 5.8..." -ForegroundColor Cyan
    Start-Process -FilePath (Join-Path $UeBin "UnrealEditor.exe") -ArgumentList "`"$UProject`""
}
