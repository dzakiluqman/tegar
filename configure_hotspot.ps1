Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$asTaskOp = $asTaskGeneric.MakeGenericMethod([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])

[Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime] | Out-Null
[Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime] | Out-Null

$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if ($profile) {
    $manager = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
    $config = $manager.GetCurrentAccessPointConfiguration()
    $config.Ssid = "DESKTOP-RNLHTQJ 1120"
    $config.Passphrase = "5Y3:m449"
    $config.Band = [Windows.Networking.NetworkOperators.TetheringWiFiBand]::TwoPointFourGigahertz
    
    $op = $manager.ConfigureAccessPointAsync($config)
    $task = $asTask.Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    
    Write-Host "Configured SSID to: $($config.Ssid)"
    
    # Restart tethering
    try {
        $stopOp = $manager.StopTetheringAsync()
        $stopTask = $asTaskOp.Invoke($null, @($stopOp))
        $stopTask.Wait(-1) | Out-Null
    } catch {
        Write-Host "Stop notice: $_"
    }
    Start-Sleep -Seconds 2
    
    $startOp = $manager.StartTetheringAsync()
    $startTask = $asTaskOp.Invoke($null, @($startOp))
    $startTask.Wait(-1) | Out-Null
    
    Write-Host "Tethering state: $($manager.TetheringOperationalState)"
}
