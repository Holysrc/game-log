# Game Log covers: takes the covers Playnite already has on this PC, shrinks
# them to thumbnails and puts them into a separate private gist. The app on
# every device picks them up by itself on the next sync (src/covers.ts).
#
# Reads Playnite's library only (a temporary copy of games.db; nothing is
# written back). Never touches game-log.json: in the main gist it writes only
# the small pointer file covers-index.json.
#
#   sync-covers.ps1                      # normal run
#   sync-covers.ps1 -Library <path>      # Playnite library elsewhere (remembered)
#   sync-covers.ps1 -NoUpload -OutDir x  # build the pack into a folder, no network
#   sync-covers.ps1 -Reset               # forget the saved token / gist / library
param(
  [string]$Library,
  [string]$LiteDb,
  [string]$OutDir,
  [switch]$NoUpload,
  [switch]$Reset,
  [string]$ApiBase = 'https://api.github.com', # tests point this at a local mock
  [string]$ConfigDir = (Join-Path $env:APPDATA 'GameLogCovers')
)
$ErrorActionPreference = 'Stop'
$W = 120; $H = 160; $Quality = 72; $Buckets = 16

$cfgDir = $ConfigDir
$cfgFile = Join-Path $cfgDir 'config.xml'
$manFile = Join-Path $cfgDir 'uploaded.json'
if ($Reset) { Remove-Item $cfgFile, $manFile -ErrorAction SilentlyContinue; Write-Host 'Saved settings removed.'; return }
New-Item -ItemType Directory -Force $cfgDir | Out-Null
$cfg = @{}
if (Test-Path $cfgFile) { $cfg = Import-Clixml $cfgFile }

# ---- where Playnite keeps its library -------------------------------------
if (-not $Library) { $Library = $cfg.Library }
if (-not $Library) { $Library = Join-Path $env:APPDATA 'Playnite\library' }
if (-not (Test-Path (Join-Path $Library 'games.db'))) { throw "Playnite library not found: $Library (pass -Library <path>)" }
if (-not $LiteDb) {
  $LiteDb = @(
    (Join-Path $env:LOCALAPPDATA 'Playnite\LiteDB.dll'),
    (Join-Path (Split-Path $Library -Parent) 'LiteDB.dll'),
    (Join-Path $PSScriptRoot 'LiteDB.dll')
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $LiteDb) { throw 'LiteDB.dll not found (it ships with Playnite). Pass -LiteDb <path to LiteDB.dll>.' }
Add-Type -Path $LiteDb
Add-Type -AssemblyName System.Drawing

# must match coverKey() in src/covers.ts
function Get-CoverKey([string]$name) {
  return [regex]::Replace($name.ToLowerInvariant(), '[^\p{L}\p{N}]+', '')
}

function Read-Games {
  $tmp = Join-Path $env:TEMP ("gamelog-covers-" + [guid]::NewGuid().ToString('N') + '.db')
  Copy-Item (Join-Path $Library 'games.db') $tmp
  try {
    $db = New-Object LiteDB.LiteDatabase("Filename=$tmp;Mode=Exclusive")
    try {
      $names = @($db.GetCollectionNames())
      $col = if ($names -contains 'Game') { 'Game' } else { $names | Select-Object -First 1 }
      if (-not $col) { return @() }
      $out = New-Object System.Collections.ArrayList
      foreach ($d in $db.GetCollection($col).FindAll()) {
        $n = $d['Name']; $c = $d['CoverImage']
        if ($n.IsNull -or $c.IsNull -or -not $n.AsString -or -not $c.AsString) { continue }
        [void]$out.Add([pscustomobject]@{ Name = $n.AsString; Cover = $c.AsString })
      }
      return $out
    } finally { $db.Dispose() }
  } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}

$jpegCodec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$encParams = New-Object Drawing.Imaging.EncoderParameters 1
$encParams.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]$Quality)

function Open-Image([byte[]]$bytes) {
  try { return [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, $bytes))) }
  catch {
    # formats GDI+ cannot read (WebP...) go through Windows' own codecs
    Add-Type -AssemblyName PresentationCore
    $dec = [Windows.Media.Imaging.BitmapDecoder]::Create((New-Object IO.MemoryStream (, $bytes)), 'PreservePixelFormat', 'OnLoad')
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add($dec.Frames[0])
    $ms = New-Object IO.MemoryStream
    $enc.Save($ms); $ms.Position = 0
    return [Drawing.Image]::FromStream($ms)
  }
}

# centre crop to 3:4, scale to W x H, JPEG -> base64
function Get-Thumb([string]$path) {
  $img = Open-Image ([IO.File]::ReadAllBytes($path))
  try {
    $sw = $img.Width; $sh = $img.Height
    if ($sw * $H -gt $sh * $W) { $cw = [int]($sh * $W / $H); $ch = $sh } else { $cw = $sw; $ch = [int]($sw * $H / $W) }
    $src = New-Object Drawing.Rectangle ([int](($sw - $cw) / 2)), ([int](($sh - $ch) / 2)), $cw, $ch
    $bmp = New-Object Drawing.Bitmap $W, $H, ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $bmp.SetResolution(96, 96) # default is the screen DPI: it would change every file (and the revision)
    try {
      $g = [Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'; $g.SmoothingMode = 'HighQuality'
      $g.Clear([Drawing.Color]::Black)
      $attr = New-Object Drawing.Imaging.ImageAttributes
      $attr.SetWrapMode('TileFlipXY') # no dark fringe on the edges
      $g.DrawImage($img, (New-Object Drawing.Rectangle 0, 0, $W, $H), $src.X, $src.Y, $src.Width, $src.Height, 'Pixel', $attr)
      $g.Dispose()
      $ms = New-Object IO.MemoryStream
      $bmp.Save($ms, $jpegCodec, $encParams)
      return [Convert]::ToBase64String($ms.ToArray())
    } finally { $bmp.Dispose() }
  } finally { $img.Dispose() }
}

function Get-Hash([string]$algo, [byte[]]$bytes) {
  $h = [Security.Cryptography.HashAlgorithm]::Create($algo)
  try { return ([BitConverter]::ToString($h.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant() } finally { $h.Dispose() }
}

# ---- build the pack --------------------------------------------------------
Write-Host "Playnite library: $Library"
$games = @(Read-Games)
Write-Host "Games with a cover in Playnite: $($games.Count)"
$filesDir = Join-Path $Library 'files'
$covers = @{}
$notLocal = 0; $missing = 0; $bad = 0; $i = 0
foreach ($gm in $games) {
  $i++
  if ($i % 100 -eq 0) { Write-Host "  $i / $($games.Count)" }
  $key = Get-CoverKey $gm.Name
  if (-not $key -or $covers.ContainsKey($key)) { continue }
  if ($gm.Cover -match '^https?://') { $notLocal++; continue }
  $p = if ([IO.Path]::IsPathRooted($gm.Cover)) { $gm.Cover } else { Join-Path $filesDir $gm.Cover }
  if (-not (Test-Path -LiteralPath $p)) { $missing++; continue }
  try { $covers[$key] = Get-Thumb $p } catch { $bad++ }
}
Write-Host "Thumbnails made: $($covers.Count)  (cover is a web link: $notLocal, file missing: $missing, unreadable: $bad)"
if ($covers.Count -eq 0) { throw 'No covers found - nothing to do.' }

$utf8 = New-Object Text.UTF8Encoding $false
$parts = @{}
foreach ($b in 0..($Buckets - 1)) { $parts[('{0:x}' -f $b)] = New-Object System.Collections.ArrayList }
$keys = [string[]]@($covers.Keys); [Array]::Sort($keys, [StringComparer]::Ordinal)
foreach ($k in $keys) {
  $b = (Get-Hash 'MD5' $utf8.GetBytes($k)).Substring(0, 1)
  [void]$parts[$b].Add('"' + $k + '":"' + $covers[$k] + '"')
}
$chunks = [ordered]@{}; $hashes = [ordered]@{}; $total = 0
foreach ($b in ($parts.Keys | Sort-Object)) {
  $json = '{' + ($parts[$b] -join ',') + '}'
  $chunks["covers-$b.json"] = $json
  $hashes["covers-$b.json"] = Get-Hash 'SHA1' $utf8.GetBytes($json)
  $total += $json.Length
}
$rev = Get-Hash 'SHA1' $utf8.GetBytes(($hashes.Values -join ''))
Write-Host ("Pack: {0:N1} MB in {1} files, revision {2}" -f ($total / 1MB), $chunks.Count, $rev.Substring(0, 10))

if ($OutDir) {
  New-Item -ItemType Directory -Force $OutDir | Out-Null
  foreach ($n in $chunks.Keys) { [IO.File]::WriteAllText((Join-Path $OutDir $n), $chunks[$n], $utf8) }
  Write-Host "Pack written to $OutDir"
}
$cfg.Library = $Library
if ($NoUpload) { $cfg | Export-Clixml $cfgFile; return }

# ---- upload ----------------------------------------------------------------
# The token is typed by the owner once and kept encrypted for this Windows
# account (DPAPI); it is never printed or written in plain text.
if (-not $cfg.Token) {
  Write-Host ''
  Write-Host 'First run: GitHub access is needed once (same as in the app settings).'
  Write-Host 'Token: github.com -> Settings -> Developer settings -> Personal access tokens, scope "gist".'
  $cfg.Token = Read-Host 'GitHub token' -AsSecureString
  $cfg.Gist = (Read-Host 'Gist ID of the journal (as in the app settings)').Trim()
}
$cfg | Export-Clixml $cfgFile
if ($cfg.Gist -notmatch '^[0-9a-fA-F]{8,64}$') { throw 'Gist ID looks wrong. Run with -Reset and enter it again.' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$headers = @{
  Authorization = 'Bearer ' + (New-Object Net.NetworkCredential '', $cfg.Token).Password
  Accept        = 'application/vnd.github+json'
  'User-Agent'  = 'game-log-covers'
}
function Invoke-Gh([string]$method, [string]$path, $body) {
  $p = @{ Method = $method; Uri = "$ApiBase$path"; Headers = $headers }
  if ($body) { $p.Body = $utf8.GetBytes(($body | ConvertTo-Json -Depth 5 -Compress)); $p.ContentType = 'application/json; charset=utf-8' }
  return Invoke-RestMethod @p
}

try { $main = Invoke-Gh 'GET' "/gists/$($cfg.Gist)" }
catch {
  $code = 0; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
  if ($code -eq 401 -or $code -eq 403 -or $code -eq 404) {
    # wrong token or gist id: forget them, so the next run asks again
    $cfg.Remove('Token'); $cfg.Remove('Gist'); $cfg | Export-Clixml $cfgFile
    Write-Host ''
    if ($code -eq 404) { Write-Host 'GitHub does not know this Gist ID (404). Nothing was uploaded.' }
    else { Write-Host "GitHub rejected the token ($code). Nothing was uploaded." }
    Write-Host 'Run the script again and enter the token and the Gist ID once more.'
    return
  }
  throw
}
if (-not $main.files.'game-log.json') { throw 'This gist has no game-log.json - wrong Gist ID? Run with -Reset.' }
$index = $null
if ($main.files.'covers-index.json') { try { $index = $main.files.'covers-index.json'.content | ConvertFrom-Json } catch {} }
if ($index -and $index.rev -eq $rev) { Write-Host 'Covers are already up to date. Nothing to upload.'; return }

$coversGist = if ($index -and $index.gist -match '^[0-9a-fA-F]{8,64}$') { $index.gist } else { $null }
$done = @{}
if ($coversGist -and (Test-Path $manFile)) {
  $m = Get-Content $manFile -Raw | ConvertFrom-Json
  if ($m.gist -eq $coversGist) { $m.hashes.PSObject.Properties | ForEach-Object { $done[$_.Name] = $_.Value } }
}
if (-not $coversGist) {
  $made = Invoke-Gh 'POST' '/gists' @{ description = 'Game log - covers (thumbnails from Playnite)'; public = $false; files = @{ 'readme.txt' = @{ content = 'Cover thumbnails for Game Log. Written by tools/covers/sync-covers.ps1.' } } }
  $coversGist = $made.id
  Write-Host 'Created a private gist for covers.'
}
$n = 0
foreach ($name in $chunks.Keys) {
  if ($done[$name] -eq $hashes[$name]) { continue }
  [void](Invoke-Gh 'PATCH' "/gists/$coversGist" @{ files = @{ $name = @{ content = $chunks[$name] } } })
  $done[$name] = $hashes[$name]
  @{ gist = $coversGist; hashes = $done } | ConvertTo-Json | Set-Content $manFile -Encoding ASCII
  $n++; Write-Host "  uploaded $name ($n)"
}
# pointer last: devices start downloading only when the whole pack is in place
[void](Invoke-Gh 'PATCH' "/gists/$($cfg.Gist)" @{ files = @{ 'covers-index.json' = @{ content = (@{ v = 1; gist = $coversGist; rev = $rev } | ConvertTo-Json -Compress) } } })
Write-Host "Done. Uploaded files: $n. Open Game Log on the PC and the phone - covers appear after the next sync."
