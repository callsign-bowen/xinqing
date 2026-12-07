<#
  打一个可以直接上传到服务器的发布包。

  用法（在项目根目录执行）：
    pwsh -File deploy/make-release.ps1 -Version 1.1.0              # 改版本号 → 构建 → 打包
    pwsh -File deploy/make-release.ps1 -Version 1.1.0 -SkipBuild   # 直接用现有 dist 打包
    pwsh -File deploy/make-release.ps1 -Version 1.1.0 -SkipVersionBump -SkipBuild

  产物：deploy/out/xinqing-<版本>-<时间戳>.tar.gz
  包内结构：
    VERSION
    release.json          # 版本、提交、打包时间
    dist/                 # 前端构建产物（由后端 STATIC_DIR 提供）
    account-service/*.mjs # 后端源码，不含 data/、.env
    package.json
#>
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [switch]$SkipBuild,
  [switch]$SkipVersionBump
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
  $Version = $Version.TrimStart('v', 'V')
  if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "版本号要写成 1.1.0 这种形式，收到的是：$Version" }

  # 1. 版本号：package.json + 关于页（统一按无 BOM 的 UTF-8 写回）
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $read = { param($p) [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8) }
  $write = { param($p, $t) [System.IO.File]::WriteAllText($p, $t, $utf8NoBom) }

  if (-not $SkipVersionBump) {
    $pkgPath = Join-Path $root 'package.json'
    $pkg = & $read $pkgPath
    $newPkg = [regex]::Replace($pkg, '("version"\s*:\s*")[^"]*(")',
      { param($m) $m.Groups[1].Value + $Version + $m.Groups[2].Value }, 1)
    if ($newPkg -ne $pkg) { & $write $pkgPath $newPkg; "已更新 package.json 版本 → $Version" }

    $aboutPath = Join-Path $root 'web/features/profile/about.ts'
    $about = & $read $aboutPath
    $newAbout = [regex]::Replace($about, 'Nuo v\d+\.\d+\.\d+', ('Nuo v' + $Version), 1)
    if ($newAbout -eq $about) { "关于页已经是 Nuo v$Version，未改动" }
    else { & $write $aboutPath $newAbout; "已更新关于页版本 → Nuo v$Version" }
  }

  # 2. 构建
  if (-not $SkipBuild) {
    # esbuild/vite 会在系统临时目录里建文件再删掉；沙箱环境下会被拒绝，统一挪到项目内。
    $buildTmp = Join-Path $root '.build-tmp'
    New-Item -ItemType Directory -Force -Path $buildTmp | Out-Null
    $env:TEMP = $buildTmp
    $env:TMP = $buildTmp
    $env:TMPDIR = $buildTmp
    "开始构建（tsc + vite build，临时目录 $buildTmp）..."
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "构建失败（exit $LASTEXITCODE），发布包未生成。" }
  } elseif (-not (Test-Path (Join-Path $root 'dist/index.html'))) {
    throw '没有 dist/index.html，去掉 -SkipBuild 重新跑。'
  }

  $distIndex = Get-Item (Join-Path $root 'dist/index.html')
  "使用 dist/index.html（{0:yyyy-MM-dd HH:mm:ss}）" -f $distIndex.LastWriteTime

  # 3. 组装发布目录
  $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
  $outDir = Join-Path $PSScriptRoot 'out'
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
  $stage = Join-Path ([System.IO.Path]::GetTempPath()) ("xinqing-stage-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Force -Path $stage | Out-Null

  try {
    Copy-Item (Join-Path $root 'dist') (Join-Path $stage 'dist') -Recurse -Force

    $svc = Join-Path $stage 'account-service'
    New-Item -ItemType Directory -Force -Path $svc | Out-Null
    Get-ChildItem (Join-Path $root 'account-service') -File |
      Where-Object { $_.Extension -in '.mjs', '.mts' -or $_.Name -eq '.env.example' } |
      Copy-Item -Destination $svc -Force

    Copy-Item (Join-Path $root 'package.json') $stage -Force
    Copy-Item (Join-Path $PSScriptRoot 'install.sh') $stage -Force

    & $write (Join-Path $stage 'VERSION') $Version

    $commit = (& git rev-parse --short HEAD 2>$null)
    $meta = [ordered]@{
      version   = $Version
      builtAt   = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
      commit    = "$commit"
      distMtime = $distIndex.LastWriteTime.ToString('yyyy-MM-ddTHH:mm:sszzz')
    } | ConvertTo-Json
    & $write (Join-Path $stage 'release.json') $meta

    # 4. 打包（模型/贴图本身已压缩，gzip 收益很小，直接打 tar 更快）
    $tarExe = (Get-Command tar -ErrorAction SilentlyContinue).Source
    if (-not $tarExe) { $tarExe = Join-Path $env:SystemRoot 'System32\tar.exe' }
    if (-not (Test-Path $tarExe)) { throw '找不到 tar.exe（Windows 10 1803+ 自带），无法打包。' }

    $name = "xinqing-$Version-$stamp.tar"
    $target = Join-Path $outDir $name
    Push-Location $stage
    try {
      & $tarExe -cf $target *
      if ($LASTEXITCODE -ne 0) { throw "tar 打包失败（exit $LASTEXITCODE）" }
    } finally { Pop-Location }

    $file = Get-Item $target
    $hash = (Get-FileHash $target -Algorithm SHA256).Hash.ToLower()
    ""
    "发布包：$($file.FullName)"
    "大小：  {0:N1} MB" -f ($file.Length / 1MB)
    "SHA256：$hash"
    ""
    "上传后，在服务器上执行："
    "  cd /root && tar -xf $name install.sh && bash install.sh /root/$name"
  } finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
  }
} finally {
  Pop-Location
}
