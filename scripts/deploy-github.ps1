# One-time: gh auth login
# Then run: npm run deploy:github

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

$env:Path = "C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI;" + $env:Path

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw "Git not found. Install Git for Windows first."
}
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw "GitHub CLI not found. Install: winget install GitHub.cli"
}

gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Login to GitHub (browser will open)..."
  gh auth login -h github.com -p https -w
}

$repoName = "pollopzhop-mailru-snake"
$owner = (gh api user -q .login)
$remote = "https://github.com/$owner/$repoName.git"

if (-not (Test-Path ".git")) {
  git init -b main
}

$repoExists = $false
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gh repo view "$owner/$repoName" 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { $repoExists = $true }
$ErrorActionPreference = $prevEap

if (-not $repoExists) {
  if (git remote get-url origin 2>$null) {
    git remote set-url origin $remote
    gh repo create $repoName --public --description "Mail.ru My World HTML5 snake game (JS API ads)"
  } else {
    gh repo create $repoName --public --source=. --remote=origin --description "Mail.ru My World HTML5 snake game (JS API ads)"
  }
} else {
  $cur = git remote get-url origin 2>$null
  if ($cur -ne $remote) {
    git remote set-url origin $remote
  }
}

node ./scripts/bundle-mail.mjs

git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  git commit -m "Mail.ru game: GitHub Pages deploy"
}

git push -u origin main

gh api -X POST "repos/$owner/$repoName/pages" -f build_type=workflow 2>$null
Start-Sleep -Seconds 3
$url = gh api "repos/$owner/$repoName/pages" -q .html_url 2>$null
if (-not $url) { $url = "https://$owner.github.io/$repoName/" }

Write-Host ""
Write-Host "GitHub Pages URL: $url"
Write-Host ""
Write-Host "Next steps in api.mail.ru -> pollopzhop (791969):"
Write-Host "  1. Settings iFrame -> URL: $url"
Write-Host "  2. Publication -> submit for moderation"
Write-Host "  3. Billing/Ads -> enable monetization"
Write-Host "  4. cashout.vk.com -> add app -> Reklama MoyMir"
Write-Host ""
Write-Host "Open in My World: https://my.mail.ru/apps/791969"
