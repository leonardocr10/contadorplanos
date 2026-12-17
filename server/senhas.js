// Senhas dos usuários: o banco guarda só o resultado do scrypt, nunca a senha.
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const TAMANHO = 64;
const scryptEmSegundoPlano = promisify(scrypt);

// Mesmo resultado de gerarHash, sem travar o servidor para os outros pedidos enquanto calcula.
export async function gerarHashSemTravar(senha) {
  const sal = randomBytes(16);
  return `${sal.toString("hex")}:${(await scryptEmSegundoPlano(String(senha), sal, TAMANHO)).toString("hex")}`;
}

// Cada conferência ocupa o processador por quase um décimo de segundo. Poucas por vez, e com fila curta, uma rajada de
// logins não para o sistema para quem já está trabalhando.
const SIMULTANEAS = 2, MAX_NA_FILA = 100;
const fila = [];
let rodando = 0;
async function naVez(calcular) {
  if (rodando < SIMULTANEAS) rodando++;
  else {
    if (fila.length >= MAX_NA_FILA) throw Object.assign(new Error("Muitos acessos ao mesmo tempo. Tente de novo em instantes."), { status: 503 });
    await new Promise((ok) => fila.push(ok));
  }
  try {
    return await calcular();
  } finally {
    const proximo = fila.shift();
    if (proximo) proximo();
    else rodando--;
  }
}

// Mesmo resultado de conferirSenha. podeConferir roda quando chega a vez: se ele recusar (já errou demais enquanto
// esperava), nada é calculado e a resposta é null.
export const conferirSenhaSemTravar = (senha, guardado, podeConferir = () => true) => naVez(async () => {
  if (!podeConferir()) return null;
  const [sal, hash] = String(guardado).split(":");
  if (!sal || !hash) return false;
  const esperado = Buffer.from(hash, "hex");
  return esperado.length === TAMANHO && timingSafeEqual(await scryptEmSegundoPlano(String(senha), Buffer.from(sal, "hex"), TAMANHO), esperado);
});

export function gerarHash(senha) {
  const sal = randomBytes(16);
  return `${sal.toString("hex")}:${scryptSync(String(senha), sal, TAMANHO).toString("hex")}`;
}

export function conferirSenha(senha, guardado) {
  const [sal, hash] = String(guardado).split(":");
  if (!sal || !hash) return false;
  const esperado = Buffer.from(hash, "hex");
  return esperado.length === TAMANHO && timingSafeEqual(scryptSync(String(senha), Buffer.from(sal, "hex"), TAMANHO), esperado);
}
