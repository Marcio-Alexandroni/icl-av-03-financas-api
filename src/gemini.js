// Integracao com o Google Gemini (SDK oficial @google/genai), como nas instrucoes da atividade
const { GoogleGenAI } = require("@google/genai");
const config = require("./config");
const { ErroHttp } = require("./erros");

let ai = null;

function cliente() {
    if (!config.gemini.apiKey) throw new ErroHttp(503, "Gemini nao configurado: defina GEMINI_API_KEY");
    if (!ai) {
        ai = new GoogleGenAI({
            apiKey: config.gemini.apiKey,
            ...(config.gemini.baseUrl ? { httpOptions: { baseUrl: config.gemini.baseUrl } } : {}),
        });
    }
    return ai;
}

async function chamar(parametros) {
    try {
        return await cliente().models.generateContent({ model: config.gemini.modelo, ...parametros });
    } catch (erro) {
        if (erro instanceof ErroHttp) throw erro;
        console.error("Erro ao consultar o Gemini:", erro.status || "", erro.message);
        const falha = new ErroHttp(502, "Falha ao consultar o Gemini");
        falha.statusGemini = erro.status;
        throw falha;
    }
}

/** Envia um texto ao Gemini e devolve o texto produzido pelo modelo */
async function gerarConteudo(prompt) {
    const resposta = await chamar({ contents: prompt });
    return resposta.text ?? "";
}

/** Tira o JSON da resposta, mesmo que o modelo o coloque dentro de ```json ... ``` */
function extrairJson(texto) {
    const limpo = String(texto ?? "").replace(/```(?:json)?/gi, "").trim();
    const inicio = limpo.indexOf("{");
    const fim = limpo.lastIndexOf("}");
    if (inicio === -1 || fim < inicio) throw new ErroHttp(502, "Resposta do Gemini invalida (sem JSON)");
    try {
        return JSON.parse(limpo.slice(inicio, fim + 1));
    } catch {
        throw new ErroHttp(502, "Resposta do Gemini invalida (JSON mal formado)");
    }
}

/**
 * Pede uma resposta em JSON seguindo o schema (saida estruturada).
 * Se o modelo nao aceitar a saida estruturada (erro 400), repete o pedido so com o prompt.
 */
async function gerarJson(prompt, schema) {
    let resposta;
    try {
        resposta = await chamar({
            contents: prompt,
            config: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0.2 },
        });
    } catch (erro) {
        if (erro.statusGemini !== 400) throw erro;
        resposta = await chamar({ contents: prompt });
    }
    return extrairJson(resposta.text);
}

module.exports = { gerarConteudo, gerarJson, extrairJson };
