// Acesso ao Firebase Firestore (colecao de movimentacoes)
const { Firestore } = require("@google-cloud/firestore");
const config = require("./config");

let banco = null;

function colecao() {
    // No Cloud Run as credenciais vem da conta de servico; localmente, do gcloud ou do emulador
    if (!banco) {
        banco = new Firestore({ projectId: config.firestore.projectId, databaseId: config.firestore.databaseId });
    }
    return banco.collection(config.firestore.colecao);
}

// IDs gerados pelo Firestore tem 20 caracteres; aceita so letras, numeros, _ e -
const idValido = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);

const paraObjeto = (doc) => ({ id: doc.id, ...doc.data() });

async function criar(dados) {
    const agora = new Date().toISOString();
    const registro = { ...dados, criadoEm: agora, atualizadoEm: agora };
    const ref = await colecao().add(registro);
    return { id: ref.id, ...registro };
}

/** Lista as movimentacoes (opcionalmente de um periodo), da mais recente para a mais antiga */
async function listar({ inicio, fim } = {}) {
    let consulta = colecao();
    if (inicio && fim) consulta = consulta.where("data", ">=", inicio).where("data", "<=", fim);
    const snapshot = await consulta.orderBy("data", "desc").get();
    return snapshot.docs.map(paraObjeto);
}

async function buscar(id) {
    if (!idValido(id)) return null;
    const doc = await colecao().doc(id).get();
    return doc.exists ? paraObjeto(doc) : null;
}

async function atualizar(id, dados) {
    if (!idValido(id)) return null;
    const ref = colecao().doc(id);
    return ref.firestore.runTransaction(async (t) => {
        const doc = await t.get(ref);
        if (!doc.exists) return null;
        const alterado = { ...dados, atualizadoEm: new Date().toISOString() };
        t.update(ref, alterado);
        return { ...paraObjeto(doc), ...alterado };
    });
}

async function excluir(id) {
    if (!idValido(id)) return false;
    const ref = colecao().doc(id);
    return ref.firestore.runTransaction(async (t) => {
        const doc = await t.get(ref);
        if (!doc.exists) return false;
        t.delete(ref);
        return true;
    });
}

async function fechar() {
    if (banco) await banco.terminate();
    banco = null;
}

module.exports = { criar, listar, buscar, atualizar, excluir, fechar };
