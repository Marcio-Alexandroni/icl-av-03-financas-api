// Testa o modulo gemini.js com o SDK oficial apontando para um servidor HTTP local que imita a API do Gemini
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");

const pedidos = [];
let rejeitarSaidaEstruturada = false;

const servidor = http.createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => { corpo += c; });
    req.on("end", () => {
        const json = JSON.parse(corpo || "{}");
        pedidos.push({ url: req.url, chave: req.headers["x-goog-api-key"], json });
        res.setHeader("Content-Type", "application/json");
        if (rejeitarSaidaEstruturada && json.generationConfig?.responseMimeType) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: { code: 400, message: "JSON mode not supported", status: "INVALID_ARGUMENT" } }));
        }
        const texto = json.generationConfig?.responseMimeType ? '{"ok": true}' : '```json\n{"ok": "sem schema"}\n```';
        res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: texto }] }, finishReason: "STOP" }] }));
    });
});

let gemini;
test.before(async () => {
    await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
    process.env.GEMINI_API_KEY = "chave-de-teste";
    process.env.GEMINI_MODEL = "modelo-teste";
    process.env.GEMINI_BASE_URL = `http://127.0.0.1:${servidor.address().port}`;
    gemini = require("../src/gemini");
});
test.after(() => servidor.close());

test("gerarConteudo envia o prompt ao modelo configurado", async () => {
    const texto = await gemini.gerarConteudo("Explique educação financeira");
    assert.equal(texto, '```json\n{"ok": "sem schema"}\n```');
    const p = pedidos.at(-1);
    assert.match(p.url, /models\/modelo-teste:generateContent/);
    assert.equal(p.chave, "chave-de-teste");
    assert.equal(p.json.contents[0].parts[0].text, "Explique educação financeira");
});

test("gerarJson pede saida estruturada com schema", async () => {
    assert.deepEqual(await gemini.gerarJson("prompt", { type: "object" }), { ok: true });
    const cfg = pedidos.at(-1).json.generationConfig;
    assert.equal(cfg.responseMimeType, "application/json");
    assert.deepEqual(cfg.responseJsonSchema, { type: "object" });
});

test("gerarJson repete sem saida estruturada se o modelo recusar (400)", async () => {
    rejeitarSaidaEstruturada = true;
    const antes = pedidos.length;
    assert.deepEqual(await gemini.gerarJson("prompt", { type: "object" }), { ok: "sem schema" });
    assert.equal(pedidos.length - antes, 2);
    rejeitarSaidaEstruturada = false;
});

test("falha do Gemini vira erro 502", async () => {
    process.env.GEMINI_BASE_URL = "http://127.0.0.1:1";
    delete require.cache[require.resolve("../src/gemini")];
    delete require.cache[require.resolve("../src/config")];
    const outro = require("../src/gemini");
    await assert.rejects(outro.gerarConteudo("x"), (e) => e.status === 502 && e.message === "Falha ao consultar o Gemini");
});
