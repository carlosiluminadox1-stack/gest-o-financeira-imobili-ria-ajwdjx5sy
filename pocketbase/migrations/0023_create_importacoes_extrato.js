// COLEÇÃO importacoes_extrato — HISTÓRICO DE IMPORTAÇÕES DE EXTRATO (ETAPA 2)
//
// Registra cada importação de extrato bancário com os metadados exigidos no
// histórico: arquivo, conta, período, data, quantidade de movimentações,
// status da conciliação (verde/amarelo/vermelho), divergências encontradas e
// os ids dos lançamentos vinculados (para "visualizar os lançamentos").
//
// Imutável pelo CRUD comum: o app só cria; nada edita/apaga (histórico de
// auditoria). Lançamentos manuais, vendas e comissões nunca são tocados.
//
migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('importacoes_extrato')
      // já existe — idempotente: garante campos novos
      const nomes = col.fields.map((f) => f.name)
      if (!nomes.includes('hash_arquivo')) {
        col.fields.add(new Field({ name: 'hash_arquivo', type: 'text', max: 64 }))
        col.addIndex('CREATE INDEX idx_importacoes_hash ON importacoes_extrato (hash_arquivo)')
        app.save(col)
      }
      return
    } catch (_) {
      /* não existe — criar abaixo */
    }

    col = new Collection({
      name: 'importacoes_extrato',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'nome_arquivo', type: 'text', required: true, max: 255 },
        { name: 'conta', type: 'text', max: 100 },
        { name: 'banco', type: 'text', max: 50 },
        { name: 'periodo_inicio', type: 'text', max: 10 }, // YYYY-MM-DD
        { name: 'periodo_fim', type: 'text', max: 10 }, // YYYY-MM-DD
        { name: 'meses_referencia', type: 'text', max: 100 }, // 'YYYY-MM,YYYY-MM'
        // Contagens
        { name: 'qtd_movimentacoes', type: 'number' }, // total no arquivo
        { name: 'qtd_importadas', type: 'number' },
        { name: 'qtd_duplicados', type: 'number' }, // ignorados (já cadastrados)
        { name: 'qtd_conferencia', type: 'number' }, // ambíguos → fila de conferência
        // Conciliação
        { name: 'total_entradas', type: 'number' },
        { name: 'total_saidas', type: 'number' },
        { name: 'saldo_inicial', type: 'number' },
        { name: 'saldo_final_informado', type: 'number' },
        { name: 'saldo_final_calculado', type: 'number' },
        { name: 'diferenca', type: 'number' },
        {
          name: 'status',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['Conciliado', 'AguardandoConferencia', 'Divergente'],
        },
        { name: 'divergencias', type: 'text' }, // relatório textual das divergências
        { name: 'transacoes_ids', type: 'json' }, // lançamentos vinculados
        { name: 'hash_arquivo', type: 'text', max: 64 }, // fingerprint p/ reimportação
        {
          name: 'user',
          type: 'relation',
          required: true,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_importacoes_hash ON importacoes_extrato (hash_arquivo)',
        'CREATE INDEX idx_importacoes_mes ON importacoes_extrato (meses_referencia)',
      ],
    })
    app.save(col)
  },
  (app) => {
    // down: não remove — histórico de auditoria é valioso.
  },
)
