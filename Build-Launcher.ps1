$ErrorActionPreference = 'Stop'
$compilerCandidates = @(
    (Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319/csc.exe')
)
$compilerPath = $compilerCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $compilerPath) { throw 'Windows .NET Framework C# compiler not found.' }
Push-Location $PSScriptRoot
try {
    & $compilerPath /nologo /target:winexe /out:AutoDiaries.exe /win32icon:diaries.ico /reference:System.Windows.Forms.dll Launcher.cs
    if ($LASTEXITCODE -ne 0) { throw 'Launcher build failed.' }
    Copy-Item -LiteralPath AutoDiaries.exe -Destination '创建桌面快捷方式.exe' -Force
} finally { Pop-Location }
