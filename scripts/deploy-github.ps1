param(
    [string]$CommitMessage = "Atualizacao Secretaria Virtual IAD v2.0",
    [string]$RemoteUrl = ""
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

Write-Host "=== Deploy Secretaria Virtual IAD v2.0 -> GitHub Pages ===" -ForegroundColor Yellow

$remotes = git remote
if (-not $remotes) {
    if (-not $RemoteUrl) {
        $RemoteUrl = Read-Host "Informe a URL do repositorio GitHub (ex: https://github.com/org/secretaria-virtual-v2.git)"
    }
    if (-not $RemoteUrl) {
        throw "URL do remote nao informada."
    }
    git remote add origin $RemoteUrl
}

git add -A
$status = git status --porcelain
if ($status) {
    git commit -m $CommitMessage
} else {
    Write-Host "Nenhuma alteracao nova para commit." -ForegroundColor Cyan
}

git branch -M main
git push -u origin main

Write-Host "Push concluido na branch 'main'. Ative GitHub Pages em Settings -> Pages (main / root)." -ForegroundColor Green
