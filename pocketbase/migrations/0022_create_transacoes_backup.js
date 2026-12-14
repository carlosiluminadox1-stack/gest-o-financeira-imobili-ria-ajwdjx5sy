// COLEÇÃO DE BACKUP (espelho) DOS LANÇAMENTOS ANTES DE SUBSTITUIÇÃO/EXCLUSÃO
// em massa pelo fluxo de importação de extrato.
//
// A migration 0021 zerou novembro/2026 sem backup registro a registro. A partir
// de agora, TODA substituição de lançamentos importados pela tela de importação
// grava antes um espelho imutável de cada registro que será apagado, para
// recuperação manual pelo suporte (PocketBase não tem "lixeira").
//
// A coleção espelha os campos relevantes de `transacoes` + metadados da origem.
// Ela é preenchida APENAS pelo app (BackupService), nunca apagada
// automaticamente. Regra do usuário: preservar sempre lançamentos manuais,
// vendas, comissões — o backup NÃO apaga nada, só espelha.
//
migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('transacoes_backup')
      // já existe — garante os campos novos de forma idempotente
      const nomes = col.fields.map((f) => f.name)
      if (!nomes.includes('mes_referencia')) {
        col.fields.add(new Field({ name: 'mes_referencia', type: 'text', max: 7 }))
        col.addIndex('CREATE INDEX idx_transacoes_backup_mes ON transacoes_backup (mes_referencia)')
        app.save(col)
      }
      return
    } catch (_) {
      /* não existe — criar abaixo */
    }

    col = new Collection({
      name: 'transacoes_backup',
      type: 'base',
      // Somente usuários autenticados; ninguém cria/edita pelo CRUD comum
      // (o app grava via API com auth); exclusão manual fica para o suporte.
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: '',
      deleteRule: '',
      fields: [
        {
          name: 'tipo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['entrada', 'saida'],
        },
        { name: 'descricao', type: 'text', required: true, max: 500 },
        { name: 'valor', type: 'number', required: true },
        { name: 'data', type: 'date', required: true },
        { name: 'data_competencia', type: 'date' },
        { name: 'data_vencimento', type: 'date' },
        { name: 'status', type: 'select', maxSelect: 1, values: ['Pendente', 'Pago', 'Cancelado'] },
        { name: 'categoria', type: 'text', max: 100 },
        { name: 'observacoes', type: 'text' },
        { name: 'consolidado', type: 'bool' },
        { name: 'venda', type: 'text', max: 30 },
        { name: 'comissao', type: 'text', max: 30 },
        { name: 'despesa', type: 'text', max: 30 },
        {
          name: 'user',
          type: 'relation',
          required: true,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'transacao_original', type: 'text', max: 30 },
        { name: 'mes_referencia', type: 'text', max: 7 },
        { name: 'origem_backup', type: 'text', max: 100 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_transacoes_backup_mes ON transacoes_backup (mes_referencia)',
        'CREATE INDEX idx_transacoes_backup_orig ON transacoes_backup (transacao_original)',
      ],
    })
    app.save(col)
  },
  (app) => {
    // down: não remove a coleção automaticamente (dados de backup são valiosos).
  },
)
