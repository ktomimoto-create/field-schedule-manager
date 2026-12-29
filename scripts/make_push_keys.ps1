# 差し戻しの通知に使う鍵を 1 組作り、クリップボードに入れる（画面とファイルには出さない）
# 使い方: 実行したあと、共有 Supabase の Edge Functions → Secrets の Key の欄に貼り付けて保存する
# 鍵を作り直すと、それまでに登録した端末には届かなくなる（各自がもう一度「通知を受け取る」を押す）
$ErrorActionPreference = 'Stop'
$js = @'
const { publicKey, privateKey } = require('crypto').generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = publicKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]);
process.stdout.write('WAYPOINT_VAPID_PUBLIC_KEY=' + raw.toString('base64url') + '\nWAYPOINT_VAPID_PRIVATE_KEY=' + privateKey.export({ format: 'jwk' }).d);
'@
$lines = $js | node -
if ($LASTEXITCODE -ne 0 -or $lines.Count -ne 2) { throw '鍵を作れませんでした（node が入っているか確かめてください）' }
Set-Clipboard -Value ($lines -join "`r`n")
Write-Host '鍵をクリップボードに入れました。Supabase の Secrets に貼り付けてください。'
