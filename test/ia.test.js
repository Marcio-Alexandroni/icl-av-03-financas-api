const test = require("node:test");
const assert = require("node:assert");
const { classificar, analisar, promptClassificacao } = require("../src/ia");
const { extrairJson } = require("../src/gemini");

const geminiQueResponde = (obj) => ({ gerarJson: async () => obj });
const hoje = "2026-12-11";

test("classificacao valida e normalizada", async () => {
    const r = await classificar("Paguei 120 reais em uma pizzaria",
        { gemini: geminiQueResponde({ identificado: true, tipo: "despesa", valor: "120", categoria: "ALIMENTACAO",
            descricao: "Pagamento em pizzaria" }), dataHoje: hoje });
    assert.deepEqual(r, { descricao: "Pagamento em pizzaria", tipo: "DESPESA", valor: 120, categoria: "ALIMENTACAO", data: hoje });
});

test("data devolvida pelo Gemini e usada; data invalida vira hoje", async () => {
    const base = { identificado: true, tipo: "DESPESA", valor: 150, categoria: "ALIMENTACAO", descricao: "Restaurante" };
    assert.equal((await classificar("x", { gemini: geminiQueResponde({ ...base, data: "2026-12-10" }), dataHoje: hoje })).data, "2026-12-10");
    assert.equal((await classificar("x", { gemini: geminiQueResponde({ ...base, data: "ontem" }), dataHoje: hoje })).data, hoje);
});

test("rejeita resposta do Gemini com categoria, tipo ou valor invalidos", async () => {
    for (const ruim of [{ tipo: "DESPESA", valor: 10, categoria: "VIAGEM" }, { tipo: "GASTO", valor: 10, categoria: "LAZER" },
        { tipo: "DESPESA", valor: 0, categoria: "LAZER" }, null]) {
        await assert.rejects(classificar("x", { gemini: geminiQueResponde(ruim && { identificado: true, ...ruim }), dataHoje: hoje }),
            (e) => e.status === 502);
    }
});

test("texto que nao e movimentacao financeira", async () => {
    await assert.rejects(classificar("Bom dia!", { gemini: geminiQueResponde({ identificado: false }), dataHoje: hoje }),
        (e) => e.status === 422);
});

test("prompt usa a data de hoje e isola a descricao", () => {
    const p = promptClassificacao("Paguei 150 ontem", hoje);
    assert.match(p, /Hoje é 2026-12-11/);
    assert.match(p, /<descricao>\nPaguei 150 ontem\n<\/descricao>/);
});

test("analise valida", async () => {
    const r = await analisar({ mes: 12, ano: 2026 }, {}, { gemini: geminiQueResponde({ analise: " Texto ", recomendacoes: ["a", "", 3, "b"] }) });
    assert.deepEqual(r, { analise: "Texto", recomendacoes: ["a", "b"] });
    await assert.rejects(analisar({ mes: 12, ano: 2026 }, {}, { gemini: geminiQueResponde({ analise: "x", recomendacoes: [] }) }),
        (e) => e.status === 502);
});

test("extrai JSON mesmo com Markdown", () => {
    assert.deepEqual(extrairJson('```json\n{"a": 1}\n```'), { a: 1 });
    assert.deepEqual(extrairJson('Aqui está: {"a": {"b": 2}} pronto'), { a: { b: 2 } });
    assert.throws(() => extrairJson("sem json"), (e) => e.status === 502);
    assert.throws(() => extrairJson("{quebrado"), (e) => e.status === 502);
});
