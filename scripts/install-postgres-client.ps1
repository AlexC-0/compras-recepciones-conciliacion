$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$projectRoot=Split-Path -Parent $PSScriptRoot
$clientRoot=Join-Path $projectRoot '.local/postgres-client'
New-Item -ItemType Directory -Force -Path $clientRoot | Out-Null
$archivePath=Join-Path $clientRoot 'postgresql-18.7-1-windows-x64-binaries.zip'
$archiveUrl='https://get.enterprisedb.com/postgresql/postgresql-18.7-1-windows-x64-binaries.zip'
$expectedSha256='ead0bbc27fb678fa24dcf86b738981323042abd073c744103bf7f3aed23f9a33'
if(-not (Test-Path -LiteralPath $archivePath)){Invoke-WebRequest -UseBasicParsing -Uri $archiveUrl -OutFile $archivePath}
$actual=(Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
if($actual -cne $expectedSha256){throw 'ZIP de clientes distinto de la huella publicada; archivo conservado'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[System.IO.Compression.ZipFile]::OpenRead($archivePath)
try{
 foreach($entry in $archive.Entries | Where-Object {$_.FullName -match '^pgsql/bin/([^/]+\.dll|pg_dump\.exe|pg_restore\.exe|psql\.exe)$'}){
  $target=Join-Path $clientRoot $entry.FullName
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
  if(Test-Path -LiteralPath $target){
   $stream=$entry.Open();$algorithm=[Security.Cryptography.SHA256]::Create()
   try{$entryHash=([BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$stream.Dispose();$algorithm.Dispose()}
   if((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entryHash){throw 'Cliente existente modificado; no se sobrescribe'}
  }else{[System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$false)}
 }
}finally{$archive.Dispose()}
$versions=@{}
foreach($name in @('pg_dump','pg_restore')){$versions[$name]=(& (Join-Path $clientRoot "pgsql/bin/$name.exe") --version);if($LASTEXITCODE -ne 0){throw 'No se pudo ejecutar el cliente PostgreSQL'}}
@{archive=$archiveUrl;sha256=$actual;bytes=(Get-Item -LiteralPath $archivePath).Length;versions=$versions;globalInstallation=$false}|ConvertTo-Json
