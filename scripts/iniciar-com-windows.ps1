# Cria a tarefa do Windows que liga o cotador quando o computador liga, sem ninguém precisar entrar.
# Chamado pelo iniciar-com-windows.bat, como administrador. Use -Remover para desfazer.
param([switch]$Remover)
$ErrorActionPreference = 'Stop'
$nome = 'Cotador de Planos'
$raiz = Split-Path -Parent $PSScriptRoot

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host 'Clique com o botão direito no arquivo e escolha Executar como administrador.'; exit 1 }

if ($Remover) {
  if (Get-ScheduledTask -TaskName $nome -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $nome
    Unregister-ScheduledTask -TaskName $nome -Confirm:$false
  }
  Write-Host 'Pronto: o cotador não liga mais junto com o Windows.'
  exit 0
}

$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().Name
Write-Host "O cotador vai rodar com o usuário $usuario, mesmo sem ninguém entrar no Windows."
Write-Host 'O Windows pede a senha desse usuário (a senha mesmo, e não o PIN). Ela fica guardada só no Windows.'
$segura = Read-Host 'Senha' -AsSecureString
$senha = (New-Object System.Management.Automation.PSCredential($usuario, $segura)).GetNetworkCredential().Password

# O "< nul" impede que um "pressione uma tecla" deixe a tarefa parada para sempre.
$acao = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument '/d /c "set COTADOR_NAO_ABRIR=1&& iniciar.bat < nul"' -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -AtStartup
# Sem limite de tempo (o padrão do Windows encerra a tarefa depois de 3 dias) e com nova tentativa se não abrir.
$opcoes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
try {
  Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $opcoes -User $usuario -Password $senha -RunLevel Highest -Force | Out-Null
} catch {
  Write-Host "Não consegui criar a tarefa: $($_.Exception.Message)"
  exit 1
}
Write-Host ''
Write-Host 'Pronto: o cotador passa a ligar junto com o Windows, sem janela.'
Write-Host 'Para usar já deste jeito, feche a janela preta do cotador, se estiver aberta, e reinicie o computador.'
Write-Host 'As mensagens e os erros ficam na pasta logs.'
