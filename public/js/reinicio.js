// Espera o cotador voltar depois de uma atualização.
// Com ele parado, a conexão falha (acesso direto) ou o servidor da frente (Caddy) responde 502: nos dois casos ainda
// não voltou. Só vale a resposta do próprio cotador, com ou sem login.
export async function cotadorVoltou({ buscar = fetch, esperar, tentativas = 100, intervalo = 3000 }) {
  for (let i = 0; i < tentativas; i++) {
    await esperar(intervalo);
    try {
      const r = await buscar("/api/status", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (r.status < 500) return true;
    } catch {
      // Ainda fora do ar: tenta de novo.
    }
  }
  return false;
}
