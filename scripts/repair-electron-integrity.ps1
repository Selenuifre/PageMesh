# Run from a normal Windows terminal, with the current user as the file owner.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = [IO.Path]::GetFullPath((Join-Path $root 'node_modules\electron\dist\electron.exe'))
if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw 'Electron is not installed. Run pnpm install first.' }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$acl = Get-Acl -LiteralPath $target
$owner = $acl.GetOwner([Security.Principal.SecurityIdentifier])
if ($owner.Value -ne $identity.User.Value) { throw 'This file belongs to another account. Ask its owner to repair the Electron installation.' }
$access = [Security.AccessControl.AccessControlSections]::Access
$originalDacl = $acl.GetSecurityDescriptorSddlForm($access)
try {
  # File ownership permits restoring the normal label; preserve the exact DACL.
  & icacls.exe $target /grant:r ('*' + $identity.User.Value + ':F')
  if ($LASTEXITCODE -ne 0) { throw 'Cannot update file permissions. Run this repair from a normal Windows terminal.' }
  & icacls.exe $target /setintegritylevel M
  if ($LASTEXITCODE -ne 0) { throw 'Cannot restore medium integrity. Run this repair from a normal Windows terminal.' }
} finally {
  $restored = Get-Acl -LiteralPath $target
  $restored.SetSecurityDescriptorSddlForm($originalDacl, $access)
  Set-Acl -LiteralPath $target -AclObject $restored
}
Write-Output 'Electron integrity repaired. Close all PageMesh windows and start PageMesh again.'
