// Erro com status HTTP: o tratador de erros do app.js transforma em resposta JSON
class ErroHttp extends Error {
    constructor(status, mensagem, detalhes) {
        super(mensagem);
        this.status = status;
        this.detalhes = detalhes;
    }
}

module.exports = { ErroHttp };
