<#
.SYNOPSIS
    Configure Google Photorealistic 3D Tiles for Salé Chronicles (either Cesium ion token OR direct Google Maps API key),
    then rebuild the georeferenced Rabat-Salé & Maâmora Unreal level.

.EXAMPLE
    .\Scripts\set_tiles_key.ps1 -CesiumIonToken "eyJhbGciOi..."
.EXAMPLE
    .\Scripts\set_tiles_key.ps1 -GoogleMapsApiKey "AIzaSy..."
#>
param(
    [string]$CesiumIonToken = "",
    [string]$GoogleMapsApiKey = "",
    [switch]$RebuildLevel
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $PSScriptRoot
$CfgPath = Join-Path $ProjectDir "Data\tiles_config.json"

if (-not $CesiumIonToken -and -not $GoogleMapsApiKey) {
    Write-Host "Pass either -CesiumIonToken '<token>' OR -GoogleMapsApiKey '<key>'." -ForegroundColor Yellow
    Write-Host "  Cesium ion (free account, includes Google Photorealistic 3D Tiles): https://ion.cesium.com/tokens"
    Write-Host "  Google Maps Platform (Map Tiles API): https://console.cloud.google.com/apis/library/tile.googleapis.com"
    exit 1
}

$cfg = [ordered]@{
    _comment = "Configured via Scripts/set_tiles_key.ps1"
    cesium_ion_access_token = $CesiumIonToken
    google_maps_api_key = $GoogleMapsApiKey
    ion_asset_id = 2275207
}

$cfg | ConvertTo-Json -Depth 4 | Set-Content -Path $CfgPath -Encoding UTF8
Write-Host "Saved tiles configuration to $CfgPath" -ForegroundColor Green

if ($RebuildLevel) {
    & (Join-Path $PSScriptRoot "build_and_launch.ps1") -BuildOnly
}
