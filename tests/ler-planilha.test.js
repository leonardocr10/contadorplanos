// Importar planilha na Base de Clientes: acha as colunas, limpa os telefones e junta os repetidos.
import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { gerarXlsx } from "../public/js/xlsx.js";
import { lerClientesDaPlanilha } from "../public/js/ler-planilha.js";

const csv = (t, nome = "clientes.csv") => lerClientesDaPlanilha(typeof t === "string" ? new TextEncoder().encode(t) : t, nome);

// Zip comprimido, como o Excel grava (só o que a leitura usa).
function zipar(arquivos) {
  const locais = [], centro = [];
  let posicao = 0;
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const n = Buffer.from(nome), d = deflateRawSync(Buffer.from(conteudo)), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(d.length, 18); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(posicao, 42);
    locais.push(l, n, d); centro.push(c, n); posicao += 30 + n.length + d.length;
  }
  const fim = Buffer.alloc(22), dir = Buffer.concat(centro);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(Object.keys(arquivos).length, 10); fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...locais, dir, fim]);
}

test("xlsx: acha as colunas pelo título, em qualquer ordem, e junta o telefone repetido com o último nome", async () => {
  const bytes = gerarXlsx({
    colunas: [{ titulo: "Código", tipo: "texto" }, { titulo: "Telefone", tipo: "texto" }, { titulo: "NomeTitular", tipo: "texto" }],
    linhas: [["1", "(34)99999-0001", "Filho & Cia"], ["2", "34999990002", "João"], ["3", "+55 34 99999-0001", "Maria  Mãe"], ["4", "9999-0003", "Sem DDD"], ["5", "34999990004", ""]],
  });
  assert.deepEqual(await lerClientesDaPlanilha(bytes, "c.xlsx"), {
    clientes: [{ cliente: "Maria Mãe", fone: "34999990001" }, { cliente: "João", fone: "34999990002" }], invalidas: [5, 6], repetidas: 1,
  });
});

test("xlsx do Excel: comprimido, textos compartilhados, telefone como número e aba com outro nome", async () => {
  const bytes = zipar({
    "xl/workbook.xml": `<workbook><sheets><sheet name="Lista" sheetId="4" r:id="rId7"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId7" Type="x" Target="worksheets/sheet4.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Cliente</t></si><si><t>Celular</t></si><si><r><t xml:space="preserve">Ana </t></r><r><t>L&#250;cia</t></r></si></sst>`,
    "xl/worksheets/sheet4.xml": `<worksheet><sheetData><row r="1"><c r="B1" t="s"><v>0</v></c><c r="D1" t="s"><v>1</v></c></row><row r="2"><c r="A2"/><c r="B2" t="s"><v>2</v></c><c r="D2"><v>3.4999990001E10</v></c></row></sheetData></worksheet>`,
  });
  assert.deepEqual((await lerClientesDaPlanilha(bytes, "c.xlsx")).clientes, [{ cliente: "Ana Lúcia", fone: "34999990001" }]);
});

test("csv: ponto e vírgula, aspas, acentos do Windows e lista sem títulos", async () => {
  assert.deepEqual((await csv('﻿Nome;Telefone\r\n"Silva; ""Zé""";(34) 99999-0001\r\n')).clientes, [{ cliente: 'Silva; "Zé"', fone: "34999990001" }]);
  assert.equal((await csv(Buffer.from("Nome,Fone\nJoão,34999990001", "latin1"))).clientes[0].cliente, "João");
  assert.deepEqual((await csv("34999990001,Ana\n34999990002,Bia")).clientes.map((c) => c.cliente), ["Ana", "Bia"]);
});

test("arquivo errado explica o que fazer", async () => {
  await assert.rejects(csv("x", "c.pdf"), /\.xlsx ou \.csv/);
  await assert.rejects(csv("x", "c.xls"), /salve como \.xlsx/);
  await assert.rejects(csv(Buffer.from("PK quebrado"), "c.xlsx"), /Não consegui ler/);
  await assert.rejects(csv(""), /vazia/);
  await assert.rejects(csv("Produto;Preço\nA;1"), /colunas de nome e telefone/);
});
