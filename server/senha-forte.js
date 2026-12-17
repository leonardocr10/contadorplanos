// Senhas que se descobre em poucas tentativas. Vale ao criar ou trocar a senha; as que já existem continuam valendo.
const simples = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Trocas de letra por número que todo robô tenta.
const semTrocas = (s) => s.replace(/[@4]/g, "a").replace(/[3]/g, "e").replace(/[1!]/g, "i").replace(/[0]/g, "o").replace(/[$5]/g, "s");
// Palavras que, sozinhas ou só com números e sinais em volta, não protegem nada.
const COMUNS = ["senha", "password", "admin", "administrador", "cotador", "hubsaude", "hub", "corretor", "corretora", "vendas", "plano", "planodesaude", "planos", "saude", "mudar", "trocar", "teste", "usuario", "brasil", "flamengo", "corinthians", "palmeiras", "cruzeiro", "atletico", "santos", "deus", "jesus", "jesuscristo", "deusefiel", "familia", "amor", "teamo", "iloveyou", "bemvindo", "welcome", "letmein", "login", "master", "dragon", "monkey", "sunshine", "princesa", "princess", "futebol", "football", "baseball", "uberlandia"];
const SEQUENCIAS = ["01234567890123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm", "1q2w3e4r5t6y7u8i9o0p", "1qaz2wsx3edc4rfv5tgb6yhn"];
const emSequencia = (s) => SEQUENCIAS.some((q) => q.includes(s) || [...q].reverse().join("").includes(s));

// "" = serve; senão, o motivo. login: a senha não pode ser o próprio login com números.
export function problemaNaSenha(senha, login = "") {
  if (typeof senha !== "string" || senha.length < 8 || senha.length > 200) return "A senha precisa ter pelo menos 8 caracteres.";
  const s = simples(senha), FRACA = "Esta senha é muito fácil de adivinhar. Use uma frase curta ou misture palavras, números e sinais.";
  // Só números é data, telefone ou documento.
  if (new Set(s).size < 4 || /^\d+$/.test(s) || /^(.{1,4})\1+$/.test(s) || emSequencia(s)) return FRACA;
  const miolo = (t) => t.replace(/^[^a-z]+|[^a-z]+$/g, "");
  const partes = new Set([miolo(s), miolo(semTrocas(s)), semTrocas(miolo(s)), s.replace(/[^a-z]/g, "")]);
  // "S3nh4123": tira os números do fim um a um antes de desfazer as trocas.
  for (let t = s; /[^a-z]$/.test(t); t = t.slice(0, -1)) partes.add(semTrocas(t.slice(0, -1)));
  for (const p of partes) if (p && (COMUNS.includes(p) || (p.length < 8 && emSequencia(p)))) return FRACA;
  const dono = simples(login).replace(/@.*$/, "");
  if (dono.length >= 3 && s.replace(dono, "").replace(/[^a-z]/g, "").length < 3 && s.includes(dono)) return "A senha não pode ser o seu login. Escolha outra.";
  return "";
}
