param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($Path)
try {
function Read-ZipBytes($n){$s=$zip.GetEntry($n).Open();$m=[IO.MemoryStream]::new();try{$s.CopyTo($m);return ,$m.ToArray()}finally{$s.Dispose();$m.Dispose()}}
Add-Type -AssemblyName System.Security.Cryptography.Pkcs
$sf=Read-ZipBytes 'META-INF/mozilla.sf'
$cms=[Security.Cryptography.Pkcs.SignedCms]::new([Security.Cryptography.Pkcs.ContentInfo]::new($sf),$true)
$cms.Decode((Read-ZipBytes 'META-INF/mozilla.rsa'))
$cms.CheckSignature($true)
if($cms.SignerInfos.Count -ne 1){throw 'Expected one AMO signer'}
$cert=$cms.SignerInfos[0].Certificate
if($cert.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) -cne 'shelf-linkwarden@local.invalid' -or $cert.Issuer -notmatch 'CN=signingca[0-9]+\.addons\.mozilla\.org,'){throw 'Unexpected signer'} 
$manifest=Read-ZipBytes 'META-INF/manifest.mf'
if(![Text.Encoding]::UTF8.GetString($sf).Contains("SHA256-Digest-Manifest: "+[Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData($manifest)))){throw 'manifest digest'}
$seen=[Collections.Generic.HashSet[string]]::new()
foreach($section in ([Text.Encoding]::UTF8.GetString($manifest) -split "\r?\n\r?\n")){
if($section -cmatch '(?ms)^Name: ([^\r\n]+).*^SHA256-Digest: (\S+)'){
$f=$Matches[1];$expected=$Matches[2]
if(!$seen.Add($f) -or [Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData((Read-ZipBytes $f))) -cne $expected){throw $f}
}}
if($seen.Count -ne $zip.Entries.Count-3){throw 'coverage'}
"Covered $($seen.Count) files"

} finally {$zip.Dispose()}
