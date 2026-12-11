// Testa o modulo gemini.js com o SDK oficial apontando para um servidor HTTP local que imita a API do Gemini
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");

const pedidos = [];
let rejeitarSaidaEstruturada = false;
let limites = []; // proximas respostas 429: segundos de espera pedidos pelo "Gemini"

const servidor = http.createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => { corpo += c; });
    req.on("end", () => {
        const json = JSON.parse(corpo || "{}");
        pedidos.push({ url: req.url, chave: req.headers["x-goog-api-key"], json });
        res.setHeader("Content-Type", "application/json");
        if (limites.length) {
            const segundos = limites.shift();
            res.statusCode = 429;
            return res.end(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED",
                message: `Quota exceeded. Please retry in ${segundos}.2s.`,
                details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: `${segundos}s` }] } }));
        }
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

test("limite de uso (429): espera o tempo pedido e tenta de novo uma vez", async () => {
    limites = [1];
    const antes = pedidos.length;
    const inicio = Date.now();
    assert.deepEqual(await gemini.gerarJson("prompt", { type: "object" }), { ok: true });
    assert.equal(pedidos.length - antes, 2);
    assert.ok(Date.now() - inicio >= 1000);
});

test("limite de uso (429) persistente ou com espera longa vira erro 429 com Retry-After", async () => {
    limites = [1, 1];
    await assert.rejects(gemini.gerarConteudo("x"), (e) => e.status === 429 && e.retryAfter === 1);
    limites = [120];
    const antes = pedidos.length;
    await assert.rejects(gemini.gerarConteudo("x"), (e) => e.status === 429 && e.retryAfter === 120);
    assert.equal(pedidos.length - antes, 1); // nao espera 2 minutos
    assert.equal(gemini.segundosParaTentarDeNovo('"retryDelay": "9s"'), 9);
    assert.equal(gemini.segundosParaTentarDeNovo("Please retry in 8.49s."), 9);
    assert.equal(gemini.segundosParaTentarDeNovo("sem dica"), null);
});

test("falha do Gemini vira erro 502", async () => {
    process.env.GEMINI_BASE_URL = "http://127.0.0.1:1";
    delete require.cache[require.resolve("../src/gemini")];
    delete require.cache[require.resolve("../src/config")];
    const outro = require("../src/gemini");
    await assert.rejects(outro.gerarConteudo("x"), (e) => e.status === 502 && e.message === "Falha ao consultar o Gemini");
});
