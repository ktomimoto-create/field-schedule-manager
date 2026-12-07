# FC 資格情報と Supabase の secret key をユーザー環境変数に登録する（対話式・値は画面に残さない）
# 実行: powershell -ExecutionPolicy Bypass -File .\setup_fc_env.ps1
# fc_requests は RLS が有効なので、同期は secret key（RLS を通らない鍵）で書き込む（2026-12-07〜）。
function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

$u = Read-Host 'FC ID(社員番号)'
$p = Read-Secret 'FCパスワード(入力は表示されません)'
[Environment]::SetEnvironmentVariable('FC_USER', $u, 'User')
[Environment]::SetEnvironmentVariable('FC_PASS', $p, 'User')
Write-Host "登録しました (FC_USER=$u)"

$k = Read-Secret 'Supabase の secret key（sb_secret_... 入力は表示されません。空のまま Enter で今の値を残す）'
if ($k) {
  if (-not $k.StartsWith('sb_secret_')) { Write-Warning 'sb_secret_ で始まっていません。publishable / anon キーでは RLS に弾かれます' }
  [Environment]::SetEnvironmentVariable('FSM_SUPABASE_KEY', $k, 'User')
  Write-Host "登録しました (FSM_SUPABASE_KEY: $($k.Length) 文字)"
} else {
  Write-Host 'FSM_SUPABASE_KEY は変えていません'
}
Write-Host 'タスクスケジューラの次の実行から使われます。手で試すときはターミナルを開き直してから。'
