# ==============================================================================
# TEGAR IoT - Hotspot 2.4 GHz Auto-Configuration & Verification
# Ensures Windows Mobile Hotspot is ACTIVE and operates on 2.4 GHz Band
# ==============================================================================

Write-Host "Checking Windows Mobile Hotspot configuration..." -ForegroundColor Cyan

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
Function AwaitAction($WinRtAction) {
    $netTask = $asTaskAction.Invoke($null, @($WinRtAction))
    $netTask.Wait(-1) | Out-Null
}

[Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime] | Out-Null
[Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime] | Out-Null
[Windows.Networking.NetworkOperators.TetheringWiFiBand,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime] | Out-Null
[Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime] | Out-Null

$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if (-not $profile) {
    Write-Warning "No active network profile detected. Please make sure Wi-Fi is connected."
    exit 0
}

$manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
$config = $manager.GetCurrentAccessPointConfiguration()

$bandChanged = $false
if ($config.Band -ne [Windows.Networking.NetworkOperators.TetheringWiFiBand]::TwoPointFourGigahertz) {
    Write-Host "Configuring Hotspot band to 2.4 GHz..." -ForegroundColor Yellow
    try {
        $config.Band = [Windows.Networking.NetworkOperators.TetheringWiFiBand]::TwoPointFourGigahertz
        $action = $manager.ConfigureAccessPointAsync($config)
        AwaitAction($action)
        $bandChanged = $true
        Write-Host "Hotspot band set to 2.4 GHz." -ForegroundColor Green
    } catch {
        Write-Warning "Could not change band programmatically: $_"
    }
}

if ($manager.TetheringOperationalState -ne 'On' -or $bandChanged) {
    if ($manager.TetheringOperationalState -eq 'On') {
        Write-Host "Restarting Hotspot to apply 2.4 GHz band..." -ForegroundColor Yellow
        $resStop = Await ($manager.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
        Start-Sleep -Seconds 1
    }
    Write-Host "Starting Mobile Hotspot..." -ForegroundColor Cyan
    $resStart = Await ($manager.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
    if ($resStart.Status -eq 'Success') {
        Write-Host "Mobile Hotspot is now ACTIVE on 2.4 GHz!" -ForegroundColor Green
    } else {
        Write-Warning "Failed to start Mobile Hotspot: $($resStart.Status)"
    }
} else {
    Write-Host "Mobile Hotspot is already ACTIVE on 2.4 GHz." -ForegroundColor Green
}

