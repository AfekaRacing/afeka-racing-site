# Recalculates the exported workbooks in real Excel and compares every formula cell to the value the site stored.
# 1. EXCEL_OUT=<folder> npx vitest run tests/excel.test.ts
# 2. powershell -File scripts/check-excel.ps1 <folder>
param([Parameter(Mandatory)][string]$Dir)
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false
$xl.DisplayAlerts = $false
$failed = 0
function Read-Sheets($wb) {
  $all = @{}
  foreach ($ws in $wb.Worksheets) {
    $u = $ws.UsedRange
    $all[$ws.Name] = $ws.Range($ws.Cells(1, 1), $ws.Cells($u.Row + $u.Rows.Count, $u.Column + $u.Columns.Count)).Value2
  }
  $all
}
try {
  foreach ($f in Get-ChildItem $Dir -Filter *.xlsx | Sort-Object Name) {
    $wb = $xl.Workbooks.Open($f.FullName, 0, $true)
    $xl.CalculateFull()
    $sheets = Read-Sheets $wb
    $cells = Get-Content ([IO.Path]::ChangeExtension($f.FullName, 'json')) -Raw -Encoding UTF8 | ConvertFrom-Json
    $bad = 0
    foreach ($c in $cells) {
      $null = $c[1] -match '^([A-Z])(\d+)$'
      $got = $sheets[$c[0]][[int]$Matches[2], ([int][char]$Matches[1] - 64)]
      $want = $c[2]
      if ($null -eq $got) { $got = '' }
      if ($got -is [int]) { $ok = $false }
      elseif ($want -is [string] -or $got -is [string]) { $ok = "$got" -eq "$want" }
      else { $ok = [math]::Abs($got - $want) -le 1e-6 * [math]::Max(1, [math]::Abs($want)) }
      if (-not $ok) { $bad++; if ($bad -le 5) { "  $($c[0])!$($c[1]) excel=$got site=$want" } }
    }
    "$($f.BaseName): $(@($cells).Count) formulas, $bad different"
    $failed += $bad
    $wb.Close($false)
  }
} finally {
  $xl.Quit()
  $null = [Runtime.InteropServices.Marshal]::ReleaseComObject($xl)
}
"total different: $failed"
if ($failed) { exit 1 }
