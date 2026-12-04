// Escapa o texto antes de ele entrar no HTML (conteúdo ou atributo, com aspas duplas ou simples): o que o usuário
// digita aparece como texto e nunca vira tag ou script. Uma só versão para as telas e para as páginas do servidor.
const TROCAS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => TROCAS[c]);
