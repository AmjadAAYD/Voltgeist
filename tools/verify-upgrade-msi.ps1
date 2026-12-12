# Inspect both package databases read-only, without installation or registration.
param([Parameter(Mandatory)][string]$Legacy, [Parameter(Mandatory)][string]$Candidate)
$ErrorActionPreference = 'Stop'
$installer = New-Object -ComObject WindowsInstaller.Installer
function Read-Package([string]$path) {
    $database = $installer.OpenDatabase((Resolve-Path -LiteralPath $path).Path, 0)
    $props = @{}
    $view = $database.OpenView('SELECT * FROM Property')
    $view.Execute()
    while ($r = $view.Fetch()) { $props[$r.StringData(1)] = $r.StringData(2) }
    $props.Database = $database
    $props
}
$old = Read-Package $Legacy
$new = Read-Package $Candidate
if ($old.ProductName -ne 'X20CTL' -or $new.ProductName -ne 'Voltgeist') { throw 'Unexpected product names' }
if (!$old.UpgradeCode -or $old.UpgradeCode -ne $new.UpgradeCode) { throw 'Different installer families' }
if ($old.ProductCode -eq $new.ProductCode) { throw 'Expected a major upgrade' }
if ([version]$new.ProductVersion -le [version]$old.ProductVersion) { throw 'Must increase the package version' }
$view = $new.Database.OpenView('SELECT * FROM Upgrade')
$view.Execute()
$matched = $false
while ($r = $view.Fetch()) {
    $min = $r.StringData(2)
    $max = $r.StringData(3)
    if ($min -and !$min.Contains('.')) { $min += '.0' }
    if ($max -and !$max.Contains('.')) { $max += '.0' }
    if ($r.StringData(1) -eq $old.UpgradeCode -and !($r.IntegerData(5) -band 2) -and
        (!$min -or [version]$old.ProductVersion -gt [version]$min) -and
        (!$max -or [version]$old.ProductVersion -lt [version]$max)) { $matched = $true }
}
if (!$matched) { throw 'Prior MSI not recognized by upgrade table' }
$view = $new.Database.OpenView('SELECT * FROM InstallExecuteSequence')
$view.Execute()
$steps = @{}
while ($r = $view.Fetch()) { $steps[$r.StringData(1)] = $r.IntegerData(3) }
if (!$steps.FindRelatedProducts -or $steps.RemoveExistingProducts -le $steps.FindRelatedProducts) { throw 'Missing upgrade actions' }
Write-Output "MSI family $($new.UpgradeCode), X20CTL $($old.ProductVersion) -> Voltgeist $($new.ProductVersion). Upgrade rules verified."
